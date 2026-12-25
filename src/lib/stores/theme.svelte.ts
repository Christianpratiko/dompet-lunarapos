const STORAGE_KEY = 'theme';

let initialized = false;
let saved: 'light' | 'dark' | null = null;
let media: MediaQueryList | null = null;
let mediaHandler: (() => void) | null = null;

function systemDark(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function readSaved(): 'light' | 'dark' | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === 'light' || raw === 'dark') return raw;
  } catch {
    // Storage may be unavailable (private mode); fall back to system.
  }
  return null;
}

export const theme = $state<{ dark: boolean; explicit: boolean }>({
  dark: false,
  explicit: false
});

function syncFromSaved(): void {
  if (typeof window === 'undefined') return;
  saved = readSaved();
  theme.explicit = saved !== null;
  theme.dark = saved === 'dark' || (saved === null && systemDark());
}

function apply(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = theme.dark ? 'dark' : 'light';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme.dark ? '#000000' : '#f5f5f7');
}

if (typeof window !== 'undefined') syncFromSaved();

export function initTheme(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  syncFromSaved();
  apply();
  media = window.matchMedia('(prefers-color-scheme: dark)');
  mediaHandler = () => {
    if (theme.explicit) return;
    theme.dark = systemDark();
    apply();
  };
  if (media.addEventListener) media.addEventListener('change', mediaHandler);
  else media.addListener?.(mediaHandler);
}

export function setDarkMode(on: boolean): void {
  saved = on ? 'dark' : 'light';
  theme.dark = on;
  theme.explicit = true;
  try {
    window.localStorage.setItem(STORAGE_KEY, saved);
  } catch {
    // Ignore persistence failures; the choice still applies for this session.
  }
  apply();
}
