import { Router } from 'express';
import { randomBytes, randomUUID } from 'node:crypto';
import { requestOrigin, requireUser as makeRequireUser, userFromRequest } from './auth.mjs';
import { ensureBudgetMonth, isUuid, monthStart, todayJakarta } from './db.mjs';
import { publish } from './events.mjs';

const DEFAULT_ACCOUNT = 'Tunai';

// Unambiguous uppercase alphabet for short invite codes (no 0/O, 1/I/L).
const INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const INVITE_CODE_LENGTH = 10;

/** 10-char code from 32 uniform symbols (~50 bits): short enough to type, hard to guess. */
function makeInviteToken() {
  const bytes = randomBytes(INVITE_CODE_LENGTH);
  let code = '';
  for (const b of bytes) code += INVITE_ALPHABET[b % INVITE_ALPHABET.length];
  return code;
}

/** All spellings accepted for a code: raw, trimmed/no separators, uppercase. */
function inviteTokenCandidates(raw) {
  const exact = String(raw ?? '');
  const cleaned = exact.trim().replace(/[\s-]+/g, '');
  return [...new Set([exact, cleaned, cleaned.toUpperCase()].filter(Boolean))];
}

const SAMPLE_ACCOUNTS = [
  { name: 'Bank', kind: 'bank', color: 'blue' },
  { name: 'E-wallet', kind: 'ewallet', color: 'teal' },
  { name: 'Tabungan', kind: 'savings', color: 'violet' }
];

const SAMPLE_CATEGORIES = [
  { group_kind: 'income', name: 'Gaji', sort_order: 0, planned: 8500000 },
  { group_kind: 'fixed', name: 'Tempat Tinggal', sort_order: 0, planned: 2500000 },
  { group_kind: 'fixed', name: 'Listrik & Air', sort_order: 1, planned: 450000 },
  { group_kind: 'fixed', name: 'Internet', sort_order: 2, planned: 350000 },
  { group_kind: 'fixed', name: 'Langganan', sort_order: 3, planned: 150000 },
  { group_kind: 'variable', name: 'Makan', sort_order: 0, planned: 1800000 },
  { group_kind: 'variable', name: 'Transportasi', sort_order: 1, planned: 600000 },
  { group_kind: 'variable', name: 'Belanja', sort_order: 2, planned: 1000000 },
  { group_kind: 'variable', name: 'Hiburan', sort_order: 3, planned: 400000 },
  { group_kind: 'variable', name: 'Kesehatan', sort_order: 4, planned: 300000 },
  { group_kind: 'variable', name: 'Pendidikan', sort_order: 5, planned: 250000 }
];

const SAMPLE_ALLOCATIONS = [
  { account: 'Tunai', allocation: 1500000 },
  { account: 'Bank', allocation: 4500000 },
  { account: 'E-wallet', allocation: 1000000 },
  { account: 'Tabungan', allocation: 800000 }
];

// [day of month, account, category, amount, note]
const SAMPLE_TRANSACTIONS = [
  [2, 'Bank', 'Tempat Tinggal', 2500000, 'Sewa rumah'],
  [3, 'Tunai', 'Makan', 350000, 'Belanja dapur bulanan'],
  [4, 'E-wallet', 'Makan', 45000, 'Kopi'],
  [4, 'E-wallet', 'Transportasi', 25000, 'Ojek online'],
  [5, 'Bank', 'Listrik & Air', 420000, 'Token listrik'],
  [5, 'Bank', 'Internet', 350000, 'Wifi bulanan'],
  [6, 'Bank', 'Langganan', 54000, 'Musik streaming'],
  [6, 'E-wallet', 'Makan', 52000, 'Makan siang'],
  [7, 'Bank', 'Transportasi', 300000, 'Bensin'],
  [8, 'Bank', 'Langganan', 99000, 'Film streaming'],
  [9, 'Bank', 'Belanja', 350000, 'Baju anak'],
  [10, 'Tunai', 'Makan', 280000, 'Pasar mingguan'],
  [12, 'E-wallet', 'Transportasi', 30000, 'Kereta'],
  [13, 'Tunai', 'Hiburan', 120000, 'Nonton bioskop'],
  [15, 'Tabungan', 'Pendidikan', 150000, 'Buku sekolah'],
  [16, 'Bank', 'Belanja', 240000, 'Perlengkapan rumah'],
  [18, 'E-wallet', 'Makan', 68000, 'Makan malam'],
  [20, 'Bank', 'Kesehatan', 180000, 'Vitamin'],
  [22, 'Tunai', 'Transportasi', 45000, 'Taksi'],
  [24, 'Bank', 'Hiburan', 150000, 'Konser'],
  [26, 'Tunai', 'Makan', 210000, 'Belanja pasar'],
  [28, 'Tabungan', 'Pendidikan', 100000, 'Kursus anak']
];

/** Seeds a full example month (accounts, categories, plan, allocations, transactions) in a handful of batched statements. */
async function seedSampleData(client, householdId) {
  const today = todayJakarta();
  const month = today.slice(0, 7);
  const todayDay = Number(today.slice(8, 10));
  const budgetMonthId = await ensureBudgetMonth(client, householdId, monthStart(month));

  const { rows: insertedAccounts } = await client.query(
    `insert into accounts (household_id, name, kind, color)
     select $1::uuid, v.name, v.kind, v.color
     from json_to_recordset($2::json) as v(name text, kind text, color text)
     returning name, id`,
    [householdId, JSON.stringify(SAMPLE_ACCOUNTS)]
  );
  const { rows: [defaultAccount] } = await client.query(
    "select id from accounts where household_id = $1 and name = $2 and archived = false limit 1",
    [householdId, DEFAULT_ACCOUNT]
  );
  const accountIds = new Map(insertedAccounts.map((a) => [a.name, a.id]));
  if (defaultAccount) accountIds.set(DEFAULT_ACCOUNT, defaultAccount.id);

  const { rows: insertedCats } = await client.query(
    `insert into categories (household_id, group_kind, name, sort_order)
     select $1::uuid, v.group_kind, v.name, v.sort_order
     from json_to_recordset($2::json) as v(group_kind text, name text, sort_order int)
     returning name, id`,
    [householdId, JSON.stringify(SAMPLE_CATEGORIES.map(({ group_kind, name, sort_order }) => ({ group_kind, name, sort_order })))]
  );
  const categoryIds = new Map(insertedCats.map((c) => [c.name, c.id]));

  await client.query(
    `insert into budget_lines (budget_month_id, category_id, planned)
     select $1::uuid, v.category_id, v.planned
     from unnest($2::uuid[], $3::numeric[]) as v(category_id, planned)
     on conflict (budget_month_id, category_id) do update set planned = excluded.planned`,
    [
      budgetMonthId,
      SAMPLE_CATEGORIES.map((c) => categoryIds.get(c.name)),
      SAMPLE_CATEGORIES.map((c) => c.planned)
    ]
  );

  await client.query(
    `insert into account_budgets (household_id, account_id, budget_month_id, allocation)
     select $1::uuid, v.account_id, $2::uuid, v.allocation
     from unnest($3::uuid[], $4::numeric[]) as v(account_id, allocation)
     on conflict (account_id, budget_month_id) do update set allocation = excluded.allocation`,
    [
      householdId,
      budgetMonthId,
      SAMPLE_ALLOCATIONS.map((a) => accountIds.get(a.account)),
      SAMPLE_ALLOCATIONS.map((a) => a.allocation)
    ]
  );

  const txRows = SAMPLE_TRANSACTIONS.map(([day, account, category, amount, note]) => ({
    client_id: randomUUID(),
    occurred_on: `${month}-${String(Math.min(day, todayDay)).padStart(2, '0')}`,
    amount,
    account_id: accountIds.get(account),
    category_id: categoryIds.get(category),
    note
  }));
  await client.query(
    `insert into transactions (household_id, client_id, occurred_on, amount, account_id, category_id, note)
     select $1::uuid, v.client_id, v.occurred_on, v.amount, v.account_id, v.category_id, v.note
     from json_to_recordset($2::json) as v(client_id uuid, occurred_on date, amount numeric, account_id uuid, category_id uuid, note text)`,
    [householdId, JSON.stringify(txRows)]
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
    `select h.id, h.name, h.cycle_start_day, hm.role, u.active_household_id,
            (select count(*)::int from household_members m where m.household_id = hm.household_id) as member_count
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
    cycleStartDay: Number(membership.cycle_start_day) || 1,
    memberCount: Number(membership.member_count) || 0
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

/** Rejects viewers on data-mutating routes; owners and editors may write. */
export function requireEditor(req, res, next) {
  if (req.household?.role === 'viewer') return res.status(403).json({ error: 'read_only' });
  next();
}

/** Rejects anyone who is not the household owner. */
export function requireOwner(req, res, next) {
  if (req.household?.role !== 'owner') return res.status(403).json({ error: 'owner_only' });
  next();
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
          memberCount: (membersBy.get(h.id) ?? []).length,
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
      if (req.body?.sampleData === true) await seedSampleData(client, h.id);
      await client.query('update users set active_household_id = $1 where id = $2', [h.id, req.user.id]);
      await client.query('commit');
      publish(h.id, 'household');
      res.status(201).json({ id: h.id, name: h.name, role: 'owner', cycleStartDay: Number(h.cycle_start_day) || 1, memberCount: 1 });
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
      const { rows: [requester] } = await pool.query(
        'select role from household_members where household_id = $1 and user_id = $2',
        [req.params.id, req.user.id]
      );
      if (!requester) return res.status(404).json({ error: 'not found' });
      if (requester.role !== 'owner') return res.status(403).json({ error: 'owner_only' });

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
      publish(req.params.id, 'household');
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
      publish(householdId, 'member');
      res.json({ ok: true });
    } catch (e) {
      await client.query('rollback');
      next(e);
    } finally {
      client.release();
    }
  });

  /** Owner changes a member's role between editor and viewer. */
  r.patch('/households/:id/members/:userId', requireUser, async (req, res, next) => {
    if (!isUuid(req.params.id) || !isUuid(req.params.userId)) {
      return res.status(404).json({ error: 'not_found' });
    }
    const role = req.body?.role;
    if (role !== 'editor' && role !== 'viewer') return res.status(400).json({ error: 'invalid_role' });
    const householdId = req.params.id;
    const client = await pool.connect();
    try {
      await client.query('begin');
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
        [householdId, req.params.userId]
      );
      if (!target) {
        await client.query('rollback');
        return res.status(404).json({ error: 'member_not_found' });
      }
      if (target.role === 'owner') {
        await client.query('rollback');
        return res.status(400).json({ error: 'cannot_change_owner' });
      }
      await client.query(
        'update household_members set role = $3 where household_id = $1 and user_id = $2',
        [householdId, req.params.userId, role]
      );
      await client.query('commit');
      publish(householdId, 'member');
      res.json({ ok: true, role });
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
      publish(householdId, 'member');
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
      publish(req.params.id, 'household');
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
        'select role from household_members where household_id = $1 and user_id = $2',
        [req.params.id, req.user.id]
      );
      if (!memberRows[0]) return res.status(404).json({ error: 'not found' });
      if (memberRows[0].role !== 'owner') return res.status(403).json({ error: 'owner_only' });

      const inviteRole = req.body?.role === undefined ? 'editor' : req.body.role;
      if (inviteRole !== 'editor' && inviteRole !== 'viewer') {
        return res.status(400).json({ error: 'invalid_role' });
      }

      let invite;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const token = makeInviteToken();
        try {
          ({ rows: [invite] } = await pool.query(
            `insert into household_invites (token, household_id, created_by, expires_at, role)
             values ($1, $2, $3, now() + interval '7 days', $4)
             returning token, expires_at, role`,
            [token, req.params.id, req.user.id, inviteRole]
          ));
          break;
        } catch (e) {
          if (e.code !== '23505') throw e;
        }
      }
      if (!invite) return res.status(500).json({ error: 'invite_conflict' });
      res.status(201).json({
        token: invite.token,
        path: `/invite/${invite.token}`,
        url: `${requestOrigin(req)}/invite/${invite.token}`,
        expiresAt: invite.expires_at,
        role: invite.role
      });
    } catch (e) {
      next(e);
    }
  });

  /** Public preview of an invite link before accepting it. */
  r.get('/invites/:token', async (req, res, next) => {
    try {
      const candidates = inviteTokenCandidates(req.params.token);
      const { rows: [invite] } = await pool.query(
        `select i.token, i.expires_at, i.accepted_at, h.name as household_name
         from household_invites i join households h on h.id = i.household_id
         where i.token = any($1::text[])
         limit 1`,
        [candidates]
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
      const candidates = inviteTokenCandidates(req.params.token);
      const { rows: [invite] } = await client.query(
        `select i.token, i.household_id, i.expires_at, i.accepted_at, i.role, h.name, h.cycle_start_day
         from household_invites i join households h on h.id = i.household_id
         where i.token = any($1::text[])
         for update of i`,
        [candidates]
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
        const memberRole = invite.role === 'viewer' ? 'viewer' : 'editor';
        await client.query(
          `insert into household_members (household_id, user_id, role)
           values ($1, $2, $3)`,
          [invite.household_id, req.user.id, memberRole]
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
      publish(invite.household_id, 'member');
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
