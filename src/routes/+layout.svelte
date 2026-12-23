<script lang="ts">
  import '../app.css';
  import { onMount } from 'svelte';
  import { version } from '$app/environment';
  import { page } from '$app/state';
  import { goto } from '$app/navigation';
  import { auth, refresh } from '$lib/stores/auth.svelte';
  import AuthShell from '$lib/components/AuthShell.svelte';
  import { initPwa } from '$lib/stores/pwa.svelte';

  let { children } = $props();

  const isLogin = $derived(page.url.pathname.startsWith('/login'));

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
    if (!auth.ready) return;
    if (!auth.user && !isLogin) {
      const next = page.url.pathname + page.url.search;
      goto(`/login?next=${encodeURIComponent(next)}`, { replaceState: true });
    }
    if (auth.user && isLogin) {
      goto(safeNext(page.url.searchParams.get('next')), { replaceState: true });
    }
  });
</script>

{#if isLogin}
  {@render children()}
{:else if !auth.ready}
  <AuthShell>
    <div class="splash" role="status" aria-busy="true" aria-label="Memuat aplikasi">
      <div class="splash-lockup">
        <div class="splash-mark">
          <svg class="splash-ring" viewBox="0 0 72 72" aria-hidden="true">
            <circle class="ring-track" cx="36" cy="36" r="34" />
            <circle class="ring-arc" cx="36" cy="36" r="34" />
          </svg>
          <div class="splash-tile">
            <img src="/icons/logo.png" alt="" width="46" height="46" aria-hidden="true" />
          </div>
        </div>
        <span class="splash-title">Dompet Lunara</span>
        <span class="splash-hint">Menyiapkan anggaran…</span>
        <span class="sr-only">Memuat…</span>
      </div>
    </div>
  </AuthShell>
{:else if auth.user}
  {@render children()}
{/if}

<style>
  .splash {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: var(--space-6) var(--space-5);
    background: var(--surface-warm);
    color: var(--muted);
    container-type: inline-size;
  }
  .splash-lockup {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    text-align: center;
  }
  .splash-mark {
    position: relative;
    display: grid;
    place-items: center;
    inline-size: 72px;
    block-size: 72px;
    margin-block-end: var(--space-2);
  }
  .splash-ring {
    position: absolute;
    inset: 0;
    inline-size: 100%;
    block-size: 100%;
    fill: none;
    stroke-width: 2.5;
    stroke-linecap: round;
    transform-origin: center;
    animation: ring-rotate 1s linear infinite;
  }
  .ring-track {
    stroke: var(--border);
  }
  .ring-arc {
    stroke: var(--accent);
    stroke-dasharray: 130 84;
    stroke-dashoffset: 0;
  }
  @keyframes ring-rotate {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }
  .splash-tile {
    display: grid;
    place-items: center;
    inline-size: 56px;
    block-size: 56px;
    border: 1px solid var(--border-soft);
    border-radius: var(--radius-lg);
    background: var(--bg);
    box-shadow: var(--elev-soft);
  }
  .splash-tile img {
    display: block;
    inline-size: 40px;
    block-size: 40px;
    object-fit: contain;
  }
  .splash-title {
    font-family: var(--font-display);
    font-size: clamp(1.5rem, 1.1rem + 3.2cqi, 1.875rem);
    font-weight: 600;
    line-height: 1.08;
    letter-spacing: -0.02em;
    color: var(--fg);
  }
  .splash-hint {
    margin-block-start: var(--space-2);
    font-size: 0.8125rem;
    color: var(--muted);
  }
  @media (prefers-reduced-motion: reduce) {
    .splash-ring { animation-duration: 2.5s; }
  }
</style>
