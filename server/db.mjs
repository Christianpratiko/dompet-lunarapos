import pg from 'pg';

const { Pool } = pg;

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10
});

export async function waitForDb(retries = 30) {
  for (let i = 0; i < retries; i++) {
    try {
      await pool.query('select 1');
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  throw new Error('database not reachable');
}

export const money = (v) => Number(v);

export const isoDate = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v));

export const toTx = (r) => ({
  id: r.id,
  clientId: r.client_id,
  kind: r.kind,
  occurredOn: isoDate(r.occurred_on),
  amount: money(r.amount),
  accountId: r.account_id,
  counterAccountId: r.counter_account_id ?? undefined,
  categoryId: r.category_id ?? undefined,
  itemTemplateId: r.item_template_id ?? undefined,
  qty: r.qty === null ? undefined : money(r.qty),
  unitPrice: r.unit_price === null ? undefined : money(r.unit_price),
  note: r.note ?? undefined,
  createdBy: r.created_by,
  updatedAt: r.updated_at,
  deletedAt: r.deleted_at
});

export const toKantongLog = (r) => ({
  id: r.id,
  clientId: r.client_id,
  kantongId: r.kantong_id,
  occurredOn: isoDate(r.occurred_on),
  amount: money(r.amount),
  description: r.description
});

const MONTH_RE = /^\d{4}-\d{2}$/;

export const normalizeMonth = (v) =>
  MONTH_RE.test(String(v ?? '')) ? String(v) : new Date().toISOString().slice(0, 7);

export const monthStart = (m) => `${normalizeMonth(m)}-01`;
