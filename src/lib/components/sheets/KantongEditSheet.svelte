<script lang="ts">
  import { untrack } from 'svelte';
  import BottomSheet from '$lib/components/BottomSheet.svelte';
  import { deleteKantong, updateKantong } from '$lib/stores/budget.svelte';
  import { askConfirm } from '$lib/stores/confirm.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { formatNumber, parseAmount } from '$lib/money';
  import { amountInput } from '$lib/amountInput';
  import type { Kantong } from '$lib/types';

  let { kantong, onClose, onDeleted }: { kantong: Kantong; onClose: () => void; onDeleted: () => void } = $props();

  let name = $state(untrack(() => kantong.name));
  let budget = $state(untrack(() => String(kantong.budget)));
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
      await updateKantong(kantong.id, { name: trimmed, budget: parseAmount(budget) });
      onClose();
      showToast(`Rekening "${trimmed}" diperbarui`);
    } catch (err) {
      error = err instanceof Error ? err.message : 'Gagal menyimpan rekening.';
    } finally {
      saving = false;
    }
  }

  function removeKantong() {
    askConfirm(
      'Hapus Rekening?',
      `Rekening "${kantong.name}" beserta seluruh riwayat di dalamnya akan dihapus.`,
      async () => {
        await deleteKantong(kantong.id);
        showToast('Rekening dihapus');
        onDeleted();
        onClose();
      }
    );
  }
</script>

<BottomSheet label={`Kelola ${kantong.name}`} onclose={onClose}>
  <div class="sheet-head">
    <span class="handle" aria-hidden="true"></span>
    <div class="sheet-head-row">
      <button type="button" class="head-action" onclick={onClose} disabled={saving}>Batal</button>
      <span class="sheet-title">Kelola Rekening</span>
      <button type="submit" form="kantong-edit-form" class="head-action strong" disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan'}</button>
    </div>
  </div>
  <form id="kantong-edit-form" class="sheet-body form-stack" onsubmit={submit} aria-busy={saving}>
    <div class="list-card form-card">
      <div class="form-row">
        <label for="kantong-edit-name">Nama Rekening</label>
        <input id="kantong-edit-name" type="text" required bind:value={name} />
      </div>
      <div class="form-row">
        <label for="kantong-edit-budget">Alokasi Bulan Ini (Rp)</label>
        <input
          id="kantong-edit-budget"
          class="amount-field"
          type="text"
          inputmode="numeric"
          placeholder="0"
          use:amountInput={{ value: budget, oninput: (v) => (budget = v) }}
        />
      </div>
    </div>

    {#if error}
      <p class="form-error" role="alert">{error}</p>
    {/if}
    <button type="button" class="danger-btn" onclick={removeKantong} disabled={saving}>Hapus Rekening</button>
  </form>
</BottomSheet>
