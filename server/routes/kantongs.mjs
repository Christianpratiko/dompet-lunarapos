import { Router } from 'express';
import { money, toKantongLog } from '../db.mjs';
import { requireHousehold } from '../households.mjs';

export function kantongsRouter(pool) {
  const r = Router();
  const requireHouseholdCtx = requireHousehold(pool);

  r.post('/kantongs', requireHouseholdCtx, async (req, res, next) => {
    try {
      const householdId = req.household.id;
      const name = String(req.body?.name ?? '').trim().slice(0, 120);
      const budget = Math.max(0, Number(req.body?.budget ?? 0) || 0);
      const color = /^#[0-9a-fA-F]{6}$/.test(String(req.body?.color ?? '')) ? req.body.color : '#0071E3';
      if (!name) return res.status(400).json({ error: 'name required' });
      const { rows } = await pool.query(
        `insert into kantongs (household_id, name, budget, color, sort_order)
         values ($1, $2, $3, $4, coalesce((
           select max(sort_order) + 1 from kantongs where household_id = $1
         ), 0))
         returning *`,
        [householdId, name, budget, color]
      );
      const k = rows[0];
      res.status(201).json({ id: k.id, name: k.name, color: k.color, budget: money(k.budget), logs: [] });
    } catch (e) {
      next(e);
    }
  });

  r.patch('/kantongs/:id', requireHouseholdCtx, async (req, res, next) => {
    try {
      const fields = [];
      const values = [];
      const body = req.body ?? {};
      if (typeof body.name === 'string' && body.name.trim()) {
        values.push(body.name.trim().slice(0, 120));
        fields.push(`name = $${values.length}`);
      }
      if (Number.isFinite(Number(body.budget))) {
        values.push(Math.max(0, Number(body.budget)));
        fields.push(`budget = $${values.length}`);
      }
      if (/^#[0-9a-fA-F]{6}$/.test(String(body.color ?? ''))) {
        values.push(body.color);
        fields.push(`color = $${values.length}`);
      }
      if (!fields.length) return res.status(400).json({ error: 'nothing to update' });
      values.push(req.params.id, req.household.id);
      const { rowCount } = await pool.query(
        `update kantongs set ${fields.join(', ')}
         where id = $${values.length - 1} and household_id = $${values.length} and archived = false`,
        values
      );
      res.status(rowCount ? 200 : 404).json(rowCount ? { ok: true } : { error: 'not found' });
    } catch (e) {
      next(e);
    }
  });

  r.delete('/kantongs/:id', requireHouseholdCtx, async (req, res, next) => {
    try {
      const { rowCount } = await pool.query(
        'update kantongs set archived = true where id = $1 and household_id = $2 and archived = false',
        [req.params.id, req.household.id]
      );
      res.status(rowCount ? 204 : 404).end();
    } catch (e) {
      next(e);
    }
  });

  r.post('/kantong-logs', requireHouseholdCtx, async (req, res, next) => {
    try {
      const b = req.body ?? {};
      const householdId = req.household.id;
      if (!b.clientId || !b.kantongId || !b.occurredOn) return res.status(400).json({ error: 'clientId, kantongId, occurredOn required' });
      if (!(Number(b.amount) > 0)) return res.status(400).json({ error: 'amount must be positive' });
      const { rows: kRows } = await pool.query(
        'select id from kantongs where id = $1 and household_id = $2 and archived = false',
        [b.kantongId, householdId]
      );
      if (!kRows[0]) return res.status(404).json({ error: 'kantong not found' });
      const { rows } = await pool.query(
        `insert into kantong_logs (household_id, client_id, kantong_id, occurred_on, amount, description)
         values ($1, $2, $3, $4, $5, $6)
         on conflict (household_id, client_id) do update set updated_at = now()
         returning *`,
        [householdId, b.clientId, b.kantongId, b.occurredOn, Number(b.amount), String(b.description ?? '').slice(0, 240)]
      );
      res.status(201).json(toKantongLog(rows[0]));
    } catch (e) {
      next(e);
    }
  });

  r.delete('/kantong-logs/:id', requireHouseholdCtx, async (req, res, next) => {
    try {
      const { rowCount } = await pool.query(
        'update kantong_logs set deleted_at = now(), updated_at = now() where id = $1 and household_id = $2 and deleted_at is null',
        [req.params.id, req.household.id]
      );
      res.status(rowCount ? 204 : 404).end();
    } catch (e) {
      next(e);
    }
  });

  return r;
}
