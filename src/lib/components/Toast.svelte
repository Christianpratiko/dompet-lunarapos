<script lang="ts">
  import { toast } from '$lib/stores/toast.svelte';
  import { easeAppleOut, prefersReducedMotion } from '$lib/motion';

  // Sliding along Y only: keep the horizontal centering transform in the
  // transition so the toast never jumps mid-flight.
  function toastMotion(_node: Element, { y, duration }: { y: number; duration: number }) {
    return {
      duration,
      easing: easeAppleOut,
      css: (t: number) => `opacity:${t};transform:translate(-50%, ${(1 - t) * y}px)`
    };
  }
</script>

{#if toast.visible}
  <div
    class="toast"
    class:error={toast.tone === 'error'}
    role={toast.tone === 'error' ? 'alert' : 'status'}
    in:toastMotion={{ y: -8, duration: prefersReducedMotion() ? 0 : 240 }}
    out:toastMotion={{ y: -6, duration: prefersReducedMotion() ? 0 : 150 }}
  >
    <span class="toast-dot" aria-hidden="true"></span>
    {toast.text}
  </div>
{/if}
