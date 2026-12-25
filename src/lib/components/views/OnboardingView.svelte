<script lang="ts">
  import { acceptInvite, createHousehold } from '$lib/stores/budget.svelte';
  import { auth } from '$lib/stores/auth.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import logo from '$lib/assets/logo.png';
  import { fade, fly } from 'svelte/transition';
  import { DUR, easeAppleOut } from '$lib/motion';
  import { motionPrefs } from '$lib/motionState.svelte';

  let { onLogout, loggingOut = false }: { onLogout: () => void; loggingOut?: boolean } = $props();

  let mode = $state<'create' | 'join'>('create');
  let familyName = $state('');
  let sampleData = $state(false);
  let inviteInput = $state('');
  let creating = $state(false);
  let joining = $state(false);
  let createError = $state<string | null>(null);
  let joinError = $state<string | null>(null);

  const displayName = $derived(auth.user?.name?.trim().split(/\s+/)[0] || '');

  function switchMode(next: 'create' | 'join') {
    if (mode === next) return;
    mode = next;
    createError = null;
    joinError = null;
  }

  async function createFamily(e: SubmitEvent) {
    e.preventDefault();
    const name = familyName.trim();
    if (!name || creating) return;
    creating = true;
    createError = null;
    try {
      await createHousehold(name, sampleData);
      showToast('Keluarga dibuat');
    } catch (e) {
      createError = e instanceof Error ? e.message : 'Gagal membuat keluarga';
    } finally {
      creating = false;
    }
  }

  function parseInviteToken(raw: string): string | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const pathMatch = trimmed.match(/(?:^|\/)invite\/([^/?#\s]+)/);
    if (pathMatch) return decodeURIComponent(pathMatch[1]);
    const compact = trimmed.replace(/[\s-]+/g, '');
    if (/^[A-Za-z0-9_]{8,16}$/.test(compact)) return compact.toUpperCase();
    if (/^[A-Za-z0-9_-]{8,}$/.test(trimmed)) return trimmed;
    return null;
  }

  async function joinFamily(e: SubmitEvent) {
    e.preventDefault();
    if (joining) return;
    const token = parseInviteToken(inviteInput);
    if (!token) {
      joinError = 'Tautan undangan tidak valid. Tempel tautan lengkap atau kode undangan.';
      return;
    }
    joining = true;
    joinError = null;
    try {
      await acceptInvite(token);
      showToast('Bergabung ke keluarga');
    } catch (e) {
      joinError = e instanceof Error ? e.message : 'Gagal bergabung ke keluarga';
    } finally {
      joining = false;
    }
  }
</script>

<section class="onboarding" aria-labelledby="onboarding-title">
  <div class="onboarding-main">
    <header class="onboarding-head">
      <div class="brand-tile">
        <img src={logo} alt="" width="40" height="40" aria-hidden="true" />
      </div>
      {#if displayName}
        <p class="greeting">Halo, {displayName}</p>
      {/if}
      <h1 id="onboarding-title">Mulai keluarga Anda</h1>
      <p class="lead">Buat rumah baru atau gabung lewat undangan.</p>
    </header>

    <div class="choices">
      <div class="choice" class:active={mode === 'create'}>
        <button
          type="button"
          class="choice-head"
          aria-expanded={mode === 'create'}
          aria-controls="onboarding-create-panel"
          onclick={() => switchMode('create')}
        >
          <span class="choice-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z" />
            </svg>
          </span>
          <span class="choice-text">
            <strong>Buat keluarga</strong>
            <small>Mulai anggaran rumah baru</small>
          </span>
          <span class="choice-mark" aria-hidden="true">
            {#if mode === 'create'}
              <svg viewBox="0 0 24 24"><path d="m6 12.5 4 4 8-9" /></svg>
            {/if}
          </span>
        </button>

        {#if mode === 'create'}
          <div
            id="onboarding-create-panel"
            class="choice-panel"
            in:fly={{ y: 4, opacity: 0, duration: motionPrefs.reduced ? 0 : DUR.med, easing: easeAppleOut }}
            out:fade={{ duration: motionPrefs.reduced ? 0 : DUR.fast, easing: easeAppleOut }}
          >
            <form class="onboarding-form" onsubmit={createFamily}>
              <div class="field-group">
                <label class="field-label" for="onboarding-family-name">Nama Keluarga</label>
                <input
                  id="onboarding-family-name"
                  class="field"
                  type="text"
                  maxlength="80"
                  placeholder="Mis. Keluarga Kami"
                  autocomplete="off"
                  bind:value={familyName}
                  disabled={creating}
                  aria-invalid={createError ? 'true' : 'false'}
                  aria-describedby={createError ? 'onboarding-create-error' : 'onboarding-create-hint'}
                />
                {#if createError}
                  <p id="onboarding-create-error" class="field-error" role="alert">{createError}</p>
                {:else}
                  <p id="onboarding-create-hint" class="field-hint">Nama ini akan terlihat oleh anggota keluarga lain.</p>
                {/if}
              </div>
              <label class="starter-toggle">
                <input type="checkbox" bind:checked={sampleData} disabled={creating} aria-describedby="onboarding-starter-hint" />
                <span class="starter-text">
                  <strong>Isi data contoh</strong>
                  <small id="onboarding-starter-hint">Beberapa rekening, kategori, rencana, dan transaksi contoh untuk melihat alur aplikasi. Bisa diubah atau dihapus nanti.</small>
                </span>
              </label>
              <button type="submit" class="btn btn-primary btn-pill submit" disabled={creating || !familyName.trim()}>
                {creating ? 'Membuat…' : 'Buat Keluarga'}
              </button>
            </form>
          </div>
        {/if}
      </div>

      <div class="choice" class:active={mode === 'join'}>
        <button
          type="button"
          class="choice-head"
          aria-expanded={mode === 'join'}
          aria-controls="onboarding-join-panel"
          onclick={() => switchMode('join')}
        >
          <span class="choice-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <circle cx="9" cy="8" r="3" />
              <path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5" />
              <circle cx="17" cy="9" r="2.4" />
              <path d="M16 14.2c2.4.2 4 1.8 4.5 4.8" />
            </svg>
          </span>
          <span class="choice-text">
            <strong>Ikut keluarga</strong>
            <small>Gabung dengan tautan undangan</small>
          </span>
          <span class="choice-mark" aria-hidden="true">
            {#if mode === 'join'}
              <svg viewBox="0 0 24 24"><path d="m6 12.5 4 4 8-9" /></svg>
            {/if}
          </span>
        </button>

        {#if mode === 'join'}
          <div
            id="onboarding-join-panel"
            class="choice-panel"
            in:fly={{ y: 4, opacity: 0, duration: motionPrefs.reduced ? 0 : DUR.med, easing: easeAppleOut }}
            out:fade={{ duration: motionPrefs.reduced ? 0 : DUR.fast, easing: easeAppleOut }}
          >
            <form class="onboarding-form" onsubmit={joinFamily}>
              <div class="field-group">
                <label class="field-label" for="onboarding-invite">Tautan / Kode Undangan</label>
                <input
                  id="onboarding-invite"
                  class="field"
                  type="text"
                  placeholder="Kode undangan atau https://…/invite/…"
                  autocomplete="off"
                  bind:value={inviteInput}
                  disabled={joining}
                  aria-invalid={joinError ? 'true' : 'false'}
                  aria-describedby={joinError ? 'onboarding-join-error' : 'onboarding-join-hint'}
                />
                {#if joinError}
                  <p id="onboarding-join-error" class="field-error" role="alert">{joinError}</p>
                {:else}
                  <p id="onboarding-join-hint" class="field-hint">Tempel tautan undangan lengkap atau ketik kode undangan.</p>
                {/if}
              </div>
              <button type="submit" class="btn btn-primary btn-pill submit" disabled={joining || !inviteInput.trim()}>
                {joining ? 'Bergabung…' : 'Gabung Keluarga'}
              </button>
            </form>
          </div>
        {/if}
      </div>
    </div>
  </div>

  <footer class="account">
    {#if auth.user?.email}
      <p class="signed-in">Masuk sebagai {auth.user.email}</p>
    {/if}
    <button type="button" class="logout-link" onclick={onLogout} disabled={loggingOut}>
      {loggingOut ? 'Keluar…' : 'Keluar akun'}
    </button>
  </footer>
</section>

<style>
  .onboarding {
    min-height: 100%;
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
    padding: var(--space-6) var(--space-5) var(--space-5);
    background: var(--surface-warm);
  }
  .onboarding-main {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
  }
  .onboarding-head {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-1);
  }
  .brand-tile {
    display: grid;
    place-items: center;
    inline-size: 48px;
    block-size: 48px;
    margin-block-end: var(--space-2);
    border: 1px solid var(--border-soft);
    border-radius: var(--radius-md);
    background: var(--bg);
  }
  .brand-tile img {
    display: block;
    inline-size: 34px;
    block-size: 34px;
    object-fit: contain;
  }
  .greeting {
    margin: 0;
    font-size: var(--fs-meta);
    color: var(--muted);
  }
  h1 {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(1.625rem, 1.2rem + 1.8vw, 2rem);
    font-weight: 600;
    line-height: 1.1;
    letter-spacing: -0.025em;
    text-wrap: balance;
  }
  .lead {
    margin: var(--space-1) 0 0;
    font-size: var(--fs-body);
    line-height: 1.5;
    color: var(--muted);
    text-wrap: pretty;
  }
  .choices {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .choice {
    background: var(--bg);
    border: 1px solid var(--border-soft);
    border-radius: var(--radius-lg);
    overflow: hidden;
  }
  .choice.active { border-color: var(--border); }
  .choice-head {
    inline-size: 100%;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-4);
    border: 0;
    background: transparent;
    text-align: start;
  }
  .choice-icon {
    display: grid;
    place-items: center;
    inline-size: 36px;
    block-size: 36px;
    flex: none;
    border-radius: 50%;
    background: var(--surface-warm);
    color: var(--fg-2);
  }
  .choice-icon svg {
    inline-size: 18px;
    block-size: 18px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .choice.active .choice-icon {
    background: var(--fg);
    color: var(--bg);
  }
  .choice-text {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-inline-size: 0;
    flex: 1;
  }
  .choice-text strong {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--fg);
  }
  .choice-text small {
    font-size: 0.75rem;
    color: var(--muted);
  }
  .choice-mark {
    display: grid;
    place-items: center;
    inline-size: 20px;
    block-size: 20px;
    flex: none;
    border-radius: 50%;
    border: 1px solid var(--border);
    color: var(--bg);
  }
  .choice.active .choice-mark {
    border-color: var(--fg);
    background: var(--fg);
  }
  .choice-mark svg {
    inline-size: 12px;
    block-size: 12px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2.4;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .choice-panel {
    padding: 0 var(--space-4) var(--space-4);
  }
  .onboarding-form {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .field-group { display: flex; flex-direction: column; }
  .starter-toggle {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
    min-block-size: 44px;
    padding: var(--space-1) var(--space-1);
    cursor: pointer;
  }
  .starter-toggle input {
    flex: none;
    inline-size: 18px;
    block-size: 18px;
    margin: 2px 0 0;
    accent-color: var(--accent);
  }
  .starter-toggle input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .starter-toggle input:disabled { opacity: 0.5; cursor: not-allowed; }
  .starter-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-inline-size: 0;
  }
  .starter-text strong {
    font-size: var(--fs-meta);
    font-weight: 600;
    color: var(--fg);
  }
  .starter-text small {
    font-size: 0.75rem;
    line-height: 1.4;
    color: var(--muted);
  }
  .submit {
    inline-size: 100%;
    min-block-size: 48px;
  }
  .account {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    padding-block-start: var(--space-4);
    border-block-start: 1px solid var(--border-soft);
  }
  .signed-in {
    margin: 0;
    text-align: center;
    font-size: var(--fs-meta);
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .logout-link {
    min-height: 44px;
    padding: 0 var(--space-4);
    border: 1px solid var(--border);
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--fg-2);
    font-size: var(--fs-meta);
    font-weight: 500;
  }
  .logout-link:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  @keyframes onboarding-enter {
    from { opacity: 0; transform: translateY(8px); }
    to { opacity: 1; transform: none; }
  }
  @keyframes mark-pop {
    from { opacity: 0; transform: scale(0.6); }
    to { opacity: 1; transform: none; }
  }

  @media (prefers-reduced-motion: no-preference) {
    .brand-tile,
    .greeting,
    .onboarding-head h1,
    .lead,
    .choices,
    .account {
      animation: onboarding-enter var(--dur-med) var(--ease-out) both;
    }
    .brand-tile { animation-delay: 0ms; }
    .greeting { animation-delay: 30ms; }
    .onboarding-head h1 { animation-delay: 60ms; }
    .lead { animation-delay: 90ms; }
    .choices { animation-delay: 120ms; }
    .account { animation-delay: 180ms; }
    .choice-mark svg { animation: mark-pop var(--dur-fast) var(--ease-out) both; }
  }
</style>
