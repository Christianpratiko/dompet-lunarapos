<script lang="ts">
  import { untrack } from 'svelte';
  import { easeAppleOut, prefersReducedMotion } from '$lib/motion';
  import { formatNumber } from '$lib/money';

  let {
    value,
    format = formatNumber,
    animateOnMount = false
  }: {
    value: number;
    format?: (n: number) => string;
    animateOnMount?: boolean;
  } = $props();

  const DURATION = 280;

  // Count up from 0 on mount only when requested and motion is allowed;
  // otherwise initial render shows the value immediately.
  let display = $state(untrack(() => (animateOnMount && !prefersReducedMotion() ? 0 : value)));
  let raf = 0;

  $effect(() => {
    const target = value;
    const from = untrack(() => display);
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    if (from === target || prefersReducedMotion()) {
      display = target;
      return;
    }
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / DURATION);
      display = from + (target - from) * easeAppleOut(t);
      if (t < 1) {
        raf = requestAnimationFrame(step);
      } else {
        raf = 0;
        display = target;
      }
    };
    raf = requestAnimationFrame(step);
    return () => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };
  });
</script>

<span>{format(display)}</span>
