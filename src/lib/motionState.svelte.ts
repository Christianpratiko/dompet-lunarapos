const QUERY = '(prefers-reduced-motion: reduce)';

/** Reactive mirror of prefers-reduced-motion: keeps components honest when the OS setting changes mid-session. */
export const motionPrefs = $state({
  reduced: typeof window !== 'undefined' && window.matchMedia(QUERY).matches
});

if (typeof window !== 'undefined') {
  const media = window.matchMedia(QUERY);
  media.addEventListener('change', (event) => {
    motionPrefs.reduced = event.matches;
  });
}
