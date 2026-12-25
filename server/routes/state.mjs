import { Router } from 'express';
import { money, normalizeMonth, monthStart, periodRange, validMonth, toTx, shiftMonthKey } from '../db.mjs';
import { requireUser } from '../auth.mjs';
import { ensureUserHousehold, requireHousehold } from '../households.mjs';
import { subscribe } from '../events.mjs';

export function stateRouter(pool) {
  const r = Router();
  const requireUserCtx = requireUser(pool);
  const requireHouseholdCtx = requireHousehold(pool);

  /** Server-sent change notifications for the user's household. */
  r.get('/events', requireHouseholdCtx, (req, res) => {
    subscribe(req.household.id, req, res);
  });

  r.get('/health', async (_req, res) => {
    try {
      await pool.query('select 1');
      res.json({ ok: true });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  /** Everything the client needs for one month, in one round trip. */
  r.get('/state', requireUserCtx, async (req, res, next) => {
    try {
      if (req.query.month !== undefined && req.query.month !== '' && !validMonth(req.query.month)) {
        return res.status(400).json({ error: 'invalid_month' });
      }
      const month = normalizeMonth(req.query.month);
      const household = await ensureUserHousehold(pool, req.user);
      if (!household) {
        return res.json({
          month,
          household: null,
          defaultAccountId: null,
          accounts: [],
          categories: [],
          transactions: [],
          recent: [],
          trend: []
        });
      }
      const { start, end } = periodRange(month, household.cycleStartDay);
      const budgetMonthKey = monthStart(month);
      const householdId = household.id;
      const priorPeriods = [-3, -2, -1].map((delta) => {
        const period = shiftMonthKey(month, delta);
        return { period, ...periodRange(period, household.cycleStartDay) };
      });
      const [
        { rows: accounts },
        { rows: cats },
        { rows: txs },
        { rows: planned },
        { rows: allocations },
        { rows: defaultAccount },
        { rows: recentRows },
        { rows: members },
        { rows: trendRows }
      ] = await Promise.all([
        // Month balance only: each month starts from zero, nothing carries over.
        // One pass over the period's transactions, grouped per account, instead
        // of two correlated subqueries per account.
        pool.query(
          `with spent as (
             select t.account_id as id, sum(t.amount) as total
             from transactions t
             where t.household_id = $1 and t.deleted_at is null
               and t.occurred_on >= $2::date and t.occurred_on < $3::date
             group by t.account_id
           )
           select a.id, a.name, a.kind, a.color, -coalesce(sp.total, 0) as balance
           from accounts a
           left join spent sp on sp.id = a.id
           where a.household_id = $1 and a.archived = false
           order by a.name`,
          [householdId, start, end]
        ),
        // Only plan lines that exist for this month (or categories that really
        // have transactions in it): each month starts clean, a category appears
        // once it is created or copied into it.
        pool.query(
          `select c.* from categories c
           where c.household_id = $1 and c.archived = false
             and (
               exists (
                 select 1 from budget_lines bl
                 join budget_months bm on bm.id = bl.budget_month_id
                 where bl.category_id = c.id and bm.household_id = $1 and bm.month = $2::date
               )
               or exists (
                 select 1 from transactions t
                 where t.category_id = c.id and t.household_id = $1 and t.deleted_at is null
                   and t.occurred_on >= $3::date and t.occurred_on < $4::date
               )
             )
           order by c.sort_order, c.name`,
          [householdId, budgetMonthKey, start, end]
        ),
        pool.query(
          `select * from transactions
           where household_id = $1 and deleted_at is null
             and occurred_on >= $2::date and occurred_on < $3::date
           order by occurred_on desc, updated_at desc`,
          [householdId, start, end]
        ),
        pool.query(
          `select bl.category_id, bl.planned, c.group_kind
           from budget_lines bl
           join budget_months bm on bm.id = bl.budget_month_id
           join categories c on c.id = bl.category_id
           where bm.household_id = $1 and c.household_id = $1 and bm.month = $2::date`,
          [householdId, budgetMonthKey]
        ),
        pool.query(
          `select ab.account_id, ab.allocation, ab.manual
           from account_budgets ab
           join budget_months bm on bm.id = ab.budget_month_id
           where ab.household_id = $1 and bm.household_id = $1 and bm.month = $2::date`,
          [householdId, budgetMonthKey]
        ),
        // A stale default (archived account, or from a household the user left) reads as none.
        pool.query(
          `select u.default_account_id
           from users u
           join accounts a on a.id = u.default_account_id and a.household_id = $2 and a.archived = false
           where u.id = $1`,
          [req.user.id, householdId]
        ),
        // Latest distinct active category/account pairs across all months, newest first.
        pool.query(
          `select category_id, account_id, amount, note
           from (
             select distinct on (t.category_id, t.account_id)
               t.category_id, t.account_id, t.amount, t.note, t.occurred_on, t.updated_at
             from transactions t
             where t.household_id = $1 and t.deleted_at is null and t.category_id is not null
             order by t.category_id, t.account_id, t.occurred_on desc, t.updated_at desc
           ) s
           order by occurred_on desc, updated_at desc
           limit 5`,
          [householdId]
        ),
        pool.query(
          `select u.id, u.name, u.email, u.picture, hm.role
           from household_members hm join users u on u.id = hm.user_id
           where hm.household_id = $1
           order by hm.joined_at`,
          [householdId]
        ),
        // Spending per prior budget period, grouped by category (uncategorized rows kept).
        pool.query(
          `with periods as (
             select * from unnest($2::text[], $3::date[], $4::date[]) as p(period, start_on, end_on)
           )
           select p.period, c.group_kind, c.id as category_id, c.name as category_name, sum(t.amount) as total
           from periods p
           join transactions t on t.household_id = $1 and t.deleted_at is null
             and t.occurred_on >= p.start_on and t.occurred_on < p.end_on
           left join categories c on c.id = t.category_id and c.household_id = $1
           group by p.period, c.group_kind, c.id, c.name`,
          [
            householdId,
            priorPeriods.map((p) => p.period),
            priorPeriods.map((p) => p.start),
            priorPeriods.map((p) => p.end)
          ]
        )
      ]);

      const trendByPeriod = new Map(priorPeriods.map((p) => [p.period, []]));
      for (const row of trendRows) {
        const list = trendByPeriod.get(row.period);
        if (list) list.push(row);
      }
      const trend = priorPeriods.map(({ period }) => {
        const rows = trendByPeriod.get(period) ?? [];
        let total = 0;
        let fixed = 0;
        const byName = new Map();
        for (const row of rows) {
          const amount = money(row.total);
          total += amount;
          if (row.group_kind === 'fixed') fixed += amount;
          if (row.category_name) byName.set(row.category_name, (byName.get(row.category_name) ?? 0) + amount);
        }
        const byCategory = [...byName.entries()]
          .map(([name, amount]) => ({ name, amount }))
          .sort((a, b) => b.amount - a.amount);
        return { month: period, total, fixed, variable: total - fixed, byCategory };
      });

      const plannedByCat = new Map(planned.map((p) => [p.category_id, money(p.planned)]));
      const allocationByAccount = new Map(allocations.map((a) => [a.account_id, money(a.allocation)]));
      const defaultAccountId = defaultAccount[0]?.default_account_id ?? accounts[0]?.id ?? null;
      // Until the user manually sets any account allocation this month, the
      // default account carries the whole planned income and others stay 0.
      const hasManualAllocation = allocations.some((a) => a.manual);
      const plannedIncome = planned
        .filter((p) => p.group_kind === 'income')
        .reduce((sum, p) => sum + money(p.planned), 0);

      res.json({
        month,
        household: { ...household, members },
        // Fall back to the first active account (same rule as the client's
        // defaultAccountOf) so a new household's Tunai starts out selected.
        defaultAccountId,
        // False while account allocations are still derived from planned income,
        // so the client can recompute the default account without a reload.
        allocationManual: hasManualAllocation,
        accounts: accounts.map((a) => ({
          id: a.id,
          name: a.name,
          kind: a.kind,
          color: a.color ?? null,
          balance: money(a.balance),
          allocation: hasManualAllocation
            ? (allocationByAccount.get(a.id) ?? 0)
            : a.id === defaultAccountId
              ? plannedIncome
              : 0
        })),
        categories: cats.map((c) => ({
          id: c.id,
          name: c.name,
          group: c.group_kind,
          planned: plannedByCat.get(c.id) ?? 0,
          sortOrder: c.sort_order
        })),
        transactions: txs.map(toTx),
        recent: recentRows.map((r) => ({
          categoryId: r.category_id,
          accountId: r.account_id,
          amount: money(r.amount),
          note: r.note ?? ''
        })),
        trend
      });
    } catch (e) {
      next(e);
    }
  });

  return r;
}
