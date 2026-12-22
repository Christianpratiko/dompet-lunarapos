import { Router } from 'express';
import { monthStart, normalizeMonth, ensureBudgetMonth } from '../db.mjs';
import { requireHousehold } from '../households.mjs';

/** Accounts are the monthly envelopes: manage them and their allocation per month. */
export function accountsRouter(pool) {
  const r = Router();
  const requireHouseholdCtx = requireHousehold(pool);

  r.post('/accounts', requireHouseholdCtx, async (req, res, next) => {
    try {
      const householdId = req.household.id;
      const name = String(req.body?.name ?? '').trim().slice(0, 120);
      const kind = ['cash', 'bank', 'ewallet', 'savings'].includes(req.body?.kind) ? req.body.kind : 'cash';
      const openingBalance = Number(req.body?.openingBalance ?? 0) || 0;
      const allocation = Math.max(0, Number(req.body?.allocation ?? 0) || 0);
      const month = monthStart(req.body?.month ?? normalizeMonth());
      if (!name) return res.status(400).json({ error: 'name required' });
      const { rows } = await pool.query(
        `insert into accounts (household_id, name, kind, opening_balance)
         values ($1, $2, $3, $4) returning *`,
        [householdId, name, kind, openingBalance]
      );
      const a = rows[0];
      // Always register it for the month, even with a 0 allocation, so it is
      // listed here and other months stay clean.
      const budgetMonthId = await ensureBudgetMonth(pool, householdId, month);
      await pool.query(
        `insert into account_budgets (household_id, account_id, budget_month_id, allocation)
         values ($1, $2, $3, $4)
         on conflict (account_id, budget_month_id) do update set allocation = excluded.allocation`,
        [householdId, a.id, budgetMonthId, allocation]
      );
      res.status(201).json({
        id: a.id,
        name: a.name,
        kind: a.kind,
        openingBalance: Number(a.opening_balance),
        balance: Number(a.opening_balance),
        allocation
      });
    } catch (e) {
      next(e);
    }
  });

  /** Mark an account as this user's default for new transactions (null clears it).
   *  Registered before `PATCH /accounts/:id` so "default" is not read as an id. */
  r.patch('/accounts/default', requireHouseholdCtx, async (req, res, next) => {
    try {
      const accountId = req.body?.accountId ?? null;
      if (accountId !== null) {
        const { rows } = await pool.query(
          'select id from accounts where id = $1 and household_id = $2 and archived = false',
          [accountId, req.household.id]
        );
        if (!rows[0]) return res.status(404).json({ error: 'not found' });
      }
      await pool.query('update users set default_account_id = $1 where id = $2', [accountId, req.user.id]);
      res.json({ ok: true, accountId });
    } catch (e) {
      next(e);
    }
  });


  r.patch('/accounts/:id', requireHouseholdCtx, async (req, res, next) => {
    try {
      const body = req.body ?? {};
      const fields = [];
      const values = [];
      if (typeof body.name === 'string' && body.name.trim()) {
        values.push(body.name.trim().slice(0, 120));
        fields.push(`name = $${values.length}`);
      }
      if (['cash', 'bank', 'ewallet', 'savings'].includes(body.kind)) {
        values.push(body.kind);
        fields.push(`kind = $${values.length}`);
      }
      const hasAllocation = Number.isFinite(Number(body.allocation)) && body.allocation !== null;
      if (!fields.length && !hasAllocation) return res.status(400).json({ error: 'nothing to update' });
      if (fields.length) {
        values.push(req.params.id, req.household.id);
        const { rowCount } = await pool.query(
          `update accounts set ${fields.join(', ')}
           where id = $${values.length - 1} and household_id = $${values.length} and archived = false`,
          values
        );
        if (!rowCount) return res.status(404).json({ error: 'not found' });
      }
      if (hasAllocation) {
        const allocation = Math.max(0, Number(body.allocation));
        const month = monthStart(body.month ?? normalizeMonth());
        const { rows: aRows } = await pool.query(
          'select id from accounts where id = $1 and household_id = $2 and archived = false',
          [req.params.id, req.household.id]
        );
        if (!aRows[0]) return res.status(404).json({ error: 'not found' });
        const budgetMonthId = await ensureBudgetMonth(pool, req.household.id, month);
        await pool.query(
          `insert into account_budgets (household_id, account_id, budget_month_id, allocation)
           values ($1, $2, $3, $4)
           on conflict (account_id, budget_month_id) do update set allocation = excluded.allocation`,
          [req.household.id, req.params.id, budgetMonthId, allocation]
        );
      }
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });

  /** Archive an account, but never the last active one: every entry needs a source. */
  r.delete('/accounts/:id', requireHouseholdCtx, async (req, res, next) => {
    try {
      const householdId = req.household.id;
      const { rows: active } = await pool.query(
        'select count(*)::int n from accounts where household_id = $1 and archived = false',
        [householdId]
      );
      const { rows: target } = await pool.query(
        'select id from accounts where id = $1 and household_id = $2 and archived = false',
        [req.params.id, householdId]
      );
      if (!target[0]) return res.status(404).json({ error: 'not found' });
      if (active[0].n <= 1) return res.status(409).json({ error: 'last_account' });
      await pool.query('update accounts set archived = true where id = $1 and household_id = $2', [
        req.params.id,
        householdId
      ]);
      // An archived account cannot stay a default; every user pointing at it falls back.
      await pool.query('update users set default_account_id = null where default_account_id = $1', [req.params.id]);
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  return r;
}
