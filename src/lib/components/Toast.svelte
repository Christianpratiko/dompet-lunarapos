<script lang="ts">
  import { hideToast, toast } from '$lib/stores/toast.svelte';
  import { DUR, easeAppleOut } from '$lib/motion';
  import { motionPrefs } from '$lib/motionState.svelte';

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
    out:toastMotion={{ y: -6, duration: motionPrefs.reduced ? 0 : DUR.fast }}
  >
    <span class="toast-dot" aria-hidden="true"></span>
    {toast.text}
    {#if toast.action}
      <button class="toast-action" type="button" onclick={runAction}>{toast.action.label}</button>
    {/if}
    {#key toast.seq}
      <span class="toast-progress" aria-hidden="true" style="--toast-dur: {toast.duration}ms"></span>
    {/key}
  </div>
{/if}

<style>
  .toast {
    overflow: hidden;
  }
  /* Entry is a CSS keyframe (not a WAAPI transition): WebKit skips WAAPI
     transform animations on freshly inserted nodes often enough that the
     toast looked like it appeared in place on iOS. */
  @media (prefers-reduced-motion: no-preference) {
    .toast {
      animation: toast-in var(--dur-med) var(--ease-out) both;
    }
    @keyframes toast-in {
      from { opacity: 0; transform: translate(-50%, -12px) scale(0.97); }
      to { opacity: 1; transform: translate(-50%, 0) scale(1); }
    }
  }
  .toast-progress {
    display: none;
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 2px;
    background: color-mix(in srgb, currentColor 45%, transparent);
    transform-origin: left center;
  }
  @media (prefers-reduced-motion: no-preference) {
    .toast-progress {
      display: block;
      animation: toast-drain linear forwards;
      animation-duration: var(--toast-dur);
    }
  }
  @keyframes toast-drain {
    from { transform: scaleX(1); }
    to { transform: scaleX(0); }
  }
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
