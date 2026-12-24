import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { requestOrigin, requireUser as makeRequireUser, userFromRequest } from './auth.mjs';
import { ensureBudgetMonth, isUuid, monthStart, todayJakarta } from './db.mjs';

const DEFAULT_ACCOUNT = 'Tunai';

const STARTER_PLAN = [
  ['income', 'Gaji'],
  ['fixed', 'Tempat Tinggal'],
  ['fixed', 'Langganan'],
  ['variable', 'Makan'],
  ['variable', 'Transportasi'],
  ['variable', 'Belanja']
];

/** Seeds the generic starter categories and zero plan for the current month, in one transaction on `client`. */
async function seedStarterPlan(client, householdId) {
  const month = todayJakarta().slice(0, 7);
  const groupKinds = [];
  const names = [];
  const sortOrders = [];
  const counts = new Map();
  for (const [group, name] of STARTER_PLAN) {
    const sortOrder = counts.get(group) ?? 0;
    counts.set(group, sortOrder + 1);
    groupKinds.push(group);
    names.push(name);
    sortOrders.push(sortOrder);
  }
  const { rows: cats } = await client.query(
    `insert into categories (household_id, group_kind, name, sort_order)
     select $1::uuid, v.group_kind, v.name, v.sort_order
     from unnest($2::text[], $3::text[], $4::int[]) as v(group_kind, name, sort_order)
     returning id`,
    [householdId, groupKinds, names, sortOrders]
  );
  const budgetMonthId = await ensureBudgetMonth(client, householdId, monthStart(month));
  await client.query(
    `insert into budget_lines (budget_month_id, category_id, planned)
     select $1::uuid, c, 0 from unnest($2::uuid[]) as c
     on conflict (budget_month_id, category_id) do update set planned = excluded.planned`,
    [budgetMonthId, cats.map((c) => c.id)]
  );
}

async function insertHousehold(client, userId, name) {
  const { rows: [h] } = await client.query(
    'insert into households (name) values ($1) returning id, name, cycle_start_day',
    [name]
  );
  await client.query(
    "insert into household_members (household_id, user_id, role) values ($1, $2, 'owner')",
    [h.id, userId]
  );
  await client.query(
    "insert into accounts (household_id, name, kind) values ($1, $2, 'cash')",
    [h.id, DEFAULT_ACCOUNT]
  );
  return h;
}

/** Returns the user's single household, or null when they have not created/joined one yet. */
export async function ensureUserHousehold(pool, user) {
  // One round trip: the membership and the user's active pointer come from the same row.
  const { rows: [membership] } = await pool.query(
    `select h.id, h.name, h.cycle_start_day, hm.role, u.active_household_id
     from household_members hm
     join households h on h.id = hm.household_id
     join users u on u.id = hm.user_id
     where hm.user_id = $1
     order by hm.joined_at, h.created_at
     limit 1`,
    [user.id]
  );

  if (!membership) {
    await pool.query('update users set active_household_id = null where id = $1 and active_household_id is not null', [
      user.id
    ]);
    return null;
  }

  if (membership.active_household_id !== membership.id) {
    await pool.query('update users set active_household_id = $1 where id = $2', [membership.id, user.id]);
  }
  return {
    id: membership.id,
    name: membership.name,
    role: membership.role,
    cycleStartDay: Number(membership.cycle_start_day) || 1
  };
}

/** Authenticates the user and resolves their active household for data routes. */
export function requireHousehold(pool) {
  return async (req, res, next) => {
    try {
      const user = await userFromRequest(pool, req);
      if (!user) return res.status(401).json({ error: 'unauthorized' });
      req.user = user;
      const household = await ensureUserHousehold(pool, user);
      if (!household) return res.status(409).json({ error: 'no_household' });
      req.household = household;
      next();
    } catch (e) {
      next(e);
    }
  };
}

export function householdsRouter(pool) {
  const r = Router();
  const requireUser = makeRequireUser(pool);

  /** The single household the user belongs to (at most one), with members. */
  r.get('/households', requireUser, async (req, res, next) => {
    try {
      const active = await ensureUserHousehold(pool, req.user);
      const { rows } = await pool.query(
        `select h.id, h.name, h.cycle_start_day, hm.role
         from household_members hm join households h on h.id = hm.household_id
         where hm.user_id = $1
         order by hm.joined_at, h.created_at`,
        [req.user.id]
      );
      const ids = rows.map((row) => row.id);
      const { rows: memberRows } = ids.length
        ? await pool.query(
            `select hm.household_id, u.id, u.name, u.email, u.picture, hm.role
             from household_members hm join users u on u.id = hm.user_id
             where hm.household_id = any($1::uuid[])
             order by hm.joined_at`,
            [ids]
          )
        : { rows: [] };
      const membersBy = new Map();
      for (const m of memberRows) {
        if (!membersBy.has(m.household_id)) membersBy.set(m.household_id, []);
        membersBy.get(m.household_id).push({
          id: m.id,
          name: m.name,
          email: m.email,
          picture: m.picture,
          role: m.role
        });
      }
      res.json({
        activeId: active?.id ?? null,
        households: rows.map((h) => ({
          id: h.id,
          name: h.name,
          role: h.role,
          cycleStartDay: Number(h.cycle_start_day) || 1,
          members: membersBy.get(h.id) ?? []
        }))
      });
    } catch (e) {
      next(e);
    }
  });

  r.post('/households', requireUser, async (req, res, next) => {
    const name = String(req.body?.name ?? '').trim().slice(0, 80) || 'Keluarga Baru';
    const client = await pool.connect();
    try {
      await client.query('begin');
      const { rows: existing } = await client.query(
        'select 1 from household_members where user_id = $1 limit 1',
        [req.user.id]
      );
      if (existing[0]) {
        await client.query('rollback');
        return res.status(409).json({ error: 'already_in_household' });
      }
      const h = await insertHousehold(client, req.user.id, name);
      if (req.body?.starterPlan === true) await seedStarterPlan(client, h.id);
      await client.query('update users set active_household_id = $1 where id = $2', [h.id, req.user.id]);
      await client.query('commit');
      res.status(201).json({ id: h.id, name: h.name, role: 'owner', cycleStartDay: Number(h.cycle_start_day) || 1 });
    } catch (e) {
      await client.query('rollback');
      if (e.code === '23505') return res.status(409).json({ error: 'already_in_household' });
      next(e);
    } finally {
      client.release();
    }
  });

  r.patch('/households/:id', requireUser, async (req, res, next) => {
    try {
      if (!isUuid(req.params.id)) return res.status(404).json({ error: 'not found' });
      const body = req.body ?? {};
      const hasName = body.name !== undefined;
      const hasCycle = body.cycleStartDay !== undefined;
      if (!hasName && !hasCycle) return res.status(400).json({ error: 'nothing_to_update' });

      const sets = [];
      const params = [];
      if (hasName) {
        const name = String(body.name ?? '').trim().slice(0, 80);
        if (!name) return res.status(400).json({ error: 'name required' });
        params.push(name);
        sets.push(`name = $${params.length}`);
      }
      if (hasCycle) {
        const cycle = Number(body.cycleStartDay);
        if (!Number.isInteger(cycle) || cycle < 1 || cycle > 31) {
          return res.status(400).json({ error: 'invalid_cycle_day' });
        }
        params.push(cycle);
        sets.push(`cycle_start_day = $${params.length}`);
      }

      params.push(req.params.id, req.user.id);
      const { rows } = await pool.query(
        `update households h set ${sets.join(', ')}
         where h.id = $${params.length - 1} and exists (
           select 1 from household_members hm where hm.household_id = h.id and hm.user_id = $${params.length}
         )
         returning h.name, h.cycle_start_day`,
        params
      );
      if (!rows[0]) return res.status(404).json({ error: 'not found' });
      res.json({ ok: true, name: rows[0].name, cycleStartDay: Number(rows[0].cycle_start_day) || 1 });
    } catch (e) {
      next(e);
    }
  });

  /** Owner removes another member from the household. */
  r.delete('/households/:id/members/:userId', requireUser, async (req, res, next) => {
    if (!isUuid(req.params.id) || !isUuid(req.params.userId)) {
      return res.status(404).json({ error: 'not_found' });
    }
    const client = await pool.connect();
    try {
      await client.query('begin');
      const { id: householdId, userId: targetId } = req.params;
      if (targetId === req.user.id) {
        await client.query('rollback');
        return res.status(400).json({ error: 'use_leave' });
      }
      const { rows: [requester] } = await client.query(
        'select role from household_members where household_id = $1 and user_id = $2',
        [householdId, req.user.id]
      );
      if (!requester) {
        await client.query('rollback');
        return res.status(404).json({ error: 'not_found' });
      }
      if (requester.role !== 'owner') {
        await client.query('rollback');
        return res.status(403).json({ error: 'owner_only' });
      }
      const { rows: [target] } = await client.query(
        'select role from household_members where household_id = $1 and user_id = $2 for update',
        [householdId, targetId]
      );
      if (!target) {
        await client.query('rollback');
        return res.status(404).json({ error: 'member_not_found' });
      }
      if (target.role === 'owner') {
        await client.query('rollback');
        return res.status(400).json({ error: 'cannot_remove_owner' });
      }

      await client.query('delete from household_members where household_id = $1 and user_id = $2', [
        householdId,
        targetId
      ]);
      await client.query('update users set active_household_id = null where id = $1 and active_household_id = $2', [
        targetId,
        householdId
      ]);
      await client.query('commit');
      res.json({ ok: true });
    } catch (e) {
      await client.query('rollback');
      next(e);
    } finally {
      client.release();
    }
  });

  /** Member leaves a household; an owner leaving promotes the earliest other member. */
  r.post('/households/:id/leave', requireUser, async (req, res, next) => {
    if (!isUuid(req.params.id)) return res.status(404).json({ error: 'not_member' });
    const client = await pool.connect();
    try {
      await client.query('begin');
      const householdId = req.params.id;
      const userId = req.user.id;
      const { rows: [membership] } = await client.query(
        'select role from household_members where household_id = $1 and user_id = $2 for update',
        [householdId, userId]
      );
      if (!membership) {
        await client.query('rollback');
        return res.status(404).json({ error: 'not_member' });
      }

      const { rows: [{ count }] } = await client.query(
        'select count(*)::int as count from household_members where household_id = $1',
        [householdId]
      );
      if (membership.role === 'owner' && count <= 1) {
        await client.query('rollback');
        return res.status(409).json({ error: 'cannot_leave_only_member' });
      }

      await client.query('delete from household_members where household_id = $1 and user_id = $2', [
        householdId,
        userId
      ]);

      if (membership.role === 'owner') {
        const { rows: owners } = await client.query(
          "select 1 from household_members where household_id = $1 and role = 'owner' limit 1",
          [householdId]
        );
        if (!owners[0]) {
          await client.query(
            `update household_members set role = 'owner'
             where household_id = $1 and user_id = (
               select user_id from household_members
               where household_id = $1
               order by joined_at, user_id
               limit 1
             )`,
            [householdId]
          );
        }
      }

      await client.query('update users set active_household_id = null where id = $1', [userId]);
      await client.query('commit');
      res.json({ ok: true, activeHouseholdId: null });
    } catch (e) {
      await client.query('rollback');
      next(e);
    } finally {
      client.release();
    }
  });

  /** Owner permanently deletes the household and all of its budget data. */
  r.delete('/households/:id', requireUser, async (req, res, next) => {
    if (!isUuid(req.params.id)) return res.status(404).json({ error: 'not_found' });
    const client = await pool.connect();
    try {
      await client.query('begin');
      // Users outside the household may still point their default at one of its accounts.
      await client.query(
        `update users set default_account_id = null
         where default_account_id in (select id from accounts where household_id = $1)`,
        [req.params.id]
      );
      const { rows: [membership] } = await client.query(
        'select role from household_members where household_id = $1 and user_id = $2 for update',
        [req.params.id, req.user.id]
      );
      if (!membership) {
        await client.query('rollback');
        return res.status(404).json({ error: 'not_found' });
      }
      if (membership.role !== 'owner') {
        await client.query('rollback');
        return res.status(403).json({ error: 'owner_only' });
      }
      await client.query('delete from households where id = $1', [req.params.id]);
      await client.query('commit');
      res.status(204).end();
    } catch (e) {
      await client.query('rollback');
      next(e);
    } finally {
      client.release();
    }
  });

  /** Creates a one-time invite link for a household the user belongs to. */
  r.post('/households/:id/invites', requireUser, async (req, res, next) => {
    try {
      if (!isUuid(req.params.id)) return res.status(404).json({ error: 'not found' });
      const { rows: memberRows } = await pool.query(
        'select 1 from household_members where household_id = $1 and user_id = $2',
        [req.params.id, req.user.id]
      );
      if (!memberRows[0]) return res.status(404).json({ error: 'not found' });

      const token = randomBytes(24).toString('base64url');
      const { rows: [invite] } = await pool.query(
        `insert into household_invites (token, household_id, created_by, expires_at)
         values ($1, $2, $3, now() + interval '7 days')
         returning token, expires_at`,
        [token, req.params.id, req.user.id]
      );
      res.status(201).json({
        token: invite.token,
        path: `/invite/${invite.token}`,
        url: `${requestOrigin(req)}/invite/${invite.token}`,
        expiresAt: invite.expires_at
      });
    } catch (e) {
      next(e);
    }
  });

  /** Public preview of an invite link before accepting it. */
  r.get('/invites/:token', async (req, res, next) => {
    try {
      const { rows: [invite] } = await pool.query(
        `select i.token, i.expires_at, i.accepted_at, h.name as household_name
         from household_invites i join households h on h.id = i.household_id
         where i.token = $1`,
        [req.params.token]
      );
      if (!invite) return res.json({ valid: false, reason: 'not_found' });
      if (invite.accepted_at) {
        return res.json({ valid: false, reason: 'used', householdName: invite.household_name });
      }
      if (new Date(invite.expires_at).getTime() <= Date.now()) {
        return res.json({ valid: false, reason: 'expired', householdName: invite.household_name });
      }
      res.json({ valid: true, householdName: invite.household_name, expiresAt: invite.expires_at });
    } catch (e) {
      next(e);
    }
  });

  /** Accepts a one-time invite and switches the user into that household. */
  r.post('/invites/:token/accept', requireUser, async (req, res, next) => {
    const client = await pool.connect();
    try {
      await client.query('begin');
      const { rows: [invite] } = await client.query(
        `select i.token, i.household_id, i.expires_at, i.accepted_at, h.name, h.cycle_start_day
         from household_invites i join households h on h.id = i.household_id
         where i.token = $1
         for update of i`,
        [req.params.token]
      );
      if (!invite) {
        await client.query('rollback');
        return res.status(404).json({ error: 'invite_not_found' });
      }
      if (invite.accepted_at) {
        await client.query('rollback');
        return res.status(409).json({ error: 'invite_used' });
      }
      if (new Date(invite.expires_at).getTime() <= Date.now()) {
        await client.query('rollback');
        return res.status(410).json({ error: 'invite_expired' });
      }

      const { rows: [existing] } = await client.query(
        'select household_id from household_members where user_id = $1',
        [req.user.id]
      );
      if (existing && existing.household_id !== invite.household_id) {
        await client.query('rollback');
        return res.status(409).json({ error: 'already_in_household' });
      }

      if (!existing) {
        await client.query(
          `insert into household_members (household_id, user_id, role)
           values ($1, $2, 'member')`,
          [invite.household_id, req.user.id]
        );
      }
      await client.query(
        'update household_invites set accepted_at = coalesce(accepted_at, now()), accepted_by = $2 where token = $1',
        [invite.token, req.user.id]
      );
      await client.query('update users set active_household_id = $1 where id = $2', [
        invite.household_id,
        req.user.id
      ]);
      await client.query('commit');
      res.json({
        ok: true,
        household: {
          id: invite.household_id,
          name: invite.name,
          cycleStartDay: Number(invite.cycle_start_day) || 1
        }
      });
    } catch (e) {
      await client.query('rollback');
      if (e.code === '23505') return res.status(409).json({ error: 'already_in_household' });
      next(e);
    } finally {
      client.release();
    }
  });

  return r;
}
