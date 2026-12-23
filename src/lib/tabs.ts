export type Tab = 'home' | 'accounts' | 'plan';

export const TABS: { tab: Tab; path: string; label: string }[] = [
  { tab: 'home', path: '/', label: 'Beranda' },
  { tab: 'accounts', path: '/rekening', label: 'Rekening' },
  { tab: 'plan', path: '/rencana', label: 'Rencana' }
];

/** The active tab is derived from the URL, never stored separately. */
export function tabPath(pathname: string): Tab {
  if (pathname === '/rekening' || pathname.startsWith('/rekening/')) return 'accounts';
  if (pathname === '/riwayat' || pathname.startsWith('/riwayat/')) return 'accounts';
  if (pathname === '/rencana' || pathname.startsWith('/rencana/')) return 'plan';
  return 'home';
}

