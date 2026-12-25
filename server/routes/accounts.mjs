import { Router } from 'express';
import { monthStart, normalizeMonth, validMonth, ensureBudgetMonth, isUuid } from '../db.mjs';
import { requireHousehold, requireEditor } from '../households.mjs';
import { publish } from '../events.mjs';

const ACCOUNT_COLORS = ['blue', 'green', 'amber', 'rose', 'violet', 'teal'];

/** Validate an account color; null/'' clears it, any other value must be an allowed key. */
function parseColor(value) {
  if (value === null || value === undefined || value === '') return { ok: true, value: null };
  if (ACCOUNT_COLORS.includes(value)) return { ok: true, value };
  return { ok: false };
}

/** Accounts are the monthly envelopes: manage them and their allocation per month. */
export function accountsRouter(pool) {
  const r = Router();
  const requireHouseholdCtx = requireHousehold(pool);

  r.post('/accounts', requireHouseholdCtx, requireEditor, async (req, res, next) => {
    try {
      const householdId = req.household.id;
      const name = String(req.body?.name ?? '').trim().slice(0, 120);
      const kind = ['cash', 'bank', 'ewallet', 'savings'].includes(req.body?.kind) ? req.body.kind : 'cash';
      const colorResult = parseColor(req.body?.color);
      if (!colorResult.ok) return res.status(400).json({ error: 'invalid_color' });
      const allocation = Math.max(0, Number(req.body?.allocation ?? 0) || 0);
      if (req.body?.month !== undefined && req.body?.month !== '' && !validMonth(req.body.month)) {
        return res.status(400).json({ error: 'invalid_month' });
      }
      const month = monthStart(normalizeMonth(req.body?.month));
      if (!name) return res.status(400).json({ error: 'name required' });
      const { rows } = await pool.query(
        `insert into accounts (household_id, name, kind, color)
         values ($1, $2, $3, $4) returning *`,
        [householdId, name, kind, colorResult.value]
      );
      const a = rows[0];
      // Always register it for the month, even with a 0 allocation, so it is
      // listed here and other months stay clean.
      const budgetMonthId = await ensureBudgetMonth(pool, householdId, month);
      await pool.query(
        `insert into account_budgets (household_id, account_id, budget_month_id, allocation, manual)
         values ($1, $2, $3, $4, $5)
         on conflict (account_id, budget_month_id) do update set allocation = excluded.allocation, manual = excluded.manual`,
        [householdId, a.id, budgetMonthId, allocation, allocation > 0]
      );
      publish(householdId, 'account');
      res.status(201).json({
        id: a.id,
        name: a.name,
        kind: a.kind,
        color: a.color ?? null,
        balance: 0,
        allocation
      });
    } catch (e) {
      next(e);
    }
  });

  /** Mark an account as this user's default for new transactions (null clears it).
   *  Registered before `PATCH /accounts/:id` so "default" is not read as an id. */
  r.patch('/accounts/default', requireHouseholdCtx, requireEditor, async (req, res, next) => {
    try {
      const accountId = req.body?.accountId ?? null;
      if (accountId !== null) {
        if (!isUuid(accountId)) return res.status(404).json({ error: 'not found' });
        const { rows } = await pool.query(
          'select id from accounts where id = $1 and household_id = $2 and archived = false',
          [accountId, req.household.id]
        );
        if (!rows[0]) return res.status(404).json({ error: 'not found' });
      }
      await pool.query('update users set default_account_id = $1 where id = $2', [accountId, req.user.id]);
      publish(req.household.id, 'account');
      res.json({ ok: true, accountId });
    } catch (e) {
      next(e);
    }
  });


  r.patch('/accounts/:id', requireHouseholdCtx, requireEditor, async (req, res, next) => {
    try {
      if (!isUuid(req.params.id)) return res.status(404).json({ error: 'not found' });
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
      if (body.color !== undefined) {
        const colorResult = parseColor(body.color);
        if (!colorResult.ok) return res.status(400).json({ error: 'invalid_color' });
        values.push(colorResult.value);
        fields.push(`color = $${values.length}`);
      }
      const hasAllocation =
        body.allocation !== null &&
        body.allocation !== undefined &&
        body.allocation !== '' &&
        Number.isFinite(Number(body.allocation));
      if (!fields.length && !hasAllocation) return res.status(400).json({ error: 'nothing to update' });
      if (hasAllocation && body.month !== undefined && body.month !== '' && !validMonth(body.month)) {
        return res.status(400).json({ error: 'invalid_month' });
      }

      const client = await pool.connect();
      try {
        await client.query('begin');
        if (fields.length) {
          values.push(req.params.id, req.household.id);
          const { rowCount } = await client.query(
            `update accounts set ${fields.join(', ')}
             where id = $${values.length - 1} and household_id = $${values.length} and archived = false`,
            values
          );
          if (!rowCount) {
            await client.query('rollback');
            return res.status(404).json({ error: 'not found' });
          }
        } else {
          const { rows: aRows } = await client.query(
            'select id from accounts where id = $1 and household_id = $2 and archived = false',
            [req.params.id, req.household.id]
          );
          if (!aRows[0]) {
            await client.query('rollback');
            return res.status(404).json({ error: 'not found' });
          }
        }
        if (hasAllocation) {
          const allocation = Math.max(0, Number(body.allocation));
          const month = monthStart(normalizeMonth(body.month));
          const budgetMonthId = await ensureBudgetMonth(client, req.household.id, month);
          await client.query(
            `insert into account_budgets (household_id, account_id, budget_month_id, allocation, manual)
             values ($1, $2, $3, $4, true)
             on conflict (account_id, budget_month_id) do update set allocation = excluded.allocation, manual = true`,
            [req.household.id, req.params.id, budgetMonthId, allocation]
          );
        }
        await client.query('commit');
        publish(req.household.id, 'account');
        res.json({ ok: true });
      } catch (e) {
        await client.query('rollback').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    } catch (e) {
      next(e);
    }
  });

  /** Archive an account, but never the last active one: every entry needs a source. */
  r.delete('/accounts/:id', requireHouseholdCtx, requireEditor, async (req, res, next) => {
    try {
      if (!isUuid(req.params.id)) return res.status(404).json({ error: 'not found' });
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
      publish(householdId, 'account');
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  return r;
}
