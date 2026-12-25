<script lang="ts">
  import BottomSheet from '$lib/components/BottomSheet.svelte';
  import { amountInput } from '$lib/amountInput';
  import { budget } from '$lib/stores/budget.svelte';
  import { historyFilter, resetHistoryFilter } from '$lib/stores/historyFilter.svelte';
  import { currentMonth, shiftMonth } from '$lib/money';

  let { onClose }: { onClose: () => void } = $props();

  const nowMonth = currentMonth();
  const nowYear = nowMonth.slice(0, 4);
  const presets = [
    { key: 'month', label: 'Bulan ini', from: nowMonth, to: nowMonth },
    { key: 'quarter', label: '3 bulan', from: shiftMonth(nowMonth, -2), to: nowMonth },
    { key: 'year', label: 'Tahun ini', from: `${nowYear}-01`, to: `${nowYear}-12` },
    { key: 'all', label: 'Semua', from: '', to: '' }
  ];

  const accounts = $derived(budget.state.accounts);
  const categories = $derived(budget.state.categories);
  const hasChanges = $derived(
    historyFilter.fromMonth !== '' ||
      historyFilter.toMonth !== '' ||
      historyFilter.accountId !== '' ||
      historyFilter.categoryId !== '' ||
      historyFilter.minAmount !== '' ||
      historyFilter.maxAmount !== '' ||
      historyFilter.sort !== 'date_desc'
  );

  function applyPreset(from: string, to: string) {
    historyFilter.fromMonth = from;
    historyFilter.toMonth = to;
  }
</script>

<BottomSheet label="Filter Riwayat" tall onclose={onClose}>
  <div class="sheet-head">
    <span class="handle" aria-hidden="true"></span>
    <div class="sheet-head-row">
      <button type="button" class="head-action" onclick={resetHistoryFilter} disabled={!hasChanges}>Reset</button>
      <span class="sheet-title">Filter Riwayat</span>
      <button type="button" class="head-action strong" onclick={onClose}>Selesai</button>
    </div>
  </div>
  <div class="sheet-body form-stack">
    <div class="history-presets" role="group" aria-label="Periode cepat">
      {#each presets as p (p.key)}
        <button
          type="button"
          class="history-preset"
          class:active={historyFilter.fromMonth === p.from && historyFilter.toMonth === p.to}
          aria-pressed={historyFilter.fromMonth === p.from && historyFilter.toMonth === p.to}
          onclick={() => applyPreset(p.from, p.to)}
        >
          {p.label}
        </button>
      {/each}
    </div>

    <div class="list-card form-card">
      <div class="form-row">
        <label for="hist-from">Dari bulan</label>
        <input id="hist-from" type="month" bind:value={historyFilter.fromMonth} />
      </div>
      <div class="form-row">
        <label for="hist-to">Sampai bulan</label>
        <input id="hist-to" type="month" bind:value={historyFilter.toMonth} />
      </div>
      <div class="form-row">
        <label for="hist-account">Rekening</label>
        <select id="hist-account" bind:value={historyFilter.accountId}>
          <option value="">Semua</option>
          {#each accounts as a (a.id)}
            <option value={a.id}>{a.name}</option>
          {/each}
        </select>
      </div>
      <div class="form-row">
        <label for="hist-category">Pos anggaran</label>
        <select id="hist-category" bind:value={historyFilter.categoryId}>
          <option value="">Semua</option>
          {#each categories as c (c.id)}
            <option value={c.id}>{c.name}</option>
          {/each}
        </select>
      </div>
      <div class="form-row">
        <label for="hist-min">Nominal min</label>
        <div class="history-rp-field">
          <span class="history-rp-prefix" aria-hidden="true">Rp</span>
          <input
            id="hist-min"
            type="text"
            inputmode="numeric"
            placeholder="Tanpa batas"
            use:amountInput={{
              value: historyFilter.minAmount,
              oninput: (v) => (historyFilter.minAmount = v)
            }}
          />
        </div>
      </div>
      <div class="form-row">
        <label for="hist-max">Nominal maks</label>
        <div class="history-rp-field">
          <span class="history-rp-prefix" aria-hidden="true">Rp</span>
          <input
            id="hist-max"
            type="text"
            inputmode="numeric"
            placeholder="Tanpa batas"
            use:amountInput={{
              value: historyFilter.maxAmount,
              oninput: (v) => (historyFilter.maxAmount = v)
            }}
          />
        </div>
      </div>
      <div class="form-row">
        <label for="hist-sort">Urutkan</label>
        <select id="hist-sort" bind:value={historyFilter.sort}>
          <option value="date_desc">Terbaru</option>
          <option value="date_asc">Terlama</option>
          <option value="amount_desc">Terbesar</option>
          <option value="amount_asc">Terkecil</option>
        </select>
      </div>
    </div>

    <p class="field-hint">Perubahan langsung diterapkan ke daftar riwayat.</p>
  </div>
</BottomSheet>
