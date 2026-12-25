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
  import { formatNumber, shortDate, txActors } from '$lib/money';
  import type { HistoryTransaction, HouseholdMember } from '$lib/types';
  import type { Shell } from '$lib/shell';

  const shell = getContext<Shell>('shell');

  let fromMonth = $state('');
  let toMonth = $state('');
  let accountId = $state('');
  let categoryId = $state('');
  let q = $state('');
  let rows = $state<HistoryTransaction[]>([]);
  let total = $state(0);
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

  let members = $state<HouseholdMember[] | null>(null);
  $effect(() => {
    let cancelled = false;
    void api
      .households()
      .then((res) => {
        if (cancelled) return;
        const active = res.households.find((h) => h.id === res.activeId) ?? res.households[0];
        members = active?.members ?? [];
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  });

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
        from: fromMonth ? `${fromMonth}-01` : undefined,
        to: toMonth ? monthEnd(toMonth) : undefined,
        accountId: accountId || undefined,
        categoryId: categoryId || undefined,
        q: q.trim() || undefined,
        limit: PAGE,
        offset: nextOffset
      });
      if (mySeq !== seq) return;
      rows = reset ? res.transactions : [...rows, ...res.transactions];
      total = res.total;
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

  // Filter changes (not search) reload immediately. Untrack the fetch: it
  // reads network.pending (trackRequest) and the query fields, which would
  // otherwise become effect dependencies and re-trigger endlessly when the
  // request settles.
  $effect(() => {
    fromMonth;
    toMonth;
    accountId;
    categoryId;
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = null;
    untrack(() => {
      void runSearch();
    });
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
  });
</script>

<section class="view">
  <div class="list-card history-filters">
    <div class="form-row">
      <label for="history-from">Dari Bulan</label>
      <input id="history-from" type="month" bind:value={fromMonth} placeholder="Semua" />
    </div>
    <div class="form-row">
      <label for="history-to">Sampai Bulan</label>
      <input id="history-to" type="month" bind:value={toMonth} placeholder="Semua" />
    </div>
    <div class="form-row">
      <label for="history-account">Rekening</label>
      <select id="history-account" bind:value={accountId}>
        <option value="">Semua</option>
        {#each accounts as a (a.id)}
          <option value={a.id}>{a.name}</option>
        {/each}
      </select>
    </div>
    <div class="form-row">
      <label for="history-category">Pos Anggaran</label>
      <select id="history-category" bind:value={categoryId}>
        <option value="">Semua</option>
        {#each categories as c (c.id)}
          <option value={c.id}>{c.name}</option>
        {/each}
      </select>
    </div>
    <div class="form-row">
      <label for="history-q">Cari</label>
      <input
        id="history-q"
        type="search"
        placeholder="Cari catatan atau kategori"
        bind:value={q}
        oninput={scheduleSearch}
      />
    </div>
  </div>

  {#if error}
    <div class="error-banner history-error" role="alert">
      <span>{error}</span>
      <button type="button" onclick={() => runSearch()} disabled={loading}>Coba lagi</button>
    </div>
  {/if}

  <div class="section">
    <div class="section-head">
      <h2>Riwayat Transaksi</h2>
      <span class="tnum muted-small">{total} transaksi</span>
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
