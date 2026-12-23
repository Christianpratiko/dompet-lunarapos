import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { toTx, monthStart, ensureBudgetMonth, upsertBudgetLine, validDate, isUuid } from '../db.mjs';
import { requireHousehold } from '../households.mjs';

const MAX_NOTE_CHARS = 500;

export function planRouter(pool) {
  const r = Router();
  const requireHouseholdCtx = requireHousehold(pool);

  /** Idempotent by (household, client_id): an offline retry never double-counts. */
  r.post('/transactions', requireHouseholdCtx, async (req, res, next) => {
    try {
      const b = req.body ?? {};
      const householdId = req.household.id;
      const amount = Number(b.amount);
      if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'amount must be positive' });
      if (!isUuid(b.clientId) || !isUuid(b.accountId)) return res.status(400).json({ error: 'invalid clientId or accountId' });
      if (!validDate(b.occurredOn)) return res.status(400).json({ error: 'invalid occurredOn' });
      if (b.categoryId !== undefined && b.categoryId !== null && !isUuid(b.categoryId)) {
        return res.status(400).json({ error: 'invalid category' });
      }
      if (b.note !== undefined && b.note !== null && typeof b.note !== 'string') {
        return res.status(400).json({ error: 'invalid note' });
      }
      const note = typeof b.note === 'string' ? b.note.trim().slice(0, MAX_NOTE_CHARS) : null;

      const { rows: accRows } = await pool.query(
        'select id from accounts where id = $1 and household_id = $2 and archived = false',
        [b.accountId, householdId]
      );
      if (!accRows[0]) return res.status(400).json({ error: 'invalid account' });
      if (b.categoryId) {
        const { rows } = await pool.query(
          'select id from categories where id = $1 and household_id = $2 and archived = false',
          [b.categoryId, householdId]
        );
        if (!rows[0]) return res.status(400).json({ error: 'invalid category' });
      }
      const { rows } = await pool.query(
        `insert into transactions
          (household_id, client_id, occurred_on, amount, account_id, category_id, note)
         values ($1,$2,$3,$4,$5,$6,$7)
         on conflict (household_id, client_id) do update set updated_at = now()
         returning *`,
        [householdId, b.clientId, b.occurredOn, amount, b.accountId, b.categoryId ?? null, note || null]
      );
      res.status(201).json(toTx(rows[0]));
    } catch (e) {
      next(e);
    }
  });

  /** Soft delete so other devices can observe the removal. */
  r.delete('/transactions/:id', requireHouseholdCtx, async (req, res, next) => {
    try {
      if (!isUuid(req.params.id)) return res.status(404).end();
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
      if (!isUuid(req.params.id)) return res.status(404).json({ error: 'not found' });
      const householdId = req.household.id;
      const planned = Number(req.body?.planned);
      if (!Number.isFinite(planned) || planned < 0) return res.status(400).json({ error: 'invalid planned' });
      const month = monthStart(req.body?.month);
      const { rows: catRows } = await pool.query(
        'select id from categories where id = $1 and household_id = $2 and archived = false',
        [req.params.id, householdId]
      );
      if (!catRows[0]) return res.status(404).json({ error: 'not found' });
      const budgetMonthId = await ensureBudgetMonth(pool, householdId, month);
      await upsertBudgetLine(pool, budgetMonthId, req.params.id, planned);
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
      if (!name || !['income', 'fixed', 'variable'].includes(group)) {
        return res.status(400).json({ error: 'name and valid group required' });
      }
      const planned = Math.max(0, Number(req.body?.planned ?? 0) || 0);
      const month = monthStart(req.body?.month);
      // A category is the plan item's identity across months: reuse it instead
      // of duplicating "Gaji" every time it is added to another month. The
      // advisory lock serialises concurrent adds of the same name.
      const client = await pool.connect();
      try {
        await client.query('begin');
        await client.query('select pg_advisory_xact_lock(hashtext($1))', [`category:${householdId}:${group}:${name}`]);
        const { rows: existing } = await client.query(
          `select * from categories
           where household_id = $1 and group_kind = $2 and name = $3
           order by archived, sort_order, id limit 1`,
          [householdId, group, name]
        );
        if (existing[0]?.archived) {
          await client.query('update categories set archived = false where id = $1', [existing[0].id]);
          existing[0].archived = false;
        }
        const cat = existing[0] ?? (await client.query(
          `insert into categories (household_id, group_kind, name, sort_order)
           values ($1, $2, $3, coalesce((
             select max(sort_order) + 1 from categories where household_id = $1 and group_kind = $2
           ), 0))
           returning *`,
          [householdId, group, name]
        )).rows[0];
        const budgetMonthId = await ensureBudgetMonth(client, householdId, month);
        await upsertBudgetLine(client, budgetMonthId, cat.id, planned);
        await client.query('commit');
        res.status(201).json({ id: cat.id, name: cat.name, group: cat.group_kind, planned, sortOrder: cat.sort_order });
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

  r.patch('/categories/:id', requireHouseholdCtx, async (req, res, next) => {
    try {
      if (!isUuid(req.params.id)) return res.status(404).json({ error: 'not found' });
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

  /** Removes the line from one month only; the category is archived once no month uses it. */
  r.delete('/categories/:id', requireHouseholdCtx, async (req, res, next) => {
    try {
      if (!isUuid(req.params.id)) return res.status(404).json({ error: 'not found' });
      const householdId = req.household.id;
      const month = monthStart(req.query.month);
      const { rows: catRows } = await pool.query(
        'select id from categories where id = $1 and household_id = $2 and archived = false',
        [req.params.id, householdId]
      );
      if (!catRows[0]) return res.status(404).json({ error: 'not found' });
      await pool.query(
        `delete from budget_lines bl
         using budget_months bm
         where bl.budget_month_id = bm.id and bl.category_id = $1
           and bm.household_id = $2 and bm.month = $3::date`,
        [req.params.id, householdId, month]
      );
      await pool.query(
        `update categories set archived = true
         where id = $1 and household_id = $2
           and not exists (select 1 from budget_lines where category_id = $1)
           and not exists (select 1 from transactions where category_id = $1 and deleted_at is null)`,
        [req.params.id, householdId]
      );
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  /**
   * Fixed plan lines take a lump-sum "paid" amount. It is stored as a single
   * expense transaction so actuals are still derived from transactions.
   */
  r.patch('/categories/:id/actual', requireHouseholdCtx, async (req, res, next) => {
    if (!isUuid(req.params.id)) return res.status(404).json({ error: 'not found' });
    const householdId = req.household.id;
    const actual = Number(req.body?.actual);
    if (!Number.isFinite(actual) || actual < 0) return res.status(400).json({ error: 'invalid actual' });
    const month = monthStart(req.body?.month);
    const client = await pool.connect();
    try {
      await client.query('begin');
      const { rows: catRows } = await client.query(
        'select id, group_kind, name from categories where id = $1 and household_id = $2 and archived = false',
        [req.params.id, householdId]
      );
      if (!catRows[0]) {
        await client.query('rollback');
        return res.status(404).json({ error: 'not found' });
      }
      if (catRows[0].group_kind !== 'fixed') {
        await client.query('rollback');
        return res.status(400).json({ error: 'only fixed categories' });
      }

      let accountId = req.body?.accountId ?? null;
      if (accountId !== null && !isUuid(accountId)) {
        await client.query('rollback');
        return res.status(400).json({ error: 'invalid account' });
      }
      if (accountId) {
        const { rows: accRows } = await client.query(
          'select id from accounts where id = $1 and household_id = $2 and archived = false',
          [accountId, householdId]
        );
        if (!accRows[0]) {
          await client.query('rollback');
          return res.status(400).json({ error: 'invalid account' });
        }
      } else if (actual > 0) {
        const { rows: accRows } = await client.query(
          'select id from accounts where household_id = $1 and archived = false order by name limit 1',
          [householdId]
        );
        if (!accRows[0]) {
          await client.query('rollback');
          return res.status(400).json({ error: 'no account configured' });
        }
        accountId = accRows[0].id;
      }

      await client.query(
        `update transactions set deleted_at = now(), updated_at = now()
         where category_id = $1 and household_id = $2 and deleted_at is null
           and occurred_on >= $3::date and occurred_on < ($3::date + interval '1 month')`,
        [catRows[0].id, householdId, month]
      );
      if (actual > 0) {
        await client.query(
          `insert into transactions (household_id, client_id, occurred_on, amount, account_id, category_id, note)
           values ($1, $2, $3::date, $4, $5, $6, $7)`,
          [householdId, randomUUID(), month, actual, accountId, catRows[0].id, catRows[0].name]
        );
      }
      await client.query('commit');
      res.json({ ok: true, actual });
    } catch (e) {
      await client.query('rollback').catch(() => {});
      next(e);
    } finally {
      client.release();
    }
  });

  /**
   * Carries the plan structure (categories + accounts) into another month with
   * zero allocations. The target month starts empty; each month keeps its own
   * planned amounts and account allocations. Existing target data is kept.
   */
  r.post('/months/copy', requireHouseholdCtx, async (req, res, next) => {
    try {
      const householdId = req.household.id;
      const from = monthStart(req.body?.from);
      const to = monthStart(req.body?.to);
      const budgetMonthId = await ensureBudgetMonth(pool, householdId, to);
      await pool.query(
        `insert into budget_lines (budget_month_id, category_id, planned)
         select $1, bl.category_id, 0
         from budget_lines bl
         join budget_months src on src.id = bl.budget_month_id
         join categories c on c.id = bl.category_id
         where src.household_id = $2 and c.household_id = $2 and src.month = $3::date
         on conflict (budget_month_id, category_id) do nothing`,
        [budgetMonthId, householdId, from]
      );
      const { rowCount: accountBudgetLines } = await pool.query(
        `insert into account_budgets (household_id, account_id, budget_month_id, allocation)
         select $2, ab.account_id, $1, 0
         from account_budgets ab
         join budget_months src on src.id = ab.budget_month_id
         join accounts a on a.id = ab.account_id
         where ab.household_id = $2 and a.household_id = $2 and src.household_id = $2 and src.month = $3::date
         on conflict (account_id, budget_month_id) do nothing`,
        [budgetMonthId, householdId, from]
      );
      res.json({ ok: true, categories: (await pool.query(
        'select count(*)::int n from budget_lines where budget_month_id = $1', [budgetMonthId]
      )).rows[0].n, accounts: accountBudgetLines });
    } catch (e) {
      next(e);
    }
  });

  return r;
}
