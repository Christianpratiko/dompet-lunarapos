<script lang="ts">
  import { fade, fly } from 'svelte/transition';
  import { confirmDialog, closeConfirm, runConfirm } from '$lib/stores/confirm.svelte';
  import { DUR, easeAppleOut } from '$lib/motion';
  import { motionPrefs } from '$lib/motionState.svelte';

  const sheetMotion = $derived({
    duration: motionPrefs.reduced ? 0 : DUR.med,
    easing: easeAppleOut
  });
  const scrimMotion = $derived({ duration: motionPrefs.reduced ? 0 : DUR.fast });

  function onKeydown(e: KeyboardEvent) {
    if (confirmDialog.open && e.key === 'Escape') {
      e.preventDefault();
      closeConfirm();
    }
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#if confirmDialog.open}
  <div class="overlay center-bottom">
    <button
      type="button"
      class="scrim"
      aria-label="Tutup konfirmasi"
      onclick={closeConfirm}
      disabled={confirmDialog.busy}
      transition:fade={scrimMotion}
    ></button>
    <div
      class="action-sheet"
      role="alertdialog"
      aria-modal="true"
      aria-label={confirmDialog.title}
      aria-busy={confirmDialog.busy}
      transition:fly={{ y: 24, opacity: 0.01, ...sheetMotion }}
    >
      <div class="action-card">
        <div class="action-head">
          <p class="action-title">{confirmDialog.title}</p>
          <p class="action-msg">{confirmDialog.message}</p>
          {#if confirmDialog.error}
            <p class="action-error" role="alert">{confirmDialog.error}</p>
          {/if}
        </div>
        <button type="button" class="action-delete" onclick={runConfirm} disabled={confirmDialog.busy}>
          {confirmDialog.busy ? confirmDialog.busyLabel : confirmDialog.confirmLabel}
        </button>
      </div>
      <button type="button" class="action-cancel" onclick={closeConfirm} disabled={confirmDialog.busy}>Batal</button>
    </div>
  </div>
{/if}
