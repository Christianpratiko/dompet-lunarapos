import { Router } from 'express';
import { money, normalizeMonth, monthStart, toTx, toKantongLog } from '../db.mjs';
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
        return res.json({ month, household: null, accounts: [], categories: [], transactions: [], kantongs: [] });
      }
      const start = monthStart(month);
      const householdId = household.id;
      const [
        { rows: accounts },
        { rows: cats },
        { rows: txs },
        { rows: planned },
        { rows: kantongs },
        { rows: kLogs },
        { rows: kBudgets }
      ] = await Promise.all([
        pool.query('select * from accounts where household_id = $1 and archived = false order by name', [householdId]),
        pool.query(
          'select * from categories where household_id = $1 and archived = false order by sort_order, name',
          [householdId]
        ),
        pool.query(
          `select * from transactions
           where household_id = $1 and deleted_at is null
             and occurred_on >= $2::date and occurred_on < ($2::date + interval '1 month')
           order by occurred_on desc, updated_at desc`,
          [householdId, start]
        ),
        pool.query(
          `select bl.category_id, bl.planned, bl.rollover
           from budget_lines bl
           join budget_months bm on bm.id = bl.budget_month_id
           join categories c on c.id = bl.category_id
           where bm.household_id = $1 and c.household_id = $1 and bm.month = $2::date`,
          [householdId, start]
        ),
        pool.query('select * from kantongs where household_id = $1 and archived = false order by sort_order, created_at', [
          householdId
        ]),
        pool.query(
          `select kl.* from kantong_logs kl join kantongs k on k.id = kl.kantong_id
           where k.household_id = $1 and kl.household_id = $1
             and kl.deleted_at is null and k.archived = false
             and kl.occurred_on >= $2::date and kl.occurred_on < ($2::date + interval '1 month')
           order by kl.occurred_on desc, kl.updated_at desc`,
          [householdId, start]
        ),
        pool.query(
          `select kb.kantong_id, kb.allocation
           from kantong_budgets kb
           join budget_months bm on bm.id = kb.budget_month_id
           where kb.household_id = $1 and bm.household_id = $1 and bm.month = $2::date`,
          [householdId, start]
        )
      ]);

      const plannedByCat = new Map(planned.map((p) => [p.category_id, money(p.planned) + money(p.rollover)]));
      const allocationByKantong = new Map(kBudgets.map((b) => [b.kantong_id, money(b.allocation)]));
      const logsByKantong = new Map();
      for (const log of kLogs) {
        if (!logsByKantong.has(log.kantong_id)) logsByKantong.set(log.kantong_id, []);
        logsByKantong.get(log.kantong_id).push(toKantongLog(log));
      }

      res.json({
        month,
        household,
        accounts: accounts.map((a) => ({ id: a.id, name: a.name, kind: a.kind, openingBalance: money(a.opening_balance) })),
        categories: cats.map((c) => ({
          id: c.id,
          name: c.name,
          group: c.group_kind,
          planned: plannedByCat.get(c.id) ?? 0,
          sortOrder: c.sort_order
        })),
        transactions: txs.map(toTx),
        kantongs: kantongs.map((k) => ({
          id: k.id,
          name: k.name,
          color: k.color,
          budget: allocationByKantong.get(k.id) ?? 0,
          logs: logsByKantong.get(k.id) ?? []
        }))
      });
    } catch (e) {
      next(e);
    }
  });

  return r;
}
