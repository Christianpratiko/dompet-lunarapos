import { budget, isLoadInFlight, load } from './budget.svelte';
import { outbox } from './outbox.svelte';

const DEBOUNCE_MS = 300;
const RETRY_MS = 400;

let source: EventSource | null = null;
let currentHousehold: string | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let pendingReload = false;
let visibilityBound = false;

function clearTimers() {
  if (debounceTimer) clearTimeout(debounceTimer);
  if (retryTimer) clearTimeout(retryTimer);
  debounceTimer = null;
  retryTimer = null;
}

function runReload() {
  retryTimer = null;
  if (!source || !pendingReload) return;
  if (typeof document !== 'undefined' && document.hidden) return;
    if (outbox.flushing || budget.loading || isLoadInFlight()) {
    retryTimer = setTimeout(runReload, RETRY_MS);
    return;
  }
  pendingReload = false;
  void load(budget.state.month, { quiet: true });
}

function requestReload() {
  pendingReload = true;
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    runReload();
  }, DEBOUNCE_MS);
}

function onChange() {
  requestReload();
}

function onVisibility() {
  if (typeof document === 'undefined' || document.hidden) return;
  if (pendingReload && !debounceTimer && !retryTimer) requestReload();
}

export function startRealtime(householdId: string): void {
  if (typeof EventSource === 'undefined') return;
  if (source && currentHousehold === householdId) return;
  stopRealtime();
  currentHousehold = householdId;
  source = new EventSource('/api/events');
  source.addEventListener('change', onChange);
  if (!visibilityBound && typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibility);
    visibilityBound = true;
  }
}

export function stopRealtime(): void {
  clearTimers();
  pendingReload = false;
  if (source) {
    source.removeEventListener('change', onChange);
    source.close();
    source = null;
  }
  currentHousehold = null;
  if (visibilityBound && typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', onVisibility);
    visibilityBound = false;
  }
}
