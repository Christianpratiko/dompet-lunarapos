<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { fly } from 'svelte/transition';
  import BottomSheet from '$lib/components/BottomSheet.svelte';
  import AnimatedNumber from '$lib/components/AnimatedNumber.svelte';
  import { DUR, STAGGER_MS, easeAppleOut } from '$lib/motion';
  import { motionPrefs } from '$lib/motionState.svelte';
  import { budget, recordTransaction } from '$lib/stores/budget.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { byGroup } from '$lib/budget';
  import { formatNumber, parseAmount, todayISO, periodBounds, periodOf } from '$lib/money';
  import { amountInput } from '$lib/amountInput';
  import { defaultAccountOf, type ReceiptSuggestion } from '$lib/types';

  let {
    prefillCategory = '',
    suggestion = null,
    onClose
  }: {
    prefillCategory?: string;
    suggestion?: ReceiptSuggestion | null;
    onClose: () => void;
  } = $props();

  const fixedExpenses = $derived(byGroup(budget.state.categories, 'fixed'));
  const variableExpenses = $derived(byGroup(budget.state.categories, 'variable'));
  const sources = $derived(budget.state.accounts);
  const defaultSource = $derived(defaultAccountOf(budget.state.accounts, budget.state.defaultAccountId));
  const validCategories = $derived(
    new Set([
      ...fixedExpenses.map((c) => `fixed:${c.id}`),
      ...variableExpenses.map((c) => `var:${c.id}`)
    ])
  );
  const recentEntries = $derived.by(() => {
    const fixedById = new Map(fixedExpenses.map((c) => [c.id, c]));
    const variableById = new Map(variableExpenses.map((c) => [c.id, c]));
    const accountIds = new Set(sources.map((a) => a.id));
    const entries: Array<{
      key: string;
      categoryValue: string;
      categoryName: string;
      accountId: string;
      amount: number;
      note: string;
    }> = [];
    for (const item of budget.state.recent) {
      const fixed = fixedById.get(item.categoryId);
      const variable = variableById.get(item.categoryId);
      if (!fixed && !variable) continue;
      if (!accountIds.has(item.accountId) || !(item.amount > 0)) continue;
      entries.push({
        key: `${item.categoryId}:${item.accountId}`,
        categoryValue: fixed ? `fixed:${fixed.id}` : `var:${variable!.id}`,
        categoryName: (fixed ?? variable)!.name,
        accountId: item.accountId,
        amount: item.amount,
        note: item.note
      });
    }
    return entries;
  });

  function defaultCategoryValue(): string {
    if (variableExpenses.length) return `var:${variableExpenses[0].id}`;
    if (fixedExpenses.length) return `fixed:${fixedExpenses[0].id}`;
    return '';
  }

  const cycleDay = $derived(budget.state.household?.cycleStartDay ?? 1);
  const bounds = $derived(periodBounds(budget.state.month, cycleDay));

  /** Day before the exclusive period end, as YYYY-MM-DD. */
  function periodLastDay(endExclusive: string): string {
    const [y, m, d] = endExclusive.split('-').map(Number);
    const prev = new Date(y, m - 1, d - 1);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${prev.getFullYear()}-${pad(prev.getMonth() + 1)}-${pad(prev.getDate())}`;
  }

  /** The sheet belongs to the loaded period: never book an entry into another one by default. */
  function defaultDate(): string {
    const month = budget.state.month;
    return periodOf(todayISO(), cycleDay) === month ? todayISO() : bounds.start;
  }

  let addAmount = $state(
    untrack(() => {
      const s = suggestion;
      return s && Number.isFinite(s.amount) && s.amount > 0 ? String(Math.round(s.amount)) : '';
    })
  );
  let addSource = $state(untrack(() => defaultAccountOf(budget.state.accounts, budget.state.defaultAccountId)?.id ?? ''));
  let addCategory = $state(
    untrack(() => {
      const s = suggestion;
      if (s && validCategories.has(s.category)) return s.category;
      return prefillCategory || defaultCategoryValue();
    })
  );
  let addNote = $state(untrack(() => suggestion?.note?.trim() ?? ''));
  let addDate = $state(
    untrack(() => {
      const d = suggestion?.date ?? '';
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && periodOf(d, cycleDay) === budget.state.month) return d;
      return defaultDate();
    })
  );
  let amountKey = $state(0);
  let addError = $state('');
  let saving = $state(false);
  let saved = $state(false);

  const reducedMotion = $derived(motionPrefs.reduced);
  let closeTimer: ReturnType<typeof setTimeout> | null = null;
  let destroyed = false;
  onDestroy(() => {
    destroyed = true;
    if (closeTimer) clearTimeout(closeTimer);
  });

  const periodEnd = $derived(periodLastDay(bounds.end));

  function applyRecent(entry: (typeof recentEntries)[number]) {
    addAmount = String(Math.round(entry.amount));
    addCategory = entry.categoryValue;
    addSource = entry.accountId;
    addNote = entry.note;
    addDate = defaultDate();
    addError = '';
    amountKey += 1;
  }

  async function submitAdd(e: SubmitEvent) {
    e.preventDefault();
    if (saving || saved) return;
    const amount = parseAmount(addAmount);
    if (amount <= 0 || !addCategory) {
      addError = 'Isi nominal dan pos anggaran.';
      return;
    }
    const parts = addCategory.split(':');
    const note = addNote.trim();
    const occurredOn = addDate || defaultDate();
    if (periodOf(occurredOn, cycleDay) !== budget.state.month) {
      addError = 'Tanggal harus di periode ini.';
      return;
    }
    if (!addSource) {
      addError = 'Pilih sumber dana (rekening).';
      return;
    }
    saving = true;
    addError = '';
    try {
      await recordTransaction({ categoryId: parts[1], accountId: addSource, amount, note, occurredOn });
      saved = true;
      const finish = () => {
        if (destroyed) return;
        onClose();
        showToast(`Tersimpan: Rp ${formatNumber(amount)}`);
      };
      if (reducedMotion) {
        finish();
        return;
      }
      closeTimer = setTimeout(() => {
        closeTimer = null;
        finish();
      }, DUR.med);
    } catch (err) {
      addError = err instanceof Error ? err.message : 'Gagal menyimpan';
      saving = false;
    }
  }
</script>

<BottomSheet label="Transaksi Baru" tall onclose={onClose}>
  <div class="sheet-head">
    <span class="handle" aria-hidden="true"></span>
    <div class="sheet-head-row">
      <button type="button" class="head-action" onclick={onClose} disabled={saving}>Batal</button>
      <span class="sheet-title">Transaksi Baru</span>
      <span class="head-spacer" aria-hidden="true">Batal</span>
    </div>
  </div>
  <form id="tx-form" class="sheet-body form-stack" onsubmit={submitAdd} aria-busy={saving}>
    {#if suggestion}
      <p class="ai-prefill-note">Periksa isian sebelum menyimpan.</p>
    {:else if recentEntries.length > 0}
      <div class="recent-block" in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, easing: easeAppleOut }}>
        <span class="field-label" id="tx-recent-label">Catat lagi</span>
        <div class="recent-chips" role="group" aria-labelledby="tx-recent-label">
          {#each recentEntries as entry (entry.key)}
            <button
              type="button"
              class="recent-chip"
              aria-label={`Catat lagi: ${entry.categoryName} Rp ${formatNumber(entry.amount)}`}
              onclick={() => applyRecent(entry)}
            >
              <span class="recent-chip-name">{entry.categoryName}</span>
              <span class="recent-chip-amount">Rp <AnimatedNumber value={entry.amount} /></span>
            </button>
          {/each}
        </div>
      </div>
    {/if}

    <div in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, easing: easeAppleOut }}>
      <span class="field-label" id="tx-source-label">Sumber Dana</span>
      <div class="source-pills" role="radiogroup" aria-labelledby="tx-source-label">
        {#each sources as src (src.id)}
          <label class="source-pill">
            <input type="radio" name="source" value={src.id} bind:group={addSource} />
            <span>{src.name}{src.id === defaultSource?.id ? ' · Default' : ''}</span>
          </label>
        {:else}
          <span class="muted-small">Belum ada rekening.</span>
        {/each}
      </div>
    </div>

    <div class="list-card form-card">
      <div class="form-row amount-row" in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, delay: reducedMotion ? 0 : STAGGER_MS, easing: easeAppleOut }}>
        <label for="tx-amount">Nominal</label>
        <div class="amount-input-wrap">
          <span class="rp-big" aria-hidden="true">Rp</span>
          {#key amountKey}
            <input id="tx-amount" class="amount-input" type="text" inputmode="numeric" required placeholder="0" use:amountInput={{ value: addAmount, oninput: (v) => (addAmount = v) }} />
          {/key}
        </div>
      </div>

      <div class="form-row" in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, delay: reducedMotion ? 0 : STAGGER_MS * 2, easing: easeAppleOut }}>
        <label for="tx-category">Pos Anggaran</label>
        <select id="tx-category" bind:value={addCategory}>
          {#if fixedExpenses.length > 0}
            <optgroup label="Pengeluaran Tetap">
              {#each fixedExpenses as c (c.id)}
                <option value={`fixed:${c.id}`}>{c.name}</option>
              {/each}
            </optgroup>
          {/if}
          {#if variableExpenses.length > 0}
            <optgroup label="Pengeluaran Harian">
              {#each variableExpenses as c (c.id)}
                <option value={`var:${c.id}`}>{c.name}</option>
              {/each}
            </optgroup>
          {/if}
          {#if fixedExpenses.length === 0 && variableExpenses.length === 0}
            <option value="">Buat kategori di Rencana dulu</option>
          {/if}
        </select>
      </div>

      <div class="form-row" in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, delay: reducedMotion ? 0 : STAGGER_MS * 3, easing: easeAppleOut }}>
        <label for="tx-note">Catatan</label>
        <input id="tx-note" type="text" placeholder="Keterangan (opsional)" bind:value={addNote} />
      </div>

      <div class="form-row" in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, delay: reducedMotion ? 0 : STAGGER_MS * 4, easing: easeAppleOut }}>
        <label for="tx-date">Tanggal</label>
        <input id="tx-date" type="date" bind:value={addDate} min={bounds.start} max={periodEnd} />
      </div>
    </div>
  </form>
  <div class="sheet-foot add-foot">
    {#if addError}
      <p class="form-error" role="alert">{addError}</p>
    {/if}
    <button type="submit" form="tx-form" class="primary-btn wide tall" disabled={saving || saved}>
      {#if saved}
        <span class="saved-inner">
          <svg class="saved-check" viewBox="0 0 24 24" aria-hidden="true"><path pathLength="1" d="M5 13l4 4L19 7" /></svg>
          Tersimpan
        </span>
      {:else if saving}
        Menyimpan…
      {:else}
        Simpan Transaksi
      {/if}
    </button>
  </div>
</BottomSheet>
