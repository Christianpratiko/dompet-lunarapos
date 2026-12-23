export type Tab = 'home' | 'accounts' | 'plan';

export const TABS: { tab: Tab; path: string; title: string; label: string }[] = [
  { tab: 'home', path: '/', title: 'Ringkasan', label: 'Ringkasan' },
  { tab: 'accounts', path: '/rekening', title: 'Rekening', label: 'Rekening' },
  { tab: 'plan', path: '/rencana', title: 'Rencana', label: 'Rencana' }
];

/** The active tab is derived from the URL, never stored separately. */
export function tabPath(pathname: string): Tab {
  if (pathname === '/rekening' || pathname.startsWith('/rekening/')) return 'accounts';
  if (pathname === '/rencana' || pathname.startsWith('/rencana/')) return 'plan';
  return 'home';
}

export function tabTitle(pathname: string): string {
  return TABS.find((t) => t.tab === tabPath(pathname))?.title ?? '';
}
