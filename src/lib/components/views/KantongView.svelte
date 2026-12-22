<script lang="ts">
  import { deleteKantongLog } from '$lib/stores/budget.svelte';
  import { askConfirm } from '$lib/stores/confirm.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { kantongStats, budgetStatus } from '$lib/budget';
  import { formatNumber, shortDate } from '$lib/money';
  import type { BudgetState, Kantong, KantongLog } from '$lib/types';

  let {
    data,
    activeId = $bindable(),
    onOpenKantong,
    onEditKantong
  }: {
    data: BudgetState;
    activeId: string | null;
    onOpenKantong: () => void;
    onEditKantong: (kantongId: string) => void;
  } = $props();

  const activeKantong = $derived(
    data.kantongs.find((k) => k.id === activeId) ?? data.kantongs[0] ?? null
  );

  function selectKantong(id: string) {
    activeId = id;
  }

  function removeKantongLog(k: Kantong, log: KantongLog) {
    askConfirm(
      'Hapus Catatan Rekening?',
      `"${log.description}" senilai Rp ${formatNumber(log.amount)} akan dihapus.`,
      async () => {
        await deleteKantongLog(k.id, log.id);
        showToast('Catatan rekening dihapus');
      }
    );
  }
</script>

<section class="view">
  <div class="section-head overlay-head">
    <h2>Rekening</h2>
    <button type="button" class="soft-link-btn blue" onclick={onOpenKantong}>+ Rekening Baru</button>
  </div>

  {#if data.kantongs.length === 0}
    <div class="empty-card">
      <p>Belum ada rekening.</p>
      <button type="button" class="primary-btn" onclick={onOpenKantong}>+ Buat Rekening</button>
    </div>
  {:else}
    <div class="kantong-carousel">
      {#each data.kantongs as k (k.id)}
        {@const stats = kantongStats(k)}
        {@const status = budgetStatus(stats.planned, stats.actual)}
        {@const pct = stats.planned > 0 ? Math.min(100, Math.round((stats.actual / stats.planned) * 100)) : 0}
        <button type="button" class="kantong-card" class:active={activeKantong?.id === k.id} onclick={() => selectKantong(k.id)}>
          <span class="kantong-top">
            <span class="kantong-name">
              <span class="color-dot" style="background: {k.color}"></span>
              {k.name}
            </span>
            <span class="badge {status.status === 'over' ? 'red' : status.status === 'tight' ? 'amber' : status.status === 'safe' ? 'green' : 'blue'}">{status.label}</span>
          </span>
          <span class="kantong-main">
            <span class="row-sub">Sisa Saldo</span>
            <span class="kantong-amount" class:negative={stats.remaining < 0}>
              {stats.remaining < 0 ? '-' : ''}Rp {formatNumber(Math.abs(stats.remaining))}
            </span>
          </span>
          <span class="mini-bar" aria-hidden="true">
            <span class="mini-fill {status.status === 'over' ? 'red' : status.status === 'tight' ? 'amber' : 'blue'}" style="width: {pct}%"></span>
          </span>
          <span class="kantong-stats">
            <span>
              <span class="row-sub">Alokasi Dana</span>
              <span class="row-amount">Rp {formatNumber(stats.planned)}</span>
            </span>
            <span class="separated">
              <span class="row-sub">Total Terpakai</span>
              <span class="row-amount">Rp {formatNumber(stats.actual)}</span>
            </span>
          </span>
        </button>
      {/each}
    </div>

    {#if activeKantong}
      {@const k = activeKantong}
      <div class="kantong-toolbar">
        <button type="button" class="soft-link-btn blue" onclick={() => onEditKantong(k.id)}>Kelola Rekening</button>
      </div>

      <div class="section">
        <div class="section-head">
          <h3>Riwayat {k.name}</h3>
          <span class="muted-small">{k.logs.length} transaksi</span>
        </div>
        <div class="list-card">
          {#each k.logs as log (log.id)}
            <div class="row">
              <div class="row-main">
                <span class="row-title">{log.description}</span>
                <span class="log-meta">
                  <span>{shortDate(log.occurredOn)}</span>
                  <span class="tag-pill">{k.name}</span>
                </span>
              </div>
              <div class="row-right inline">
                <span class="row-amount">Rp {formatNumber(log.amount)}</span>
                <button type="button" class="x-btn" aria-label="Hapus catatan" onclick={() => removeKantongLog(k, log)}>✕</button>
              </div>
            </div>
          {:else}
            <div class="empty-row">Belum ada riwayat.</div>
          {/each}
        </div>
      </div>
    {/if}
  {/if}
</section>
