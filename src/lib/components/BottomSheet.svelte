<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    label,
    onclose,
    tall = false,
    children
  }: { label: string; onclose: () => void; tall?: boolean; children: Snippet } = $props();
</script>

<div class="overlay">
  <button type="button" class="scrim" aria-label="Tutup" onclick={onclose}></button>
  <div class="sheet" class:tall role="dialog" aria-modal="true" aria-label={label}>
    {@render children()}
  </div>
</div>
