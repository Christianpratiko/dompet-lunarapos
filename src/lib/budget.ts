import type { Account, BudgetState, Category, Transaction } from './types';
import { periodBounds } from './money';

export interface PlanSummary {
  income: number;
  fixedPlanned: number;
  fixedActual: number;
  variablePlanned: number;
  variableActual: number;
  totalPlanned: number;
  totalActual: number;
  balance: number;
  unallocated: number;
  pctUsed: number;
  fixedBarPct: number;
  variableBarPct: number;
}

type BudgetStatus = 'empty' | 'safe' | 'tight' | 'over';

interface BudgetStatusInfo {
  status: BudgetStatus;
  /** Short label shown next to the figure; the text is the source of truth, color only reinforces it. */
  label: string;
}

/** Warn from 80% used; over budget once spending exceeds the plan. Planned 0 with no spending is "kosong". */
export function budgetStatus(planned: number, actual: number): BudgetStatusInfo {
  if (planned <= 0) return actual > 0 ? { status: 'over', label: 'lewat' } : { status: 'empty', label: 'kosong' };
  if (actual > planned) return { status: 'over', label: 'lewat' };
  if (actual / planned >= 0.8) return { status: 'tight', label: 'tipis' };
  return { status: 'safe', label: 'aman' };
}

export function byGroup(categories: Category[], group: Category['group']): Category[] {
  return categories.filter((c) => c.group === group).sort((a, b) => a.sortOrder - b.sortOrder);
}

/**
 * Spend totals per category for one transactions array. Every row and the plan
 * summary ask for the same numbers, so the array is indexed once and reused
 * until the store replaces it (state updates are immutable).
 */
const spendIndexes = new WeakMap<Transaction[], Map<string, number>>();

function spendByCategory(transactions: Transaction[]): Map<string, number> {
  let index = spendIndexes.get(transactions);
  if (index) return index;
  index = new Map();
  for (const t of transactions) {
    if (!t.categoryId) continue;
    index.set(t.categoryId, (index.get(t.categoryId) ?? 0) + t.amount);
  }
  spendIndexes.set(transactions, index);
  return index;
}

/** Spend transactions for one category in the loaded month (transactions are already month-scoped). */
function categoryTransactions(state: BudgetState, categoryId: string): Transaction[] {
  return state.transactions.filter((t) => t.categoryId === categoryId);
}

/** Actual spend for one category in the loaded month. */
export function categoryActual(state: BudgetState, categoryId: string): number {
  return spendByCategory(state.transactions).get(categoryId) ?? 0;
}

interface CategoryProgress {
  transactions: Transaction[];
  actual: number;
  variance: number;
  /** Filled share of the planned amount, clamped to 0..100 for the bar. */
  pct: number;
  status: BudgetStatusInfo;
}

/** Everything a category row renders: spend transactions, actual, remaining, bar and status. */
export function categoryProgress(state: BudgetState, category: Category): CategoryProgress {
  const transactions = categoryTransactions(state, category.id);
  const actual = transactions.reduce((s, t) => s + t.amount, 0);
  const variance = category.planned - actual;
  const pct = category.planned > 0 ? Math.min(100, Math.round((actual / category.planned) * 100)) : 0;
  return { transactions, actual, variance, pct, status: budgetStatus(category.planned, actual) };
}

export function summarizePlan(state: BudgetState): PlanSummary {
  const incomes = byGroup(state.categories, 'income');
  const fixed = byGroup(state.categories, 'fixed');
  const variable = byGroup(state.categories, 'variable');

  const spend = spendByCategory(state.transactions);
  const income = incomes.reduce((s, c) => s + c.planned, 0);
  const fixedPlanned = fixed.reduce((s, c) => s + c.planned, 0);
  const variablePlanned = variable.reduce((s, c) => s + c.planned, 0);
  const fixedActual = fixed.reduce((s, c) => s + (spend.get(c.id) ?? 0), 0);
  const variableActual = variable.reduce((s, c) => s + (spend.get(c.id) ?? 0), 0);

  const totalPlanned = fixedPlanned + variablePlanned;
  const totalActual = fixedActual + variableActual;
  const balance = income - totalActual;
  const unallocated = income - totalPlanned;
  const pctUsed = totalPlanned > 0 ? Math.round((totalActual / totalPlanned) * 100) : 0;

  const fixedBarPct = totalPlanned > 0 ? Math.min(100, (fixedActual / totalPlanned) * 100) : 0;
  const variableBarPct = totalPlanned > 0 ? Math.min(100 - fixedBarPct, (variableActual / totalPlanned) * 100) : 0;

  return {
    income,
    fixedPlanned,
    fixedActual,
    variablePlanned,
    variableActual,
    totalPlanned,
    totalActual,
    balance,
    unallocated,
    pctUsed,
    fixedBarPct,
    variableBarPct
  };
}

interface AccountStats {
  planned: number;
  actual: number;
  remaining: number;
}

/** One account's monthly envelope: allocation vs money spent from it this month. */
export function accountStats(state: BudgetState, account: Account): AccountStats {
  const planned = account.allocation;
  let actual = 0;
  for (const t of state.transactions) {
    if (t.accountId === account.id) actual += t.amount;
  }
  return { planned, actual, remaining: planned - actual };
}

/** Month transactions of one account, newest first. */
export function accountTransactions(state: BudgetState, accountId: string): Transaction[] {
  return state.transactions.filter((t) => t.accountId === accountId);
}

export interface DailyPacing {
  remaining: number;
  daysLeft: number;
  perDay: number;
}

/**
 * Variable-budget pacing for today: what is left after variable spending and
 * the daily allowance across the remaining days (today included).
 * Null when today is outside the loaded period.
 */
export function dailyPacing(state: BudgetState, todayIso: string): DailyPacing | null {
  const cycle = state.household?.cycleStartDay ?? 1;
  const { start, end } = periodBounds(state.month, cycle);
  if (todayIso < start || todayIso >= end) return null;
  const summary = summarizePlan(state);
  const remaining = summary.variablePlanned - summary.variableActual;
  const [ey, em, ed] = end.split('-').map(Number);
  const [ty, tm, td] = todayIso.split('-').map(Number);
  const daysLeft = Math.max(1, (Date.UTC(ey, em - 1, ed) - Date.UTC(ty, tm - 1, td)) / 86_400_000);
  return { remaining, daysLeft, perDay: Math.floor(remaining / daysLeft) };
}
