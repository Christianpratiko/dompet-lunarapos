import type {
  Account,
  AccountColor,
  BudgetState,
  CategoryGroup,
  PlanSuggestion,
  Transaction,
  TxPatch
} from '../types';
import { currentMonth, periodOf, todayISO, uid } from '../money';
import { defaultAccountOf } from '../types';
import { api, NetworkError } from '../api';
import { applyPendingToState, enqueueOp, flushOutbox, outbox, removeOps } from './outbox.svelte';
import { auth } from './auth.svelte';

const emptyState = (month: string): BudgetState => ({
  month,
  household: null,
  defaultAccountId: null,
  allocationManual: false,
  accounts: [],
  categories: [],
  transactions: [],
  recent: [],
  trend: []
});

export const budget = $state<{
  state: BudgetState;
  loaded: boolean;
  loading: boolean;
  error: string | null;
}>({
  state: emptyState(currentMonth()),
  loaded: false,
  loading: false,
  error: null
});

export const VIEWER_ERROR = 'Peran Anda hanya bisa melihat data.';
export const OWNER_ERROR = 'Hanya pemilik yang bisa melakukan ini.';

export function isViewer(): boolean {
  return budget.state.household?.role === 'viewer';
}

export function isOwner(): boolean {
  return budget.state.household?.role === 'owner';
}

export function requireEditor(): void {
  if (isViewer()) throw new Error(VIEWER_ERROR);
}

export function requireOwner(): void {
  if (!isOwner()) throw new Error(OWNER_ERROR);
}

let loadSeq = 0;
let activeLoads = 0;
let lastRequestedMonth = budget.state.month;

export function isLoadInFlight(): boolean {
  return activeLoads > 0;
}

/** Transaction ids that just entered the visible list; rows flash once then clear. */
export const recentTxIds = $state<{ ids: string[] }>({ ids: [] });
const NEW_TX_MS = 900;
const recentTimers = new Map<string, number>();

function markTxNew(id: string): void {
  if (!id || recentTxIds.ids.includes(id)) return;
  recentTxIds.ids = [...recentTxIds.ids, id];
  clearTimeout(recentTimers.get(id));
  recentTimers.set(
    id,
    window.setTimeout(() => {
      recentTimers.delete(id);
      recentTxIds.ids = recentTxIds.ids.filter((x) => x !== id);
    }, NEW_TX_MS)
  );
}

/**
 * Loads a month's state. `quiet` refreshes the current month in place without
 * toggling `budget.loading`, so the shell doesn't freeze for a background sync.
 */
let latestLoad: { month: string; promise: Promise<boolean> } | null = null;

export function load(month = budget.state.month, opts?: { quiet?: boolean }): Promise<boolean> {
  const seq = ++loadSeq;
  activeLoads += 1;
  lastRequestedMonth = month;
  const quiet = !!opts?.quiet && month === budget.state.month;
  // Latest load owns the indicator: a quiet refresh cancels a pending spinner.
  budget.loading = !quiet;
  budget.error = null;
  const followLatest = (): Promise<boolean> => {
    if (latestLoad && latestLoad.month === month && seq !== loadSeq) return latestLoad.promise;
    return Promise.resolve(false);
  };
  const promise = (async () => {
    try {
      const data = await api.state(month);
      if (seq !== loadSeq) return followLatest();
      budget.state = applyPendingToState({
        month: data.month,
        household: data.household ? { ...data.household, cycleStartDay: data.household.cycleStartDay ?? 1 } : null,
        defaultAccountId: data.defaultAccountId ?? null,
        allocationManual: data.allocationManual ?? false,
        accounts: data.accounts,
        categories: data.categories,
        transactions: data.transactions,
        recent: data.recent ?? [],
        trend: data.trend ?? []
      });
      budget.loaded = true;
      budget.error = null;
      return true;
    } catch (e) {
      if (seq !== loadSeq) return followLatest();
      budget.error = e instanceof Error ? e.message : 'Gagal memuat data.';
      return false;
    } finally {
      activeLoads -= 1;
      if (seq === loadSeq) budget.loading = false;
    }
  })();
  latestLoad = { month, promise };
  return promise;
}

export function retryLoad(): Promise<boolean> {
  return load(lastRequestedMonth);
}

/** While no allocation was set manually, the default account carries all planned income. */
function syncAutoAllocation(state: BudgetState): BudgetState {
  if (state.allocationManual) return state;
  const def = defaultAccountOf(state.accounts, state.defaultAccountId);
  if (!def) return state;
  const income = state.categories
    .filter((c) => c.group === 'income')
    .reduce((sum, c) => sum + c.planned, 0);
  return {
    ...state,
    accounts: state.accounts.map((a) => (a.id === def.id ? { ...a, allocation: income } : a))
  };
}

export async function addPlanItem(group: CategoryGroup, name: string, planned: number): Promise<void> {
  requireEditor();
  const saved = await api.addCategory({ name, group, planned, month: budget.state.month });
  budget.state = syncAutoAllocation({ ...budget.state, categories: [...budget.state.categories, saved] });
}

export async function renamePlanItem(id: string, name: string): Promise<void> {
  requireEditor();
  await api.renameCategory(id, name);
  budget.state = {
    ...budget.state,
    categories: budget.state.categories.map((c) => (c.id === id ? { ...c, name } : c))
  };
}

export async function setPlanned(id: string, planned: number): Promise<void> {
  requireEditor();
  const { month } = budget.state;
  await api.setPlanned(id, planned, month);
  budget.state = syncAutoAllocation({
    ...budget.state,
    categories: budget.state.categories.map((c) => (c.id === id ? { ...c, planned } : c))
  });
}

export async function deletePlanItem(id: string): Promise<void> {
  requireEditor();
  await api.deleteCategory(id, budget.state.month);
  // The category is shared across months and may still hold transactions here,
  // so let the server decide what this month shows.
  if (!(await load(budget.state.month, { quiet: true }))) {
    throw new Error(budget.error ?? 'Gagal memuat data terbaru.');
  }
}

export async function setFixedActual(id: string, actual: number, accountId?: string): Promise<void> {
  requireEditor();
  await api.setFixedActual(id, actual, budget.state.month, accountId);
  if (!(await load(budget.state.month, { quiet: true }))) {
    throw new Error(budget.error ?? 'Gagal memuat data terbaru.');
  }
}

export async function copyPlanToMonth(
  to: string,
  opts?: { from?: string; keepAmounts?: boolean }
): Promise<void> {
  requireEditor();
  const from = opts?.from ?? budget.state.month;
  await api.copyMonth(from, to, opts?.keepAmounts);
  if (!(await load(to, { quiet: true }))) {
    throw new Error(budget.error ?? 'Gagal memuat bulan baru.');
  }
}

export async function applyPlanSuggestion(s: PlanSuggestion): Promise<void> {
  requireEditor();
  const { month } = budget.state;
  const items = [
    ...s.income.map((item) => ({ group: 'income' as const, ...item })),
    ...s.fixed.map((item) => ({ group: 'fixed' as const, ...item })),
    ...s.variable.map((item) => ({ group: 'variable' as const, ...item }))
  ];
  await api.applyPlan({ month, items });
  if (!(await load(month, { quiet: true }))) {
    throw new Error(budget.error ?? 'Gagal memuat data terbaru.');
  }
}

/** True when the date belongs to the currently loaded budget period. */
function inLoadedPeriod(iso: string): boolean {
  return periodOf(iso, budget.state.household?.cycleStartDay ?? 1) === budget.state.month;
}

/** Keeps the account card in sync with a movement without a full reload. */
function shiftAccount(accountId: string | undefined, delta: number) {
  if (!accountId || delta === 0) return;
  budget.state = {
    ...budget.state,
    accounts: budget.state.accounts.map((a) => (a.id === accountId ? { ...a, balance: a.balance + delta } : a))
  };
}

export async function recordTransaction(input: {
  categoryId: string;
  accountId: string;
  amount: number;
  note: string;
  occurredOn?: string;
}): Promise<Transaction> {
  requireEditor();
  const occurredOn = input.occurredOn ?? todayISO();
  const clientId = uid();
  let saved: Transaction;
  try {
    saved = await api.createTx({
      clientId,
      occurredOn,
      amount: input.amount,
      accountId: input.accountId,
      categoryId: input.categoryId,
      note: input.note
    });
  } catch (e) {
    if (!(e instanceof NetworkError)) throw e;
    const pending: Transaction = {
      id: clientId,
      occurredOn,
      amount: input.amount,
      accountId: input.accountId,
      categoryId: input.categoryId,
      note: input.note,
      pending: true,
      createdBy: auth.user?.id ?? undefined,
      createdByName: auth.user ? (auth.user.name ?? auth.user.email) : undefined,
      createdAt: new Date().toISOString()
    };
    enqueueOp({ id: uid(), type: 'create', tx: pending });
    if (inLoadedPeriod(occurredOn)) {
      budget.state = { ...budget.state, transactions: [pending, ...budget.state.transactions] };
      shiftAccount(pending.accountId, -pending.amount);
      markTxNew(pending.id);
    }
    return pending;
  }
  // The store only holds one period: a transaction booked into another period
  // must not be prepended or shift this period's account balances.
  if (inLoadedPeriod(saved.occurredOn)) {
    budget.state = { ...budget.state, transactions: [saved, ...budget.state.transactions] };
    shiftAccount(saved.accountId, -saved.amount);
    markTxNew(saved.id);
  } else {
    await load(budget.state.month, { quiet: true });
  }
  return saved;
}

export async function updateTransaction(id: string, patch: TxPatch): Promise<Transaction> {
  requireEditor();
  const prev = budget.state.transactions.find((t) => t.id === id);
  if (!prev) throw new Error('Data tidak ditemukan.');
  const next: Transaction = {
    ...prev,
    ...patch,
    note: patch.note === null ? undefined : (patch.note ?? prev.note),
    categoryId: patch.categoryId === null ? undefined : (patch.categoryId ?? prev.categoryId),
    editedBy: auth.user?.id,
    editedByName: auth.user ? (auth.user.name ?? auth.user.email) : undefined,
    editedAt: new Date().toISOString()
  };
  if (prev.pending) {
    // The create is still queued offline; queue the edit behind it.
    enqueueOp({ id: uid(), type: 'update', txId: id, next, prev });
  } else {
    try {
      await api.updateTx(id, patch);
    } catch (e) {
      if (!(e instanceof NetworkError)) throw e;
      enqueueOp({ id: uid(), type: 'update', txId: id, next, prev });
    }
  }
  const prevIn = inLoadedPeriod(prev.occurredOn);
  const nextIn = inLoadedPeriod(next.occurredOn);
  budget.state = {
    ...budget.state,
    transactions: nextIn
      ? budget.state.transactions.map((t) => (t.id === id ? (t.pending ? { ...next, pending: true } : next) : t))
      : budget.state.transactions.filter((t) => t.id !== id)
  };
  if (prevIn) shiftAccount(prev.accountId, prev.amount);
  if (nextIn) shiftAccount(next.accountId, -next.amount);
  return next;
}

export async function removeTransaction(id: string): Promise<Transaction | null> {
  requireEditor();
  const removed = budget.state.transactions.find((t) => t.id === id);
  if (removed) {
    if (removed.pending) {
      // Never reached the server: drop its queued create/update ops instead of calling the API.
      removeOps((op) => (op.type === 'create' && op.tx.id === id) || (op.type === 'update' && op.txId === id));
    } else {
      try {
        await api.deleteTx(id);
      } catch (e) {
        if (!(e instanceof NetworkError)) throw e;
        enqueueOp({ id: uid(), type: 'delete', txId: id, prev: removed });
      }
    }
    budget.state = { ...budget.state, transactions: budget.state.transactions.filter((t) => t.id !== id) };
    shiftAccount(removed.accountId, removed.amount);
    return removed;
  }
  await api.deleteTx(id);
  return null;
}

export async function restoreTransaction(tx: Transaction): Promise<void> {
  requireEditor();
  const queuedDelete = outbox.ops.find((op) => op.type === 'delete' && op.txId === tx.id);
  let restored: Transaction;
  if (queuedDelete) {
    removeOps((op) => op.id === queuedDelete.id);
    restored = queuedDelete.type === 'delete' ? queuedDelete.prev : tx;
  } else {
    restored = await api.restoreTx(tx.id);
  }
  if (!inLoadedPeriod(restored.occurredOn)) return;
  if (budget.state.transactions.some((t) => t.id === restored.id)) return;
  budget.state = { ...budget.state, transactions: [restored, ...budget.state.transactions] };
  shiftAccount(restored.accountId, -restored.amount);
  markTxNew(restored.id);
}

export async function syncPending(): Promise<boolean> {
  if (isViewer()) return false;
  if (outbox.ops.length === 0) return false;
  const changed = await flushOutbox();
  const created = [...outbox.createdIds];
  if (changed && (await load(budget.state.month, { quiet: true }))) {
    for (const id of created) markTxNew(id);
  }
  return changed;
}

export async function createAccount(input: {
  name: string;
  kind: Account['kind'];
  color?: AccountColor | null;
  allocation?: number;
}): Promise<Account> {
  requireEditor();
  const saved = await api.createAccount({ ...input, month: budget.state.month });
  budget.state = {
    ...budget.state,
    allocationManual: budget.state.allocationManual || (input.allocation ?? 0) > 0,
    accounts: [...budget.state.accounts, saved]
  };
  return saved;
}

export async function updateAccount(
  id: string,
  input: { name?: string; kind?: Account['kind']; color?: AccountColor | null; allocation?: number }
): Promise<void> {
  requireEditor();
  await api.updateAccount(id, { ...input, month: budget.state.month });
  budget.state = {
    ...budget.state,
    allocationManual: budget.state.allocationManual || input.allocation !== undefined,
    accounts: budget.state.accounts.map((a) => {
      if (a.id !== id) return a;
      const next = { ...a };
      if (input.name !== undefined) next.name = input.name;
      if (input.kind !== undefined) next.kind = input.kind;
      if (input.color !== undefined) next.color = input.color;
      if (input.allocation !== undefined) next.allocation = input.allocation;
      return next;
    })
  };
}

export async function deleteAccount(id: string): Promise<void> {
  requireEditor();
  await api.deleteAccount(id);
  budget.state = {
    ...budget.state,
    defaultAccountId: budget.state.defaultAccountId === id ? null : budget.state.defaultAccountId,
    accounts: budget.state.accounts.filter((a) => a.id !== id)
  };
}

/** Sets (or clears, with null) the signed-in user's default account for new entries. */
export async function setDefaultAccount(accountId: string | null): Promise<void> {
  requireEditor();
  const res = await api.setDefaultAccount(accountId);
  budget.state = { ...budget.state, defaultAccountId: res.accountId };
}

export async function createHousehold(name: string, sampleData = false): Promise<void> {
  await api.createHousehold(name, sampleData);
  await load(budget.state.month);
}

export async function leaveHousehold(id: string): Promise<void> {
  await api.leaveHousehold(id);
  await load(budget.state.month);
}

export async function deleteHousehold(id: string): Promise<void> {
  requireOwner();
  await api.deleteHousehold(id);
  await load(budget.state.month);
}

export async function renameHousehold(id: string, name: string): Promise<void> {
  requireOwner();
  const res = await api.renameHousehold(id, name);
  if (budget.state.household?.id === id) {
    budget.state = { ...budget.state, household: { ...budget.state.household, name: res.name } };
  }
}

export async function setHouseholdCycleStartDay(id: string, day: number): Promise<void> {
  requireOwner();
  const res = await api.setHouseholdCycle(id, day);
  if (budget.state.household?.id === id) {
    budget.state = {
      ...budget.state,
      household: { ...budget.state.household, cycleStartDay: res.cycleStartDay }
    };
  }
  if (!(await load(budget.state.month, { quiet: true }))) {
    throw new Error(budget.error ?? 'Gagal memuat data terbaru.');
  }
}

export async function acceptInvite(token: string): Promise<void> {
  await api.acceptInvite(token);
  await load(budget.state.month);
}
