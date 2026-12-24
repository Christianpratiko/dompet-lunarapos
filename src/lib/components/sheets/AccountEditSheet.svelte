<script lang="ts">
  import { untrack } from 'svelte';
  import BottomSheet from '$lib/components/BottomSheet.svelte';
  import { deleteAccount, updateAccount } from '$lib/stores/budget.svelte';
  import { askConfirm } from '$lib/stores/confirm.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { formatNumber, parseAmount } from '$lib/money';
  import { amountInput } from '$lib/amountInput';
  import { fly } from 'svelte/transition';
  import { easeAppleOut, prefersReducedMotion } from '$lib/motion';
  import type { Account, AccountColor } from '$lib/types';
  const reducedMotion = prefersReducedMotion();

  let { account, onClose, onDeleted }: { account: Account; onClose: () => void; onDeleted: () => void } = $props();

  const colors: Array<{ value: AccountColor | ''; label: string }> = [
    { value: '', label: 'Standar' },
    { value: 'blue', label: 'Biru' },
    { value: 'green', label: 'Hijau' },
    { value: 'amber', label: 'Kuning' },
    { value: 'rose', label: 'Merah muda' },
    { value: 'violet', label: 'Ungu' },
    { value: 'teal', label: 'Tosca' }
  ];

  const kinds = [
    { value: 'cash', label: 'Tunai' },
    { value: 'bank', label: 'Bank' },
    { value: 'ewallet', label: 'E-wallet' },
    { value: 'savings', label: 'Tabungan' }
  ] as const;

  let name = $state(untrack(() => account.name));
  let kind = $state<Account['kind']>(untrack(() => account.kind));
  let color = $state<AccountColor | ''>(untrack(() => account.color ?? ''));
  let allocation = $state(untrack(() => String(account.allocation)));
  let saving = $state(false);
  let error = $state('');

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (saving) return;
    const trimmed = name.trim();
    if (!trimmed) return;
    saving = true;
    error = '';
    try {
      await updateAccount(account.id, { name: trimmed, kind, color: color || null, allocation: parseAmount(allocation) });
      onClose();
      showToast(`Rekening "${trimmed}" diperbarui`);
    } catch (err) {
      error = err instanceof Error ? err.message : 'Gagal menyimpan rekening.';
    } finally {
      saving = false;
    }
  }

  function removeAccount() {
    askConfirm(
      'Hapus Rekening?',
      `Rekening "${account.name}" akan disembunyikan. Riwayat transaksinya tetap tersimpan.`,
      async () => {
        try {
          await deleteAccount(account.id);
          showToast('Rekening dihapus');
          onDeleted();
          onClose();
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          showToast(msg || 'Gagal menghapus rekening.', 'error');
        }
      }
    );
  }
</script>

<BottomSheet label={`Kelola ${account.name}`} onclose={onClose}>
  <div class="sheet-head">
    <span class="handle" aria-hidden="true"></span>
    <div class="sheet-head-row">
      <button type="button" class="head-action" onclick={onClose} disabled={saving}>Batal</button>
      <span class="sheet-title">Kelola Rekening</span>
      <button type="submit" form="account-edit-form" class="head-action strong" disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan'}</button>
    </div>
  </div>
  <form id="account-edit-form" class="sheet-body form-stack" onsubmit={submit} aria-busy={saving}>
    <div class="list-card form-card">
      <div class="form-row" in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : 180, delay: reducedMotion ? 0 : 0, easing: easeAppleOut }}>
        <label for="account-edit-name">Nama Rekening</label>
        <input id="account-edit-name" type="text" required bind:value={name} />
      </div>
      <div class="form-row" in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : 180, delay: reducedMotion ? 0 : 30, easing: easeAppleOut }}>
        <label for="account-edit-kind">Jenis</label>
        <select id="account-edit-kind" bind:value={kind}>
          {#each kinds as k (k.value)}
            <option value={k.value}>{k.label}</option>
          {/each}
        </select>
      </div>
      <div class="form-row" in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : 180, delay: reducedMotion ? 0 : 60, easing: easeAppleOut }}>
        <label for="account-edit-allocation">Alokasi Bulan Ini (Rp)</label>
        <input
          id="account-edit-allocation"
          class="amount-field"
          type="text"
          inputmode="numeric"
          placeholder="0"
          use:amountInput={{ value: allocation, oninput: (v) => (allocation = v) }}
        />
      </div>
      <div class="form-row static" in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : 180, delay: reducedMotion ? 0 : 90, easing: easeAppleOut }}>
        <span>Pemakaian Bulan Ini</span>
        <span class="row-amount">Rp {formatNumber(-account.balance)}</span>
      </div>
      <div class="form-row color-row" in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : 180, delay: reducedMotion ? 0 : 120, easing: easeAppleOut }}>
        <span class="color-row-label" id="account-edit-color-label">Warna Kartu</span>
        <div class="color-picker" role="radiogroup" aria-labelledby="account-edit-color-label">
          {#each colors as c (c.value)}
            <label class="color-option">
              <input class="sr-only" type="radio" name="account-edit-color" value={c.value} bind:group={color} />
              <span class="color-swatch tint-{c.value || 'default'}" aria-hidden="true"></span>
              <span class="color-name">{c.label}</span>
            </label>
          {/each}
        </div>
      </div>
    </div>

    {#if error}
      <p class="form-error" role="alert">{error}</p>
    {/if}
    <button type="button" class="danger-btn" onclick={removeAccount} disabled={saving}>Hapus Rekening</button>
  </form>
</BottomSheet>
