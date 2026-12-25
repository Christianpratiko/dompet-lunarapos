<script lang="ts">
  import { fly } from 'svelte/transition';
  import BottomSheet from '$lib/components/BottomSheet.svelte';
  import { DUR, STAGGER_MS, easeAppleOut } from '$lib/motion';
  import { motionPrefs } from '$lib/motionState.svelte';
  import { addPlanItem, isViewer } from '$lib/stores/budget.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { parseAmount } from '$lib/money';
  import { amountInput } from '$lib/amountInput';
  import type { CategoryGroup } from '$lib/types';

  let { type, onClose }: { type: CategoryGroup; onClose: () => void } = $props();
  const reducedMotion = $derived(motionPrefs.reduced);
  const viewer = $derived(isViewer());

  const title = $derived(
    type === 'income'
      ? 'Tambah Pemasukan'
      : type === 'fixed'
        ? 'Tambah Pengeluaran Tetap'
        : 'Tambah Pengeluaran Harian'
  );

  let name = $state('');
  let amount = $state('');
  let saving = $state(false);
  let error = $state('');

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (viewer || saving) return;
    const trimmed = name.trim();
    if (!trimmed) return;
    const planned = parseAmount(amount);
    saving = true;
    error = '';
    try {
      await addPlanItem(type, trimmed, planned);
      onClose();
      showToast('Pos ditambahkan');
    } catch (err) {
      error = err instanceof Error ? err.message : 'Gagal menyimpan pos.';
    } finally {
      saving = false;
    }
  }
</script>

<BottomSheet label={title} onclose={onClose}>
  <div class="sheet-head">
    <span class="handle" aria-hidden="true"></span>
    <div class="sheet-head-row">
      <button type="button" class="head-action" onclick={onClose} disabled={saving}>Batal</button>
      <span class="sheet-title">{title}</span>
      <button type="submit" form="plan-item-form" class="head-action strong" disabled={viewer || saving}>{saving ? 'Menyimpan…' : 'Simpan'}</button>
    </div>
  </div>
  <form id="plan-item-form" class="sheet-body form-stack" onsubmit={submit} aria-busy={saving}>
    <div class="list-card form-card">
      <div class="form-row" in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, easing: easeAppleOut }}>
        <label for="plan-name">Nama Pos</label>
        <input id="plan-name" type="text" required placeholder="Nama pos" bind:value={name} disabled={viewer} />
      </div>
      <div class="form-row" in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, delay: reducedMotion ? 0 : STAGGER_MS, easing: easeAppleOut }}>
        <label for="plan-amount">Target (Rp)</label>
        <input id="plan-amount" class="amount-field" type="text" inputmode="numeric" required placeholder="0" use:amountInput={{ value: amount, oninput: (v) => (amount = v) }} disabled={viewer} />
      </div>
    </div>
    {#if error}
      <p class="form-error" role="alert">{error}</p>
    {/if}
    <button type="submit" class="primary-btn wide" disabled={viewer || saving}>{saving ? 'Menyimpan…' : 'Tambahkan'}</button>
  </form>
</BottomSheet>
