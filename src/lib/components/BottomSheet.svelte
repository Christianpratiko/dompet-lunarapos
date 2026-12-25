<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import { fade } from 'svelte/transition';
  import { DUR, easeAppleOut } from '$lib/motion';
  import { motionPrefs } from '$lib/motionState.svelte';

  let {
    label,
    onclose,
    tall = false,
    viewTransitionName = '',
    children
  }: {
    label: string;
    onclose: () => void;
    tall?: boolean;
    viewTransitionName?: string;
    children: Snippet;
  } = $props();

  let sheetEl: HTMLElement | undefined = $state();
  let scrimEl: HTMLButtonElement | undefined = $state();

  const reducedMotion = $derived(motionPrefs.reduced);
  // A shared-element transition owns the motion when the sheet participates.
  const sharedEnter =
    typeof document !== 'undefined' && document.documentElement.dataset.vtKind === 'account';
  const sheetMotion = $derived({
    duration: reducedMotion || sharedEnter ? 0 : DUR.med,
    easing: easeAppleOut
  });
  const scrimMotion = $derived({ duration: reducedMotion ? 0 : DUR.fast });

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
  const SPRING_EASE = 'cubic-bezier(0.34, 1.56, 0.64, 1)';
  const SPRING_MIN_MS = 160;
  const SPRING_MAX_MS = 320;
  // Upward overscroll: damped and capped so it reads as resistance, not travel.
  const RUBBER_FACTOR = 0.15;
  const RUBBER_MAX_PX = 6;

  // Shorter when released with speed, longer for longer travel; clamped for a
  // predictable settle. Reduced motion never animates.
  function springDuration(distance: number, velocity: number) {
    if (reducedMotion) return 0;
    const distanceT = Math.min(1, distance / DISMISS_DISTANCE);
    const speedT = Math.min(1, Math.abs(velocity) / 1.5);
    const ms = SPRING_MIN_MS + (1 - speedT * 0.75) * distanceT * (SPRING_MAX_MS - SPRING_MIN_MS);
    return Math.round(Math.max(SPRING_MIN_MS, Math.min(SPRING_MAX_MS, ms)));
  }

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
    sheetEl.style.removeProperty('pointer-events');
    if (scrimEl) {
      scrimEl.style.removeProperty('transition');
      scrimEl.style.removeProperty('opacity');
    }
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
    const rawDy = e.clientY - dragStartY;
    const next = dragBaseY + rawDy;
    // Rubber-band past the resting point instead of hard-clamping at 0.
    dragOffset = next < 0 ? Math.max(-RUBBER_MAX_PX, next * RUBBER_FACTOR) : next;
    sheetEl.style.transform = `translateY(${dragOffset}px)`;
    const dimmed = Math.max(0, dragOffset);
    scrimEl?.style.setProperty(
      'opacity',
      String(Math.min(1, Math.max(0.15, 1 - dimmed / 360)))
    );
  }

  function finishDrag(e: PointerEvent, cancelled: boolean) {
    if (e.pointerId !== dragPointerId) return;
    detachDragListeners();
    dragPointerId = null;
    if (!sheetEl) return;

    const elapsed = Math.max(1, performance.now() - dragStartTime);
    const dy = Math.max(0, dragOffset);
    const velocity = dy / elapsed;
    const shouldClose = !cancelled && (dy > DISMISS_DISTANCE || (velocity > DISMISS_VELOCITY && dy > 12));

    if (shouldClose) {
      // Finish the gesture by sliding the sheet off-screen, then unmount with
      // the exit transition disabled so it doesn't snap back to the top.
      const duration = springDuration(dy, velocity);
      sheetEl.style.pointerEvents = 'none';
      if (scrimEl) {
        scrimEl.style.transition = `opacity ${duration}ms ${SPRING_EASE}`;
        scrimEl.style.opacity = '0';
      }
      sheetEl.style.transition = `transform ${duration}ms ${SPRING_EASE}`;
      sheetEl.style.transform = 'translateY(110%)';
      clearSpring();
      springTimer = window.setTimeout(() => {
        springTimer = undefined;
        skipExit = true;
        onclose();
      }, duration);
      return;
    }

    if (scrimEl) {
      scrimEl.style.removeProperty('transition');
      scrimEl.style.removeProperty('opacity');
    }
    if (Math.abs(dragOffset) > 0.5) {
      const duration = springDuration(Math.abs(dragOffset), velocity);
      sheetEl.style.transition = `transform ${duration}ms ${SPRING_EASE}`;
      sheetEl.style.transform = 'translateY(0)';
      clearSpring();
      springTimer = window.setTimeout(() => {
        springTimer = undefined;
        sheetEl?.style.removeProperty('transition');
        sheetEl?.style.removeProperty('transform');
      }, duration);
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
    style:view-transition-name={viewTransitionName ? 'account-scrim' : undefined}
    onclick={onclose}
    bind:this={scrimEl}
    transition:fade={scrimMotion}
  ></button>
  <div
    class="sheet"
    class:tall
    style:view-transition-name={viewTransitionName || undefined}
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
