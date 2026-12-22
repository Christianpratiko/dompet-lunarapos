<script lang="ts">
  import { untrack } from 'svelte';
  import BottomSheet from '$lib/components/BottomSheet.svelte';
  import { api } from '$lib/api';
  import { budget, recordTransaction, addKantongLog } from '$lib/stores/budget.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { byGroup } from '$lib/budget';
  import { formatNumber, parseAmount, todayISO } from '$lib/money';
  import { fileToImageDataUrl } from '$lib/image';
  import { amountInput } from '$lib/amountInput';
  import type { ReceiptSuggestion } from '$lib/types';

  let {
    prefillCategory = '',
    prefillSource = 'utama',
    onClose
  }: { prefillCategory?: string; prefillSource?: string; onClose: () => void } = $props();

  const variableExpenses = $derived(byGroup(budget.state.categories, 'variable'));
  const sources = $derived([
    { id: 'utama', name: 'Utama' },
    ...budget.state.kantongs.map((k) => ({ id: k.id, name: k.name }))
  ]);
  const validCategories = $derived.by(() => {
    const values = new Set<string>();
    for (const c of variableExpenses) values.add(`var:${c.id}`);
    for (const k of budget.state.kantongs) values.add(`kglobal:${k.id}`);
    return values;
  });

  function defaultCategoryValue(): string {
    if (variableExpenses.length) return `var:${variableExpenses[0].id}`;
    const k = budget.state.kantongs[0];
    return k ? `kglobal:${k.id}` : '';
  }

  let addAmount = $state('');
  let addSource = $state(untrack(() => prefillSource));
  let addCategory = $state(untrack(() => prefillCategory || defaultCategoryValue()));
  let addNote = $state('');
  let addDate = $state(todayISO());
  let addError = $state('');
  let saving = $state(false);
  let scanning = $state(false);
  let scanPreview = $state('');
  let scanError = $state('');
  let aiFilled = $state(false);
  let dragOver = $state(false);
  let scanInput: HTMLInputElement | undefined = $state();

  function applySuggestion(s: ReceiptSuggestion) {
    if (Number.isFinite(s.amount) && s.amount > 0) addAmount = String(Math.round(s.amount));
    if (s.category && validCategories.has(s.category)) addCategory = s.category;
    const note = s.note?.trim();
    if (note) addNote = note;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s.date)) addDate = s.date;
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
    const occurredOn = addDate || todayISO();
    saving = true;
    addError = '';
    try {
      if (parts[0] === 'var') {
        await recordTransaction({ categoryId: parts[1], amount, note, occurredOn });
        if (addSource !== 'utama') {
          await addKantongLog({ kantongId: addSource, amount, description: note, occurredOn });
        }
      } else if (parts[0] === 'kglobal') {
        await addKantongLog({ kantongId: parts[1], amount, description: note, occurredOn });
      }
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
    <section class="ai-scan" aria-label="Scan struk AI" aria-busy={scanning}>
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
            <span class="scan-overlay-text strong">Scan Struk AI</span>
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
    </section>

    <div class="amount-card">
      <label class="amount-label" for="tx-amount">Nominal</label>
      <div class="amount-input-wrap">
        <span class="rp-big">Rp</span>
        <input id="tx-amount" class="amount-input" type="text" inputmode="numeric" required placeholder="0" use:amountInput={{ value: addAmount, oninput: (v) => (addAmount = v) }} />
      </div>
    </div>

    <div>
      <span class="field-label">Sumber Dana</span>
      <div class="source-pills" role="radiogroup" aria-label="Sumber dana">
        {#each sources as src (src.id)}
          <label class="source-pill">
            <input type="radio" name="source" value={src.id} bind:group={addSource} />
            <span>{src.name}</span>
          </label>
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
          {#each budget.state.kantongs as k (k.id)}
            <optgroup label={k.name}>
              <option value={`kglobal:${k.id}`}>Pengeluaran {k.name}</option>
            </optgroup>
          {/each}
          {#if variableExpenses.length === 0 && budget.state.kantongs.length === 0}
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
        <input id="tx-date" type="date" bind:value={addDate} />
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
