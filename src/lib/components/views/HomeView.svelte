<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { fade, fly } from 'svelte/transition';
  import { flip } from 'svelte/animate';
  import AnimatedNumber from '$lib/components/AnimatedNumber.svelte';
  import { DUR, STAGGER_MS, easeAppleOut, takeMountIntro } from '$lib/motion';
  import { motionPrefs } from '$lib/motionState.svelte';
  import { isViewer, setFixedActual } from '$lib/stores/budget.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { categoryActual, budgetStatus, categoryProgress, trendInsight } from '$lib/budget';
  import type { PlanSummary } from '$lib/budget';
  import TrendCard from '$lib/components/TrendCard.svelte';
  import { formatNumber, currentPeriod } from '$lib/money';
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
  let settledId = $state<string | null>(null);
  let settleTimer: ReturnType<typeof setTimeout> | null = null;
  let mounted = $state(false);
  onMount(() => {
    mounted = true;
  });
  onDestroy(() => {
    if (settleTimer) clearTimeout(settleTimer);
  });

  const intro = takeMountIntro('home');
  const sectionMotion = $derived({
    duration: !mounted || motionPrefs.reduced ? 0 : DUR.med,
    easing: easeAppleOut
  });
  const sectionDelay = (i: number) => (!mounted || motionPrefs.reduced ? 0 : i * STAGGER_MS);
  const rowMotion = $derived({
    duration: !mounted || motionPrefs.reduced ? 0 : DUR.med,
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
  const segIndex = $derived(homeFilter === 'all' ? 0 : homeFilter === 'fixed' ? 1 : 2);

  const usageStatus = $derived(budgetStatus(summary.totalPlanned, summary.totalActual));
  const trend = $derived(trendInsight(data));
  const remaining = $derived(summary.totalPlanned - summary.totalActual);

  async function copyRemaining() {
    const text = `Rp ${formatNumber(remaining)}`;
    try {
      await navigator.clipboard.writeText(text);
      showToast('Sisa anggaran disalin');
    } catch {
      showToast('Gagal menyalin sisa anggaran', 'error');
    }
  }

  const cycleDay = $derived(data.household?.cycleStartDay ?? 1);
  const viewer = $derived(isViewer());
  const allocationBadge = $derived.by(() => {
    if (data.month <= currentPeriod(new Date(), cycleDay)) return null;
    const s = summary;
    if (s.unallocated < 0) return { text: `Melebihi pemasukan ${formatNumber(Math.abs(s.unallocated))}`, tone: 'red' };
    if (s.unallocated > 0) return { text: `Belum dialokasikan ${formatNumber(s.unallocated)}`, tone: 'blue' };
    return null;
  });

  async function toggleFixed(cat: Category) {
    if (viewer || cat.planned === 0 || busyFixedId) return;
    const actual = categoryActual(data, cat.id);
    const paid = actual >= cat.planned;
    busyFixedId = cat.id;
    try {
      await setFixedActual(cat.id, paid ? 0 : cat.planned, data.defaultAccountId ?? undefined);
      showToast(paid ? 'Tanda lunas dibatalkan' : 'Ditandai lunas');
      if (!paid && !motionPrefs.reduced) {
        settledId = cat.id;
        if (settleTimer) clearTimeout(settleTimer);
        settleTimer = setTimeout(() => {
          settledId = null;
          settleTimer = null;
        }, DUR.slow);
      }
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
      <span class="muted-small">Pemakaian Bulan Ini</span>
      {#if allocationBadge}
        {#key allocationBadge.text}
          <span class="badge {allocationBadge.tone}" in:fly={{ y: 2, opacity: 0, duration: !mounted || motionPrefs.reduced ? 0 : DUR.fast, easing: easeAppleOut }}>{allocationBadge.text}</span>
        {/key}
      {/if}
    </div>
    <div class="hero-balance">
      <AnimatedNumber animateOnMount={intro} value={summary.totalActual} format={(n) => `Rp ${formatNumber(n)}`} />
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
        <span class="metric-value"><AnimatedNumber animateOnMount={intro} value={summary.income} /></span>
      </div>
      <div class="metric separated">
        <span class="metric-label">Rencana</span>
        <span class="metric-value"><AnimatedNumber animateOnMount={intro} value={summary.totalPlanned} /></span>
      </div>
      <div class="metric separated">
        <span class="metric-head">
          <span class="metric-label">Sisa Anggaran</span>
          <button
            type="button"
            class="metric-copy"
            aria-label="Salin sisa anggaran"
            title="Salin sisa anggaran"
            onclick={copyRemaining}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="9" y="9" width="11" height="11" rx="2" />
              <path d="M5 15V6a2 2 0 012-2h9" />
            </svg>
          </button>
        </span>
        <span class="metric-value" class:red={remaining < 0}><AnimatedNumber animateOnMount={intro} value={remaining} /></span>
      </div>
    </div>
  </div>


  {#if trend.periods.length >= 2 && (trend.average !== null || data.trend.some((m) => m.total > 0))}
    <TrendCard insight={trend} />
  {/if}

  <div class="segmented" role="group" aria-label="Filter pengeluaran">
    <span class="seg-thumb" aria-hidden="true" style="--seg-index: {segIndex}"></span>
    <button type="button" class:active={homeFilter === 'all'} aria-pressed={homeFilter === 'all'} onclick={() => (homeFilter = 'all')}>Semua</button>
    <button type="button" class:active={homeFilter === 'fixed'} aria-pressed={homeFilter === 'fixed'} onclick={() => (homeFilter = 'fixed')}>Tetap</button>
    <button type="button" class:active={homeFilter === 'variable'} aria-pressed={homeFilter === 'variable'} onclick={() => (homeFilter = 'variable')}>Harian</button>
  </div>

  {#key homeFilter}
  {#if homeFilter === 'all' || homeFilter === 'fixed'}
    <div class="section" in:fly={{ y: 6, opacity: 0, ...sectionMotion, delay: sectionDelay(0) }}>
      <div class="section-head">
        <h2>Pengeluaran Tetap</h2>
        <span class="tnum muted-small"><AnimatedNumber value={summary.fixedActual} /> / <AnimatedNumber value={summary.fixedPlanned} /></span>
      </div>
      <div class="list-card">
        {#each fixedExpenses as item, i (item.id)}
          {@const progress = categoryProgress(data, item)}
          {@const actual = progress.actual}
          {@const isPaid = item.planned > 0 && actual >= item.planned}
          {@const variance = progress.variance}
          <div
            class="row fixed-row"
            class:settling={settledId === item.id}
            in:fly={{ y: 4, opacity: 0, ...rowMotion, delay: !mounted || motionPrefs.reduced ? 0 : Math.min(i, 4) * STAGGER_MS }}
            out:fade={rowOutMotion}
            animate:flip={rowFlip}
          >
            <button type="button" class="check" class:checked={isPaid} onclick={() => toggleFixed(item)} aria-label={`Tandai ${item.name} lunas`} aria-busy={busyFixedId === item.id} disabled={viewer || busyFixedId !== null}>
              {#if busyFixedId === item.id}
                <span class="spinner" aria-hidden="true"></span>
              {:else}
                <svg viewBox="0 0 24 24"><path pathLength="1" d="M5 13l4 4L19 7" /></svg>
              {/if}
            </button>
            <button type="button" class="fixed-main" onclick={() => onFixed(item)}>
              <span class="row-title">{item.name}</span>
              <span class="fixed-meta">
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
                <span class="row-amount">Rp <AnimatedNumber value={actual} /></span>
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
    <div class="section" in:fly={{ y: 6, opacity: 0, ...sectionMotion, delay: sectionDelay(homeFilter === 'all' ? 1 : 0) }}>
      <div class="section-head">
        <h2>Pengeluaran Harian</h2>
        <span class="tnum muted-small"><AnimatedNumber value={summary.variableActual} /> / <AnimatedNumber value={summary.variablePlanned} /></span>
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
            in:fly={{ y: 4, opacity: 0, ...rowMotion, delay: !mounted || motionPrefs.reduced ? 0 : Math.min(i, 4) * STAGGER_MS }}
            out:fade={rowOutMotion}
            animate:flip={rowFlip}
          >
            <span class="var-top">
              <span class="var-left">
                <span class="row-title">
                  {cat.name}
                  <span class="count">({progress.transactions.length})</span>
                </span>
              </span>
              <span class="var-right">
                <span class="var-amounts">
                  <span class="row-amount" class:red={variance < 0}><AnimatedNumber value={variance} format={(n) => `${n < 0 ? '-' : ''}Rp ${formatNumber(Math.abs(n))}`} /></span>
                  <span class="row-sub tnum">Terpakai Rp <AnimatedNumber value={actual} /></span>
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
  {/key}
</section>
