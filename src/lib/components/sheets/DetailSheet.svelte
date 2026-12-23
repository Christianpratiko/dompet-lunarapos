<script lang="ts">
  import AnimatedNumber from '$lib/components/AnimatedNumber.svelte';
  import BottomSheet from '$lib/components/BottomSheet.svelte';
  import { fade, fly } from 'svelte/transition';
  import { flip } from 'svelte/animate';
  import { budget, removeTransaction, restoreTransaction } from '$lib/stores/budget.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { categoryProgress } from '$lib/budget';
  import { formatNumber, shortDate } from '$lib/money';
  import { easeAppleOut, prefersReducedMotion } from '$lib/motion';
  import type { Category, Transaction } from '$lib/types';

  let {
    category,
    onClose,
    onAdd,
    onEdit
  }: {
    category: Category;
    onClose: () => void;
    onAdd: (categoryId: string) => void;
    onEdit: (tx: Transaction) => void;
  } = $props();

  const progress = $derived(categoryProgress(budget.state, category));
  const variance = $derived(progress.variance);
  const transactions = $derived(progress.transactions);
  const reducedMotion = prefersReducedMotion();
  const rowMotion = { duration: reducedMotion ? 0 : 180, easing: easeAppleOut };
  const rowOutMotion = { duration: reducedMotion ? 0 : 150, easing: easeAppleOut };
  const rowFlip = { duration: reducedMotion ? 0 : 220, easing: easeAppleOut };

  async function undoDelete(removed: Transaction) {
    try {
      await restoreTransaction(removed);
      showToast('Transaksi dipulihkan');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memulihkan transaksi.', 'error');
    }
  }

  async function deleteTx(tx: Transaction) {
    try {
      const removed = await removeTransaction(tx.id);
      showToast(
        'Transaksi dihapus',
        'ok',
        removed ? { label: 'Urungkan', onClick: () => void undoDelete(removed) } : undefined
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus transaksi.', 'error');
    }
  }
</script>

<BottomSheet label={`Detail ${category.name}`} tall onclose={onClose}>
  <div class="sheet-head">
    <span class="handle" aria-hidden="true"></span>
    <div class="sheet-head-row">
      <div>
        <h3>{category.name}</h3>
        <p class="row-sub tnum">Sisa Rp <AnimatedNumber value={variance} /> dari Rencana Rp <AnimatedNumber value={category.planned} /></p>
      </div>
      <button type="button" class="close-round" aria-label="Tutup" onclick={onClose}>✕</button>
    </div>
  </div>
  <div class="sheet-body">
    <div class="list-card">
      {#each transactions as tx, i (tx.id)}
        <div
          class="row"
          in:fly={{ y: 4, opacity: 0, ...rowMotion, delay: reducedMotion ? 0 : Math.min(i, 4) * 30 }}
          out:fade={rowOutMotion}
          animate:flip={rowFlip}
        >
          <button
            type="button"
            class="row-main as-button"
            aria-label={`Ubah transaksi ${tx.note ?? category.name}`}
            onclick={() => onEdit(tx)}
          >
            <span class="row-title">{tx.note ?? category.name}</span>
            <span class="row-sub">
              {#if tx.pending}
                Menunggu koneksi
              {:else}
                {shortDate(tx.occurredOn)}
              {/if}
            </span>
          </button>
          <div class="row-right inline">
            <span class="row-amount">−Rp {formatNumber(tx.amount)}</span>
            <button type="button" class="x-btn" aria-label="Hapus transaksi" onclick={() => deleteTx(tx)}>✕</button>
          </div>
        </div>
      {:else}
        <div class="empty-row">Belum ada catatan di {category.name}</div>
      {/each}
    </div>
  </div>
  <div class="sheet-foot">
    <button type="button" class="primary-btn wide" onclick={() => onAdd(category.id)}>
      + Tambah ke Kategori Ini
    </button>
  </div>
</BottomSheet>
