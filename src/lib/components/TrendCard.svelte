<script lang="ts">
  import type { TrendInsight } from '$lib/budget';
  import { formatNumber } from '$lib/money';

  let { insight }: { insight: TrendInsight } = $props();

  function shortMonth(month: string): string {
    const [y, m] = month.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('id-ID', { month: 'short' });
  }

  function longMonth(month: string): string {
    const [y, m] = month.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
  }

  const maxTotal = $derived(Math.max(1, ...insight.periods.map((p) => p.total)));
  const chartLabel = $derived(
    insight.periods.map((p) => `${longMonth(p.month)}: Rp ${formatNumber(p.total)}`).join(', ')
  );
  const avgLabel = $derived(
    insight.average === null
      ? ''
      : `Rata-rata 3 bulan Rp ${formatNumber(insight.average)}${
          insight.deltaPct === null || insight.deltaPct === 0
            ? ''
            : ` · bulan ini ${insight.deltaPct > 0 ? 'naik' : 'turun'} ${Math.abs(insight.deltaPct)}%`
        }`
  );
</script>

<div class="trend-card">
  <span class="trend-title">Tren Pengeluaran</span>
  <div class="trend-chart" role="img" aria-label={chartLabel}>
    {#each insight.periods as p (p.month)}
      <div class="trend-col">
        <div
          class="trend-bar"
          class:current={p.current}
          style="height: {Math.max(2, (p.total / maxTotal) * 100)}%"
        ></div>
      </div>
    {/each}
  </div>
  <div class="trend-labels" aria-hidden="true">
    {#each insight.periods as p (p.month)}
      <span class="trend-label tnum" class:current={p.current}>{shortMonth(p.month)}</span>
    {/each}
  </div>
  {#if insight.average !== null}
    <p class="trend-summary tnum">{avgLabel}</p>
    {#if insight.mover}
      <p class="trend-summary tnum">
        {insight.mover.name} naik Rp {formatNumber(insight.mover.delta)} dari rata-rata
      </p>
    {/if}
  {/if}
</div>
