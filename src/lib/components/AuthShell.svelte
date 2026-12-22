<script lang="ts">
  import type { Snippet } from 'svelte';

  let { children }: { children: Snippet } = $props();
</script>

<div class="stage">
  <div class="app-shell auth-shell">
    {@render children()}
  </div>
</div>
