export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type InstallOutcome = 'accepted' | 'dismissed' | 'instructions';

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let initialized = false;

export const pwa = $state({
  installed: false,
  standalone: false,
  ios: false,
  canPrompt: false
});

export function initPwa(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  const media = window.matchMedia('(display-mode: standalone)');
  const syncStandalone = () => {
    const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
    pwa.standalone = media.matches || iosStandalone;
  };
  syncStandalone();
  media.addEventListener?.('change', syncStandalone);

  const ua = navigator.userAgent || '';
  pwa.ios = /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    pwa.canPrompt = true;
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    pwa.canPrompt = false;
    pwa.installed = true;
  });
}

export function canInstall(): boolean {
  return !pwa.installed && !pwa.standalone;
}

export async function promptInstall(): Promise<InstallOutcome> {
  const event = deferredPrompt;
  if (!event) return 'instructions';
  deferredPrompt = null;
  pwa.canPrompt = false;
  try {
    await event.prompt();
    const choice = await event.userChoice;
    if (choice.outcome === 'accepted') {
      pwa.installed = true;
      return 'accepted';
    }
    return 'dismissed';
  } catch {
    return 'instructions';
  }
}
