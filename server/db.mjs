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

/**
 * Insert-on-conflict helpers shared by the plan, kantong and copy-month routes.
 * They accept a pool or a checked-out client so callers can group them in one transaction.
 */
export async function ensureBudgetMonth(db, householdId, month) {
  const { rows } = await db.query(
    `insert into budget_months (household_id, month) values ($1, $2::date)
     on conflict (household_id, month) do update set month = excluded.month returning id`,
    [householdId, month]
  );
  return rows[0].id;
}

export async function upsertBudgetLine(db, budgetMonthId, categoryId, planned) {
  await db.query(
    `insert into budget_lines (budget_month_id, category_id, planned) values ($1,$2,$3)
     on conflict (budget_month_id, category_id) do update set planned = excluded.planned`,
    [budgetMonthId, categoryId, planned]
  );
}

export async function upsertKantongBudget(db, householdId, kantongId, budgetMonthId, allocation) {
  await db.query(
    `insert into kantong_budgets (household_id, kantong_id, budget_month_id, allocation)
     values ($1, $2, $3, $4)
     on conflict (kantong_id, budget_month_id) do update set allocation = excluded.allocation`,
    [householdId, kantongId, budgetMonthId, allocation]
  );
}

const MONTH_RE = /^\d{4}-\d{2}$/;

export const normalizeMonth = (v) =>
  MONTH_RE.test(String(v ?? '')) ? String(v) : new Date().toISOString().slice(0, 7);

export const monthStart = (m) => `${normalizeMonth(m)}-01`;
