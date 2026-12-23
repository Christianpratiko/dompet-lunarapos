<script lang="ts">
  import { fade, fly } from 'svelte/transition';
  import AnimatedNumber from '$lib/components/AnimatedNumber.svelte';
  import { easeAppleOut, prefersReducedMotion } from '$lib/motion';
  import { setFixedActual } from '$lib/stores/budget.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { categoryActual, budgetStatus, categoryProgress, totalAccountBalance } from '$lib/budget';
  import type { PlanSummary } from '$lib/budget';
  import { formatNumber } from '$lib/money';
  import type { BudgetState, Category } from '$lib/types';

  let {
    data,
    summary,
    fixedExpenses,
    variableExpenses,
    onFixed,
    onDetail
  }: {
    data: BudgetState;
    summary: PlanSummary;
    fixedExpenses: Category[];
    variableExpenses: Category[];
    onFixed: (cat: Category) => void;
    onDetail: (id: string) => void;
  } = $props();

  let homeFilter = $state<'all' | 'fixed' | 'variable'>('all');
  let busyFixedId = $state<string | null>(null);

  const reducedMotion = prefersReducedMotion();
  const sectionMotion = { duration: reducedMotion ? 0 : 240, easing: easeAppleOut };
  const rowMotion = { duration: reducedMotion ? 0 : 180, easing: easeAppleOut };
  const rowOutMotion = { duration: reducedMotion ? 0 : 150, easing: easeAppleOut };
  const segIndex = $derived(homeFilter === 'all' ? 0 : homeFilter === 'fixed' ? 1 : 2);

  const usageStatus = $derived(budgetStatus(summary.totalPlanned, summary.totalActual));
  const accountBalance = $derived(totalAccountBalance(data.accounts));

  const allocationBadge = $derived.by(() => {
    const s = summary;
    if (s.balance < 0 || s.unallocated < 0) {
      if (s.unallocated < 0) return { text: `Lebih ${formatNumber(Math.abs(s.unallocated))}`, tone: 'red' };
      return { text: 'Melebihi Anggaran', tone: 'red' };
    }
    if (s.unallocated > 0) return { text: `Sisa alokasi ${formatNumber(s.unallocated)}`, tone: 'blue' };
    return { text: 'Seimbang', tone: 'green' };
  });

  async function toggleFixed(cat: Category) {
    if (cat.planned === 0 || busyFixedId) return;
    const actual = categoryActual(data, cat.id);
    const paid = actual >= cat.planned;
    busyFixedId = cat.id;
    try {
      await setFixedActual(cat.id, paid ? 0 : cat.planned);
      showToast(paid ? `${cat.name} diatur ulang` : `${cat.name} ditandai lunas`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui status.', 'error');
    } finally {
      busyFixedId = null;
    }
  }
</script>

<section class="view">
  <div class="hero-card">
    <div class="hero-top">
      <span class="muted-small">Saldo Rekening</span>
      <span class="badge {allocationBadge.tone}">{allocationBadge.text}</span>
    </div>
    <div class="hero-balance" class:negative={accountBalance < 0}>
      <AnimatedNumber value={accountBalance} format={(n) => `${n < 0 ? '-' : ''}Rp ${formatNumber(Math.abs(n))}`} />
    </div>

    <div class="usage-bar-wrap">
      <div class="usage-bar status-{usageStatus.status}" role="progressbar" aria-valuenow={Math.min(100, summary.pctUsed)} aria-valuemin="0" aria-valuemax="100" aria-label="Pemakaian anggaran">
        <div class="seg-fixed" style="--fill: {summary.fixedBarPct / 100}"></div>
        <div class="seg-variable" style="--start: {summary.fixedBarPct}%; --fill: {summary.variableBarPct / 100}"></div>
      </div>
      <div class="usage-meta">
        <div class="legend">
          <span><i class="dot-ink"></i>Tetap</span>
          <span><i class="dot-blue"></i>Harian</span>
        </div>
        <span class="tnum">{summary.pctUsed}% terpakai · {usageStatus.label}</span>
      </div>
    </div>

    <div class="hero-metrics">
      <div class="metric">
        <span class="metric-label">Pemasukan</span>
        <span class="metric-value"><AnimatedNumber value={summary.income} /></span>
      </div>
      <div class="metric separated">
        <span class="metric-label">Rencana</span>
        <span class="metric-value"><AnimatedNumber value={summary.totalPlanned} /></span>
      </div>
      <div class="metric separated">
        <span class="metric-label">Terpakai</span>
        <span class="metric-value"><AnimatedNumber value={summary.totalActual} /></span>
      </div>
    </div>
  </div>

  <div class="segmented" role="group" aria-label="Filter pengeluaran">
    <span class="seg-thumb" aria-hidden="true" style="--seg-index: {segIndex}"></span>
    <button type="button" class:active={homeFilter === 'all'} aria-pressed={homeFilter === 'all'} onclick={() => (homeFilter = 'all')}>Semua</button>
    <button type="button" class:active={homeFilter === 'fixed'} aria-pressed={homeFilter === 'fixed'} onclick={() => (homeFilter = 'fixed')}>Tetap</button>
    <button type="button" class:active={homeFilter === 'variable'} aria-pressed={homeFilter === 'variable'} onclick={() => (homeFilter = 'variable')}>Harian</button>
  </div>

  {#if homeFilter === 'all' || homeFilter === 'fixed'}
    <div class="section" in:fly={{ y: 6, opacity: 0, ...sectionMotion }}>
      <div class="section-head">
        <h2>Pengeluaran Tetap</h2>
        <span class="tnum muted-small">{formatNumber(summary.fixedActual)} / {formatNumber(summary.fixedPlanned)}</span>
      </div>
      <div class="list-card">
        {#each fixedExpenses as item, i (item.id)}
          {@const progress = categoryProgress(data, item)}
          {@const actual = progress.actual}
          {@const isPaid = item.planned > 0 && actual >= item.planned}
          {@const variance = progress.variance}
          <div
            class="row"
            in:fly={{ y: 4, opacity: 0, ...rowMotion, delay: reducedMotion ? 0 : Math.min(i, 4) * 30 }}
            out:fade={rowOutMotion}
          >
            <div class="row-main inline">
              <button type="button" class="check" class:checked={isPaid} onclick={() => toggleFixed(item)} aria-label={`Tandai ${item.name} lunas`} aria-busy={busyFixedId === item.id} disabled={busyFixedId !== null}>
                {#if busyFixedId === item.id}
                  <span class="spinner" aria-hidden="true"></span>
                {:else}
                  <svg viewBox="0 0 24 24"><path pathLength="1" d="M5 13l4 4L19 7" /></svg>
                {/if}
              </button>
              <button type="button" class="row-text as-button" onclick={() => onFixed(item)}>
                <span class="row-title">{item.name}</span>
                <span class="row-sub tnum">Rencana Rp {formatNumber(item.planned)}</span>
              </button>
            </div>
            <button type="button" class="row-right as-button" onclick={() => onFixed(item)}>
              <span class="row-amount">Rp {formatNumber(actual)}</span>
              <span class="row-status" class:blue={variance > 0} class:red={variance < 0} class:amber={variance === 0 && progress.status.status === 'tight'}>
                {#if item.planned === 0}
                  Rp 0
                {:else if variance > 0}
                  Sisa <AnimatedNumber value={variance} />
                {:else if variance < 0}
                  Lebih <AnimatedNumber value={Math.abs(variance)} />
                {:else}
                  Lunas
                {/if}
              </span>
            </button>
          </div>
        {:else}
          <div class="empty-row">Belum ada pengeluaran tetap.</div>
        {/each}
      </div>
    </div>
  {/if}

  {#if homeFilter === 'all' || homeFilter === 'variable'}
    <div class="section" in:fly={{ y: 6, opacity: 0, ...sectionMotion }}>
      <div class="section-head">
        <h2>Pengeluaran Harian</h2>
        <span class="tnum muted-small">{formatNumber(summary.variableActual)} / {formatNumber(summary.variablePlanned)}</span>
      </div>
      <div class="list-card">
        {#each variableExpenses as cat, i (cat.id)}
          {@const progress = categoryProgress(data, cat)}
          {@const actual = progress.actual}
          {@const variance = progress.variance}
          <button
            type="button"
            class="var-row"
            onclick={() => onDetail(cat.id)}
            in:fly={{ y: 4, opacity: 0, ...rowMotion, delay: reducedMotion ? 0 : Math.min(i, 4) * 30 }}
            out:fade={rowOutMotion}
          >
            <span class="var-top">
              <span class="var-left">
                <span class="row-title">
                  {cat.name}
                  <span class="count">({progress.transactions.length})</span>
                </span>
                <span class="row-sub tnum">Terpakai Rp {formatNumber(actual)} dari Rp {formatNumber(cat.planned)}</span>
              </span>
              <span class="var-right">
                <span class="var-amounts">
                  <span class="row-amount" class:red={variance < 0}><AnimatedNumber value={variance} format={(n) => `${n < 0 ? '-' : ''}Rp ${formatNumber(Math.abs(n))}`} /></span>
                  <span class="row-sub">Sisa</span>
                </span>
                <svg class="chev" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" /></svg>
              </span>
            </span>
            <span class="mini-bar">
              <span class="mini-fill {progress.status.status === 'over' ? 'red' : progress.status.status === 'tight' ? 'amber' : 'blue'}" style="--fill: {progress.pct / 100}"></span>
            </span>
          </button>
        {:else}
          <div class="empty-row">Belum ada pengeluaran harian.</div>
        {/each}
      </div>
    </div>
  {/if}
</section>
