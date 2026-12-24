<script lang="ts">
  import { untrack } from 'svelte';
  import { fly } from 'svelte/transition';
  import BottomSheet from '$lib/components/BottomSheet.svelte';
  import { easeAppleOut, prefersReducedMotion } from '$lib/motion';
  import { budget, removeTransaction, restoreTransaction, updateTransaction } from '$lib/stores/budget.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { byGroup } from '$lib/budget';
  import { formatNumber, parseAmount, periodBounds, periodOf } from '$lib/money';
  import { amountInput } from '$lib/amountInput';
  import type { Transaction } from '$lib/types';

  let { transaction, onClose }: { transaction: Transaction; onClose: () => void } = $props();

  const fixedExpenses = $derived(byGroup(budget.state.categories, 'fixed'));
  const variableExpenses = $derived(byGroup(budget.state.categories, 'variable'));
  const expenseCategories = $derived([...fixedExpenses, ...variableExpenses]);
  const accounts = $derived(budget.state.accounts);
  const accountMissing = $derived(!accounts.some((a) => a.id === transaction.accountId));
  const categoryMissing = $derived(
    transaction.categoryId !== undefined &&
      transaction.categoryId !== null &&
      !expenseCategories.some((c) => c.id === transaction.categoryId)
  );

  let amount = $state(untrack(() => String(transaction.amount)));
  let accountId = $state(untrack(() => transaction.accountId));
  let categoryId = $state(untrack(() => transaction.categoryId ?? ''));
  let occurredOn = $state(untrack(() => transaction.occurredOn));
  let note = $state(untrack(() => transaction.note ?? ''));
  const cycleDay = $derived(budget.state.household?.cycleStartDay ?? 1);
  const bounds = $derived(periodBounds(budget.state.month, cycleDay));

  /** Day before the exclusive period end, as YYYY-MM-DD. */
  function periodLastDay(endExclusive: string): string {
    const [y, m, d] = endExclusive.split('-').map(Number);
    const prev = new Date(y, m - 1, d - 1);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${prev.getFullYear()}-${pad(prev.getMonth() + 1)}-${pad(prev.getDate())}`;
  }

  const periodEnd = $derived(periodLastDay(bounds.end));

  let error = $state('');
  let saving = $state(false);
  let deleting = $state(false);
  const reducedMotion = prefersReducedMotion();
  let closeTimer: ReturnType<typeof setTimeout> | null = null;

  function finish() {
    if (closeTimer) clearTimeout(closeTimer);
    if (reducedMotion) {
      onClose();
      return;
    }
    closeTimer = setTimeout(onClose, 220);
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (saving || deleting) return;
    const value = parseAmount(amount);
    if (value <= 0) {
      error = 'Nominal harus lebih dari Rp 0.';
      return;
    }
    if (!accountId) {
      error = 'Pilih rekening.';
      return;
    }
    if (!occurredOn) {
      error = 'Pilih tanggal.';
      return;
    }
    if (periodOf(occurredOn, cycleDay) !== budget.state.month) {
      error = 'Tanggal harus di periode ini.';
      return;
    }
    saving = true;
    error = '';
    try {
      await updateTransaction(transaction.id, {
        amount: value,
        accountId,
        categoryId: categoryId || null,
        occurredOn,
        note: note.trim()
      });
      showToast('Transaksi diperbarui');
      finish();
    } catch (err) {
      error = err instanceof Error ? err.message : 'Gagal menyimpan perubahan.';
      saving = false;
    }
  }

  async function hapus() {
    if (saving || deleting) return;
    deleting = true;
    error = '';
    try {
      const removed = await removeTransaction(transaction.id);
      onClose();
      showToast(
        'Transaksi dihapus',
        'ok',
        removed
          ? {
              label: 'Urungkan',
              onClick: () => {
                void undoDelete(removed);
              }
            }
          : undefined
      );
    } catch (err) {
      error = err instanceof Error ? err.message : 'Gagal menghapus transaksi.';
      deleting = false;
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
</script>

<BottomSheet label="Ubah Transaksi" onclose={onClose}>
  <div class="sheet-head">
    <span class="handle" aria-hidden="true"></span>
    <div class="sheet-head-row">
      <button type="button" class="head-action" onclick={onClose} disabled={saving || deleting}>Batal</button>
      <span class="sheet-title">Ubah Transaksi</span>
      <button type="submit" form="edit-tx-form" class="head-action strong" disabled={saving || deleting}>
        {saving ? 'Menyimpan…' : 'Simpan'}
      </button>
    </div>
  </div>
  <form id="edit-tx-form" class="sheet-body form-stack" onsubmit={submit} aria-busy={saving}>
    <div class="list-card form-card">
      <div
        class="form-row amount-row"
        in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : 180, delay: reducedMotion ? 0 : 0, easing: easeAppleOut }}
      >
        <label for="edit-tx-amount">Nominal</label>
        <div class="amount-input-wrap">
          <span class="rp-big" aria-hidden="true">Rp</span>
          <input
            id="edit-tx-amount"
            class="amount-input"
            type="text"
            inputmode="numeric"
            required
            placeholder="0"
            use:amountInput={{ value: amount, oninput: (v) => (amount = v) }}
            disabled={saving || deleting}
          />
        </div>
      </div>

      <div
        class="form-row"
        in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : 180, delay: reducedMotion ? 0 : 25, easing: easeAppleOut }}
      >
        <label for="edit-tx-account">Rekening</label>
        <select id="edit-tx-account" bind:value={accountId} disabled={saving || deleting}>
          {#if accountMissing}
            <option value={transaction.accountId}>Rekening tidak aktif</option>
          {/if}
          {#each accounts as a (a.id)}
            <option value={a.id}>{a.name}</option>
          {/each}
        </select>
      </div>

      <div
        class="form-row"
        in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : 180, delay: reducedMotion ? 0 : 50, easing: easeAppleOut }}
      >
        <label for="edit-tx-category">Pos Anggaran</label>
        <select id="edit-tx-category" bind:value={categoryId} disabled={saving || deleting}>
          {#if categoryMissing}
            <option value={transaction.categoryId ?? ''}>Kategori tidak aktif</option>
          {/if}
          <option value="">Tanpa pos</option>
          {#if fixedExpenses.length > 0}
            <optgroup label="Pengeluaran Tetap">
              {#each fixedExpenses as c (c.id)}
                <option value={c.id}>{c.name}</option>
              {/each}
            </optgroup>
          {/if}
          {#if variableExpenses.length > 0}
            <optgroup label="Pengeluaran Harian">
              {#each variableExpenses as c (c.id)}
                <option value={c.id}>{c.name}</option>
              {/each}
            </optgroup>
          {/if}
        </select>
      </div>

      <div
        class="form-row"
        in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : 180, delay: reducedMotion ? 0 : 75, easing: easeAppleOut }}
      >
        <label for="edit-tx-date">Tanggal</label>
        <input id="edit-tx-date" type="date" bind:value={occurredOn} min={bounds.start} max={periodEnd} disabled={saving || deleting} />
      </div>

      <div
        class="form-row"
        in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : 180, delay: reducedMotion ? 0 : 100, easing: easeAppleOut }}
      >
        <label for="edit-tx-note">Catatan</label>
        <input id="edit-tx-note" type="text" placeholder="Keterangan (opsional)" bind:value={note} disabled={saving || deleting} />
      </div>
    </div>

    {#if error}
      <p class="form-error" role="alert">{error}</p>
    {/if}

    <button type="button" class="danger-btn" onclick={hapus} disabled={saving || deleting}>
      {deleting ? 'Menghapus…' : 'Hapus Transaksi'}
    </button>
  </form>
  <div class="sheet-foot">
    <button type="submit" form="edit-tx-form" class="primary-btn wide tall" disabled={saving || deleting}>
      {saving ? 'Menyimpan…' : `Simpan · Rp ${formatNumber(parseAmount(amount))}`}
    </button>
  </div>
</BottomSheet>
