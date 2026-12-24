const plain = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });

/** Number only, no currency prefix: 1.300.000 */
export function formatNumber(n: number): string {
  return plain.format(Math.round(n || 0));
}

/** Keeps only decimal digits. */
export function onlyDigits(raw: string): string {
  return raw.replace(/\D/g, '');
}

/** Accepts "1.300.000", "1300000", "1,3jt", "50rb". Returns integer rupiah. */
export function parseAmount(input: string): number {
  const s = input.trim().toLowerCase().replace(/\s/g, '');
  if (!s) return 0;
  const mult = s.endsWith('jt') ? 1_000_000 : s.endsWith('rb') || s.endsWith('k') ? 1_000 : 1;
  const num = s
    .replace(/jt$|rb$|k$/, '')
    .replace(/\./g, '')
    .replace(',', '.');
  const v = Number(num);
  return Number.isFinite(v) ? Math.round(v * mult) : 0;
}

/** YYYY-MM-DD of today, local time. */
export function todayISO(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function currentMonth(d = new Date()): string {
  return todayISO(d).slice(0, 7);
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
}

function isoDate(y: number, m: number, day: number): string {
  const last = new Date(y, m, 0).getDate();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${y}-${pad(m)}-${pad(Math.min(day, last))}`;
}

/** Inclusive start and exclusive end of a budget period. */
export function periodBounds(month: string, cycleStartDay = 1): { start: string; end: string } {
  const [y, m] = month.split('-').map(Number);
  const day = Number.isInteger(cycleStartDay) ? Math.min(31, Math.max(1, cycleStartDay)) : 1;
  const next = new Date(y, m, 1);
  const nextY = next.getFullYear();
  const nextM = next.getMonth() + 1;
  return { start: isoDate(y, m, day), end: isoDate(nextY, nextM, day) };
}

/** YYYY-MM period key containing the given date. */
export function periodOf(iso: string, cycleStartDay = 1): string {
  const calendarMonth = iso.slice(0, 7);
  const { start } = periodBounds(calendarMonth, cycleStartDay);
  return iso >= start ? calendarMonth : shiftMonth(calendarMonth, -1);
}

/** Human-readable label for a budget period. */
export function periodLabel(month: string, cycleStartDay = 1): string {
  const { start, end } = periodBounds(month, cycleStartDay);
  if (start.endsWith('-01')) return monthLabel(month);
  const d = new Date(`${end}T00:00:00`);
  d.setDate(d.getDate() - 1);
  const pad = (n: number) => String(n).padStart(2, '0');
  const lastDay = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return `${shortDate(start)} – ${shortDate(lastDay)}`;
}

/** Budget period key for the given day. */
export function currentPeriod(d = new Date(), cycleStartDay = 1): string {
  return periodOf(todayISO(d), cycleStartDay);
}
export function shortDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
}

export function uid(): string {
  return crypto.randomUUID();
}
