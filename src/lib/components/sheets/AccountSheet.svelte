<script lang="ts">
  import BottomSheet from '$lib/components/BottomSheet.svelte';
  import { createAccount } from '$lib/stores/budget.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { parseAmount } from '$lib/money';
  import { amountInput } from '$lib/amountInput';
  import type { Account } from '$lib/types';

  let { onClose, onCreated }: { onClose: () => void; onCreated: (a: Account) => void } = $props();

  const kinds = [
    { value: 'cash', label: 'Tunai' },
    { value: 'bank', label: 'Bank' },
    { value: 'ewallet', label: 'E-wallet' },
    { value: 'savings', label: 'Tabungan' }
  ] as const;

  let name = $state('');
  let kind = $state<Account['kind']>('cash');
  let allocation = $state('');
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
      const a = await createAccount({ name: trimmed, kind, allocation: parseAmount(allocation) });
      onCreated(a);
      onClose();
      showToast(`Rekening "${trimmed}" dibuat`);
    } catch (err) {
      error = err instanceof Error ? err.message : 'Gagal membuat rekening.';
    } finally {
      saving = false;
    }
  }
</script>

<BottomSheet label="Rekening Baru" onclose={onClose}>
  <div class="sheet-head">
    <span class="handle" aria-hidden="true"></span>
    <div class="sheet-head-row">
      <button type="button" class="head-action" onclick={onClose} disabled={saving}>Batal</button>
      <span class="sheet-title">Rekening Baru</span>
      <button type="submit" form="account-form" class="head-action strong" disabled={saving}>{saving ? 'Membuat…' : 'Buat'}</button>
    </div>
  </div>
  <form id="account-form" class="sheet-body form-stack" onsubmit={submit} aria-busy={saving}>
    <div class="list-card form-card">
      <div class="form-row">
        <label for="account-name">Nama Rekening</label>
        <input id="account-name" type="text" required placeholder="BCA, Tunai, GoPay…" bind:value={name} />
      </div>
      <div class="form-row">
        <label for="account-kind">Jenis</label>
        <select id="account-kind" bind:value={kind}>
          {#each kinds as k (k.value)}
            <option value={k.value}>{k.label}</option>
          {/each}
        </select>
      </div>
      <div class="form-row">
        <label for="account-allocation">Alokasi Bulan Ini (Rp)</label>
        <input id="account-allocation" class="amount-field" type="text" inputmode="numeric" placeholder="0" use:amountInput={{ value: allocation, oninput: (v) => (allocation = v) }} />
      </div>
    </div>
    {#if error}
      <p class="form-error" role="alert">{error}</p>
    {/if}
    <button type="submit" class="primary-btn wide" disabled={saving}>{saving ? 'Membuat…' : 'Buat Rekening'}</button>
  </form>
</BottomSheet>
