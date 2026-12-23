<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import { fade } from 'svelte/transition';
  import { easeAppleOut, prefersReducedMotion } from '$lib/motion';

  let {
    label,
    onclose,
    tall = false,
    children
  }: { label: string; onclose: () => void; tall?: boolean; children: Snippet } = $props();

  let sheetEl: HTMLElement | undefined = $state();
  let scrimEl: HTMLButtonElement | undefined = $state();

  const reducedMotion = prefersReducedMotion();
  const sheetMotion = { duration: reducedMotion ? 0 : 240, easing: easeAppleOut };
  const scrimMotion = { duration: reducedMotion ? 0 : 180 };

  // Slide up while settling from a subtle scale, so the sheet feels connected
  // to the FAB. Once entered, transform is gone and drag-to-dismiss owns it.
  function sheetTransition(
    _node: Element,
    { duration, easing }: { duration: number; easing: (t: number) => number }
  ) {
    return {
      duration,
      easing,
      css: (t: number) =>
        `opacity: ${t}; transform: translateY(${(1 - t) * 28}px) scale(${0.98 + 0.02 * t});`
    };
  }

  const DISMISS_DISTANCE = 90;
  const DISMISS_VELOCITY = 0.5; // px/ms, downward
  const INTERACTIVE_SELECTOR = 'button, input, select, textarea, a, [contenteditable="true"]';

  let dragPointerId: number | null = null;
  let dragStartY = 0;
  let dragStartTime = 0;
  let dragBaseY = 0;
  let dragOffset = 0;
  let springTimer: number | undefined;
  // Set before a drag-dismiss unmount so the sheet doesn't replay its fly-out
  // from the top: the drag already animated it off-screen.
  let skipExit = $state(false);

  function clearSpring() {
    if (springTimer !== undefined) {
      clearTimeout(springTimer);
      springTimer = undefined;
    }
  }

  function resetDragStyles() {
    if (!sheetEl) return;
    sheetEl.style.removeProperty('transition');
    sheetEl.style.removeProperty('transform');
    scrimEl?.style.removeProperty('--scrim-dim');
  }

  function detachDragListeners() {
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
  }

  function abortDrag() {
    detachDragListeners();
    dragPointerId = null;
    clearSpring();
    resetDragStyles();
  }

  function onPointerDown(e: PointerEvent) {
    if (reducedMotion || !sheetEl || dragPointerId !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as Element | null;
    if (!target?.closest('.sheet-head')) return;
    if (target.closest(INTERACTIVE_SELECTOR)) return;
    // Don't fight an in-flight enter animation.
    if (sheetEl.getAnimations().some((a) => a.playState === 'running')) return;

    clearSpring();
    // Start from wherever the sheet currently is (e.g. mid spring-back).
    const current = getComputedStyle(sheetEl).transform;
    dragBaseY = current && current !== 'none' ? Math.max(0, new DOMMatrixReadOnly(current).m42) : 0;
    dragPointerId = e.pointerId;
    dragStartY = e.clientY;
    dragStartTime = performance.now();
    dragOffset = dragBaseY;
    sheetEl.style.transition = 'none';
    sheetEl.style.transform = `translateY(${dragBaseY}px)`;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
  }

  function onPointerMove(e: PointerEvent) {
    if (e.pointerId !== dragPointerId || !sheetEl) return;
    const dy = Math.max(0, e.clientY - dragStartY);
    dragOffset = dragBaseY + dy;
    sheetEl.style.transform = `translateY(${dragOffset}px)`;
    scrimEl?.style.setProperty('--scrim-dim', String(Math.max(0.15, 1 - dragOffset / 360)));
  }

  function finishDrag(e: PointerEvent, cancelled: boolean) {
    if (e.pointerId !== dragPointerId) return;
    detachDragListeners();
    dragPointerId = null;
    if (!sheetEl) return;

    const elapsed = Math.max(1, performance.now() - dragStartTime);
    const dy = dragOffset;
    const velocity = dy / elapsed;
    const shouldClose = !cancelled && (dy > DISMISS_DISTANCE || (velocity > DISMISS_VELOCITY && dy > 12));

    if (shouldClose) {
      // Finish the gesture by sliding the sheet off-screen, then unmount with
      // the exit transition disabled so it doesn't snap back to the top.
      sheetEl.style.pointerEvents = 'none';
      scrimEl?.style.setProperty('--scrim-dim', '0');
      sheetEl.style.transition = 'transform var(--dur-med) var(--ease-out)';
      sheetEl.style.transform = 'translateY(110%)';
      springTimer = window.setTimeout(() => {
        springTimer = undefined;
        skipExit = true;
        onclose();
      }, 240);
      return;
    }

    scrimEl?.style.removeProperty('--scrim-dim');
    if (dy > 1) {
      sheetEl.style.transition = 'transform var(--dur-med) var(--ease-out)';
      sheetEl.style.transform = 'translateY(0)';
      springTimer = window.setTimeout(() => {
        springTimer = undefined;
        sheetEl?.style.removeProperty('transition');
        sheetEl?.style.removeProperty('transform');
      }, 260);
    } else {
      resetDragStyles();
    }
  }

  function onPointerUp(e: PointerEvent) {
    finishDrag(e, false);
  }

  function onPointerCancel(e: PointerEvent) {
    finishDrag(e, true);
  }

  onMount(() => {
    const previous = document.activeElement as HTMLElement | null;
    // Move focus into the sheet so Escape and Tab apply to the dialog, not the page behind.
    const target = sheetEl?.querySelector<HTMLElement>(
      'input, select, textarea, button:not(.scrim), [href], [tabindex]:not([tabindex="-1"])'
    );
    (target ?? sheetEl)?.focus();
    return () => {
      detachDragListeners();
      clearSpring();
      previous?.focus?.();
    };
  });

  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      abortDrag();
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
  <button
    type="button"
    class="scrim"
    aria-label="Tutup"
    onclick={onclose}
    bind:this={scrimEl}
    transition:fade={scrimMotion}
  ></button>
  <div
    class="sheet"
    class:tall
    role="dialog"
    aria-modal="true"
    aria-label={label}
    tabindex="-1"
    bind:this={sheetEl}
    onpointerdown={onPointerDown}
    transition:sheetTransition={{ ...sheetMotion, duration: skipExit ? 0 : sheetMotion.duration }}
  >
    {@render children()}
  </div>
</div>
