import type { BudgetState, Transaction } from '../types';
import { api, NetworkError } from '../api';
import { periodOf } from '../money';

type OutboxOp =
  | { id: string; type: 'create'; tx: Transaction }
  | { id: string; type: 'update'; txId: string; next: Transaction; prev: Transaction }
  | { id: string; type: 'delete'; txId: string; prev: Transaction };

const STORAGE_KEY = 'dompet_outbox_v1';

function loadPersisted(): OutboxOp[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((op): op is OutboxOp => {
      if (!op || typeof op !== 'object') return false;
      if (!('id' in op) || typeof op.id !== 'string') return false;
      return 'type' in op && (op.type === 'create' || op.type === 'update' || op.type === 'delete');
    });
  } catch {
    return [];
  }
}

function persist(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(outbox.ops));
  } catch {
    // Storage may be unavailable or full; keep the in-memory queue working.
  }
}

export const outbox = $state<{ ops: OutboxOp[]; flushing: boolean; createdIds: string[] }>({
  ops: loadPersisted(),
  flushing: false,
  createdIds: []
});

export function enqueueOp(op: OutboxOp): void {
  outbox.ops = [...outbox.ops, op];
  persist();
}

export function removeOps(predicate: (op: OutboxOp) => boolean): void {
  const next = outbox.ops.filter((op) => !predicate(op));
  if (next.length === outbox.ops.length) return;
  outbox.ops = next;
  persist();
}

/** Pushes queued ops to the server in order. Stops on the first network failure, dropping ops the server rejects. */
export async function flushOutbox(): Promise<boolean> {
  if (outbox.flushing || outbox.ops.length === 0) return false;
  outbox.flushing = true;
  outbox.createdIds = [];
  let succeeded = false;
  try {
    while (outbox.ops.length > 0) {
      const op = outbox.ops[0];
      let rejected = false;
      try {
        if (op.type === 'create') {
          const saved = await api.createTx({
            clientId: op.tx.id,
            occurredOn: op.tx.occurredOn,
            amount: op.tx.amount,
            accountId: op.tx.accountId,
            categoryId: op.tx.categoryId,
            note: op.tx.note
          });
          outbox.createdIds.push(saved.id);
        } else if (op.type === 'update') {
          await api.updateTx(op.txId, {
            amount: op.next.amount,
            accountId: op.next.accountId,
            categoryId: op.next.categoryId ?? null,
            note: op.next.note ?? null,
            occurredOn: op.next.occurredOn
          });
        } else {
          await api.deleteTx(op.txId);
        }
      } catch (e) {
        if (e instanceof NetworkError) break;
        // Server rejected this op (e.g. already deleted); drop it and keep going.
        rejected = true;
      }
      outbox.ops = outbox.ops.slice(1);
      persist();
      if (!rejected) succeeded = true;
    }
  } finally {
    outbox.flushing = false;
  }
  return succeeded;
}

export function initOutbox(onFlushed: () => void | Promise<void>): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => {
    if (outbox.ops.length === 0 || outbox.flushing) return;
    void Promise.resolve(onFlushed()).catch(() => {});
  };
  window.addEventListener('online', handler);
  return () => window.removeEventListener('online', handler);
}

function addBalance(accounts: BudgetState['accounts'], accountId: string | undefined, delta: number) {
  if (!accountId || delta === 0) return accounts;
  return accounts.map((a) => (a.id === accountId ? { ...a, balance: a.balance + delta } : a));
}

/** Applies still-queued offline ops on top of a freshly loaded server state for the same month. */
export function applyPendingToState(state: BudgetState): BudgetState {
  if (outbox.ops.length === 0) return state;
  const month = state.month;
  const cycle = state.household?.cycleStartDay ?? 1;
  const inPeriod = (iso: string) => periodOf(iso, cycle) === month;
  let transactions = [...state.transactions];
  let accounts = [...state.accounts];

  for (const op of outbox.ops) {
    if (op.type === 'delete') {
      if (!inPeriod(op.prev.occurredOn)) continue;
      transactions = transactions.filter((t) => t.id !== op.txId);
      accounts = addBalance(accounts, op.prev.accountId, op.prev.amount);
    } else if (op.type === 'update') {
      const prevIn = inPeriod(op.prev.occurredOn);
      const nextIn = inPeriod(op.next.occurredOn);
      if (prevIn) accounts = addBalance(accounts, op.prev.accountId, op.prev.amount);
      if (nextIn) accounts = addBalance(accounts, op.next.accountId, -op.next.amount);
      if (!prevIn && !nextIn) continue;
      const exists = transactions.some((t) => t.id === op.txId);
      if (nextIn) {
        transactions = exists
          ? transactions.map((t) => (t.id === op.txId ? { ...op.next, pending: t.pending } : t))
          : [{ ...op.next, pending: true }, ...transactions];
      } else {
        transactions = transactions.filter((t) => t.id !== op.txId);
      }
    } else {
      if (!inPeriod(op.tx.occurredOn)) continue;
      if (transactions.some((t) => t.id === op.tx.id)) continue;
      transactions = [{ ...op.tx, pending: true }, ...transactions];
      accounts = addBalance(accounts, op.tx.accountId, -op.tx.amount);
    }
  }

  return { ...state, accounts, transactions };
}
