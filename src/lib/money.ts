import type { TxKind } from './types';

const fmt = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0
});

const compact = new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 });
const plain = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });

export function formatIDR(n: number): string {
  return fmt.format(Math.round(n)).replace(/\u00a0/g, ' ');
}

export function formatCompact(n: number): string {
  return compact.format(n);
}

/** Number only, no currency prefix: 1.300.000 */
export function formatNumber(n: number): string {
  return plain.format(Math.round(n || 0));
}

/** Sign and label for a money movement by transaction kind.
 *  expense spends, income adds, transfer/saving only move money between pockets. */
export type MoneyTone = 'neutral' | 'positive' | 'muted';

export function moneyKindMeta(kind: TxKind): { sign: '' | '+' | '-'; tone: MoneyTone; tag?: string } {
  switch (kind) {
    case 'income':
      return { sign: '+', tone: 'positive' };
    case 'transfer':
      return { sign: '', tone: 'muted', tag: 'Pindah' };
    case 'saving':
      return { sign: '', tone: 'muted', tag: 'Tabung' };
    default:
      return { sign: '-', tone: 'neutral' };
  }
}

/** "−Rp 12.000" / "+Rp 12.000" / "Rp 12.000", using a typographic minus. */
export function formatSigned(n: number, kind: TxKind): string {
  const { sign } = moneyKindMeta(kind);
  return `${sign === '-' ? '\u2212' : sign}Rp ${formatNumber(Math.abs(n))}`;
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

export function daysLeftInMonth(d = new Date()): number {
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return Math.max(1, last - d.getDate() + 1);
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

export function shortDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
}

export function uid(): string {
  return crypto.randomUUID();
}
