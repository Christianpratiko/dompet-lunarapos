<script lang="ts">
  import '../app.css';
  import { onMount } from 'svelte';
  import { version } from '$app/environment';
  import { page } from '$app/state';
  import { goto } from '$app/navigation';
  import { auth, refresh } from '$lib/stores/auth.svelte';
  import AuthShell from '$lib/components/AuthShell.svelte';
  import SplashScreen from '$lib/components/SplashScreen.svelte';
  import { initPwa } from '$lib/stores/pwa.svelte';

  let { children } = $props();

  const isLogin = $derived(page.url.pathname.startsWith('/login'));
  // Temporary splash inspection page: no session required, no redirects.
  const isPreview = $derived(page.url.pathname.startsWith('/splash-preview'));

  function safeNext(raw: string | null): string {
    if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return '/';
    return raw;
  }

  onMount(() => {
    // Unique URL per build bypasses edge/browser caches for the service worker.
    navigator.serviceWorker?.register(`/sw.js?v=${version}`, { updateViaCache: 'none' }).catch(() => {});
    initPwa();
    refresh();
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

{#if isLogin || isPreview}
  {@render children()}
{:else if !auth.ready}
  <AuthShell>
    <SplashScreen />
  </AuthShell>
{:else if auth.user}
  {@render children()}
{/if}
