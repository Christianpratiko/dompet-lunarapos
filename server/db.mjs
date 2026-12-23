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

const isoDate = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v));

export const toTx = (r) => ({
  id: r.id,
  occurredOn: isoDate(r.occurred_on),
  amount: money(r.amount),
  accountId: r.account_id,
  categoryId: r.category_id ?? undefined,
  note: r.note ?? undefined
});

/**
 * Insert-on-conflict helpers shared by the plan, account and copy-month routes.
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

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Calendar date in the household's timezone (WIB), never the server's UTC date. */
const jakartaDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

export const todayJakarta = () => jakartaDate.format(new Date());

/** True only for a real YYYY-MM-DD calendar date. */
export const validDate = (value) => {
  if (!DATE_RE.test(String(value ?? ''))) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
};

export const validMonth = (v) => MONTH_RE.test(String(v ?? ''));

export const normalizeMonth = (v) => (validMonth(v) ? String(v) : todayJakarta().slice(0, 7));

export const monthStart = (m) => `${m}-01`;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Guards route params before they reach Postgres (an invalid uuid is a 22P02 error, not a 404). */
export const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);
