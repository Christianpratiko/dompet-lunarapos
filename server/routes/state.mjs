import { Router } from 'express';
import { money, normalizeMonth, monthStart, toTx } from '../db.mjs';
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
      const month = normalizeMonth(req.query.month);
      const household = await ensureUserHousehold(pool, req.user);
      if (!household) {
        return res.json({ month, household: null, defaultAccountId: null, accounts: [], categories: [], transactions: [] });
      }
      const start = monthStart(month);
      const householdId = household.id;
      const [
        { rows: accounts },
        { rows: cats },
        { rows: txs },
        { rows: planned },
        { rows: allocations },
        { rows: defaultAccount }
      ] = await Promise.all([
        // Month balance only: each month starts from zero, nothing carries over.
        // One pass over the month's transactions, grouped per account, instead
        // of two correlated subqueries per account.
        pool.query(
          `with applied as (
             select t.account_id as id,
               sum(case t.kind when 'income' then t.amount else -t.amount end) as delta
             from transactions t
             where t.household_id = $1 and t.deleted_at is null
               and t.occurred_on >= $2::date and t.occurred_on < ($2::date + interval '1 month')
             group by t.account_id
           ), received as (
             select t.counter_account_id as id, sum(t.amount) as delta
             from transactions t
             where t.household_id = $1 and t.deleted_at is null
               and t.kind in ('transfer', 'saving')
               and t.occurred_on >= $2::date and t.occurred_on < ($2::date + interval '1 month')
             group by t.counter_account_id
           )
           select a.id, a.name, a.kind, a.opening_balance,
             coalesce(ap.delta, 0) + coalesce(rc.delta, 0) as balance
           from accounts a
           left join applied ap on ap.id = a.id
           left join received rc on rc.id = a.id
           where a.household_id = $1 and a.archived = false
           order by a.name`,
          [householdId, start]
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
                   and t.occurred_on >= $2::date and t.occurred_on < ($2::date + interval '1 month')
               )
             )
           order by c.sort_order, c.name`,
          [householdId, start]
        ),
        pool.query(
          `select * from transactions
           where household_id = $1 and deleted_at is null
             and occurred_on >= $2::date and occurred_on < ($2::date + interval '1 month')
           order by occurred_on desc, updated_at desc`,
          [householdId, start]
        ),
        pool.query(
          `select bl.category_id, bl.planned
           from budget_lines bl
           join budget_months bm on bm.id = bl.budget_month_id
           join categories c on c.id = bl.category_id
           where bm.household_id = $1 and c.household_id = $1 and bm.month = $2::date`,
          [householdId, start]
        ),
        pool.query(
          `select ab.account_id, ab.allocation
           from account_budgets ab
           join budget_months bm on bm.id = ab.budget_month_id
           where ab.household_id = $1 and bm.household_id = $1 and bm.month = $2::date`,
          [householdId, start]
        ),
        // A stale default (archived account, or from a household the user left) reads as none.
        pool.query(
          `select u.default_account_id
           from users u
           join accounts a on a.id = u.default_account_id and a.household_id = $2 and a.archived = false
           where u.id = $1`,
          [req.user.id, householdId]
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
          openingBalance: money(a.opening_balance),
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
        transactions: txs.map(toTx)
      });
    } catch (e) {
      next(e);
    }
  });

  return r;
}
