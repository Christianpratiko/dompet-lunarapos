import type { BudgetState, Category, Kantong } from './types';
import { isSpend } from './types';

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

export type BudgetStatus = 'empty' | 'safe' | 'tight' | 'over';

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

/** Actual spend for one category in the loaded month (transactions are already month-scoped). */
export function categoryActual(state: BudgetState, categoryId: string): number {
  return state.transactions
    .filter((t) => isSpend(t) && t.categoryId === categoryId)
    .reduce((s, t) => s + t.amount, 0);
}

export function summarizePlan(state: BudgetState): PlanSummary {
  const incomes = byGroup(state.categories, 'income');
  const fixed = byGroup(state.categories, 'fixed');
  const variable = byGroup(state.categories, 'variable');

  const income = incomes.reduce((s, c) => s + c.planned, 0);
  const fixedPlanned = fixed.reduce((s, c) => s + c.planned, 0);
  const variablePlanned = variable.reduce((s, c) => s + c.planned, 0);
  const fixedActual = fixed.reduce((s, c) => s + categoryActual(state, c.id), 0);
  const variableActual = variable.reduce((s, c) => s + categoryActual(state, c.id), 0);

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

export interface KantongStats {
  planned: number;
  actual: number;
  remaining: number;
}

export function kantongStats(kantong: Kantong): KantongStats {
  const planned = kantong.budget;
  const actual = kantong.logs.reduce((s, l) => s + l.amount, 0);
  return { planned, actual, remaining: planned - actual };
}
