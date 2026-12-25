<script lang="ts">
  import { untrack } from 'svelte';
  import { goto } from '$app/navigation';
  import AnimatedNumber from '$lib/components/AnimatedNumber.svelte';
  import { api } from '$lib/api';
  import { budget } from '$lib/stores/budget.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { formatNumber, periodBounds, periodLabel } from '$lib/money';
  import type { MonthReport, ReportsResponse } from '$lib/types';

  const RANGES = [3, 6, 12] as const;

  let range = $state<(typeof RANGES)[number]>(6);
  let endMonth = $state('');
  let data = $state<ReportsResponse | null>(null);
  let loading = $state(false);
  let error = $state('');
  let selectedMonth = $state('');
  let exporting = $state(false);
  let seq = 0;

  const cycleDay = $derived(budget.state.household?.cycleStartDay ?? 1);
  const months = $derived<MonthReport[]>(data?.months ?? []);
  const latest = $derived(months.length ? months[months.length - 1] : null);
  const selected = $derived(months.find((m) => m.month === selectedMonth) ?? latest);
  const selectedIndex = $derived(selected ? months.findIndex((m) => m.month === selected.month) : -1);
  const prevSelected = $derived(selectedIndex > 0 ? months[selectedIndex - 1] : null);
  const segIndex = $derived(range === 3 ? 0 : range === 6 ? 1 : 2);
  const maxValue = $derived(Math.max(1, ...months.flatMap((m) => [m.totalPlanned, m.totalActual])));

  function shortMonth(month: string): string {
    const [y, m] = month.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('id-ID', { month: 'short' });
  }

  function longMonth(month: string): string {
    const [y, m] = month.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
  }

  function deltaText(cur: number, prev: number | null): string {
    if (prev === null) return '';
    const diff = cur - prev;
    if (diff === 0) return 'sama dengan bulan sebelumnya';
    const word = diff > 0 ? 'naik' : 'turun';
    if (prev === 0) return `${word} Rp ${formatNumber(Math.abs(diff))} dari bulan sebelumnya`;
    const pct = Math.round((Math.abs(diff) / prev) * 100);
    return `${word} Rp ${formatNumber(Math.abs(diff))} (${pct}%) dari bulan sebelumnya`;
  }

  async function fetchReports() {
    const mySeq = ++seq;
    loading = true;
    error = '';
    try {
      const res = await api.reports({ months: range, end: endMonth || undefined });
      if (mySeq !== seq) return;
      data = res;
      if (selectedMonth && !res.months.some((m) => m.month === selectedMonth)) {
        selectedMonth = '';
      }
    } catch (err) {
      if (mySeq !== seq) return;
      error = err instanceof Error ? err.message : 'Gagal memuat laporan.';
    } finally {
      if (mySeq === seq) loading = false;
    }
  }

  $effect(() => {
    range;
    endMonth;
    untrack(() => {
      void fetchReports();
    });
  });

  function addDays(iso: string, days: number): string {
    const d = new Date(`${iso}T00:00:00`);
    d.setDate(d.getDate() + days);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  async function downloadCsv() {
    if (exporting || months.length === 0) return;
    exporting = true;
    try {
      const first = months[0].month;
      const last = months[months.length - 1].month;
      const from = periodBounds(first, cycleDay).start;
      const to = addDays(periodBounds(last, cycleDay).end, -1);
      const { blob, filename } = await api.downloadExport('csv', { from, to });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Laporan diekspor');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengekspor laporan.', 'error');
    } finally {
      exporting = false;
    }
  }
</script>

<section class="view report-view">
  <header class="report-head">
    <button
      type="button"
      class="report-back"
      aria-label="Kembali ke Rencana"
      title="Kembali"
      onclick={() => goto('/rencana')}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 19l-7-7 7-7" /></svg>
    </button>
    <h1 class="report-title">Laporan</h1>
  </header>

  <div class="list-card report-controls">
    <div class="report-range-row">
      <span class="field-label">Rentang</span>
      <div class="segmented" role="group" aria-label="Rentang laporan">
        <span class="seg-thumb" aria-hidden="true" style="--seg-index: {segIndex}"></span>
        {#each RANGES as r (r)}
          <button type="button" class:active={range === r} aria-pressed={range === r} onclick={() => (range = r)}>{r} bulan</button>
        {/each}
      </div>
    </div>
    <div class="form-row">
      <label for="report-end">Sampai Bulan</label>
      <input id="report-end" type="month" bind:value={endMonth} />
    </div>
  </div>

  {#if error}
    <div class="error-banner report-error" role="alert">
      <span>{error}</span>
      <button type="button" onclick={() => fetchReports()} disabled={loading}>Coba lagi</button>
    </div>
  {/if}

  {#if loading && !data}
    <div class="empty-row">Memuat laporan…</div>
  {:else if data}
    {#if selected}
      {@const remaining = selected.totalPlanned - selected.totalActual}
      <div class="card report-summary">
        <div class="report-summary-head">
          <span class="muted-small">{periodLabel(selected.month, cycleDay)}</span>
          <span class="report-summary-meta muted-small">{selectedIndex + 1} / {months.length}</span>
        </div>
        <div class="report-metrics">
          <div class="report-metric">
            <span class="muted-small">Pemasukan</span>
            <span class="report-metric-value money">Rp <AnimatedNumber value={selected.income} /></span>
          </div>
          <div class="report-metric">
            <span class="muted-small">Rencana</span>
            <span class="report-metric-value money">Rp <AnimatedNumber value={selected.totalPlanned} /></span>
          </div>
          <div class="report-metric">
            <span class="muted-small">Aktual</span>
            <span class="report-metric-value money">Rp <AnimatedNumber value={selected.totalActual} /></span>
          </div>
        </div>
        <div class="report-remaining">
          <span class="muted-small">Rencana vs Aktual</span>
          <span class="report-remaining-value money" class:positive={remaining >= 0} class:negative={remaining < 0}>
            {remaining >= 0 ? 'Sisa' : 'Lebih'} Rp {formatNumber(Math.abs(remaining))}
          </span>
        </div>
        {#if prevSelected}
          <p class="report-delta muted-small">Aktual {deltaText(selected.totalActual, prevSelected.totalActual)}</p>
        {/if}
      </div>
    {/if}

    <div class="section">
      <div class="section-head">
        <h2>Rencana vs Aktual</h2>
      </div>
      {#if months.length === 0}
        <div class="empty-row">Belum ada data laporan untuk rentang ini.</div>
      {:else}
        <div class="card report-chart-card">
          <div class="report-legend" aria-hidden="true">
            <span><i class="dot-plan"></i>Rencana</span>
            <span><i class="dot-actual"></i>Aktual</span>
          </div>
          <div class="report-chart" role="group" aria-label={`Grafik rencana dan aktual ${months.length} bulan`}>
            {#each months as m (m.month)}
              {@const isSelected = selected?.month === m.month}
              <button
                type="button"
                class="report-col"
                class:selected={isSelected}
                aria-pressed={isSelected}
                aria-label={`${periodLabel(m.month, cycleDay)}: rencana Rp ${formatNumber(m.totalPlanned)}, aktual Rp ${formatNumber(m.totalActual)}`}
                onclick={() => (selectedMonth = m.month)}
              >
                <span class="report-bars" aria-hidden="true">
                  <span class="report-bar plan" style="height: {Math.max(2, (m.totalPlanned / maxValue) * 100)}%"></span>
                  <span class="report-bar actual" style="height: {Math.max(2, (m.totalActual / maxValue) * 100)}%"></span>
                </span>
                <span class="report-col-label" aria-hidden="true">{cycleDay === 1 ? shortMonth(m.month) : periodLabel(m.month, cycleDay)}</span>
              </button>
            {/each}
          </div>
        </div>
      {/if}
    </div>

    {#if months.length >= 2}
      <div class="section">
        <div class="section-head">
          <h2>Perbandingan Bulanan</h2>
        </div>
        <div class="list-card">
          {#each months as m, i (m.month)}
            {@const prev = i > 0 ? months[i - 1] : null}
            <div class="row report-compare-row">
              <span class="row-main">
                <span class="row-title">{periodLabel(m.month, cycleDay)}</span>
                <span class="row-sub">{prev ? `Aktual ${deltaText(m.totalActual, prev.totalActual)}` : 'Bulan pertama rentang'}</span>
              </span>
              <span class="row-right">
                <span class="row-amount money">Rp {formatNumber(m.totalActual)}</span>
              </span>
            </div>
          {/each}
        </div>
      </div>
    {/if}

    {#if selected}
      <div class="section">
        <div class="section-head">
          <h2>Rincian Kategori</h2>
          <span class="muted-small">{longMonth(selected.month)}</span>
        </div>
        <div class="list-card">
          {#each selected.byCategory as cat (cat.categoryId)}
            <div class="row report-cat-row">
              <span class="row-main">
                <span class="row-title">{cat.name}</span>
                <span class="row-sub">{cat.group === 'fixed' ? 'Tetap' : 'Harian'}</span>
              </span>
              <span class="row-right">
                <span class="row-amount money">Rp {formatNumber(cat.actual)}</span>
                <span class="row-sub tnum">Rencana Rp {formatNumber(cat.planned)}</span>
              </span>
            </div>
          {:else}
            <div class="empty-row">Belum ada kategori pada periode ini.</div>
          {/each}
        </div>
      </div>
    {/if}

    <button
      type="button"
      class="ghost-pill wide"
      onclick={downloadCsv}
      disabled={exporting || months.length === 0}
      aria-busy={exporting}
    >
      {exporting ? 'Menyiapkan…' : 'Unduh CSV'}
    </button>
  {:else}
    <div class="empty-row">Belum ada data laporan.</div>
  {/if}
</section>
