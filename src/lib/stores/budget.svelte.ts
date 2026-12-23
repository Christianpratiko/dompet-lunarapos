import type { Account, BudgetState, CategoryGroup, Transaction } from '../types';
import { currentMonth, todayISO, uid } from '../money';
import { api } from '../api';

const emptyState = (month: string): BudgetState => ({
  month,
  household: null,
  defaultAccountId: null,
  accounts: [],
  categories: [],
  transactions: []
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

let loadSeq = 0;
let lastRequestedMonth = budget.state.month;

export async function load(month = budget.state.month): Promise<boolean> {
  const seq = ++loadSeq;
  lastRequestedMonth = month;
  budget.loading = true;
  budget.error = null;
  try {
    const data = await api.state(month);
    if (seq !== loadSeq) return false;
    budget.state = {
      month: data.month,
      household: data.household ?? null,
      defaultAccountId: data.defaultAccountId ?? null,
      accounts: data.accounts,
      categories: data.categories,
      transactions: data.transactions
    };
    budget.loaded = true;
    budget.error = null;
    return true;
  } catch (e) {
    if (seq !== loadSeq) return false;
    budget.error = e instanceof Error ? e.message : 'Gagal memuat data.';
    return false;
  } finally {
    if (seq === loadSeq) budget.loading = false;
  }
}

export function retryLoad(): Promise<boolean> {
  return load(lastRequestedMonth);
}

export async function addPlanItem(group: CategoryGroup, name: string, planned: number): Promise<void> {
  const saved = await api.addCategory({ name, group, planned, month: budget.state.month });
  budget.state = { ...budget.state, categories: [...budget.state.categories, saved] };
}

export async function renamePlanItem(id: string, name: string): Promise<void> {
  await api.renameCategory(id, name);
  budget.state = {
    ...budget.state,
    categories: budget.state.categories.map((c) => (c.id === id ? { ...c, name } : c))
  };
}

export async function setPlanned(id: string, planned: number): Promise<void> {
  const { month } = budget.state;
  await api.setPlanned(id, planned, month);
  budget.state = {
    ...budget.state,
    categories: budget.state.categories.map((c) => (c.id === id ? { ...c, planned } : c))
  };
}

export async function deletePlanItem(id: string): Promise<void> {
  await api.deleteCategory(id, budget.state.month);
  // The category is shared across months and may still hold transactions here,
  // so let the server decide what this month shows.
  if (!(await load(budget.state.month))) {
    throw new Error(budget.error ?? 'Gagal memuat data terbaru.');
  }
}

export async function setFixedActual(id: string, actual: number, accountId?: string): Promise<void> {
  await api.setFixedActual(id, actual, budget.state.month, accountId);
  if (!(await load(budget.state.month))) {
    throw new Error(budget.error ?? 'Gagal memuat data terbaru.');
  }
}

export async function copyPlanToMonth(to: string): Promise<void> {
  await api.copyMonth(budget.state.month, to);
  if (!(await load(to))) {
    throw new Error(budget.error ?? 'Gagal memuat bulan baru.');
  }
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
  const occurredOn = input.occurredOn ?? todayISO();
  const saved = await api.createTx({
    clientId: uid(),
    occurredOn,
    amount: input.amount,
    accountId: input.accountId,
    categoryId: input.categoryId,
    note: input.note
  });
  // The store only holds one month: a transaction booked into another month
  // must not be prepended or shift this month's account balances.
  if (saved.occurredOn.slice(0, 7) === budget.state.month) {
    budget.state = { ...budget.state, transactions: [saved, ...budget.state.transactions] };
    shiftAccount(saved.accountId, -saved.amount);
  } else {
    await load(budget.state.month);
  }
  return saved;
}


export async function removeTransaction(id: string): Promise<void> {
  const removed = budget.state.transactions.find((t) => t.id === id);
  await api.deleteTx(id);
  budget.state = { ...budget.state, transactions: budget.state.transactions.filter((t) => t.id !== id) };
  if (removed) shiftAccount(removed.accountId, removed.amount);
}

export async function createAccount(input: {
  name: string;
  kind: Account['kind'];
  allocation?: number;
}): Promise<Account> {
  const saved = await api.createAccount({ ...input, month: budget.state.month });
  budget.state = { ...budget.state, accounts: [...budget.state.accounts, saved] };
  return saved;
}

export async function updateAccount(
  id: string,
  input: { name?: string; kind?: Account['kind']; allocation?: number }
): Promise<void> {
  await api.updateAccount(id, { ...input, month: budget.state.month });
  budget.state = {
    ...budget.state,
    accounts: budget.state.accounts.map((a) => {
      if (a.id !== id) return a;
      const next = { ...a };
      if (input.name !== undefined) next.name = input.name;
      if (input.kind !== undefined) next.kind = input.kind;
      if (input.allocation !== undefined) next.allocation = input.allocation;
      return next;
    })
  };
}

export async function deleteAccount(id: string): Promise<void> {
  await api.deleteAccount(id);
  budget.state = {
    ...budget.state,
    defaultAccountId: budget.state.defaultAccountId === id ? null : budget.state.defaultAccountId,
    accounts: budget.state.accounts.filter((a) => a.id !== id)
  };
}

/** Sets (or clears, with null) the signed-in user's default account for new entries. */
export async function setDefaultAccount(accountId: string | null): Promise<void> {
  const res = await api.setDefaultAccount(accountId);
  budget.state = { ...budget.state, defaultAccountId: res.accountId };
}

export async function createHousehold(name: string): Promise<void> {
  await api.createHousehold(name);
  await load(budget.state.month);
}

export async function leaveHousehold(id: string): Promise<void> {
  await api.leaveHousehold(id);
  await load(budget.state.month);
}

export async function deleteHousehold(id: string): Promise<void> {
  await api.deleteHousehold(id);
  await load(budget.state.month);
}

export async function renameHousehold(id: string, name: string): Promise<void> {
  const res = await api.renameHousehold(id, name);
  if (budget.state.household?.id === id) {
    budget.state = { ...budget.state, household: { ...budget.state.household, name: res.name } };
  }
}

export async function acceptInvite(token: string): Promise<void> {
  await api.acceptInvite(token);
  await load(budget.state.month);
}
