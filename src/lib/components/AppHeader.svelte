<script lang="ts">
  import { fly } from 'svelte/transition';
  import { DUR, easeAppleOut } from '$lib/motion';
  import { motionPrefs } from '$lib/motionState.svelte';

  let {
    monthText,
    monthDir = 'next',
    isCurrentMonth = true,
    busy = false,
    aiOpen = false,
    monthOpen = false,
    onAi,
    readonly = false,
    onToday,
    onPrev,
    onNext,
    onPickMonth
  }: {
    monthText: string;
    monthDir?: 'next' | 'prev';
    isCurrentMonth?: boolean;
    busy?: boolean;
    aiOpen?: boolean;
    monthOpen?: boolean;
    onAi?: () => void;
    readonly?: boolean;
    onToday: () => void;
    onPrev: () => void;
    onNext: () => void;
    onPickMonth: () => void;
  } = $props();

  const monthMotion = $derived({
    x: monthDir === 'next' ? 6 : -6,
    y: 0,
    opacity: 0,
    duration: motionPrefs.reduced ? 0 : DUR.fast,
    easing: easeAppleOut
  });
</script>

<header class="topbar">
  <div class="topbar-actions">
    {#if readonly}
      <span class="readonly-pill" role="status">Hanya lihat</span>
    {/if}
    {#if onAi}
      <button
        type="button"
        class="install-btn ai-btn"
        onclick={onAi}
        aria-label="Asisten AI"
        title="Asisten AI"
        aria-haspopup="dialog"
        aria-expanded={aiOpen}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z" /></svg>
      </button>
    {/if}
    {#if !isCurrentMonth}
      <button type="button" class="today-btn" onclick={onToday} disabled={busy} aria-label="Kembali ke bulan ini">
        Bulan ini
      </button>
    {/if}
    <div class="month-pill" role="group" aria-label="Pilih bulan" aria-busy={busy}>
      <button type="button" class="month-arrow" aria-label="Bulan sebelumnya" onclick={onPrev} disabled={busy}>
        <svg viewBox="0 0 24 24"><path d="M15 19l-7-7 7-7" /></svg>
      </button>
      <button
        type="button"
        class="month-label"
        onclick={onPickMonth}
        aria-label="Pilih bulan dan tahun, aktif {monthText}"
        aria-haspopup="dialog"
        aria-expanded={monthOpen}
        disabled={busy}
      >
        {#key monthText}
          <span in:fly={monthMotion}>{monthText}</span>
        {/key}
        <svg viewBox="0 0 24 24"><path d="M19 9l-7 7-7-7" /></svg>
      </button>
      <button type="button" class="month-arrow" aria-label="Bulan berikutnya" onclick={onNext} disabled={busy}>
        <svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" /></svg>
      </button>
    </div>
  </div>
</header>

<style>
  .readonly-pill {
    display: inline-flex;
    align-items: center;
    padding: 4px 10px;
    border-radius: var(--radius-pill);
    border: 1px solid var(--border);
    background: var(--bg);
    color: var(--muted);
    font-size: 0.6875rem;
    font-weight: 600;
    white-space: nowrap;
    flex: none;
  }
</style>
