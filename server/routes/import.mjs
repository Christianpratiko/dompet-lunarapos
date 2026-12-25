import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { isUuid, validDate } from '../db.mjs';
import { requireHousehold, requireEditor } from '../households.mjs';
import { publish } from '../events.mjs';

const MAX_NOTE_CHARS = 500;

/** RFC4180 parser: quoted fields, doubled quotes, embedded newlines, CRLF/LF/CR. */
function parseCsvRecords(text) {
  const src = String(text ?? '').replace(/^\uFEFF/, '');
  const records = [];
  let cells = [];
  let field = '';
  let inQuotes = false;
  let started = false;
  let line = 1;
  let recordLine = 1;

  const endRecord = () => {
    cells.push(field);
    field = '';
    if (cells.some((c) => c !== '')) records.push({ line: recordLine, cells });
    cells = [];
    started = false;
  };

  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === '\n') line += 1;
        field += ch;
      }
      continue;
    }
    if (ch === '"' && field === '') {
      inQuotes = true;
      started = true;
    } else if (ch === ',') {
      cells.push(field);
      field = '';
      started = true;
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      endRecord();
      line += 1;
      recordLine = line;
    } else {
      field += ch;
      started = true;
    }
  }
  if (started || field !== '' || cells.length > 0) endRecord();
  return records;
}

const HEADER_ALIASES = {
  date: ['tanggal', 'date'],
  account: ['rekening', 'account'],
  category: ['kategori', 'category'],
  note: ['catatan', 'note'],
  amount: ['nominal', 'amount']
};

function mapHeader(cells) {
  const normalized = cells.map((c) => c.trim().toLowerCase());
  const indexes = {};
  for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
    indexes[key] = normalized.findIndex((h) => aliases.includes(h));
  }
  return indexes;
}

function parseAmount(raw) {
  let s = String(raw ?? '').trim().replace(/\u00a0/g, ' ');
  if (!s) return { ok: false, value: 0 };
  s = s.replace(/^rp\.?\s*/i, '').replace(/\s+/g, '');
  if (!s) return { ok: false, value: 0 };
  let normalized;
  const hasDot = s.includes('.');
  const hasComma = s.includes(',');
  if (hasDot && hasComma) {
    normalized = s.replace(/\./g, '').replace(',', '.');
  } else if (hasComma) {
    normalized = s.replace(',', '.');
  } else if (hasDot) {
    normalized = /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : s;
  } else {
    normalized = s;
  }
  if (!/^\d+(\.\d+)?$/.test(normalized)) return { ok: false, value: 0 };
  const value = Number(normalized);
  if (!Number.isFinite(value) || value <= 0) return { ok: false, value: 0 };
  return { ok: true, value: Math.round(value * 100) / 100 };
}

function parseDate(raw) {
  const s = String(raw ?? '').trim();
  const m = /^(\d{4})[-/](\d{2})[-/](\d{2})$/.exec(s);
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}`;
  return validDate(iso) ? iso : null;
}

function duplicateKey(date, amount, accountId, note, categoryId) {
  return `${date}|${Number(amount).toFixed(2)}|${accountId}|${String(note ?? '').trim().toLowerCase()}|${categoryId ?? ''}`;
}

class CsvError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

async function buildPreview(pool, householdId, csv, accountId) {
  if (typeof csv !== 'string' || !csv.trim()) throw new CsvError('empty_csv');
  const records = parseCsvRecords(csv);
  if (records.length === 0) throw new CsvError('empty_csv');
  const header = mapHeader(records[0].cells);
  if (header.date < 0 || header.amount < 0 || header.account < 0) throw new CsvError('invalid_csv');
  const dataRecords = records.slice(1);
  if (dataRecords.length === 0) throw new CsvError('empty_csv');

  const accounts = (
    await pool.query(
      'select id, name from accounts where household_id = $1 and archived = false order by name',
      [householdId]
    )
  ).rows;
  const categories = (
    await pool.query(
      'select id, name, group_kind from categories where household_id = $1 and archived = false order by sort_order, name',
      [householdId]
    )
  ).rows;
  let fallbackAccount = null;
  if (accountId !== undefined && accountId !== null && accountId !== '') {
    if (!isUuid(String(accountId))) throw new CsvError('invalid_account');
    fallbackAccount = accounts.find((a) => a.id === accountId) ?? null;
    if (!fallbackAccount) throw new CsvError('invalid_account');
  }
  const accountByName = new Map(accounts.map((a) => [a.name.trim().toLowerCase(), a]));
  const categoryByName = new Map();
  for (const c of categories) {
    const key = c.name.trim().toLowerCase();
    if (!categoryByName.has(key)) categoryByName.set(key, c);
  }

  const cellAt = (cells, idx) => (idx >= 0 ? String(cells[idx] ?? '').trim() : '');
  const rows = [];

  for (const record of dataRecords) {
    const cells = record.cells;
    const rawDate = cellAt(cells, header.date);
    const rawAccount = cellAt(cells, header.account);
    const rawCategory = cellAt(cells, header.category);
    const rawNote = cellAt(cells, header.note);
    const rawAmount = cellAt(cells, header.amount);

    const parsedDate = parseDate(rawDate);
    const parsedAmount = parseAmount(rawAmount);
    const note = rawNote.slice(0, MAX_NOTE_CHARS);

    let account = null;
    let accountError = '';
    if (rawAccount) account = accountByName.get(rawAccount.toLowerCase()) ?? null;
    if (!account) account = fallbackAccount;
    if (!account) accountError = 'Rekening tidak ditemukan';

    let category = null;
    let categoryError = '';
    if (rawCategory) {
      const found = categoryByName.get(rawCategory.toLowerCase()) ?? null;
      if (found?.group_kind === 'income') categoryError = 'Kategori pemasukan tidak bisa dipakai';
      else category = found;
    }

    let error = '';
    if (!parsedDate) error = 'Tanggal tidak valid';
    else if (!parsedAmount.ok) error = 'Nominal tidak valid';
    else if (accountError) error = accountError;
    else if (categoryError) error = categoryError;

    rows.push({
      line: record.line,
      date: parsedDate ?? rawDate,
      amount: parsedAmount.ok ? parsedAmount.value : 0,
      account: account?.name ?? rawAccount,
      accountId: account?.id ?? null,
      category: category?.name ?? rawCategory,
      categoryId: category?.id ?? null,
      note,
      status: error ? 'error' : 'ok',
      ...(error ? { error } : {})
    });
  }

  const validDates = rows.filter((r) => r.status === 'ok').map((r) => r.date).sort();
  const existingKeys = new Set();
  if (validDates.length > 0) {
    const { rows: existingRows } = await pool.query(
      `select to_char(occurred_on, 'YYYY-MM-DD') as occurred_on, amount, account_id,
              lower(coalesce(note, '')) as note_key, category_id
       from transactions
       where household_id = $1 and deleted_at is null
         and occurred_on >= $2::date and occurred_on <= $3::date`,
      [householdId, validDates[0], validDates[validDates.length - 1]]
    );
    for (const row of existingRows) {
      existingKeys.add(
        duplicateKey(row.occurred_on, row.amount, row.account_id, row.note_key, row.category_id)
      );
    }
  }

  const csvKeys = new Set();
  for (const row of rows) {
    if (row.status === 'error') continue;
    const key = duplicateKey(row.date, row.amount, row.accountId, row.note, row.categoryId);
    if (existingKeys.has(key) || csvKeys.has(key)) {
      row.status = 'duplicate';
    } else {
      csvKeys.add(key);
    }
  }

  const summary = {
    total: rows.length,
    ok: rows.filter((r) => r.status === 'ok').length,
    errors: rows.filter((r) => r.status === 'error').length,
    duplicates: rows.filter((r) => r.status === 'duplicate').length
  };
  return { rows, summary };
}

export function importRouter(pool) {
  const r = Router();
  const requireHouseholdCtx = requireHousehold(pool);

  r.post('/preview', requireHouseholdCtx, requireEditor, async (req, res, next) => {
    try {
      const preview = await buildPreview(pool, req.household.id, req.body?.csv, req.body?.accountId);
      res.json(preview);
    } catch (e) {
      if (e instanceof CsvError) return res.status(400).json({ error: e.code });
      next(e);
    }
  });

  r.post('/', requireHouseholdCtx, requireEditor, async (req, res, next) => {
    try {
      const householdId = req.household.id;
      const preview = await buildPreview(pool, householdId, req.body?.csv, req.body?.accountId);
      const okRows = preview.rows.filter((row) => row.status === 'ok');
      let imported = 0;
      if (okRows.length > 0) {
        const client = await pool.connect();
        try {
          await client.query('begin');
          const payload = okRows.map((row) => ({
            client_id: randomUUID(),
            occurred_on: row.date,
            amount: row.amount,
            account_id: row.accountId,
            category_id: row.categoryId,
            note: row.note || null
          }));
          const result = await client.query(
            `insert into transactions (household_id, client_id, occurred_on, amount, account_id, category_id, note, created_by)
             select $1::uuid, v.client_id, v.occurred_on, v.amount, v.account_id, v.category_id, v.note, $2::uuid
             from json_to_recordset($3::json) as v(client_id uuid, occurred_on date, amount numeric, account_id uuid, category_id uuid, note text)`,
            [householdId, req.user.id, JSON.stringify(payload)]
          );
          imported = result.rowCount ?? payload.length;
          await client.query('commit');
        } catch (e) {
          await client.query('rollback').catch(() => {});
          throw e;
        } finally {
          client.release();
        }
        publish(householdId, 'import');
      }
      res.json({ imported, skipped: preview.summary.total - imported });
    } catch (e) {
      if (e instanceof CsvError) return res.status(400).json({ error: e.code });
      next(e);
    }
  });

  return r;
}
