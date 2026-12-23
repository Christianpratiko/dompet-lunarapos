<script lang="ts">
  import { untrack } from 'svelte';
  import AnimatedNumber from '$lib/components/AnimatedNumber.svelte';
  import BottomSheet from '$lib/components/BottomSheet.svelte';
  import { budget, setFixedActual } from '$lib/stores/budget.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { categoryActual } from '$lib/budget';
  import { formatNumber, parseAmount } from '$lib/money';
  import { amountInput } from '$lib/amountInput';
  import { defaultAccountOf, type Category } from '$lib/types';

  let { category, onClose }: { category: Category; onClose: () => void } = $props();

  let fixedInput = $state(untrack(() => String(categoryActual(budget.state, category.id))));
  let accountId = $state(untrack(() => defaultAccountOf(budget.state.accounts, budget.state.defaultAccountId)?.id ?? ''));
  let saving = $state(false);
  let error = $state('');

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (saving) return;
    saving = true;
    error = '';
    try {
      await setFixedActual(category.id, parseAmount(fixedInput), accountId || undefined);
      onClose();
      showToast(`${category.name} diperbarui`);
    } catch (err) {
      error = err instanceof Error ? err.message : 'Gagal menyimpan perubahan.';
    } finally {
      saving = false;
    }
  }
</script>

<BottomSheet label={`Perbarui ${category.name}`} onclose={onClose}>
  <div class="sheet-head">
    <span class="handle" aria-hidden="true"></span>
    <div class="sheet-head-row">
      <button type="button" class="head-action" onclick={onClose} disabled={saving}>Batal</button>
      <span class="sheet-title">{category.name}</span>
      <button type="submit" form="fixed-form" class="head-action strong" disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan'}</button>
    </div>
  </div>
  <form id="fixed-form" class="sheet-body form-stack" onsubmit={submit} aria-busy={saving}>
    <div class="list-card form-card">
      <div class="form-row static">
        <span>Target Rencana</span>
        <span class="row-amount">Rp <AnimatedNumber value={category.planned} /></span>
      </div>
      <div class="form-row">
        <label for="fixed-input">Terbayar (Rp)</label>
        <input id="fixed-input" class="amount-field bold" type="text" inputmode="numeric" required placeholder="0" use:amountInput={{ value: fixedInput, oninput: (v) => (fixedInput = v) }} />
      </div>
      <div class="form-row">
        <label for="fixed-account">Dari Rekening</label>
        <select id="fixed-account" bind:value={accountId}>
          {#each budget.state.accounts as a (a.id)}
            <option value={a.id}>{a.name}</option>
          {/each}
        </select>
      </div>
    </div>
    <div class="quick-grid">
      <button type="button" class="ghost-pill" onclick={() => (fixedInput = '0')}>Atur ke Rp 0</button>
      <button type="button" class="green-pill" onclick={() => (fixedInput = String(category.planned))}>Lunasi 100%</button>
    </div>
    {#if error}
      <p class="form-error" role="alert">{error}</p>
    {/if}
    <button type="submit" class="primary-btn wide" disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan Perubahan'}</button>
  </form>
</BottomSheet>
