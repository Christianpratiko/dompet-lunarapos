<script lang="ts">
  import { onDestroy } from 'svelte';
  import { fly } from 'svelte/transition';
  import BottomSheet from '$lib/components/BottomSheet.svelte';
  import AnimatedNumber from '$lib/components/AnimatedNumber.svelte';
  import { DUR, STAGGER_MS, easeAppleOut, takeMountIntro } from '$lib/motion';
  import { motionPrefs } from '$lib/motionState.svelte';
  import { applyPlanSuggestion, isViewer } from '$lib/stores/budget.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { formatNumber } from '$lib/money';
  import type { PlanSuggestion } from '$lib/types';

  let { suggestion, onClose }: { suggestion: PlanSuggestion; onClose: () => void } = $props();

  let applying = $state(false);
  let applyError = $state('');
  const reducedMotion = $derived(motionPrefs.reduced);
  const intro = takeMountIntro('plan-apply');
  const viewer = $derived(isViewer());

  const previewGroups = $derived([
    { key: 'income', title: 'Pemasukan', tone: 'green', items: suggestion.income },
    { key: 'fixed', title: 'Pengeluaran Tetap', tone: 'blue', items: suggestion.fixed },
    { key: 'variable', title: 'Pengeluaran Harian', tone: 'blue', items: suggestion.variable }
  ]);

  const note = $derived(suggestion.note.trim());

  let destroyed = false;
  onDestroy(() => {
    destroyed = true;
  });

  function groupTotal(items: { amount: number }[]): number {
    return items.reduce((sum, item) => sum + item.amount, 0);
  }

  async function applyPlan() {
    if (viewer || applying) return;
    applying = true;
    applyError = '';
    try {
      await applyPlanSuggestion(suggestion);
      if (destroyed) return;
      onClose();
      showToast('Rencana diterapkan');
    } catch (err) {
      if (destroyed) return;
      applyError = err instanceof Error ? err.message : 'Gagal menerapkan rencana.';
    } finally {
      if (!destroyed) applying = false;
    }
  }
</script>

<BottomSheet label="Rencana dengan AI" tall onclose={onClose}>
  <div class="sheet-head">
    <span class="handle" aria-hidden="true"></span>
    <div class="sheet-head-row">
      <button type="button" class="head-action" onclick={onClose} disabled={applying}>Tutup</button>
      <span class="sheet-title">Rencana dengan <span class="ai-badge">AI</span></span>
      <span class="head-spacer" aria-hidden="true">Tutup</span>
    </div>
  </div>
  <div class="sheet-body form-stack" aria-busy={applying}>
    <div class="plan-preview">
      {#if note}
        <p class="plan-preview-note">{note}</p>
      {/if}
      <p class="plan-preview-hint">Pos yang namanya sama akan diperbarui, pos baru ditambahkan.</p>
      {#each previewGroups as group, gi (group.key)}
        <section
          class="plan-preview-group"
          aria-label={group.title}
          in:fly={{ y: 6, opacity: 0, duration: reducedMotion ? 0 : DUR.med, delay: reducedMotion ? 0 : gi * STAGGER_MS * 2, easing: easeAppleOut }}
        >
          <div class="plan-preview-head">
            <h3>{group.title}</h3>
            <span class="plan-preview-total {group.tone}">Rp <AnimatedNumber animateOnMount={intro} value={groupTotal(group.items)} /></span>
          </div>
          {#if group.items.length}
            <div class="list-card">
              {#each group.items as item, i (i)}
                <div
                  class="plan-preview-row"
                  in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, delay: reducedMotion ? 0 : gi * STAGGER_MS * 2 + Math.min(i, 6) * STAGGER_MS, easing: easeAppleOut }}
                >
                  <span class="plan-preview-name">{item.name}</span>
                  <span class="plan-preview-amount money">Rp <AnimatedNumber value={item.amount} /></span>
                </div>
              {/each}
            </div>
          {:else}
            <div class="plan-preview-empty">Tidak ada pos.</div>
          {/if}
        </section>
      {/each}
    </div>
  </div>
  <div class="sheet-foot add-foot">
    {#if applyError}
      <p class="form-error" role="alert">{applyError}</p>
    {/if}
    <button type="button" class="primary-btn wide tall" onclick={applyPlan} disabled={viewer || applying}>
      {#if applying}
        <span class="spinner" aria-hidden="true"></span>
        Menerapkan…
      {:else}
        Terapkan ke Rencana
      {/if}
    </button>
  </div>
</BottomSheet>
