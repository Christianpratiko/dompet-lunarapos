<script lang="ts">
  import { fly } from 'svelte/transition';
  import BottomSheet from '$lib/components/BottomSheet.svelte';
  import { DUR, STAGGER_MS, easeAppleOut } from '$lib/motion';
  import { motionPrefs } from '$lib/motionState.svelte';
  import { pwa } from '$lib/stores/pwa.svelte';

  let { onClose }: { onClose: () => void } = $props();
  const reducedMotion = $derived(motionPrefs.reduced);
</script>

<BottomSheet label="Pasang Aplikasi" onclose={onClose}>
  <div class="sheet-head">
    <span class="handle" aria-hidden="true"></span>
    <div class="sheet-head-row">
      <button type="button" class="head-action" onclick={onClose}>Tutup</button>
      <span class="sheet-title">Pasang Aplikasi</span>
      <span class="head-spacer">Tutup</span>
    </div>
  </div>
  <div class="sheet-body form-stack">
    <div class="install-panel">
      <span class="install-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d="M12 4v11m0 0l-4-4m4 4l4-4M5 20h14" /></svg>
      </span>
      <div>
        <p class="install-title">Pasang Dompet Lunara di layar utama</p>
        <p class="install-sub">Aplikasi terbuka lebih cepat dan terasa seperti aplikasi biasa.</p>
      </div>
    </div>
    <div class="list-card install-steps">
      {#if pwa.ios}
        <div class="install-step" in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, easing: easeAppleOut }}><span class="step-num" aria-hidden="true">1</span><span>Ketuk tombol <strong>Bagikan</strong> di bawah layar Safari.</span></div>
        <div class="install-step" in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, delay: reducedMotion ? 0 : STAGGER_MS, easing: easeAppleOut }}><span class="step-num" aria-hidden="true">2</span><span>Pilih <strong>Tambah ke Layar Utama</strong>.</span></div>
        <div class="install-step" in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, delay: reducedMotion ? 0 : STAGGER_MS * 2, easing: easeAppleOut }}><span class="step-num" aria-hidden="true">3</span><span>Ketuk <strong>Tambah</strong> di kanan atas.</span></div>
      {:else}
        <div class="install-step" in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, easing: easeAppleOut }}><span class="step-num" aria-hidden="true">1</span><span>Buka menu browser (ikon ⋮ atau menu kanan atas).</span></div>
        <div class="install-step" in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, delay: reducedMotion ? 0 : STAGGER_MS, easing: easeAppleOut }}><span class="step-num" aria-hidden="true">2</span><span>Pilih <strong>Install aplikasi</strong> atau <strong>Tambahkan ke layar utama</strong>.</span></div>
      {/if}
    </div>
    <p class="install-note">Jika opsi tidak muncul, buka aplikasi ini di Chrome (Android/desktop) atau Safari (iPhone/iPad).</p>
  </div>
</BottomSheet>
