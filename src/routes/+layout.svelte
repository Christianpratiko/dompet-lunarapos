<script lang="ts">
  import '../app.css';
  import { onMount } from 'svelte';
  import { fade } from 'svelte/transition';
  import { version } from '$app/environment';
  import { page } from '$app/state';
  import { goto } from '$app/navigation';
  import { auth, refresh } from '$lib/stores/auth.svelte';
  import AuthShell from '$lib/components/AuthShell.svelte';
  import SplashScreen from '$lib/components/SplashScreen.svelte';
  import { initPwa } from '$lib/stores/pwa.svelte';
  import { easeAppleOut, prefersReducedMotion } from '$lib/motion';

  let { children } = $props();

  const isLogin = $derived(page.url.pathname.startsWith('/login'));
  // Temporary splash inspection page: no session required, no redirects.
  const isPreview = $derived(page.url.pathname.startsWith('/splash-preview'));

  function settle(_node: Element, { duration }: { duration: number }) {
    return {
      duration,
      easing: easeAppleOut,
      css: (t: number) => `opacity:${t};transform:scale(${0.98 + 0.02 * t})`
    };
  }

  function safeNext(raw: string | null): string {
    if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return '/';
    return raw;
  }

  onMount(() => {
    // Unique URL per build bypasses edge/browser caches for the service worker.
    navigator.serviceWorker?.register(`/sw.js?v=${version}`, { updateViaCache: 'none' }).catch(() => {});
    initPwa();
    refresh();

    // iOS Safari ignores viewport zoom locks; block gesture-run pinch zoom
    // and the long-press context menu on non-editable content.
    const blockZoom = (e: Event) => e.preventDefault();
    const blockMenu = (e: Event) => {
      const t = e.target as Element | null;
      if (t?.closest('input, textarea, [contenteditable]')) return;
      e.preventDefault();
    };
    document.addEventListener('gesturestart', blockZoom, { passive: false });
    document.addEventListener('gesturechange', blockZoom, { passive: false });
    document.addEventListener('contextmenu', blockMenu);
  });

  $effect(() => {
    if (!auth.ready || isPreview) return;
    if (!auth.user && !isLogin) {
      const next = page.url.pathname + page.url.search;
      goto(`/login?next=${encodeURIComponent(next)}`, { replaceState: true });
    }
    if (auth.user && isLogin) {
      goto(safeNext(page.url.searchParams.get('next')), { replaceState: true });
    }
  });
</script>

<div class="root-stage">
  {#if isLogin || isPreview}
    <div class="root-item">
      {@render children()}
    </div>
  {:else if !auth.ready}
    <div
      class="root-item"
      out:fade={{ duration: prefersReducedMotion() ? 0 : 180, easing: easeAppleOut }}
    >
      <AuthShell>
        <SplashScreen />
      </AuthShell>
    </div>
  {:else if auth.user}
    <div class="root-item" in:settle={{ duration: prefersReducedMotion() ? 0 : 200 }}>
      {@render children()}
    </div>
  {/if}
</div>

<style>
  .root-stage {
    display: grid;
    min-block-size: 100dvh;
  }
  .root-item {
    grid-area: 1 / 1;
    min-inline-size: 0;
  }
</style>
