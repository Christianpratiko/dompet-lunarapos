interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

type InstallOutcome = 'accepted' | 'dismissed' | 'instructions';

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let initialized = false;

export const pwa = $state({
  installed: false,
  standalone: false,
  ios: false,
  promptReady: false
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
    pwa.promptReady = true;
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    pwa.promptReady = false;
    pwa.installed = true;
  });
}

export function canInstall(): boolean {
  return !pwa.installed && !pwa.standalone;
}

/** Offer install only when the browser can prompt or iOS needs manual steps. */
export function shouldOfferInstall(): boolean {
  return canInstall() && (pwa.promptReady || pwa.ios);
}

/** Drop the app shell cache and any service worker, then reload from the network. */
export async function hardReload(): Promise<void> {
  try {
    const registrations = (await navigator.serviceWorker?.getRegistrations()) ?? [];
    await Promise.all(registrations.map((r) => r.unregister()));
  } catch {
    // Reload still re-fetches the shell even if cleanup fails.
  }
  try {
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {
    // Ignore; the reload below is the actual recovery path.
  }
  window.location.reload();
}

export async function promptInstall(): Promise<InstallOutcome> {
  const event = deferredPrompt;
  if (!event) return 'instructions';
  deferredPrompt = null;
  pwa.promptReady = false;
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
