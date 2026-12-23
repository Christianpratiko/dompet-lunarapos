<script lang="ts">
  let {
    title,
    monthText,
    busy = false,
    showInstall = false,
    onInstall,
    reloading = false,
    onReload,
    onPrev,
    onNext,
    onPickMonth
  }: {
    title: string;
    monthText: string;
    busy?: boolean;
    showInstall?: boolean;
    onInstall?: () => void;
    reloading?: boolean;
    onReload?: () => void;
    onPrev: () => void;
    onNext: () => void;
    onPickMonth: () => void;
  } = $props();
</script>

<header class="topbar">
  <span class="view-title">{title}</span>
  <div class="topbar-actions">
    {#if onReload}
      <button type="button" class="install-btn" onclick={onReload} disabled={reloading} aria-label="Muat ulang aplikasi" title="Muat ulang aplikasi">
        <svg viewBox="0 0 24 24" aria-hidden="true" class:reload-spin={reloading}><path d="M20 12a8 8 0 11-2.34-5.66M20 4v5h-5" /></svg>
      </button>
    {/if}
    {#if showInstall}
      <button type="button" class="install-btn" onclick={onInstall} aria-label="Install aplikasi" title="Install aplikasi">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m0 0l-4-4m4 4l4-4M5 20h14" /></svg>
      </button>
    {/if}
    <div class="month-pill" role="group" aria-label="Pilih bulan" aria-busy={busy}>
    <button type="button" class="month-arrow" aria-label="Bulan sebelumnya" onclick={onPrev} disabled={busy}>
      <svg viewBox="0 0 24 24"><path d="M15 19l-7-7 7-7" /></svg>
    </button>
    <button type="button" class="month-label" onclick={onPickMonth} aria-label="Pilih bulan dan tahun" disabled={busy}>
      <span>{monthText}</span>
      <svg viewBox="0 0 24 24"><path d="M19 9l-7 7-7-7" /></svg>
    </button>
    <button type="button" class="month-arrow" aria-label="Bulan berikutnya" onclick={onNext} disabled={busy}>
      <svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" /></svg>
    </button>
    </div>
  </div>
</header>
