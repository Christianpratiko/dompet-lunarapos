import { Router } from 'express';
import { money, monthStart, periodRange, shiftMonthKey, todayJakarta, validMonth } from '../db.mjs';
import { requireHousehold } from '../households.mjs';

const DEFAULT_MONTHS = 6;
const MAX_MONTHS = 24;

function parseMonths(raw) {
  if (raw === undefined || raw === '') return DEFAULT_MONTHS;
  const n = Number.parseInt(String(raw), 10);
  if (!Number.isFinite(n)) return DEFAULT_MONTHS;
  return Math.min(MAX_MONTHS, Math.max(1, n));
}

export function reportsRouter(pool) {
  const r = Router();
  const requireHouseholdCtx = requireHousehold(pool);

  /** Monthly plan vs actual totals across a range of budget periods. */
  r.get('/reports', requireHouseholdCtx, async (req, res, next) => {
    try {
      const householdId = req.household.id;
      const cycleStartDay = req.household.cycleStartDay;
      const rawEnd = req.query?.end;
      const end = rawEnd === undefined || rawEnd === '' ? todayJakarta().slice(0, 7) : String(rawEnd);
      if (!validMonth(end)) return res.status(400).json({ error: 'invalid_month' });
      const count = parseMonths(req.query?.months);
      const keys = [];
      for (let i = count - 1; i >= 0; i -= 1) keys.push(shiftMonthKey(end, -i));
      const ranges = keys.map((month) => ({ month, ...periodRange(month, cycleStartDay) }));
      const monthDates = keys.map(monthStart);

      const [plannedResult, actualResult] = await Promise.all([
        pool.query(
          `select to_char(bm.month, 'YYYY-MM') as month, c.id as category_id, c.name,
                  c.group_kind, bl.planned, c.sort_order
           from budget_lines bl
           join budget_months bm on bm.id = bl.budget_month_id
           join categories c on c.id = bl.category_id
           where bm.household_id = $1 and c.household_id = $1
             and bm.month = any($2::date[])`,
          [householdId, monthDates]
        ),
        pool.query(
          `with periods as (
             select * from unnest($2::text[], $3::date[], $4::date[]) as p(month, start_on, end_on)
           )
           select p.month, c.id as category_id, c.name, c.group_kind, sum(t.amount) as total
           from periods p
           join transactions t on t.household_id = $1 and t.deleted_at is null
             and t.occurred_on >= p.start_on and t.occurred_on < p.end_on
           join categories c on c.id = t.category_id and c.household_id = $1
           where c.group_kind in ('fixed', 'variable')
           group by p.month, c.id, c.name, c.group_kind`,
          [
            householdId,
            ranges.map((p) => p.month),
            ranges.map((p) => p.start),
            ranges.map((p) => p.end)
          ]
        )
      ]);

      const byMonth = new Map(
        keys.map((month) => [
          month,
          {
            month,
            income: 0,
            fixedPlanned: 0,
            fixedActual: 0,
            variablePlanned: 0,
            variableActual: 0,
            totalPlanned: 0,
            totalActual: 0,
            byCategory: new Map()
          }
        ])
      );

      const ensureCategory = (bucket, row) => {
        let entry = bucket.byCategory.get(row.category_id);
        if (!entry) {
          entry = {
            categoryId: row.category_id,
            name: row.name,
            group: row.group_kind,
            planned: 0,
            actual: 0,
            sortOrder: Number(row.sort_order) || 0
          };
          bucket.byCategory.set(row.category_id, entry);
        }
        return entry;
      };

      for (const row of plannedResult.rows) {
        const bucket = byMonth.get(row.month);
        if (!bucket) continue;
        const planned = money(row.planned);
        if (row.group_kind === 'income') {
          bucket.income += planned;
          continue;
        }
        if (row.group_kind === 'fixed') bucket.fixedPlanned += planned;
        else if (row.group_kind === 'variable') bucket.variablePlanned += planned;
        ensureCategory(bucket, row).planned = planned;
      }

      for (const row of actualResult.rows) {
        const bucket = byMonth.get(row.month);
        if (!bucket) continue;
        const actual = money(row.total);
        if (row.group_kind === 'fixed') bucket.fixedActual += actual;
        else if (row.group_kind === 'variable') bucket.variableActual += actual;
        ensureCategory(bucket, row).actual += actual;
      }

      const months = keys.map((month) => {
        const bucket = byMonth.get(month);
        bucket.totalPlanned = Math.round((bucket.fixedPlanned + bucket.variablePlanned) * 100) / 100;
        bucket.totalActual = Math.round((bucket.fixedActual + bucket.variableActual) * 100) / 100;
        const byCategory = [...bucket.byCategory.values()]
          .filter((c) => c.planned > 0 || c.actual > 0)
          .sort((a, b) => {
            if (a.group !== b.group) return a.group === 'fixed' ? -1 : 1;
            return a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);
          })
          .map(({ sortOrder: _sortOrder, ...rest }) => rest);
        return {
          month,
          income: bucket.income,
          fixedPlanned: bucket.fixedPlanned,
          fixedActual: bucket.fixedActual,
          variablePlanned: bucket.variablePlanned,
          variableActual: bucket.variableActual,
          totalPlanned: bucket.totalPlanned,
          totalActual: bucket.totalActual,
          byCategory
        };
      });

      res.json({ end, months });
    } catch (e) {
      next(e);
    }
  });

  return r;
}
