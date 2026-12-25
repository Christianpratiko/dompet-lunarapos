<script lang="ts">
  import { untrack } from 'svelte';
  import { fly } from 'svelte/transition';
  import AnimatedNumber from '$lib/components/AnimatedNumber.svelte';
  import BottomSheet from '$lib/components/BottomSheet.svelte';
  import { DUR, STAGGER_MS, easeAppleOut } from '$lib/motion';
  import { motionPrefs } from '$lib/motionState.svelte';
  import { budget, isViewer, removeTransaction, restoreTransaction, setFixedActual } from '$lib/stores/budget.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { categoryActual, categoryProgress } from '$lib/budget';
  import { formatNumber, parseAmount, shortDate } from '$lib/money';
  import { amountInput } from '$lib/amountInput';
  import { defaultAccountOf, type Category, type Transaction } from '$lib/types';

  let {
    category,
    onClose,
    onAddPayment
  }: { category: Category; onClose: () => void; onAddPayment: (categoryId: string) => void } = $props();

  let fixedInput = $state(untrack(() => String(categoryActual(budget.state, category.id))));
  let accountId = $state(untrack(() => defaultAccountOf(budget.state.accounts, budget.state.defaultAccountId)?.id ?? ''));
  let saving = $state(false);
  let error = $state('');
  const reducedMotion = $derived(motionPrefs.reduced);
  const viewer = $derived(isViewer());

  const progress = $derived(categoryProgress(budget.state, category));
  const payments = $derived(progress.transactions);

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (viewer || saving) return;
    saving = true;
    error = '';
    try {
      await setFixedActual(category.id, parseAmount(fixedInput), accountId || undefined);
      onClose();
      showToast('Pos diperbarui');
    } catch (err) {
      error = err instanceof Error ? err.message : 'Gagal menyimpan perubahan.';
    } finally {
      saving = false;
    }
  }

  async function undoDelete(removed: Transaction) {
    try {
      await restoreTransaction(removed);
      showToast('Transaksi dipulihkan');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memulihkan transaksi.', 'error');
    }
  }

  async function deletePayment(tx: Transaction) {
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

  function addPayment() {
    onAddPayment(category.id);
  }
</script>

<BottomSheet label={`Perbarui ${category.name}`} tall onclose={onClose}>
  <div class="sheet-head">
    <span class="handle" aria-hidden="true"></span>
    <div class="sheet-head-row">
      <button type="button" class="head-action" onclick={onClose} disabled={saving}>Batal</button>
      <span class="sheet-title">{category.name}</span>
      <button type="submit" form="fixed-form" class="head-action strong" disabled={viewer || saving}>{saving ? 'Menyimpan…' : 'Simpan'}</button>
    </div>
  </div>
  <form id="fixed-form" class="sheet-body form-stack" onsubmit={submit} aria-busy={saving}>
    <div class="list-card form-card">
      <div
        class="form-row static"
        in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, delay: reducedMotion ? 0 : 0, easing: easeAppleOut }}
      >
        <span>Target Rencana</span>
        <span class="row-amount">Rp <AnimatedNumber value={category.planned} /></span>
      </div>
      <div
        class="form-row"
        in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, delay: reducedMotion ? 0 : STAGGER_MS, easing: easeAppleOut }}
      >
        <label for="fixed-input">Total Terbayar (Rp)</label>
        <input id="fixed-input" class="amount-field bold" type="text" inputmode="numeric" required placeholder="0" use:amountInput={{ value: fixedInput, oninput: (v) => (fixedInput = v) }} disabled={viewer} />
      </div>
      <div
        class="form-row"
        in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, delay: reducedMotion ? 0 : STAGGER_MS * 2, easing: easeAppleOut }}
      >
        <label for="fixed-account">Dari Rekening</label>
        <select id="fixed-account" bind:value={accountId} disabled={viewer}>
          {#each budget.state.accounts as a (a.id)}
            <option value={a.id}>{a.name}</option>
          {/each}
        </select>
      </div>
    </div>
    <p class="muted-small fixed-helper">Nilai total terbayar. Pembayaran individual tetap tersimpan.</p>
    <div class="quick-grid">
      <button type="button" class="ghost-pill" onclick={() => (fixedInput = '0')} disabled={viewer}>Atur ke Rp 0</button>
      <button type="button" class="green-pill" onclick={() => (fixedInput = String(category.planned))} disabled={viewer}>Lunasi 100%</button>
    </div>

    <div class="section">
      <div class="section-head">
        <h3>Pembayaran Individual</h3>
        <span class="muted-small">{payments.length} transaksi</span>
      </div>
      <div class="list-card">
        {#each payments as tx, i (tx.id)}
          <div
            class="row"
            in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, delay: reducedMotion ? 0 : Math.min(i, 4) * STAGGER_MS, easing: easeAppleOut }}
          >
            <div class="row-main">
              <span class="row-title">{tx.note ?? category.name}</span>
              <span class="row-sub">
                {#if tx.pending}Menunggu koneksi{:else}{shortDate(tx.occurredOn)}{/if}
              </span>
            </div>
            <div class="row-right inline">
              <span class="row-amount">−Rp <AnimatedNumber value={tx.amount} /></span>
              {#if !viewer}
                <button type="button" class="x-btn" aria-label="Hapus pembayaran" onclick={() => deletePayment(tx)}>✕</button>
              {/if}
            </div>
          </div>
        {:else}
          <div class="empty-row">Belum ada pembayaran individual.</div>
        {/each}
      </div>
      {#if !viewer}
        <button type="button" class="ghost-pill wide" onclick={addPayment}>+ Catat Pembayaran</button>
      {/if}
    </div>

    {#if error}
      <p class="form-error" role="alert">{error}</p>
    {/if}
  </form>
</BottomSheet>
