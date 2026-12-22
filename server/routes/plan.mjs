import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { toTx, monthStart } from '../db.mjs';
import { requireHousehold } from '../households.mjs';

export function planRouter(pool) {
  const r = Router();
  const requireHouseholdCtx = requireHousehold(pool);

  /** Idempotent by (household, client_id): an offline retry never double-counts. */
  r.post('/transactions', requireHouseholdCtx, async (req, res, next) => {
    try {
      const b = req.body ?? {};
      const householdId = req.household.id;
      const kinds = ['expense', 'income', 'transfer', 'saving'];
      if (!kinds.includes(b.kind)) return res.status(400).json({ error: 'invalid kind' });
      if (!(b.amount > 0)) return res.status(400).json({ error: 'amount must be positive' });
      if (!b.clientId || !b.occurredOn || !b.accountId) return res.status(400).json({ error: 'clientId, occurredOn, accountId required' });

      const { rows: accRows } = await pool.query(
        'select id from accounts where id = $1 and household_id = $2 and archived = false',
        [b.accountId, householdId]
      );
      if (!accRows[0]) return res.status(400).json({ error: 'invalid account' });
      if (b.counterAccountId) {
        const { rows } = await pool.query(
          'select id from accounts where id = $1 and household_id = $2 and archived = false',
          [b.counterAccountId, householdId]
        );
        if (!rows[0]) return res.status(400).json({ error: 'invalid counter account' });
      }
      if (b.categoryId) {
        const { rows } = await pool.query('select id from categories where id = $1 and household_id = $2', [
          b.categoryId,
          householdId
        ]);
        if (!rows[0]) return res.status(400).json({ error: 'invalid category' });
      }
      if (b.itemTemplateId) {
        const { rows } = await pool.query('select id from item_templates where id = $1 and household_id = $2', [
          b.itemTemplateId,
          householdId
        ]);
        if (!rows[0]) return res.status(400).json({ error: 'invalid item template' });
      }

      const { rows } = await pool.query(
        `insert into transactions
          (household_id, client_id, kind, occurred_on, amount, account_id, counter_account_id,
           category_id, item_template_id, qty, unit_price, note, created_by)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         on conflict (household_id, client_id) do update set updated_at = now()
         returning *`,
        [
          householdId, b.clientId, b.kind, b.occurredOn, b.amount, b.accountId, b.counterAccountId ?? null,
          b.categoryId ?? null, b.itemTemplateId ?? null, b.qty ?? null, b.unitPrice ?? null,
          b.note ?? null, b.createdBy ?? 'me'
        ]
      );
      res.status(201).json(toTx(rows[0]));
    } catch (e) {
      if (e.code === '23514') return res.status(400).json({ error: 'constraint: transfers/savings cannot carry a category' });
      next(e);
    }
  });

  /** Soft delete so other devices can observe the removal. */
  r.delete('/transactions/:id', requireHouseholdCtx, async (req, res, next) => {
    try {
      const { rowCount } = await pool.query(
        'update transactions set deleted_at = now(), updated_at = now() where id = $1 and household_id = $2 and deleted_at is null',
        [req.params.id, req.household.id]
      );
      res.status(rowCount ? 204 : 404).end();
    } catch (e) {
      next(e);
    }
  });

  r.patch('/categories/:id/planned', requireHouseholdCtx, async (req, res, next) => {
    try {
      const householdId = req.household.id;
      const planned = Number(req.body?.planned);
      if (!Number.isFinite(planned) || planned < 0) return res.status(400).json({ error: 'invalid planned' });
      const month = monthStart(req.body?.month);
      const { rows: catRows } = await pool.query(
        'select id from categories where id = $1 and household_id = $2 and archived = false',
        [req.params.id, householdId]
      );
      if (!catRows[0]) return res.status(404).json({ error: 'not found' });
      const { rows } = await pool.query(
        `insert into budget_months (household_id, month) values ($1, $2::date)
         on conflict (household_id, month) do update set month = excluded.month returning id`,
        [householdId, month]
      );
      await pool.query(
        `insert into budget_lines (budget_month_id, category_id, planned) values ($1,$2,$3)
         on conflict (budget_month_id, category_id) do update set planned = excluded.planned`,
        [rows[0].id, req.params.id, planned]
      );
      res.json({ ok: true, planned });
    } catch (e) {
      next(e);
    }
  });

  /** Create a plan line (category). Planned is stored for the given month. */
  r.post('/categories', requireHouseholdCtx, async (req, res, next) => {
    try {
      const householdId = req.household.id;
      const name = String(req.body?.name ?? '').trim().slice(0, 120);
      const group = String(req.body?.group ?? '');
      if (!name || !['income', 'fixed', 'variable', 'saving'].includes(group)) {
        return res.status(400).json({ error: 'name and valid group required' });
      }
      const planned = Math.max(0, Number(req.body?.planned ?? 0) || 0);
      const month = monthStart(req.body?.month);
      const { rows } = await pool.query(
        `insert into categories (household_id, group_kind, name, sort_order)
         values ($1, $2, $3, coalesce((
           select max(sort_order) + 1 from categories where household_id = $1 and group_kind = $2
         ), 0))
         returning *`,
        [householdId, group, name]
      );
      const cat = rows[0];
      const { rows: [bm] } = await pool.query(
        `insert into budget_months (household_id, month) values ($1, $2::date)
         on conflict (household_id, month) do update set month = excluded.month returning id`,
        [householdId, month]
      );
      await pool.query(
        `insert into budget_lines (budget_month_id, category_id, planned) values ($1,$2,$3)
         on conflict (budget_month_id, category_id) do update set planned = excluded.planned`,
        [bm.id, cat.id, planned]
      );
      res.status(201).json({ id: cat.id, name: cat.name, group: cat.group_kind, planned, sortOrder: cat.sort_order });
    } catch (e) {
      next(e);
    }
  });

  r.patch('/categories/:id', requireHouseholdCtx, async (req, res, next) => {
    try {
      const name = String(req.body?.name ?? '').trim().slice(0, 120);
      if (!name) return res.status(400).json({ error: 'name required' });
      const { rowCount } = await pool.query(
        'update categories set name = $2 where id = $1 and household_id = $3 and archived = false',
        [req.params.id, name, req.household.id]
      );
      res.status(rowCount ? 200 : 404).json(rowCount ? { ok: true } : { error: 'not found' });
    } catch (e) {
      next(e);
    }
  });

  r.delete('/categories/:id', requireHouseholdCtx, async (req, res, next) => {
    try {
      const { rowCount } = await pool.query(
        'update categories set archived = true where id = $1 and household_id = $2 and archived = false',
        [req.params.id, req.household.id]
      );
      res.status(rowCount ? 204 : 404).end();
    } catch (e) {
      next(e);
    }
  });

  /**
   * Fixed plan lines take a lump-sum "paid" amount. It is stored as a single
   * expense transaction so actuals are still derived from transactions.
   */
  r.patch('/categories/:id/actual', requireHouseholdCtx, async (req, res, next) => {
    try {
      const householdId = req.household.id;
      const actual = Number(req.body?.actual);
      if (!Number.isFinite(actual) || actual < 0) return res.status(400).json({ error: 'invalid actual' });
      const month = monthStart(req.body?.month);
      const { rows: catRows } = await pool.query(
        'select id, group_kind, name from categories where id = $1 and household_id = $2 and archived = false',
        [req.params.id, householdId]
      );
      if (!catRows[0]) return res.status(404).json({ error: 'not found' });
      if (catRows[0].group_kind !== 'fixed') return res.status(400).json({ error: 'only fixed categories' });

      await pool.query(
        `update transactions set deleted_at = now(), updated_at = now()
         where category_id = $1 and household_id = $2 and kind = 'expense' and deleted_at is null
           and occurred_on >= $3::date and occurred_on < ($3::date + interval '1 month')`,
        [catRows[0].id, householdId, month]
      );
      if (actual > 0) {
        const { rows: accRows } = await pool.query(
          'select id from accounts where household_id = $1 and archived = false order by name limit 1',
          [householdId]
        );
        if (!accRows[0]) return res.status(400).json({ error: 'no account configured' });
        await pool.query(
          `insert into transactions (household_id, client_id, kind, occurred_on, amount, account_id, category_id, note)
           values ($1, $2, 'expense', $3::date, $4, $5, $6, $7)`,
          [householdId, randomUUID(), month, actual, accRows[0].id, catRows[0].id, catRows[0].name]
        );
      }
      res.json({ ok: true, actual });
    } catch (e) {
      next(e);
    }
  });

  /** Copies planned lines from one month to another (target lines are replaced). */
  r.post('/months/copy', requireHouseholdCtx, async (req, res, next) => {
    try {
      const householdId = req.household.id;
      const from = monthStart(req.body?.from);
      const to = monthStart(req.body?.to);
      const { rows: [bm] } = await pool.query(
        `insert into budget_months (household_id, month) values ($1, $2::date)
         on conflict (household_id, month) do update set month = excluded.month returning id`,
        [householdId, to]
      );
      await pool.query(
        `insert into budget_lines (budget_month_id, category_id, planned)
         select $1, bl.category_id, bl.planned
         from budget_lines bl
         join budget_months src on src.id = bl.budget_month_id
         join categories c on c.id = bl.category_id
         where src.household_id = $2 and c.household_id = $2 and src.month = $3::date
         on conflict (budget_month_id, category_id) do update set planned = excluded.planned`,
        [bm.id, householdId, from]
      );
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });

  return r;
}
