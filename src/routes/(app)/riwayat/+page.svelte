<script lang="ts">
  import { getContext, onDestroy, untrack } from 'svelte';
  import { fade, fly } from 'svelte/transition';
  import { flip } from 'svelte/animate';
  import AnimatedNumber from '$lib/components/AnimatedNumber.svelte';
  import { api } from '$lib/api';
  import { budget, recentTxIds } from '$lib/stores/budget.svelte';
  import { auth } from '$lib/stores/auth.svelte';
  import { DUR, STAGGER_MS, easeAppleOut } from '$lib/motion';
  import { motionPrefs } from '$lib/motionState.svelte';
  import { formatNumber, parseAmount, shortDate, txActors } from '$lib/money';
  import { historyFilter, resetHistoryFilter } from '$lib/stores/historyFilter.svelte';
  import type { HistoryCategoryTotal, HistorySort, HistoryTransaction } from '$lib/types';
  import type { Shell } from '$lib/shell';

  const shell = getContext<Shell>('shell');

  let q = $state('');
  let rows = $state<HistoryTransaction[]>([]);
  let total = $state(0);
  let totalAmount = $state(0);
  let byCategory = $state<HistoryCategoryTotal[]>([]);
  let loading = $state(false);
  let error = $state('');
  let offset = $state(0);
  let initialized = $state(false);
  let seq = 0;
  let searchTimer: ReturnType<typeof setTimeout> | null = null;

  const PAGE = 50;
  const rowMotion = $derived({
    duration: motionPrefs.reduced ? 0 : DUR.med,
    easing: easeAppleOut
  });
  const rowOutMotion = $derived({
    duration: motionPrefs.reduced ? 0 : DUR.fast,
    easing: easeAppleOut
  });
  const rowFlip = $derived({
    duration: motionPrefs.reduced ? 0 : DUR.med,
    easing: easeAppleOut
  });
  const accounts = $derived(budget.state.accounts);
  const categories = $derived(budget.state.categories);

  const members = $derived(budget.state.household?.members ?? null);

  function formatMonthShort(month: string): string {
    const [y, m] = month.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('id-ID', { month: 'short', year: 'numeric' });
  }

  const activeChips = $derived.by(() => {
    const chips: Array<{ key: string; label: string; clear: () => void }> = [];
    if (historyFilter.fromMonth) {
      chips.push({ key: 'from', label: `Dari ${formatMonthShort(historyFilter.fromMonth)}`, clear: () => { historyFilter.fromMonth = ''; } });
    }
    if (historyFilter.toMonth) {
      chips.push({ key: 'to', label: `Sampai ${formatMonthShort(historyFilter.toMonth)}`, clear: () => { historyFilter.toMonth = ''; } });
    }
    if (historyFilter.accountId) {
      const name = accounts.find((a) => a.id === historyFilter.accountId)?.name ?? 'Rekening';
      chips.push({ key: 'account', label: `Rekening: ${name}`, clear: () => { historyFilter.accountId = ''; } });
    }
    if (historyFilter.categoryId) {
      const name = categories.find((c) => c.id === historyFilter.categoryId)?.name ?? 'Kategori';
      chips.push({ key: 'category', label: `Kategori: ${name}`, clear: () => { historyFilter.categoryId = ''; } });
    }
    if (historyFilter.minAmount) {
      chips.push({ key: 'min', label: `Min Rp ${formatNumber(Number(historyFilter.minAmount))}`, clear: () => { historyFilter.minAmount = ''; } });
    }
    if (historyFilter.maxAmount) {
      chips.push({ key: 'max', label: `Maks Rp ${formatNumber(Number(historyFilter.maxAmount))}`, clear: () => { historyFilter.maxAmount = ''; } });
    }
    return chips;
  });
  const filterCount = $derived(activeChips.length);

  function clearSearch() {
    q = '';
    scheduleSearch();
  }

  function actorName(row: HistoryTransaction): string {
    const actor = txActors(row, members, auth.user?.id ?? null).created;
    if (!actor) return '';
    return actor.you ? 'Anda' : actor.name;
  }

  function monthEnd(month: string): string {
    const [y, m] = month.split('-').map(Number);
    const last = new Date(y, m, 0).getDate();
    return `${month}-${String(last).padStart(2, '0')}`;
  }

  async function fetchPage(reset: boolean) {
    const mySeq = ++seq;
    loading = true;
    error = '';
    const nextOffset = reset ? 0 : offset;
    try {
      const res = await api.history({
        from: historyFilter.fromMonth ? `${historyFilter.fromMonth}-01` : undefined,
        to: historyFilter.toMonth ? monthEnd(historyFilter.toMonth) : undefined,
        accountId: historyFilter.accountId || undefined,
        categoryId: historyFilter.categoryId || undefined,
        q: q.trim() || undefined,
        minAmount: historyFilter.minAmount.trim() === '' ? undefined : parseAmount(historyFilter.minAmount),
        maxAmount: historyFilter.maxAmount.trim() === '' ? undefined : parseAmount(historyFilter.maxAmount),
        sort: historyFilter.sort,
        limit: PAGE,
        offset: nextOffset
      });
      if (mySeq !== seq) return;
      rows = reset ? res.transactions : [...rows, ...res.transactions];
      total = res.total;
      totalAmount = res.totalAmount;
      byCategory = res.byCategory;
      offset = nextOffset + res.transactions.length;
    } catch (err) {
      if (mySeq !== seq) return;
      error = err instanceof Error ? err.message : 'Gagal memuat riwayat.';
    } finally {
      if (mySeq === seq) loading = false;
    }
  }

  function runSearch() {
    initialized = true;
    return fetchPage(true);
  }

  function scheduleSearch() {
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchTimer = null;
      void runSearch();
    }, 250);
  }

  function toggleCategory(id: string) {
    historyFilter.categoryId = historyFilter.categoryId === id ? '' : id;
  }

  // Filter changes reload immediately; q/min/max debounce. Untrack the fetch:
  // it reads network.pending and query fields, which would otherwise become
  // effect dependencies and re-trigger when the request settles.
  let lastQuery: {
    fromMonth: string;
    toMonth: string;
    accountId: string;
    categoryId: string;
    sort: HistorySort;
    q: string;
    minAmount: string;
    maxAmount: string;
  } | null = null;

  $effect(() => {
    const current = {
      fromMonth: historyFilter.fromMonth,
      toMonth: historyFilter.toMonth,
      accountId: historyFilter.accountId,
      categoryId: historyFilter.categoryId,
      sort: historyFilter.sort,
      q,
      minAmount: historyFilter.minAmount,
      maxAmount: historyFilter.maxAmount
    };
    const prev = lastQuery;
    lastQuery = current;
    if (!prev) {
      untrack(() => {
        void runSearch();
      });
      return;
    }
    const immediate =
      prev.fromMonth !== current.fromMonth ||
      prev.toMonth !== current.toMonth ||
      prev.accountId !== current.accountId ||
      prev.categoryId !== current.categoryId ||
      prev.sort !== current.sort;
    const debounced =
      prev.q !== current.q ||
      prev.minAmount !== current.minAmount ||
      prev.maxAmount !== current.maxAmount;
    if (!immediate && !debounced) return;
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = null;
    if (immediate) {
      untrack(() => {
        void runSearch();
      });
    } else {
      scheduleSearch();
    }
  });

  // Refresh after local mutations while a sheet is open (edits/undo).
  let lastTxRef: unknown = untrack(() => budget.state.transactions);
  $effect(() => {
    const ref = budget.state.transactions;
    if (ref === lastTxRef) return;
    lastTxRef = ref;
    untrack(() => {
      if (!initialized) return;
      void fetchPage(true);
    });
  });

  onDestroy(() => {
    if (searchTimer) clearTimeout(searchTimer);
    historyFilter.open = false;
  });
</script>

<section class="view">
  <div class="history-controls">
    <div class="history-search">
      <label class="sr-only" for="history-q">Cari transaksi</label>
      <svg class="history-search-icon" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <path d="M20 20l-3.2-3.2" />
      </svg>
      <input
        id="history-q"
        type="search"
        placeholder="Cari catatan atau kategori"
        autocomplete="off"
        bind:value={q}
        oninput={scheduleSearch}
      />
      {#if q}
        <button type="button" class="history-search-clear" aria-label="Hapus pencarian" onclick={clearSearch}>✕</button>
      {/if}
    </div>

    <div class="history-toolbar">
      <button
        type="button"
        class="history-filter-btn"
        class:active={filterCount > 0}
        aria-haspopup="dialog"
        aria-expanded={historyFilter.open}
        aria-label={filterCount > 0 ? `Filter riwayat, ${filterCount} aktif` : 'Filter riwayat'}
        onclick={() => (historyFilter.open = true)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 6h16M7 12h10M10 18h4" />
        </svg>
        <span>Filter</span>
        {#if filterCount > 0}
          <span class="history-filter-count" aria-hidden="true">{filterCount}</span>
        {/if}
      </button>
      <div class="history-sort-wrap">
        <label class="sr-only" for="history-sort">Urutkan</label>
        <select id="history-sort" class="history-sort-select" bind:value={historyFilter.sort}>
          <option value="date_desc">Terbaru</option>
          <option value="date_asc">Terlama</option>
          <option value="amount_desc">Terbesar</option>
          <option value="amount_asc">Terkecil</option>
        </select>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </div>
    </div>

    {#if activeChips.length > 0}
      <div class="history-active-chips" role="group" aria-label="Filter aktif">
        {#each activeChips as chip (chip.key)}
          <button
            type="button"
            class="history-active-chip"
            aria-label={`Hapus filter ${chip.label}`}
            onclick={chip.clear}
          >
            <span>{chip.label}</span>
            <span class="history-chip-x" aria-hidden="true">✕</span>
          </button>
        {/each}
        <button type="button" class="history-clear-all" onclick={resetHistoryFilter}>Hapus semua</button>
      </div>
    {/if}
  </div>

  {#if error}
    <div class="error-banner history-error" role="alert">
      <span>{error}</span>
      <button type="button" onclick={() => runSearch()} disabled={loading}>Coba lagi</button>
    </div>
  {/if}

  <div class="card history-summary" aria-label="Ringkasan hasil filter">
    <div class="history-summary-main">
      <span class="muted-small">Total Pengeluaran</span>
      <span class="history-summary-amount money">Rp <AnimatedNumber value={totalAmount} /></span>
    </div>
    <div class="history-summary-count">
      <span class="muted-small">Jumlah</span>
      <span class="history-summary-count-value money"><AnimatedNumber value={total} /> transaksi</span>
    </div>
  </div>

  {#if byCategory.length > 0}
    <div class="section">
      <div class="section-head">
        <h2>Per Kategori</h2>
        <span class="muted-small">ketuk untuk filter</span>
      </div>
      <div class="history-chips">
        {#each byCategory as cat (cat.categoryId ?? 'none')}
          {@const catId = cat.categoryId}
          {#if catId}
            <button
              type="button"
              class="ghost-pill history-chip"
              class:active={historyFilter.categoryId === catId}
              aria-pressed={historyFilter.categoryId === catId}
              onclick={() => toggleCategory(catId)}
            >
              <span class="history-chip-name">{cat.name}</span>
              <span class="history-chip-meta tnum">Rp {formatNumber(cat.amount)} · {cat.count}x</span>
            </button>
          {:else}
            <span class="ghost-pill history-chip static">
              <span class="history-chip-name">{cat.name || 'Tanpa kategori'}</span>
              <span class="history-chip-meta tnum">Rp {formatNumber(cat.amount)} · {cat.count}x</span>
            </span>
          {/if}
        {/each}
      </div>
    </div>
  {/if}

  <div class="section">
    <div class="section-head">
      <h2>Riwayat Transaksi</h2>
    </div>
    <div class="list-card">
      {#each rows as row, i (row.id)}
        <div
          class="row"
          class:new-row={recentTxIds.ids.includes(row.id)}
          in:fly={{ y: 4, opacity: 0, ...rowMotion, delay: motionPrefs.reduced ? 0 : Math.min(i, 4) * STAGGER_MS }}
          out:fade={rowOutMotion}
          animate:flip={rowFlip}
        >
          <button
            type="button"
            class="row-main as-button"
            aria-label={`Ubah transaksi ${row.note ?? row.categoryName ?? 'Pengeluaran'}`}
            onclick={() => shell.openEditTx(row)}
          >
            <span class="row-title">{row.note || row.categoryName || 'Pengeluaran'}</span>
            <span class="row-sub">{shortDate(row.occurredOn)} · {row.accountName}{row.categoryName ? ` · ${row.categoryName}` : ''}{actorName(row) ? ` · ${actorName(row)}` : ''}</span>
          </button>
          <div class="row-right inline">
            <span class="row-amount">−Rp <AnimatedNumber value={row.amount} /></span>
          </div>
        </div>
      {:else}
        <div class="empty-row">
          {#if loading}Memuat riwayat…{:else}Belum ada transaksi untuk filter ini.{/if}
        </div>
      {/each}
    </div>
    {#if error}
      <p class="form-error" role="alert">{error}</p>
    {/if}
    {#if rows.length < total}
      <button type="button" class="ghost-pill wide" onclick={() => fetchPage(false)} disabled={loading}>
        {loading ? 'Memuat…' : 'Muat lebih banyak'}
      </button>
    {/if}
  </div>
</section>
