<script lang="ts">
  import { untrack } from 'svelte';
  import BottomSheet from '$lib/components/BottomSheet.svelte';
  import AnimatedNumber from '$lib/components/AnimatedNumber.svelte';
  import { budget, isViewer, updateAccount } from '$lib/stores/budget.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { summarizePlan } from '$lib/budget';
  import { formatNumber } from '$lib/money';
  import { amountInput } from '$lib/amountInput';
  import { fly } from 'svelte/transition';
  import { DUR, STAGGER_MS, easeAppleOut, takeMountIntro } from '$lib/motion';
  import { motionPrefs } from '$lib/motionState.svelte';
  import { defaultAccountOf, type Account } from '$lib/types';

  const STEP = 100_000;
  const reducedMotion = $derived(motionPrefs.reduced);
  const viewer = $derived(isViewer());
  const intro = takeMountIntro('split-allocation');

  let { onClose }: { onClose: () => void } = $props();

  const income = untrack(() => summarizePlan(budget.state).income);

  // Default account first so its segment absorbs the income the user has not
  // split into other accounts yet; the rest keep their stable account order.
  const accounts = untrack((): Account[] => {
    const all = budget.state.accounts;
    const def = defaultAccountOf(all, budget.state.defaultAccountId);
    if (!def) return all;
    return [def, ...all.filter((a) => a.id !== def.id)];
  });

  const defaultId = untrack(() => defaultAccountOf(budget.state.accounts, budget.state.defaultAccountId)?.id ?? null);

  function initialAllocations(): Record<string, number> {
    const base: Record<string, number> = {};
    for (const a of accounts) base[a.id] = Math.max(0, a.allocation);
    return base;
  }

  let allocs = $state<Record<string, number>>(untrack(initialAllocations));
  let saving = $state(false);
  let error = $state('');
  let trackEl = $state<HTMLElement>();
  let dragging = $state<{ index: number; startX: number; width: number; total: number; base: number[] } | null>(null);

  const totalAllocated = $derived(accounts.reduce((s, a) => s + (allocs[a.id] ?? 0), 0));
  const total = $derived(Math.max(income, totalAllocated));
  const remaining = $derived(income - totalAllocated);
  const boundaries = $derived.by(() => {
    const out: number[] = [];
    let acc = 0;
    for (const a of accounts) {
      acc += allocs[a.id] ?? 0;
      out.push(acc);
    }
    return out;
  });

  function colorClass(a: Account): string {
    return a.color ? `tint-${a.color}` : '';
  }

  function setAlloc(id: string, value: number) {
    allocs = { ...allocs, [id]: Math.max(0, Math.round(value)) };
  }

  /** Move the boundary after account `index`: positive delta gives money to
   *  account `index` and takes it from `index + 1`; negative does the reverse. */
  function moveBoundary(index: number, delta: number) {
    const left = accounts[index];
    const right = accounts[index + 1];
    if (!left || !right) return;
    const a = allocs[left.id] ?? 0;
    const b = allocs[right.id] ?? 0;
    const nextA = Math.min(a + b, Math.max(0, a + delta));
    allocs = { ...allocs, [left.id]: nextA, [right.id]: a + b - nextA };
  }

  function fillDefault() {
    if (!defaultId || income <= 0) return;
    const next: Record<string, number> = {};
    for (const a of accounts) next[a.id] = a.id === defaultId ? income : 0;
    allocs = next;
  }

  const canFillDefault = $derived(!!defaultId && income > 0 && totalAllocated === 0);
  const defaultName = $derived(accounts.find((a) => a.id === defaultId)?.name ?? 'rekening default');

  function onHandlePointerDown(e: PointerEvent, index: number) {
    if (viewer) return;
    if (!trackEl || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    const rect = trackEl.getBoundingClientRect();
    if (!rect.width || total <= 0) return;
    const base = accounts.map((a) => allocs[a.id] ?? 0);
    dragging = { index, startX: e.clientX, width: rect.width, total, base };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  }

  function onPointerMove(e: PointerEvent) {
    if (!dragging) return;
    const { index, startX, width, total: t, base } = dragging;
    const left = accounts[index];
    const right = accounts[index + 1];
    if (!left || !right) return;
    const rawDelta = ((e.clientX - startX) / width) * t;
    const steps = Math.round(rawDelta / STEP);
    const pair = base[index] + base[index + 1];
    const nextLeft = Math.min(pair, Math.max(0, base[index] + steps * STEP));
    allocs = { ...allocs, [left.id]: nextLeft, [right.id]: pair - nextLeft };
  }

  function endDrag() {
    dragging = null;
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
  }

  function onPointerUp() {
    endDrag();
  }

  function onHandleKeydown(e: KeyboardEvent, index: number) {
    if (viewer) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      moveBoundary(index, -STEP);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      moveBoundary(index, STEP);
    }
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (viewer || saving) return;
    saving = true;
    error = '';
    try {
      // Saving every account pins the split manually, so later income edits
      // no longer move money into the default account.
      for (const a of accounts) {
        await updateAccount(a.id, { allocation: allocs[a.id] ?? 0 });
      }
      onClose();
      showToast('Alokasi rekening diperbarui');
    } catch (err) {
      error = err instanceof Error ? err.message : 'Gagal menyimpan alokasi rekening.';
    } finally {
      saving = false;
    }
  }
</script>

<BottomSheet label="Bagi Rekening" onclose={onClose}>
  <div class="sheet-head">
    <span class="handle" aria-hidden="true"></span>
    <div class="sheet-head-row">
      <button type="button" class="head-action" onclick={onClose} disabled={saving}>Batal</button>
      <span class="sheet-title">Bagi Rekening</span>
      <button type="submit" form="split-alloc-form" class="head-action strong" disabled={viewer || saving}>
        {saving ? 'Menyimpan…' : 'Simpan'}
      </button>
    </div>
  </div>

  <form id="split-alloc-form" class="sheet-body form-stack" onsubmit={submit} aria-busy={saving}>
    <div class="alloc-summary">
      <div>
        <span class="row-sub">Total Pemasukan</span>
        <strong class="alloc-total">Rp <AnimatedNumber animateOnMount={intro} value={income} /></strong>
      </div>
      <div class="alloc-summary-side">
        <span class="row-sub">{remaining >= 0 ? 'Belum dialokasikan' : 'Melebihi pemasukan'}</span>
        <strong class="alloc-remaining" class:negative={remaining < 0}>Rp <AnimatedNumber animateOnMount={intro} value={Math.abs(remaining)} /></strong>
      </div>
    </div>

    <div class="alloc-card">
      <p class="alloc-hint">Geser pemisah atau isi nominal.</p>
      {#if canFillDefault}
        <button type="button" class="ghost-pill wide alloc-fill-btn" onclick={fillDefault} disabled={viewer}>
          Isi Total Pemasukan ke {defaultName}
        </button>
      {/if}
      <div class="alloc-bar" bind:this={trackEl} role="group" aria-label="Pembagian pemasukan ke rekening">
        {#if total > 0}
          {#each accounts as a, i (a.id)}
            {@const value = allocs[a.id] ?? 0}
            {@const start = i === 0 ? 0 : boundaries[i - 1]}
            {#if value > 0}
              <span
                class="alloc-seg {colorClass(a)}"
                style="left: {(start / total) * 100}%; width: {(value / total) * 100}%"
                aria-hidden="true"
              ></span>
            {/if}
          {/each}
          {#each accounts as a, i (a.id)}
            {@const left = allocs[a.id] ?? 0}
            {@const right = i + 1 < accounts.length ? (allocs[accounts[i + 1].id] ?? 0) : 0}
            {@const pair = left + right}
            {#if i + 1 < accounts.length && pair > 0}
              <button
                type="button"
                class="alloc-handle"
                role="slider"
                aria-orientation="horizontal"
                aria-label="Geser batas {a.name} dan {accounts[i + 1].name}"
                aria-valuemin={0}
                aria-valuemax={pair}
                aria-valuenow={left}
                aria-valuetext={`${a.name} Rp ${formatNumber(left)}, ${accounts[i + 1].name} Rp ${formatNumber(right)}`}
                style="left: {(boundaries[i] / total) * 100}%"
                onpointerdown={(e) => onHandlePointerDown(e, i)}
                onkeydown={(e) => onHandleKeydown(e, i)}
                disabled={viewer}
              ><span aria-hidden="true"></span></button>
            {/if}
          {/each}
        {:else}
          <span class="alloc-empty">Atur pemasukan dulu di Rencana.</span>
        {/if}
      </div>

      <div class="alloc-legend">
        {#each accounts as a, i (a.id)}
          {@const value = allocs[a.id] ?? 0}
          <div class="alloc-row" in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, delay: reducedMotion ? 0 : Math.min(i, 5) * STAGGER_MS, easing: easeAppleOut }}>
            <span class="alloc-swatch {colorClass(a)}" aria-hidden="true"></span>
            <label class="alloc-name" for="alloc-{a.id}">
              {a.name}
              {#if a.id === defaultId}<span class="alloc-default">Default</span>{/if}
            </label>
            <span class="rp-mini" aria-hidden="true">Rp</span>
            <input
              id="alloc-{a.id}"
              class="amount-field alloc-input"
              type="text"
              inputmode="numeric"
              use:amountInput={{ value: String(value), oninput: (v) => setAlloc(a.id, Number(v || 0)) }}
              disabled={viewer}
            />
          </div>
        {/each}
      </div>
    </div>

    {#if totalAllocated > income && income > 0}
      <p class="alloc-warning" role="status">Melebihi pemasukan — tetap bisa disimpan.</p>
    {/if}

    {#if error}
      <p class="form-error" role="alert">{error}</p>
    {/if}
  </form>
</BottomSheet>
