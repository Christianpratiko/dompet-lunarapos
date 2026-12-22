<script lang="ts">
  import BottomSheet from '$lib/components/BottomSheet.svelte';
  import { budget, removeTransaction } from '$lib/stores/budget.svelte';
  import { askConfirm } from '$lib/stores/confirm.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { categoryActual } from '$lib/budget';
  import { formatNumber, formatSigned, moneyKindMeta, shortDate } from '$lib/money';
  import type { Category, Transaction } from '$lib/types';

  let {
    category,
    onClose,
    onAdd
  }: { category: Category; onClose: () => void; onAdd: (categoryId: string) => void } = $props();

  const actual = $derived(categoryActual(budget.state, category.id));
  const variance = $derived(category.planned - actual);
  const transactions = $derived(
    budget.state.transactions.filter((t) => t.kind === 'expense' && t.categoryId === category.id)
  );

  function deleteTx(tx: Transaction) {
    const note = tx.note ?? category.name;
    askConfirm('Hapus Transaksi?', `"${note}" senilai Rp ${formatNumber(tx.amount)} akan dihapus.`, async () => {
      await removeTransaction(tx.id);
      showToast('Transaksi dihapus');
    });
  }
</script>

<BottomSheet label={`Detail ${category.name}`} tall onclose={onClose}>
  <div class="sheet-head">
    <span class="handle" aria-hidden="true"></span>
    <div class="sheet-head-row">
      <div>
        <h3>{category.name}</h3>
        <p class="row-sub tnum">Sisa Rp {formatNumber(variance)} dari Rencana Rp {formatNumber(category.planned)}</p>
      </div>
      <button type="button" class="close-round" aria-label="Tutup" onclick={onClose}>✕</button>
    </div>
  </div>
  <div class="sheet-body">
    <div class="list-card">
      {#each transactions as tx (tx.id)}
        {@const meta = moneyKindMeta(tx.kind)}
        <div class="row">
          <div class="row-main">
            <span class="row-title">{tx.note ?? category.name}</span>
            <span class="row-sub">
              {shortDate(tx.occurredOn)}{meta.tag ? ` · ${meta.tag}` : ''}
            </span>
          </div>
          <div class="row-right inline">
            <span class="row-amount" class:green={meta.tone === 'positive'} class:muted={meta.tone === 'muted'}>
              {formatSigned(tx.amount, tx.kind)}
            </span>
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
