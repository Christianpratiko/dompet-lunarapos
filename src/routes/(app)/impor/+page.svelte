<script lang="ts">
  import { budget, load } from '$lib/stores/budget.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { api } from '$lib/api';
  import { formatNumber, shortDate } from '$lib/money';
  import type { ImportPreview, ImportResult, ImportRow } from '$lib/types';

  let csv = $state('');
  let accountId = $state('');
  let fileName = $state('');
  let preview = $state<ImportPreview | null>(null);
  let result = $state<ImportResult | null>(null);
  let loading = $state(false);
  let committing = $state(false);
  let error = $state('');

  const accounts = $derived(budget.state.accounts);
  const okCount = $derived(preview?.summary.ok ?? 0);
  const canPreview = $derived(csv.trim().length > 0 && !loading && !committing);
  const canCommit = $derived(!!preview && okCount > 0 && !loading && !committing);

  function statusLabel(status: ImportRow['status']): string {
    if (status === 'ok') return 'Siap';
    if (status === 'duplicate') return 'Duplikat';
    return 'Error';
  }

  function statusClass(status: ImportRow['status']): string {
    if (status === 'ok') return 'ok';
    if (status === 'duplicate') return 'dup';
    return 'err';
  }

  function onCsvInput() {
    preview = null;
    result = null;
    error = '';
  }

  async function onFile(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    fileName = file.name;
    preview = null;
    result = null;
    error = '';
    const reader = new FileReader();
    reader.onload = () => {
      csv = typeof reader.result === 'string' ? reader.result : '';
      input.value = '';
    };
    reader.onerror = () => {
      error = 'Gagal membaca file CSV.';
      input.value = '';
    };
    reader.readAsText(file);
  }

  async function runPreview() {
    if (!canPreview) return;
    loading = true;
    error = '';
    result = null;
    try {
      preview = await api.importPreview({ csv, accountId: accountId || undefined });
    } catch (err) {
      preview = null;
      error = err instanceof Error ? err.message : 'Gagal memeriksa CSV.';
    } finally {
      loading = false;
    }
  }

  async function runCommit() {
    if (!canCommit) return;
    committing = true;
    error = '';
    try {
      const res = await api.importCommit({ csv, accountId: accountId || undefined });
      result = res;
      preview = null;
      showToast(`${res.imported} transaksi diimpor, ${res.skipped} dilewati`);
      await load(budget.state.month, { quiet: true });
    } catch (err) {
      error = err instanceof Error ? err.message : 'Gagal mengimpor transaksi.';
    } finally {
      committing = false;
    }
  }
</script>

<section class="view">
  <div class="card import-help">
    <h2>Impor CSV</h2>
    <p class="muted-small">
      Tempel atau unggah file CSV transaksi. Baris duplikat akan dilewati.
    </p>
    <ul class="import-format">
      <li>Header Indonesia: <code>tanggal,rekening,kategori,catatan,nominal,diinput_oleh</code></li>
      <li>Header Inggris: <code>date,account,category,note,amount</code></li>
      <li>Tanggal: <code>YYYY-MM-DD</code> atau <code>YYYY/MM/DD</code></li>
      <li>Nominal: <code>Rp 25.000</code>, <code>25.000</code>, <code>25,5</code>, atau <code>25000</code></li>
      <li>Rekening dicocokkan dengan nama akun (tanpa beda huruf besar/kecil)</li>
      <li>Kategori kosong atau tidak dikenal menjadi tanpa kategori</li>
    </ul>
  </div>

  <div class="list-card import-form">
    <div class="form-row import-text-row">
      <label for="import-csv">Data CSV</label>
      <textarea
        id="import-csv"
        class="field import-textarea"
        rows="7"
        placeholder="tanggal,rekening,kategori,catatan,nominal"
        bind:value={csv}
        oninput={onCsvInput}
      ></textarea>
    </div>
    <div class="form-row">
      <label for="import-file">Pilih File</label>
      <input id="import-file" type="file" accept=".csv,text/csv" onchange={onFile} />
    </div>
    {#if fileName}
      <div class="form-row">
        <span class="import-file-name muted-small">File: {fileName}</span>
      </div>
    {/if}
    <div class="form-row">
      <label for="import-account">Rekening Default</label>
      <select id="import-account" bind:value={accountId}>
        <option value="">Dari kolom CSV</option>
        {#each accounts as a (a.id)}
          <option value={a.id}>{a.name}</option>
        {/each}
      </select>
    </div>
  </div>

  {#if error}
    <div class="error-banner import-error" role="alert">
      <span>{error}</span>
      {#if !preview}
        <button type="button" onclick={() => runPreview()} disabled={!canPreview}>Coba lagi</button>
      {/if}
    </div>
  {/if}

  <div class="import-actions">
    <button type="button" class="primary-btn" onclick={runPreview} disabled={!canPreview} aria-busy={loading}>
      {#if loading}<span class="spinner" aria-hidden="true"></span>{/if}
      {loading ? 'Memeriksa…' : 'Pratinjau'}
    </button>
    {#if preview}
      <button
        type="button"
        class="primary-btn"
        onclick={runCommit}
        disabled={!canCommit}
        aria-busy={committing}
      >
        {#if committing}<span class="spinner" aria-hidden="true"></span>{/if}
        {committing ? 'Mengimpor…' : `Impor ${okCount} baris`}
      </button>
    {/if}
  </div>

  {#if result}
    <div class="card import-result" role="status">
      <span class="import-result-title">Impor selesai</span>
      <span class="muted-small">
        {result.imported} transaksi diimpor, {result.skipped} dilewati.
      </span>
    </div>
  {/if}

  {#if preview}
    <div class="section">
      <div class="section-head">
        <h2>Pratinjau</h2>
        <span class="muted-small tnum">
          {preview.summary.total} baris · {preview.summary.ok} siap · {preview.summary.errors} error · {preview.summary.duplicates} duplikat
        </span>
      </div>
      {#if preview.rows.length === 0}
        <div class="empty-row">Tidak ada baris data.</div>
      {:else}
        <div class="list-card import-table-wrap">
          <table class="import-table">
            <caption class="sr-only">Pratinjau baris impor CSV</caption>
            <thead>
              <tr>
                <th scope="col">Baris</th>
                <th scope="col">Tanggal</th>
                <th scope="col">Rekening</th>
                <th scope="col">Kategori</th>
                <th scope="col">Catatan</th>
                <th scope="col">Nominal</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {#each preview.rows as row (row.line)}
                <tr class="import-row-{statusClass(row.status)}">
                  <td class="tnum">{row.line}</td>
                  <td class="tnum">{row.date ? shortDate(row.date) : '—'}</td>
                  <td>{row.account || '—'}</td>
                  <td>{row.category || '—'}</td>
                  <td class="import-cell-note">{row.note || '—'}</td>
                  <td class="tnum import-cell-amount">Rp {formatNumber(row.amount)}</td>
                  <td>
                    <span class="import-status {statusClass(row.status)}">{statusLabel(row.status)}</span>
                    {#if row.error}
                      <span class="import-row-error">{row.error}</span>
                    {/if}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </div>
  {/if}
</section>
