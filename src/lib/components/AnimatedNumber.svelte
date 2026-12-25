<script lang="ts">
  import { untrack } from 'svelte';
  import { DUR, easeAppleOut } from '$lib/motion';
  import { motionPrefs } from '$lib/motionState.svelte';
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

  const DURATION = DUR.slow;

  let el = $state<HTMLSpanElement>();

  // Initial SSR/render text always reflects the actual value.
  const initialFormat = untrack(() => format);
  const initialText = untrack(() => initialFormat(value));

  // Non-reactive displayed numeric value; count-up frames write text directly.
  // Starts at 0 on mount only when requested and motion is allowed.
  let current = untrack(() =>
    animateOnMount && !motionPrefs.reduced ? 0 : value
  );
  let raf = 0;

  function writeText(text: string) {
    if (el) el.textContent = text;
  }

  $effect(() => {
    const target = value;
    const fmt = format;

    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }

    if (current === target || motionPrefs.reduced) {
      current = target;
      writeText(fmt(target));
      return;
    }

    // Count-up/count-down from whatever is currently shown to the new value.
    const from = current;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / DURATION);
      current = from + (target - from) * easeAppleOut(t);
      writeText(fmt(current));
      if (t < 1) {
        raf = requestAnimationFrame(step);
      } else {
        raf = 0;
        current = target;
        writeText(fmt(target));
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

<span bind:this={el}>{initialText}</span>

<style>
  span {
    font-variant-numeric: tabular-nums;
    font-feature-settings: 'tnum';
  }
</style>
