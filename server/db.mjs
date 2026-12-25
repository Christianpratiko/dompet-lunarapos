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

const isoDateTime = (v) => (v instanceof Date ? v.toISOString() : new Date(v).toISOString());

export const toTx = (r) => ({
  id: r.id,
  occurredOn: isoDate(r.occurred_on),
  amount: money(r.amount),
  accountId: r.account_id,
  categoryId: r.category_id ?? undefined,
  note: r.note ?? undefined,
  createdBy: r.created_by ?? undefined,
  createdAt: isoDateTime(r.created_at),
  editedBy: r.edited_by ?? undefined,
  editedAt: r.edited_at ? isoDateTime(r.edited_at) : undefined,
  deletedBy: r.deleted_by ?? undefined,
  deletedAt: r.deleted_at ? isoDateTime(r.deleted_at) : undefined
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

/** Shifts a YYYY-MM budget period key by whole months. */
export const shiftMonthKey = (month, delta) => {
  const [y, m] = String(month).split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

const clampCycleDay = (day) => {
  const n = Number(day);
  return Number.isInteger(n) ? Math.min(31, Math.max(1, n)) : 1;
};

const clampedDate = (year, month, day) => {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const pad = (n) => String(n).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(Math.min(day, last))}`;
};

/** Inclusive start and exclusive end dates of a budget period keyed by YYYY-MM. */
export const periodRange = (month, cycleStartDay = 1) => {
  const [year, mon] = String(month).split('-').map(Number);
  const day = clampCycleDay(cycleStartDay);
  const nextYear = mon === 12 ? year + 1 : year;
  const nextMon = mon === 12 ? 1 : mon + 1;
  return { start: clampedDate(year, mon, day), end: clampedDate(nextYear, nextMon, day) };
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Guards route params before they reach Postgres (an invalid uuid is a 22P02 error, not a 404). */
export const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);
