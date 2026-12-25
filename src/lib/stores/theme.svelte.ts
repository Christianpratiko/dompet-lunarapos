export type ThemePref = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

const STORAGE_KEY = 'theme';

let initialized = false;
let media: MediaQueryList | null = null;
let mediaHandler: (() => void) | null = null;

export const theme = $state<{ pref: ThemePref; resolved: ResolvedTheme }>({
  pref: 'system',
  resolved: 'light'
});

function systemDark(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function readPref(): ThemePref {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  } catch {
    // Storage may be unavailable (private mode); fall back to system.
  }
  return 'system';
}

function resolve(pref: ThemePref): ResolvedTheme {
  if (pref === 'system') return systemDark() ? 'dark' : 'light';
  return pref;
}

function apply(): void {
  if (typeof document === 'undefined') return;
  const resolved = resolve(theme.pref);
  theme.resolved = resolved;
  const root = document.documentElement;
  root.dataset.theme = resolved;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved === 'dark' ? '#000000' : '#f5f5f7');
}

export function initTheme(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  theme.pref = readPref();
  apply();
  media = window.matchMedia('(prefers-color-scheme: dark)');
  mediaHandler = () => {
    if (theme.pref === 'system') apply();
  };
  media.addEventListener?.('change', mediaHandler);
}

export function setTheme(pref: ThemePref): void {
  theme.pref = pref;
  try {
    window.localStorage.setItem(STORAGE_KEY, pref);
  } catch {
    // Ignore persistence failures; the choice still applies for this session.
  }
  apply();
}
