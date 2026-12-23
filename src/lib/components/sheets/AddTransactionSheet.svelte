<script lang="ts">
  import { untrack } from 'svelte';
  import BottomSheet from '$lib/components/BottomSheet.svelte';
  import { api } from '$lib/api';
  import { budget, recordTransaction } from '$lib/stores/budget.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { byGroup } from '$lib/budget';
  import { formatNumber, parseAmount, todayISO, currentMonth } from '$lib/money';
  import { fileToImageDataUrl } from '$lib/image';
  import { amountInput } from '$lib/amountInput';
  import { defaultAccountOf, type ReceiptSuggestion } from '$lib/types';

  let { prefillCategory = '', onClose }: { prefillCategory?: string; onClose: () => void } = $props();

  const variableExpenses = $derived(byGroup(budget.state.categories, 'variable'));
  const sources = $derived(budget.state.accounts);
  const defaultSource = $derived(defaultAccountOf(budget.state.accounts, budget.state.defaultAccountId));
  const validCategories = $derived(new Set(variableExpenses.map((c) => `var:${c.id}`)));

  function defaultCategoryValue(): string {
    return variableExpenses.length ? `var:${variableExpenses[0].id}` : '';
  }

  /** The sheet belongs to the loaded month: never book a entry into another one by default. */
  function defaultDate(): string {
    const month = budget.state.month;
    return month === currentMonth() ? todayISO() : `${month}-01`;
  }

  let addAmount = $state('');
  let addSource = $state(untrack(() => defaultAccountOf(budget.state.accounts, budget.state.defaultAccountId)?.id ?? ''));
  let addCategory = $state(untrack(() => prefillCategory || defaultCategoryValue()));
  let addNote = $state('');
  let addDate = $state(untrack(defaultDate));
  let addError = $state('');
  let saving = $state(false);
  let scanning = $state(false);
  let scanMode = $state<'image' | 'text'>('image');
  let scanPreview = $state('');
  let pastedText = $state('');
  let scanError = $state('');
  let aiFilled = $state(false);
  let dragOver = $state(false);
  let scanInput: HTMLInputElement | undefined = $state();

  const monthEnd = $derived.by(() => {
    const [y, m] = budget.state.month.split('-').map(Number);
    return `${budget.state.month}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
  });

  /** The transaction belongs to the loaded month: clamp any date outside its range. */
  function clampDate(iso: string): string {
    const month = budget.state.month;
    if (iso.slice(0, 7) !== month) return defaultDate();
    return iso;
  }

  function applySuggestion(s: ReceiptSuggestion) {
    if (Number.isFinite(s.amount) && s.amount > 0) addAmount = String(Math.round(s.amount));
    if (s.category && validCategories.has(s.category)) addCategory = s.category;
    const note = s.note?.trim();
    if (note) addNote = note;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s.date)) addDate = clampDate(s.date);
  }

  async function runScan(dataUrl: string) {
    scanning = true;
    scanError = '';
    aiFilled = false;
    try {
      const suggestion = await api.scanReceipt({ image: dataUrl, today: todayISO() });
      applySuggestion(suggestion);
      aiFilled = true;
    } catch (err) {
      scanError = err instanceof Error ? err.message : 'Gagal menganalisis gambar.';
    } finally {
      scanning = false;
    }
  }

  async function processFile(file: File | undefined) {
    if (!file || scanning || saving) return;
    scanning = true;
    scanError = '';
    aiFilled = false;
    try {
      const dataUrl = await fileToImageDataUrl(file);
      scanPreview = dataUrl;
      await runScan(dataUrl);
    } catch (err) {
      scanning = false;
      scanError = err instanceof Error ? err.message : 'Gagal membaca gambar.';
    }
  }

  function handleFile(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    void processFile(file);
  }

  function handleDrop(e: DragEvent) {
    e.preventDefault();
    dragOver = false;
    if (scanning || saving) return;
    void processFile(e.dataTransfer?.files?.[0]);
  }

  function handleDragOver(e: DragEvent) {
    e.preventDefault();
    if (scanning || saving) return;
    dragOver = true;
  }

  function handleDragLeave(e: DragEvent) {
    if (!(e.currentTarget as Node).contains(e.relatedTarget as Node | null)) dragOver = false;
  }

  function retryScan() {
    if (!scanPreview || scanning || saving) return;
    void runScan(scanPreview);
  }

  async function runTextScan() {
    const text = pastedText.trim();
    if (!text || scanning || saving) return;
    scanning = true;
    scanError = '';
    aiFilled = false;
    try {
      const suggestion = await api.analyzeText({ text, today: todayISO() });
      applySuggestion(suggestion);
      aiFilled = true;
    } catch (err) {
      scanError = err instanceof Error ? err.message : 'Gagal menganalisa teks.';
    } finally {
      scanning = false;
    }
  }

  function switchMode(mode: 'image' | 'text') {
    if (scanning || saving || scanMode === mode) return;
    scanMode = mode;
    scanError = '';
  }

  function openPicker() {
    if (scanning || saving) return;
    scanInput?.click();
  }

  async function submitAdd(e: SubmitEvent) {
    e.preventDefault();
    if (saving || scanning) return;
    const amount = parseAmount(addAmount);
    if (amount <= 0 || !addCategory) {
      addError = 'Isi nominal dan pos anggaran.';
      return;
    }
    if (!addNote.trim()) {
      addError = 'Isi catatan transaksi.';
      return;
    }
    const parts = addCategory.split(':');
    const note = addNote.trim();
    const occurredOn = addDate || defaultDate();
    if (occurredOn.slice(0, 7) !== budget.state.month) {
      addError = `Tanggal harus di bulan ${budget.state.month}.`;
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
      onClose();
      showToast(`Tersimpan: Rp ${formatNumber(amount)}`);
    } catch (err) {
      addError = err instanceof Error ? err.message : 'Gagal menyimpan';
    } finally {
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
  <form id="tx-form" class="sheet-body form-stack" onsubmit={submitAdd} aria-busy={saving || scanning}>
    <section class="ai-scan" aria-label="Isi cepat dengan AI" aria-busy={scanning}>
      <div class="scan-modes" role="group" aria-label="Metode isi cepat">
        <span class="scan-thumb" aria-hidden="true" style="--scan-index: {scanMode === 'image' ? 0 : 1}"></span>
        <button type="button" class="scan-mode" aria-pressed={scanMode === 'image'} onclick={() => switchMode('image')} disabled={scanning || saving}>Scan Struk</button>
        <button type="button" class="scan-mode" aria-pressed={scanMode === 'text'} onclick={() => switchMode('text')} disabled={scanning || saving}>Tempel Teks</button>
      </div>
      {#if scanMode === 'text'}
        <div class="text-scan" class:failed={!!scanError}>
          <label class="sr-only" for="ai-text">Teks pengeluaran</label>
          <textarea
            id="ai-text"
            rows="5"
            bind:value={pastedText}
            placeholder="Tempel struk, pesan pembayaran, atau catatan pengeluaran…"
            disabled={scanning || saving}
            aria-busy={scanning}
          ></textarea>
          {#if scanError}
            <p class="form-error" role="alert">{scanError}</p>
          {:else if aiFilled}
            <p class="scan-ok">Terisi AI. Periksa isian lalu simpan.</p>
          {/if}
          <button
            type="button"
            class="scan-analyze"
            onclick={runTextScan}
            disabled={scanning || saving || !pastedText.trim()}
          >
            {#if scanning}
              <span class="spinner" aria-hidden="true"></span>
              Menganalisa…
            {:else}
              Analisa Teks
            {/if}
          </button>
        </div>
      {:else}
      <div
        class="scan-drop"
        class:dragover={dragOver}
        class:filled={!!scanPreview}
        class:busy={scanning}
        class:failed={!!scanError}
        role="group"
        ondragover={handleDragOver}
        ondragleave={handleDragLeave}
        ondrop={handleDrop}
      >
        {#if scanPreview}
          <img class="scan-image" src={scanPreview} alt="Pratinjau gambar struk" />
        {/if}
        <div class="scan-overlay">
          {#if scanning}
            <span class="spinner" aria-hidden="true"></span>
            <span class="scan-overlay-text">Membaca struk…</span>
          {:else if scanError}
            <span class="scan-overlay-text error" role="alert">{scanError}</span>
            {#if scanPreview}
              <button type="button" class="scan-overlay-btn" onclick={retryScan} disabled={saving}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 10-2.3 5.7M20 4v7h-7" /></svg>
                Coba Lagi
              </button>
            {:else}
              <button type="button" class="scan-overlay-btn" onclick={openPicker} disabled={saving}>Pilih Gambar</button>
            {/if}
          {:else if aiFilled}
            <span class="scan-badge">Terisi AI</span>
            <span class="scan-overlay-text">Periksa isian lalu simpan.</span>
            <button type="button" class="scan-overlay-btn ghost" onclick={openPicker} disabled={saving}>Ganti Gambar</button>
          {:else if scanPreview}
            <button type="button" class="scan-overlay-btn ghost" onclick={openPicker}>Ganti Gambar</button>
          {:else}
            <span class="scan-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24"><path d="M4 7h3l2-3h6l2 3h3a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V8a1 1 0 011-1z" /><circle cx="12" cy="13" r="3.5" /></svg>
            </span>
            <span class="scan-overlay-text strong">Scan Struk <span class="scan-badge">AI</span></span>
            <span class="scan-overlay-text">Ketuk atau tarik gambar struk ke sini</span>
          {/if}
        </div>
        <input
          bind:this={scanInput}
          class="sr-only"
          type="file"
          accept="image/*"
          aria-label="Pilih gambar struk"
          disabled={scanning || saving}
          onchange={handleFile}
        />
        {#if !scanning && !saving}
          <button type="button" class="scan-hit" aria-label="Pilih gambar struk" onclick={openPicker}></button>
        {/if}
      </div>
      {/if}
    </section>

    <div>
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
      <div class="form-row">
        <label for="tx-category">Pos Anggaran</label>
        <select id="tx-category" bind:value={addCategory}>
          {#if variableExpenses.length > 0}
            <optgroup label="Pengeluaran Harian">
              {#each variableExpenses as c (c.id)}
                <option value={`var:${c.id}`}>{c.name}</option>
              {/each}
            </optgroup>
          {/if}
          {#if variableExpenses.length === 0}
            <option value="">Buat kategori di Rencana dulu</option>
          {/if}
        </select>
      </div>

      <div class="form-row">
        <label for="tx-note">Catatan</label>
        <input id="tx-note" type="text" required placeholder="Keterangan" bind:value={addNote} />
      </div>

      <div class="form-row">
        <label for="tx-date">Tanggal</label>
        <input id="tx-date" type="date" bind:value={addDate} min={`${budget.state.month}-01`} max={monthEnd} />
      </div>

      <div class="form-row amount-row">
        <label for="tx-amount">Nominal</label>
        <div class="amount-input-wrap">
          <span class="rp-big" aria-hidden="true">Rp</span>
          <input id="tx-amount" class="amount-input" type="text" inputmode="numeric" required placeholder="0" use:amountInput={{ value: addAmount, oninput: (v) => (addAmount = v) }} />
        </div>
      </div>
    </div>
  </form>
  <div class="sheet-foot add-foot">
    {#if addError}
      <p class="form-error" role="alert">{addError}</p>
    {/if}
    <button type="submit" form="tx-form" class="primary-btn wide tall" disabled={saving || scanning}>{saving ? 'Menyimpan…' : 'Simpan Transaksi'}</button>
  </div>
</BottomSheet>
