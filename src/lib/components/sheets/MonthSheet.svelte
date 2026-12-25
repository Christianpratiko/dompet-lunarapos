<script lang="ts">
  import { untrack } from 'svelte';
  import BottomSheet from '$lib/components/BottomSheet.svelte';
  import { currentPeriod } from '$lib/money';

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

  let {
    currentMonth,
    cycleStartDay = 1,
    onClose,
    onSelect
  }: {
    currentMonth: string;
    cycleStartDay?: number;
    onClose: () => void;
    onSelect: (month: string) => void;
  } = $props();

  let pickerYear = $state(untrack(() => Number(currentMonth.slice(0, 4)) || new Date().getFullYear()));

  function pickMonth(monthIndex: number, year: number) {
    const value = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
    onClose();
    onSelect(value);
  }

  function jumpToCurrentMonth() {
    const period = currentPeriod(new Date(), cycleStartDay);
    const [y, m] = period.split('-').map(Number);
    pickMonth(m - 1, y);
  }
</script>

<BottomSheet label="Pilih Periode" onclose={onClose}>
  <div class="sheet-head">
    <span class="handle" aria-hidden="true"></span>
    <div class="sheet-head-row">
      <button type="button" class="head-action" onclick={jumpToCurrentMonth}>Bulan Ini</button>
      <span class="sheet-title">Pilih Periode</span>
      <button type="button" class="close-round" aria-label="Tutup" onclick={onClose}>✕</button>
    </div>
  </div>
  <div class="sheet-body form-stack">
    <div class="year-row">
      <button type="button" class="year-arrow" aria-label="Tahun sebelumnya" onclick={() => (pickerYear -= 1)}>
        <svg viewBox="0 0 24 24"><path d="M15 19l-7-7 7-7" /></svg>
      </button>
      <span class="year-label">{pickerYear}</span>
      <button type="button" class="year-arrow" aria-label="Tahun berikutnya" onclick={() => (pickerYear += 1)}>
        <svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" /></svg>
      </button>
    </div>
    {#key pickerYear}
      <div class="month-grid">
        {#each MONTHS as m, idx (m)}
          {@const value = `${pickerYear}-${String(idx + 1).padStart(2, '0')}`}
          <button type="button" class="month-cell" class:selected={value === currentMonth} style="--i: {idx}" onclick={() => pickMonth(idx, pickerYear)}>
            {m}
          </button>
        {/each}
      </div>
    {/key}
  </div>
</BottomSheet>

<style>
  @media (prefers-reduced-motion: no-preference) {
    .month-cell {
      transition:
        background-color var(--dur-fast) var(--ease-out),
        border-color var(--dur-fast) var(--ease-out),
        color var(--dur-fast) var(--ease-out),
        transform var(--dur-fast) var(--ease-out);
    }
    .month-cell {
      animation: month-in var(--dur-med) var(--ease-out) calc(var(--i, 0) * var(--stagger)) both;
    }
    @keyframes month-in {
      from { opacity: 0; transform: translateY(4px) scale(0.98); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    .year-arrow { transition: transform var(--dur-fast) var(--ease-out), background-color var(--dur-fast) var(--ease-out); }
    .year-arrow:not(:disabled):active { transform: scale(var(--press-scale)); }
  }
</style>
