<script lang="ts">
  import { onMount, type Snippet } from 'svelte';

  let {
    label,
    onclose,
    tall = false,
    children
  }: { label: string; onclose: () => void; tall?: boolean; children: Snippet } = $props();

  let sheetEl: HTMLElement | undefined = $state();

  onMount(() => {
    const previous = document.activeElement as HTMLElement | null;
    // Move focus into the sheet so Escape and Tab apply to the dialog, not the page behind.
    const target = sheetEl?.querySelector<HTMLElement>(
      'input, select, textarea, button:not(.scrim), [href], [tabindex]:not([tabindex="-1"])'
    );
    (target ?? sheetEl)?.focus();
    return () => previous?.focus?.();
  });

  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onclose();
      return;
    }
    if (e.key !== 'Tab' || !sheetEl) return;
    // Keep Tab cycling inside the modal dialog.
    const focusable = [...sheetEl.querySelectorAll<HTMLElement>(
      'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
    )].filter((el) => el.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
</script>

<svelte:window onkeydown={onKeydown} />

<div class="overlay">
  <button type="button" class="scrim" aria-label="Tutup" onclick={onclose}></button>
  <div class="sheet" class:tall role="dialog" aria-modal="true" aria-label={label} tabindex="-1" bind:this={sheetEl}>
    {@render children()}
  </div>
</div>
