import { untrack } from 'svelte';

export const network = $state<{ pending: number }>({ pending: 0 });

/** Counts in-flight API requests so the shell can show a progress indicator. */
export async function trackRequest<T>(fn: () => Promise<T>): Promise<T> {
  untrack(() => {
    network.pending += 1;
  });
  try {
    return await fn();
  } finally {
    untrack(() => {
      network.pending -= 1;
    });
  }
}
