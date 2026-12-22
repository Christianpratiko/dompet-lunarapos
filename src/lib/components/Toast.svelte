<script lang="ts">
  import { toast } from '$lib/stores/toast.svelte';
</script>

{#if toast.visible}
  <div class="toast" class:error={toast.tone === 'error'} role={toast.tone === 'error' ? 'alert' : 'status'}>
    <span class="toast-dot" aria-hidden="true"></span>
    {toast.text}
  </div>
{/if}
