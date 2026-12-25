import { Router } from 'express';
import { createHash } from 'node:crypto';
import { toTx, money, monthStart, periodRange, validMonth, ensureBudgetMonth, upsertBudgetLine, validDate, isUuid } from '../db.mjs';
import { requireHousehold, requireEditor } from '../households.mjs';
import { publish } from '../events.mjs';

const MAX_NOTE_CHARS = 500;

export function planRouter(pool) {
  const r = Router();

  /** Month is required on plan routes: reject malformed values instead of coercing. */
  const requireMonth = (req, res, value) => {
    if (!validMonth(value)) {
      res.status(400).json({ error: 'invalid_month' });
      return null;
    }
    return String(value);
  };
  const requireHouseholdCtx = requireHousehold(pool);

  /** Idempotent by (household, client_id): an offline retry never double-counts. */
  r.post('/transactions', requireHouseholdCtx, requireEditor, async (req, res, next) => {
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
          'select id, group_kind from categories where id = $1 and household_id = $2 and archived = false',
          [b.categoryId, householdId]
        );
        if (!rows[0]) return res.status(400).json({ error: 'invalid category' });
        if (rows[0].group_kind === 'income') return res.status(400).json({ error: 'income_category' });
      }
      const { rows } = await pool.query(
        `insert into transactions
          (household_id, client_id, occurred_on, amount, account_id, category_id, note, created_by)
         values ($1,$2,$3,$4,$5,$6,$7,$8)
         on conflict (household_id, client_id) do update set
           occurred_on = excluded.occurred_on,
           amount = excluded.amount,
           account_id = excluded.account_id,
           category_id = excluded.category_id,
           note = excluded.note,
           edited_by = excluded.created_by,
           edited_at = now(),
           updated_at = now()
         where transactions.deleted_at is null
         returning *`,
        [householdId, b.clientId, b.occurredOn, amount, b.accountId, b.categoryId ?? null, note || null, req.user.id]
      );
      if (!rows[0]) {
        const { rows: existing } = await pool.query(
          'select id from transactions where household_id = $1 and client_id = $2',
          [householdId, b.clientId]
        );
        if (existing[0]) return res.status(409).json({ error: 'transaction_deleted' });
        return res.status(500).json({ error: 'transaction_conflict' });
      }
      publish(householdId, 'transaction');
      res.status(201).json(toTx(rows[0]));
    } catch (e) {
      next(e);
    }
  });

  /** Lists the household's live transactions with account/category names, totals and paging. */
  r.get('/transactions', requireHouseholdCtx, async (req, res, next) => {
    try {
      const householdId = req.household.id;
      const q = req.query ?? {};
      const params = [householdId];
      const where = ['t.household_id = $1', 't.deleted_at is null'];

      const rawFrom = q.from;
      if (rawFrom !== undefined && rawFrom !== '') {
        if (!validDate(String(rawFrom))) return res.status(400).json({ error: 'invalid_date' });
        params.push(String(rawFrom));
        where.push(`t.occurred_on >= $${params.length}::date`);
      }
      const rawTo = q.to;
      if (rawTo !== undefined && rawTo !== '') {
        if (!validDate(String(rawTo))) return res.status(400).json({ error: 'invalid_date' });
        params.push(String(rawTo));
        where.push(`t.occurred_on <= $${params.length}::date`);
      }
      if (q.accountId !== undefined && q.accountId !== '') {
        if (!isUuid(String(q.accountId))) return res.status(400).json({ error: 'invalid_account' });
        params.push(String(q.accountId));
        where.push(`t.account_id = $${params.length}`);
      }
      if (q.categoryId !== undefined && q.categoryId !== '') {
        if (!isUuid(String(q.categoryId))) return res.status(400).json({ error: 'invalid_category' });
        params.push(String(q.categoryId));
        where.push(`t.category_id = $${params.length}`);
      }
      const parseAmountParam = (raw) => {
        if (raw === undefined || raw === '') return { ok: true, value: null };
        const n = Number(String(raw).replace(/\./g, '').replace(',', '.'));
        if (!Number.isFinite(n) || n < 0) return { ok: false };
        return { ok: true, value: n };
      };
      const minAmount = parseAmountParam(q.minAmount);
      if (!minAmount.ok) return res.status(400).json({ error: 'invalid_amount' });
      if (minAmount.value !== null) {
        params.push(minAmount.value);
        where.push(`t.amount >= $${params.length}`);
      }
      const maxAmount = parseAmountParam(q.maxAmount);
      if (!maxAmount.ok) return res.status(400).json({ error: 'invalid_amount' });
      if (maxAmount.value !== null) {
        params.push(maxAmount.value);
        where.push(`t.amount <= $${params.length}`);
      }
      const sort = q.sort === undefined || q.sort === '' ? 'date_desc' : String(q.sort);
      const orderBy = {
        date_desc: 't.occurred_on desc, t.updated_at desc, t.id desc',
        date_asc: 't.occurred_on asc, t.updated_at asc, t.id asc',
        amount_desc: 't.amount desc, t.occurred_on desc, t.id desc',
        amount_asc: 't.amount asc, t.occurred_on asc, t.id asc'
      }[sort];
      if (!orderBy) return res.status(400).json({ error: 'invalid_sort' });

      const search = typeof q.q === 'string' ? q.q.trim() : '';
      if (search) {
        const escaped = search.replace(/[\\%_]/g, '\\$&');
        params.push(`%${escaped}%`);
        where.push(`(t.note ilike $${params.length} escape '\\' or c.name ilike $${params.length} escape '\\')`);
      }

      let limit = Number.parseInt(q.limit, 10);
      if (!Number.isFinite(limit)) limit = 50;
      limit = Math.min(200, Math.max(1, limit));
      let offset = Number.parseInt(q.offset, 10);
      if (!Number.isFinite(offset) || offset < 0) offset = 0;

      const fromSql = `from transactions t
        join accounts a on a.id = t.account_id
        left join categories c on c.id = t.category_id
        left join users cu on cu.id = t.created_by
        left join users eu on eu.id = t.edited_by
        left join users du on du.id = t.deleted_by
        where ${where.join(' and ')}`;
      const [{ rows }, { rows: summaryRows }, { rows: categoryRows }] = await Promise.all([
        pool.query(
          `select t.*, a.name as account_name, c.name as category_name,
                  coalesce(cu.name, cu.email) as created_by_name,
                  coalesce(eu.name, eu.email) as edited_by_name,
                  coalesce(du.name, du.email) as deleted_by_name
           ${fromSql}
           order by ${orderBy}
           limit $${params.length + 1} offset $${params.length + 2}`,
          [...params, limit, offset]
        ),
        pool.query(
          `select count(*)::int as total, coalesce(sum(t.amount), 0) as total_amount ${fromSql}`,
          params
        ),
        pool.query(
          `select t.category_id, coalesce(c.name, 'Tanpa kategori') as name,
                  coalesce(sum(t.amount), 0) as amount, count(*)::int as count
           ${fromSql}
           group by t.category_id, coalesce(c.name, 'Tanpa kategori')
           order by amount desc, name asc`,
          params
        )
      ]);
      const transactions = rows.map((row) => ({
        ...toTx(row),
        accountName: row.account_name,
        ...(row.category_name != null ? { categoryName: row.category_name } : {}),
        createdByName: row.created_by_name ?? undefined,
        editedByName: row.edited_by_name ?? undefined,
        deletedByName: row.deleted_by_name ?? undefined
      }));
      res.json({
        transactions,
        total: summaryRows[0]?.total ?? 0,
        totalAmount: money(summaryRows[0]?.total_amount ?? 0),
        byCategory: categoryRows.map((row) => ({
          categoryId: row.category_id ?? null,
          name: row.name,
          amount: money(row.amount),
          count: row.count
        }))
      });
    } catch (e) {
      next(e);
    }
  });

  /** Soft delete so other devices can observe the removal. */
  r.delete('/transactions/:id', requireHouseholdCtx, requireEditor, async (req, res, next) => {
    try {
      if (!isUuid(req.params.id)) return res.status(404).end();
      const { rowCount } = await pool.query(
        'update transactions set deleted_at = now(), deleted_by = $3, edited_by = $3, edited_at = now(), updated_at = now() where id = $1 and household_id = $2 and deleted_at is null',
        [req.params.id, req.household.id, req.user.id]
      );
      if (rowCount) publish(req.household.id, 'transaction');
      res.status(rowCount ? 204 : 404).end();
    } catch (e) {
      next(e);
    }
  });

  /** Edits a live transaction; omitted fields stay untouched. */
  r.patch('/transactions/:id', requireHouseholdCtx, requireEditor, async (req, res, next) => {
    try {
      if (!isUuid(req.params.id)) return res.status(404).json({ error: 'not found' });
      const householdId = req.household.id;
      const b = req.body ?? {};
      const sets = [];
      const params = [];

      if (b.amount !== undefined) {
        const amount = Number(b.amount);
        if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'amount must be positive' });
        params.push(amount);
        sets.push(`amount = $${params.length}`);
      }
      if (b.accountId !== undefined) {
        if (!isUuid(b.accountId)) return res.status(400).json({ error: 'invalid account' });
        const { rows } = await pool.query(
          'select id from accounts where id = $1 and household_id = $2 and archived = false',
          [b.accountId, householdId]
        );
        if (!rows[0]) return res.status(400).json({ error: 'invalid account' });
        params.push(b.accountId);
        sets.push(`account_id = $${params.length}`);
      }
      if (b.categoryId !== undefined) {
        if (b.categoryId === null) {
          sets.push('category_id = null');
        } else {
          if (!isUuid(b.categoryId)) return res.status(400).json({ error: 'invalid category' });
          const { rows } = await pool.query(
            'select id, group_kind from categories where id = $1 and household_id = $2 and archived = false',
            [b.categoryId, householdId]
          );
          if (!rows[0]) return res.status(400).json({ error: 'invalid category' });
          if (rows[0].group_kind === 'income') return res.status(400).json({ error: 'income_category' });
          params.push(b.categoryId);
          sets.push(`category_id = $${params.length}`);
        }
      }
      if (b.occurredOn !== undefined) {
        if (!validDate(b.occurredOn)) return res.status(400).json({ error: 'invalid occurredOn' });
        params.push(String(b.occurredOn));
        sets.push(`occurred_on = $${params.length}::date`);
      }
      if (b.note !== undefined) {
        if (b.note !== null && typeof b.note !== 'string') return res.status(400).json({ error: 'invalid note' });
        const note = typeof b.note === 'string' ? b.note.trim().slice(0, MAX_NOTE_CHARS) : null;
        params.push(note || null);
        sets.push(`note = $${params.length}`);
      }

      params.push(req.user.id);
      sets.push(`edited_by = $${params.length}`);
      sets.push(`edited_at = now()`);
      sets.push('updated_at = now()');
      params.push(req.params.id, householdId);
      const { rows } = await pool.query(
        `update transactions set ${sets.join(', ')}
         where id = $${params.length - 1} and household_id = $${params.length} and deleted_at is null
         returning *`,
        params
      );
      if (!rows[0]) return res.status(404).json({ error: 'not found' });
      publish(req.household.id, 'transaction');
      res.json(toTx(rows[0]));
    } catch (e) {
      next(e);
    }
  });

  /** Restores a soft-deleted transaction in the household. */
  r.post('/transactions/:id/restore', requireHouseholdCtx, requireEditor, async (req, res, next) => {
    try {
      if (!isUuid(req.params.id)) return res.status(404).json({ error: 'not found' });
      const { rows } = await pool.query(
        `update transactions set deleted_at = null, deleted_by = null, updated_at = now()
         where id = $1 and household_id = $2 and deleted_at is not null
         returning *`,
        [req.params.id, req.household.id]
      );
      if (!rows[0]) return res.status(404).json({ error: 'not found' });
      publish(req.household.id, 'transaction');
      res.json(toTx(rows[0]));
    } catch (e) {
      next(e);
    }
  });

  r.patch('/categories/:id/planned', requireHouseholdCtx, requireEditor, async (req, res, next) => {
    try {
      if (!isUuid(req.params.id)) return res.status(404).json({ error: 'not found' });
      const householdId = req.household.id;
      const planned = Number(req.body?.planned);
      if (!Number.isFinite(planned) || planned < 0) return res.status(400).json({ error: 'invalid planned' });
      const month = requireMonth(req, res, req.body?.month);
      if (!month) return;
      const { rows: catRows } = await pool.query(
        'select id from categories where id = $1 and household_id = $2 and archived = false',
        [req.params.id, householdId]
      );
      if (!catRows[0]) return res.status(404).json({ error: 'not found' });
      const budgetMonthId = await ensureBudgetMonth(pool, householdId, monthStart(month));
      await upsertBudgetLine(pool, budgetMonthId, req.params.id, planned);
      publish(householdId, 'plan');
      res.json({ ok: true, planned });
    } catch (e) {
      next(e);
    }
  });

  /** Create a plan line (category). Planned is stored for the given month. */
  r.post('/categories', requireHouseholdCtx, requireEditor, async (req, res, next) => {
    try {
      const householdId = req.household.id;
      const name = String(req.body?.name ?? '').trim().slice(0, 120);
      const group = String(req.body?.group ?? '');
      if (!name || !['income', 'fixed', 'variable'].includes(group)) {
        return res.status(400).json({ error: 'name and valid group required' });
      }
      const planned = Math.max(0, Number(req.body?.planned ?? 0) || 0);
      const month = requireMonth(req, res, req.body?.month);
      if (!month) return;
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
        const budgetMonthId = await ensureBudgetMonth(client, householdId, monthStart(month));
        await upsertBudgetLine(client, budgetMonthId, cat.id, planned);
        await client.query('commit');
        publish(householdId, 'plan');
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

  r.patch('/categories/:id', requireHouseholdCtx, requireEditor, async (req, res, next) => {
    try {
      if (!isUuid(req.params.id)) return res.status(404).json({ error: 'not found' });
      const name = String(req.body?.name ?? '').trim().slice(0, 120);
      if (!name) return res.status(400).json({ error: 'name required' });
      const { rowCount } = await pool.query(
        'update categories set name = $2 where id = $1 and household_id = $3 and archived = false',
        [req.params.id, name, req.household.id]
      );
      if (rowCount) publish(req.household.id, 'plan');
      res.status(rowCount ? 200 : 404).json(rowCount ? { ok: true } : { error: 'not found' });
    } catch (e) {
      next(e);
    }
  });

  /**
   * Removes the plan line for one month, together with that category's
   * transactions in the month; the category is archived once no month uses it.
   */
  r.delete('/categories/:id', requireHouseholdCtx, requireEditor, async (req, res, next) => {
    if (!isUuid(req.params.id)) return res.status(404).json({ error: 'not found' });
    const householdId = req.household.id;
    const month = requireMonth(req, res, req.query.month);
    if (!month) return;
    const client = await pool.connect();
    try {
      await client.query('begin');
      const { rows: catRows } = await client.query(
        'select id from categories where id = $1 and household_id = $2 and archived = false',
        [req.params.id, householdId]
      );
      if (!catRows[0]) {
        await client.query('rollback');
        return res.status(404).json({ error: 'not found' });
      }
      const { start, end } = periodRange(month, req.household.cycleStartDay);
      await client.query(
        `delete from budget_lines bl
         using budget_months bm
         where bl.budget_month_id = bm.id and bl.category_id = $1
           and bm.household_id = $2 and bm.month = $3::date`,
        [req.params.id, householdId, monthStart(month)]
      );
      await client.query(
        `update transactions set deleted_at = now(), deleted_by = $5, edited_by = $5, edited_at = now(), updated_at = now()
         where household_id = $1 and category_id = $2 and deleted_at is null
           and occurred_on >= $3::date and occurred_on < $4::date`,
        [householdId, req.params.id, start, end, req.user.id]
      );
      await client.query(
        `update categories set archived = true
         where id = $1 and household_id = $2
           and not exists (select 1 from budget_lines where category_id = $1)
           and not exists (select 1 from transactions where category_id = $1 and deleted_at is null)`,
        [req.params.id, householdId]
      );
      await client.query('commit');
      publish(householdId, 'plan');
      res.status(204).end();
    } catch (e) {
      await client.query('rollback').catch(() => {});
      next(e);
    } finally {
      client.release();
    }
  });

  /**
   * Fixed plan lines take a lump-sum "paid" amount. Individually recorded
   * transactions are preserved; only a deterministic settlement row holds the
   * difference so the category total equals the requested actual.
   */
  r.patch('/categories/:id/actual', requireHouseholdCtx, requireEditor, async (req, res, next) => {
    if (!isUuid(req.params.id)) return res.status(404).json({ error: 'not found' });
    const householdId = req.household.id;
    const actual = Number(req.body?.actual);
    if (!Number.isFinite(actual) || actual < 0) return res.status(400).json({ error: 'invalid actual' });
    const month = requireMonth(req, res, req.body?.month);
    if (!month) return;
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

      const monthKey = month;
      const { start, end } = periodRange(monthKey, req.household.cycleStartDay);
      const digest = createHash('md5').update(`fixed-settlement:${catRows[0].id}:${monthKey}`).digest('hex');
      const settlementClientId = `${digest.slice(0, 8)}-${digest.slice(8, 12)}-${digest.slice(12, 16)}-${digest.slice(16, 20)}-${digest.slice(20, 32)}`;

      const { rows: sumRows } = await client.query(
        `select coalesce(sum(amount), 0) as other_sum
         from transactions
         where household_id = $1 and category_id = $2 and deleted_at is null
           and client_id <> $3::uuid
           and occurred_on >= $4::date and occurred_on < $5::date`,
        [householdId, catRows[0].id, settlementClientId, start, end]
      );
      const otherSum = Math.round(Number(sumRows[0].other_sum) * 100) / 100;
      // Unchecking a fixed line clears the whole month, including individual payments.
      if (actual === 0) {
        await client.query(
          `update transactions set deleted_at = now(), deleted_by = $5, edited_by = $5, edited_at = now(), updated_at = now()
           where household_id = $1 and category_id = $2 and deleted_at is null
             and occurred_on >= $3::date and occurred_on < $4::date`,
          [householdId, catRows[0].id, start, end, req.user.id]
        );
        await client.query('commit');
        publish(householdId, 'plan');
        return res.json({ ok: true, actual: 0 });
      }
      if (actual < otherSum) {
        await client.query('rollback');
        return res.status(400).json({ error: 'actual_below_recorded' });
      }
      const settlementAmount = Math.round((actual - otherSum) * 100) / 100;

      if (settlementAmount === 0) {
        await client.query(
          `update transactions set deleted_at = now(), deleted_by = $3, edited_by = $3, edited_at = now(), updated_at = now()
           where household_id = $1 and client_id = $2::uuid and deleted_at is null`,
          [householdId, settlementClientId, req.user.id]
        );
      } else {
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
        } else {
          // Prefer the requesting user's default account when it is active in this household.
          const { rows: defRows } = await client.query(
            `select a.id from users u
             join accounts a on a.id = u.default_account_id
               and a.household_id = $2 and a.archived = false
             where u.id = $1`,
            [req.user.id, householdId]
          );
          let accRows = defRows;
          if (!accRows[0]) {
            ({ rows: accRows } = await client.query(
              'select id from accounts where household_id = $1 and archived = false order by name limit 1',
              [householdId]
            ));
          }
          if (!accRows[0]) {
            await client.query('rollback');
            return res.status(400).json({ error: 'no account configured' });
          }
          accountId = accRows[0].id;
        }
        await client.query(
          `insert into transactions (household_id, client_id, occurred_on, amount, account_id, category_id, note, created_by)
           values ($1, $2::uuid, $3::date, $4, $5, $6, $7, $8)
           on conflict (household_id, client_id) do update set
             occurred_on = excluded.occurred_on,
             amount = excluded.amount,
             account_id = excluded.account_id,
             category_id = excluded.category_id,
             note = excluded.note,
             deleted_at = null,
             deleted_by = null,
             edited_by = excluded.created_by,
             edited_at = now(),
             updated_at = now()`,
          [householdId, settlementClientId, start, settlementAmount, accountId, catRows[0].id, catRows[0].name, req.user.id]
        );
      }
      await client.query('commit');
      publish(householdId, 'plan');
      res.json({ ok: true, actual });
    } catch (e) {
      await client.query('rollback').catch(() => {});
      next(e);
    } finally {
      client.release();
    }
  });

  /** Applies AI-suggested plan items for one month, creating or unarchiving categories as needed. */
  r.post('/plan/apply', requireHouseholdCtx, requireEditor, async (req, res, next) => {
    try {
      const householdId = req.household.id;
      const month = requireMonth(req, res, req.body?.month);
      if (!month) return;
      const rawItems = req.body?.items;
      if (!Array.isArray(rawItems) || !rawItems.length) return res.status(400).json({ error: 'invalid_items' });
      if (rawItems.length > 60) return res.status(400).json({ error: 'invalid_items' });

      const deduped = new Map();
      for (const raw of rawItems) {
        if (!raw || typeof raw !== 'object') return res.status(400).json({ error: 'invalid_items' });
        const group = raw.group;
        if (!['income', 'fixed', 'variable'].includes(group)) {
          return res.status(400).json({ error: 'invalid_items' });
        }
        const name = typeof raw.name === 'string' ? raw.name.trim() : '';
        if (!name || name.length > 120) return res.status(400).json({ error: 'invalid_items' });
        const amount = Number(raw.amount);
        if (!Number.isFinite(amount) || amount < 0) return res.status(400).json({ error: 'invalid_items' });
        deduped.set(`${group}:${name.toLowerCase()}`, { group, name, amount });
      }

      const client = await pool.connect();
      let count = 0;
      try {
        await client.query('begin');
        const budgetMonthId = await ensureBudgetMonth(client, householdId, monthStart(month));
        for (const item of deduped.values()) {
          const { rows: existing } = await client.query(
            `select id, archived from categories
             where household_id = $1 and group_kind = $2 and lower(name) = lower($3)
             order by archived, sort_order, id limit 1 for update`,
            [householdId, item.group, item.name]
          );
          let categoryId;
          if (existing[0]) {
            categoryId = existing[0].id;
            if (existing[0].archived) {
              await client.query('update categories set archived = false where id = $1', [categoryId]);
            }
          } else {
            const { rows } = await client.query(
              `insert into categories (household_id, group_kind, name, sort_order)
               values ($1, $2, $3, coalesce((
                 select max(sort_order) + 1 from categories where household_id = $1 and group_kind = $2
               ), 0))
               returning id`,
              [householdId, item.group, item.name]
            );
            categoryId = rows[0].id;
          }
          await upsertBudgetLine(client, budgetMonthId, categoryId, item.amount);
          count += 1;
        }
        await client.query('commit');
      } catch (e) {
        await client.query('rollback').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
      publish(householdId, 'plan');
      res.json({ ok: true, count });
    } catch (e) {
      next(e);
    }
  });

  /**
   * Carries the plan structure (categories + accounts) into another month. By
   * default amounts are zeroed; keepAmounts copies the source planned amounts
   * and account allocations. Existing target data is kept.
   */
  r.post('/months/copy', requireHouseholdCtx, requireEditor, async (req, res, next) => {
    try {
      const householdId = req.household.id;
      const from = requireMonth(req, res, req.body?.from);
      if (!from) return;
      const to = requireMonth(req, res, req.body?.to);
      if (!to) return;
      const keepAmounts = Boolean(req.body?.keepAmounts);
      const budgetMonthId = await ensureBudgetMonth(pool, householdId, monthStart(to));
      await pool.query(
        `insert into budget_lines (budget_month_id, category_id, planned)
         select $1, bl.category_id, ${keepAmounts ? 'bl.planned' : '0'}
         from budget_lines bl
         join budget_months src on src.id = bl.budget_month_id
         join categories c on c.id = bl.category_id
         where src.household_id = $2 and c.household_id = $2 and src.month = $3::date
         on conflict (budget_month_id, category_id) do nothing`,
        [budgetMonthId, householdId, monthStart(from)]
      );
      const { rowCount: accountBudgetLines } = await pool.query(
        `insert into account_budgets (household_id, account_id, budget_month_id, allocation, manual)
         select $2, ab.account_id, $1, ${keepAmounts ? 'ab.allocation' : '0'}, ${keepAmounts ? 'ab.manual' : 'false'}
         from account_budgets ab
         join budget_months src on src.id = ab.budget_month_id
         join accounts a on a.id = ab.account_id
         where ab.household_id = $2 and a.household_id = $2 and src.household_id = $2 and src.month = $3::date
         on conflict (account_id, budget_month_id) do nothing`,
        [budgetMonthId, householdId, monthStart(from)]
      );
      publish(householdId, 'plan');
      res.json({ ok: true, categories: (await pool.query(
        'select count(*)::int n from budget_lines where budget_month_id = $1', [budgetMonthId]
      )).rows[0].n, accounts: accountBudgetLines });
    } catch (e) {
      next(e);
    }
  });

  /** Downloads the household's live transactions as CSV. */
  r.get('/export', requireHouseholdCtx, async (req, res, next) => {
    try {
      const householdId = req.household.id;
      const format = req.query?.format === undefined || req.query?.format === '' ? 'csv' : String(req.query.format);
      if (format !== 'csv') return res.status(400).json({ error: 'invalid_format' });
      const from = req.query?.from;
      const to = req.query?.to;
      if (from !== undefined && from !== '' && !validDate(String(from))) {
        return res.status(400).json({ error: 'invalid_date' });
      }
      if (to !== undefined && to !== '' && !validDate(String(to))) {
        return res.status(400).json({ error: 'invalid_date' });
      }
      const params = [householdId];
      const where = ['t.household_id = $1', 't.deleted_at is null'];
      if (from !== undefined && from !== '') {
        params.push(String(from));
        where.push(`t.occurred_on >= $${params.length}::date`);
      }
      if (to !== undefined && to !== '') {
        params.push(String(to));
        where.push(`t.occurred_on <= $${params.length}::date`);
      }
      const txResult = await pool.query(
        `select t.id, t.occurred_on, t.amount, t.account_id, a.name as account_name,
                t.category_id, c.name as category_name, t.note,
                coalesce(cu.name, cu.email) as created_by_name
         from transactions t
         join accounts a on a.id = t.account_id
         left join categories c on c.id = t.category_id
         left join users cu on cu.id = t.created_by
         where ${where.join(' and ')}
         order by t.occurred_on desc, t.updated_at desc, t.id desc`,
        params
      );

      const transactions = txResult.rows.map((row) => {
        const out = {
          id: row.id,
          occurredOn: row.occurred_on instanceof Date ? row.occurred_on.toISOString().slice(0, 10) : String(row.occurred_on),
          amount: money(row.amount),
          accountId: row.account_id,
          accountName: row.account_name
        };
        if (row.category_id != null) out.categoryId = row.category_id;
        if (row.category_name != null) out.categoryName = row.category_name;
        if (row.note != null) out.note = row.note;
        if (row.created_by_name != null) out.createdByName = row.created_by_name;
        return out;
      });

      const csvField = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
      const lines = ['tanggal,rekening,kategori,catatan,nominal,diinput_oleh'];
      for (const t of transactions) {
        lines.push([
          csvField(t.occurredOn),
          csvField(t.accountName),
          csvField(t.categoryName ?? ''),
          csvField(t.note ?? ''),
          csvField(String(Number(t.amount))),
          csvField(t.createdByName ?? '')
        ].join(','));
      }
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="dompet-export.csv"');
      res.send(`${lines.join('\r\n')}\r\n`);
    } catch (e) {
      next(e);
    }
  });

  return r;
}
