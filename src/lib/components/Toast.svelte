<script lang="ts">
  import { hideToast, toast } from '$lib/stores/toast.svelte';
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

  function runAction() {
    const action = toast.action;
    hideToast();
    if (!action) return;
    setTimeout(() => action.onClick(), 0);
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
    {#if toast.action}
      <button class="toast-action" type="button" onclick={runAction}>{toast.action.label}</button>
    {/if}
  </div>
{/if}

<style>
  .toast-action {
    margin-left: 4px;
    padding: 2px 6px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: inherit;
    font: inherit;
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
  }
  .toast-action:hover {
    color: color-mix(in srgb, currentColor 80%, transparent);
  }
  .toast-action:focus-visible {
    outline: 2px solid currentColor;
    outline-offset: 2px;
  }
</style>
