import { Router } from 'express';
import { money, normalizeMonth, monthStart, periodRange, validMonth, toTx } from '../db.mjs';
import { requireUser } from '../auth.mjs';
import { ensureUserHousehold } from '../households.mjs';

export function stateRouter(pool) {
  const r = Router();
  const requireUserCtx = requireUser(pool);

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
          recent: []
        });
      }
      const { start, end } = periodRange(month, household.cycleStartDay);
      const budgetMonthKey = monthStart(month);
      const householdId = household.id;
      const [
        { rows: accounts },
        { rows: cats },
        { rows: txs },
        { rows: planned },
        { rows: allocations },
        { rows: defaultAccount },
        { rows: recentRows }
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
          `select bl.category_id, bl.planned
           from budget_lines bl
           join budget_months bm on bm.id = bl.budget_month_id
           join categories c on c.id = bl.category_id
           where bm.household_id = $1 and c.household_id = $1 and bm.month = $2::date`,
          [householdId, budgetMonthKey]
        ),
        pool.query(
          `select ab.account_id, ab.allocation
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
        )
      ]);

      const plannedByCat = new Map(planned.map((p) => [p.category_id, money(p.planned)]));
      const allocationByAccount = new Map(allocations.map((a) => [a.account_id, money(a.allocation)]));

      res.json({
        month,
        household,
        defaultAccountId: defaultAccount[0]?.default_account_id ?? null,
        accounts: accounts.map((a) => ({
          id: a.id,
          name: a.name,
          kind: a.kind,
          color: a.color ?? null,
          balance: money(a.balance),
          allocation: allocationByAccount.get(a.id) ?? 0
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
        }))
      });
    } catch (e) {
      next(e);
    }
  });

  return r;
}
