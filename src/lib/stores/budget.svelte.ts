import type { BudgetState, Category, CategoryGroup, Kantong, Transaction } from '../types';
import { currentMonth, todayISO, uid } from '../money';
import { api } from '../api';

const emptyState = (month: string): BudgetState => ({
  month,
  household: null,
  accounts: [],
  categories: [],
  transactions: [],
  kantongs: []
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
      accounts: data.accounts,
      categories: data.categories,
      transactions: data.transactions,
      kantongs: data.kantongs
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
  await api.deleteCategory(id);
  budget.state = {
    ...budget.state,
    categories: budget.state.categories.filter((c) => c.id !== id),
    transactions: budget.state.transactions.filter((t) => t.categoryId !== id)
  };
}

export async function setFixedActual(id: string, actual: number): Promise<void> {
  await api.setFixedActual(id, actual, budget.state.month);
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

export async function recordTransaction(input: {
  categoryId: string;
  amount: number;
  note: string;
  occurredOn?: string;
}): Promise<Transaction> {
  const occurredOn = input.occurredOn ?? todayISO();
  const saved = await api.createTx({
    clientId: uid(),
    kind: 'expense',
    occurredOn,
    amount: input.amount,
    accountId: budget.state.accounts[0]?.id,
    categoryId: input.categoryId,
    note: input.note
  });
  budget.state = { ...budget.state, transactions: [saved, ...budget.state.transactions] };
  return saved;
}

export async function removeTransaction(id: string): Promise<void> {
  await api.deleteTx(id);
  budget.state = { ...budget.state, transactions: budget.state.transactions.filter((t) => t.id !== id) };
}

export async function createKantong(input: { name: string; budget: number }): Promise<Kantong> {
  const palette = ['#0071E3', '#34C759', '#FF9F0A', '#AF52DE', '#FF3B30'];
  const color = palette[budget.state.kantongs.length % palette.length];
  const saved = await api.createKantong({ ...input, color, month: budget.state.month });
  budget.state = { ...budget.state, kantongs: [...budget.state.kantongs, saved] };
  return saved;
}

export async function updateKantong(id: string, input: { name?: string; budget?: number }): Promise<void> {
  await api.updateKantong(id, { ...input, month: budget.state.month });
  budget.state = {
    ...budget.state,
    kantongs: budget.state.kantongs.map((k) => {
      if (k.id !== id) return k;
      const next = { ...k };
      if (input.name !== undefined) next.name = input.name;
      if (input.budget !== undefined) next.budget = input.budget;
      return next;
    })
  };
}

export async function deleteKantong(id: string): Promise<void> {
  await api.deleteKantong(id);
  budget.state = { ...budget.state, kantongs: budget.state.kantongs.filter((k) => k.id !== id) };
}

export async function addKantongLog(input: {
  kantongId: string;
  amount: number;
  description: string;
  occurredOn?: string;
}): Promise<void> {
  const saved = await api.createKantongLog({
    clientId: uid(),
    kantongId: input.kantongId,
    occurredOn: input.occurredOn ?? todayISO(),
    amount: input.amount,
    description: input.description
  });
  budget.state = {
    ...budget.state,
    kantongs: budget.state.kantongs.map((k) =>
      k.id === input.kantongId ? { ...k, logs: [saved, ...k.logs] } : k
    )
  };
}

export async function deleteKantongLog(kantongId: string, logId: string): Promise<void> {
  await api.deleteKantongLog(logId);
  budget.state = {
    ...budget.state,
    kantongs: budget.state.kantongs.map((k) =>
      k.id === kantongId ? { ...k, logs: k.logs.filter((l) => l.id !== logId) } : k
    )
  };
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
