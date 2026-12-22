<script lang="ts">
  import BottomSheet from '$lib/components/BottomSheet.svelte';

  let { label, onclose, failed = false }: { label: string; onclose: () => void; failed?: boolean } = $props();
</script>

<BottomSheet {label} {onclose}>
  <div class="sheet-head">
    <span class="handle" aria-hidden="true"></span>
    <div class="sheet-head-row">
      <button type="button" class="head-action" onclick={onclose}>{failed ? 'Tutup' : 'Batal'}</button>
      <span class="sheet-title">{label}</span>
      <span class="head-spacer" aria-hidden="true">{failed ? 'Tutup' : 'Batal'}</span>
    </div>
  </div>
  {#if failed}
    <div class="sheet-body sheet-loading" role="alert">
      <span class="form-error">Gagal memuat. Periksa koneksi lalu coba lagi.</span>
      <button type="button" class="primary-btn" onclick={() => location.reload()}>Muat Ulang</button>
    </div>
  {:else}
    <div class="sheet-body sheet-loading" role="status">
      <span class="spinner" aria-hidden="true"></span>
      <span>Memuat…</span>
    </div>
  {/if}
</BottomSheet>
