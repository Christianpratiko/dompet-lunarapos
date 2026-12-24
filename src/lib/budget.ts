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

export interface BudgetStatusInfo {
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
  daysElapsed: number;
  spentPerDay: number;
  projected: number;
  projectedStatus: BudgetStatusInfo;
}

/** Whole-day distance between two YYYY-MM-DD dates. */
function daysBetween(fromIso: string, toIso: string): number {
  const [ay, am, ad] = fromIso.split('-').map(Number);
  const [by, bm, bd] = toIso.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

/**
 * Variable-budget pacing for today: what is left after variable spending and
 * the daily allowance across the remaining days (today included), plus how
 * fast we are spending and where that pace lands by period end.
 * Null when today is outside the loaded period.
 */
export function dailyPacing(state: BudgetState, todayIso: string): DailyPacing | null {
  const cycle = state.household?.cycleStartDay ?? 1;
  const { start, end } = periodBounds(state.month, cycle);
  if (todayIso < start || todayIso >= end) return null;
  const summary = summarizePlan(state);
  const remaining = summary.variablePlanned - summary.variableActual;
  const daysLeft = Math.max(1, daysBetween(todayIso, end));
  const daysElapsed = Math.max(1, daysBetween(start, todayIso) + 1);
  const totalDays = daysBetween(start, end);
  const spentPerDay = summary.variableActual / daysElapsed;
  const projected = Math.round(spentPerDay * totalDays);
  const projectedStatus = budgetStatus(summary.variablePlanned, projected);
  return {
    remaining,
    daysLeft,
    perDay: Math.floor(remaining / daysLeft),
    daysElapsed,
    spentPerDay,
    projected,
    projectedStatus
  };
}

export interface TrendInsight {
  periods: Array<{ month: string; total: number; current: boolean }>;
  average: number | null;
  deltaPct: number | null;
  mover: { name: string; current: number; priorAvg: number; delta: number } | null;
}

/** Prior-3-months comparison for the loaded month: bars, average, delta and the biggest riser. */
export function trendInsight(state: BudgetState): TrendInsight {
  const currentTotal = summarizePlan(state).totalActual;
  const prior = state.trend ?? [];
  const periods = [
    ...prior.map((m) => ({ month: m.month, total: m.total, current: false })),
    { month: state.month, total: currentTotal, current: true }
  ];
  const withSpend = prior.filter((m) => m.total > 0);
  const average = withSpend.length
    ? withSpend.reduce((s, m) => s + m.total, 0) / withSpend.length
    : null;
  const deltaPct = average ? Math.round(((currentTotal - average) / average) * 100) : null;

  const spend = spendByCategory(state.transactions);
  const currentByName = new Map<string, number>();
  for (const c of state.categories) {
    const amount = c.group === 'income' ? 0 : (spend.get(c.id) ?? 0);
    if (c.group !== 'income') currentByName.set(c.name, (currentByName.get(c.name) ?? 0) + amount);
  }

  let mover: TrendInsight['mover'] = null;
  for (const [name, current] of currentByName) {
    const priorAmounts = prior
      .filter((m) => m.total > 0)
      .map((m) => m.byCategory.find((c) => c.name === name)?.amount)
      .filter((a): a is number => a !== undefined);
    if (priorAmounts.length === 0) continue;
    const priorAvg = priorAmounts.reduce((s, a) => s + a, 0) / priorAmounts.length;
    if (priorAvg <= 0) continue;
    const delta = current - priorAvg;
    if (delta < 50_000 || current <= priorAvg * 1.2) continue;
    if (!mover || delta > mover.delta) mover = { name, current, priorAvg, delta };
  }

  return { periods, average, deltaPct, mover };
}
