<script lang="ts">
  import type { Tab } from '$lib/tabs';

  let { tab, onAdd, open = false }: { tab: Tab; onAdd?: () => void; open?: boolean } = $props();

  const activeIndex = $derived(tab === 'home' ? 0 : tab === 'accounts' ? 1 : 2);
</script>

<div class="dock">
  <nav class="tabbar" aria-label="Navigasi utama">
    <span
      class="tab-indicator"
      aria-hidden="true"
      style={`transform: translate(calc(8px + ${activeIndex * 100}%), -50%)`}
    ></span>
    <a href="/" class:active={tab === 'home'} aria-current={tab === 'home' ? 'page' : undefined}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" /></svg>
      <span>Beranda</span>
    </a>
    <a href="/rekening" class:active={tab === 'accounts'} aria-current={tab === 'accounts' ? 'page' : undefined}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" /></svg>
      <span>Rekening</span>
    </a>
    <a href="/rencana" class:active={tab === 'plan'} aria-current={tab === 'plan' ? 'page' : undefined}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" /></svg>
      <span>Rencana</span>
    </a>
  </nav>
  {#if onAdd}
    <button type="button" class="fab" class:open aria-label="Catat Transaksi" onclick={onAdd}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4.5v15m7.5-7.5h-15" /></svg>
    </button>
  {/if}
</div>
