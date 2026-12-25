<script lang="ts">
  import BottomSheet from '$lib/components/BottomSheet.svelte';
  import { createAccount, isViewer } from '$lib/stores/budget.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { parseAmount } from '$lib/money';
  import { amountInput } from '$lib/amountInput';
  import { fly } from 'svelte/transition';
  import { DUR, STAGGER_MS, easeAppleOut } from '$lib/motion';
  import { motionPrefs } from '$lib/motionState.svelte';
  import type { Account, AccountColor } from '$lib/types';
  const reducedMotion = $derived(motionPrefs.reduced);
  const viewer = $derived(isViewer());

  let { onClose, onCreated }: { onClose: () => void; onCreated: (a: Account) => void } = $props();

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

  let name = $state('');
  let kind = $state<Account['kind']>('cash');
  let color = $state<AccountColor | ''>('');
  let allocation = $state('');
  let saving = $state(false);
  let error = $state('');

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (viewer || saving) return;
    const trimmed = name.trim();
    if (!trimmed) return;
    saving = true;
    error = '';
    try {
      const a = await createAccount({ name: trimmed, kind, color: color || null, allocation: parseAmount(allocation) });
      onCreated(a);
      onClose();
      showToast('Rekening dibuat');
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
      <button type="submit" form="account-form" class="head-action strong" disabled={viewer || saving}>{saving ? 'Membuat…' : 'Buat'}</button>
    </div>
  </div>
  <form id="account-form" class="sheet-body form-stack" onsubmit={submit} aria-busy={saving}>
    <div class="list-card form-card">
      <div class="form-row" in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, delay: reducedMotion ? 0 : 0, easing: easeAppleOut }}>
        <label for="account-name">Nama Rekening</label>
        <input id="account-name" type="text" required placeholder="BCA, Tunai, GoPay…" bind:value={name} disabled={viewer} />
      </div>
      <div class="form-row" in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, delay: reducedMotion ? 0 : STAGGER_MS, easing: easeAppleOut }}>
        <label for="account-kind">Jenis</label>
        <select id="account-kind" bind:value={kind} disabled={viewer}>
          {#each kinds as k (k.value)}
            <option value={k.value}>{k.label}</option>
          {/each}
        </select>
      </div>
      <div class="form-row" in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, delay: reducedMotion ? 0 : STAGGER_MS * 2, easing: easeAppleOut }}>
        <label for="account-allocation">Alokasi Bulan Ini (Rp)</label>
        <input id="account-allocation" class="amount-field" type="text" inputmode="numeric" placeholder="0" use:amountInput={{ value: allocation, oninput: (v) => (allocation = v) }} disabled={viewer} />
      </div>
      <div class="form-row color-row" in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, delay: reducedMotion ? 0 : STAGGER_MS * 3, easing: easeAppleOut }}>
        <span class="color-row-label" id="account-color-label">Warna Kartu</span>
        <div class="color-picker" role="radiogroup" aria-labelledby="account-color-label">
          {#each colors as c (c.value)}
            <label class="color-option">
              <input class="sr-only" type="radio" name="account-color" value={c.value} bind:group={color} disabled={viewer} />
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
    <button type="submit" class="primary-btn wide" disabled={viewer || saving}>{saving ? 'Membuat…' : 'Buat Rekening'}</button>
  </form>
</BottomSheet>
