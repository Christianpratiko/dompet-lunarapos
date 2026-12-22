<script lang="ts">
  import BottomSheet from '$lib/components/BottomSheet.svelte';
  import { createKantong } from '$lib/stores/budget.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { parseAmount } from '$lib/money';
  import { amountInput } from '$lib/amountInput';
  import type { Kantong } from '$lib/types';

  let { onClose, onCreated }: { onClose: () => void; onCreated: (k: Kantong) => void } = $props();

  let name = $state('');
  let budget = $state('');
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
      const k = await createKantong({ name: trimmed, budget: parseAmount(budget) });
      onCreated(k);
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
      <button type="submit" form="kantong-form" class="head-action strong" disabled={saving}>{saving ? 'Membuat…' : 'Buat'}</button>
    </div>
  </div>
  <form id="kantong-form" class="sheet-body form-stack" onsubmit={submit} aria-busy={saving}>
    <div class="list-card form-card">
      <div class="form-row">
        <label for="kantong-name">Nama Rekening</label>
        <input id="kantong-name" type="text" required placeholder="Nama rekening" bind:value={name} />
      </div>
      <div class="form-row">
        <label for="kantong-budget">Alokasi (Rp)</label>
        <input id="kantong-budget" class="amount-field" type="text" inputmode="numeric" placeholder="0" use:amountInput={{ value: budget, oninput: (v) => (budget = v) }} />
      </div>
    </div>
    {#if error}
      <p class="form-error" role="alert">{error}</p>
    {/if}
    <button type="submit" class="primary-btn wide" disabled={saving}>{saving ? 'Membuat…' : 'Buat Rekening'}</button>
  </form>
</BottomSheet>
