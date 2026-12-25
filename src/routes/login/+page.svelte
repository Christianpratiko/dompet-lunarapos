<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { signInDummy } from '$lib/stores/auth.svelte';
  import AuthShell from '$lib/components/AuthShell.svelte';
  import logo from '$lib/assets/logo.png';

  let mode = $state<'loading' | 'google' | 'dummy' | 'unconfigured'>('loading');
  let error = $state<string | null>(null);
  let busy = $state(false);
  let googleBusy = $state(false);
  let dummyName = $state('Pengguna Uji');

  const next = $derived.by(() => {
    const raw = page.url.searchParams.get('next') ?? '';
    return raw.startsWith('/') && !raw.startsWith('//') && !raw.includes('\\') ? raw : '/';
  });
  const googleHref = $derived(
    next !== '/' ? `/api/auth/google/start?next=${encodeURIComponent(next)}` : '/api/auth/google/start'
  );

  const queryError = $derived.by(() => {
    const code = page.url.searchParams.get('error');
    if (!code) return null;
    if (code === 'google_denied') return 'Masuk dengan Google dibatalkan.';
    if (code === 'google_state') return 'Sesi login kedaluwarsa. Silakan coba lagi.';
    if (code === 'google_config') return 'Login Google belum dikonfigurasi di server.';
    return 'Login Google gagal. Silakan coba lagi.';
  });

  const shownError = $derived(error ?? queryError);

  async function loadConfig() {
    try {
      const res = await fetch('/api/auth/config');
      if (!res.ok) throw new Error();
      const cfg = (await res.json()) as { google?: boolean; dummy?: boolean };
      mode = cfg.google ? 'google' : cfg.dummy ? 'dummy' : 'unconfigured';
    } catch {
      mode = 'unconfigured';
    }
  }

  onMount(() => {
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) {
        busy = false;
        googleBusy = false;
      }
    };
    window.addEventListener('pageshow', onPageShow);
    void loadConfig();
    return () => window.removeEventListener('pageshow', onPageShow);
  });

  function handleGoogle(e: MouseEvent) {
    if (googleBusy) {
      e.preventDefault();
      return;
    }
    error = null;
    googleBusy = true;
  }

  async function handleDummy() {
    if (busy) return;
    error = null;
    busy = true;
    try {
      await signInDummy(dummyName);
      await goto(next);
    } catch (e) {
      error = e instanceof Error ? e.message : 'Gagal masuk';
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>Masuk · Dompet Lunara - by LunaraPOS</title></svelte:head>

<AuthShell>
  <main class="login-page">
    <div class="login-main">
      <div class="lockup">
        <div class="brand-tile">
          <img src={logo} alt="" width="46" height="46" aria-hidden="true" />
        </div>
        <h1 class="login-title">Dompet Lunara</h1>
        <p class="login-lead">Satu rumah, satu anggaran.</p>
      </div>

      <div class="login-action">
        {#if mode === 'loading'}
          <p class="loading-row" role="status">
            <span class="spinner" aria-hidden="true"></span> Memuat…
          </p>
        {:else if mode === 'google'}
          <a
            class="btn btn-pill google-btn"
            class:busy={googleBusy}
            href={googleHref}
            onclick={handleGoogle}
            aria-busy={googleBusy}
            aria-disabled={googleBusy}
          >
            {#if googleBusy}
              <span class="spinner" aria-hidden="true"></span>
            {:else}
              <svg class="g-mark" viewBox="0 0 48 48" aria-hidden="true">
                <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/>
                <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/>
                <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/>
                <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.3-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/>
              </svg>
            {/if}
            <span>{googleBusy ? 'Mengarahkan ke Google…' : 'Masuk dengan Google'}</span>
          </a>
        {:else if mode === 'dummy'}
          <!-- Dummy login: only while Google OAuth credentials are not configured. -->
          <form class="dummy" onsubmit={(e) => { e.preventDefault(); handleDummy(); }}>
            <div class="field-group">
              <label class="field-label" for="dummy-name">Nama</label>
              <input
                id="dummy-name"
                class="field"
                bind:value={dummyName}
                maxlength="80"
                autocomplete="name"
                enterkeyhint="go"
                required
                spellcheck="false"
                disabled={busy}
                aria-invalid={shownError ? 'true' : 'false'}
                aria-describedby={shownError ? 'login-error' : undefined}
              />
            </div>
            <button class="btn btn-primary btn-pill dummy-btn" type="submit" disabled={busy} aria-busy={busy}>
              {#if busy}<span class="spinner" aria-hidden="true"></span>{/if}
              {busy ? 'Memasuki…' : 'Masuk tanpa Google'}
            </button>
          </form>
        {:else}
          <p class="login-note">
            Login Google belum dikonfigurasi di server (GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET).
          </p>
        {/if}
        {#if shownError}
          <p id="login-error" class="login-error" role="alert">{shownError}</p>
        {/if}
      </div>
    </div>

    <footer class="login-foot">
      <p class="credit">
        Gratis untuk semua keluarga · dipersembahkan oleh
        <a href="https://lunara-pos.web.id" target="_blank" rel="noopener">LunaraPOS</a>
      </p>
    </footer>
  </main>
</AuthShell>

<style>
  .login-page {
    min-block-size: 100%;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: 1fr auto;
    gap: var(--space-4);
    padding: var(--space-6) var(--space-5) var(--space-5);
    background: var(--surface-warm);
    container-type: inline-size;
  }
  .login-main {
    min-inline-size: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-6);
    padding-block: var(--space-6) var(--space-2);
    text-align: center;
  }
  .lockup {
    min-inline-size: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
  }
  .brand-tile {
    display: grid;
    place-items: center;
    inline-size: 56px;
    block-size: 56px;
    margin-block-end: var(--space-2);
    border: 1px solid var(--border-soft);
    border-radius: var(--radius-lg);
    background: var(--brand-tile-bg);
    box-shadow: var(--elev-soft);
  }
  .brand-tile img {
    display: block;
    inline-size: 40px;
    block-size: 40px;
    object-fit: contain;
  }
  .login-title {
    margin: 0;
    min-inline-size: 0;
    max-inline-size: min(14ch, 100%);
    font-family: var(--font-display);
    font-size: clamp(1.5rem, 1.1rem + 3.2cqi, 1.875rem);
    font-weight: 600;
    line-height: 1.08;
    letter-spacing: -0.03em;
    color: var(--fg);
    text-wrap: balance;
    overflow-wrap: break-word;
  }
  .login-lead {
    margin: 0;
    min-inline-size: 0;
    max-inline-size: min(24ch, 100%);
    font-size: var(--fs-body);
    line-height: 1.5;
    color: var(--muted);
    text-wrap: pretty;
    overflow-wrap: break-word;
  }
  .login-action {
    inline-size: 100%;
    max-inline-size: 21rem;
    margin-inline: auto;
    min-inline-size: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    text-align: start;
  }
  .loading-row {
    margin: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    font-size: var(--fs-meta);
    color: var(--muted);
  }
  .google-btn {
    inline-size: 100%;
    min-block-size: 56px;
    gap: var(--space-3);
    padding-inline: var(--space-4);
    font-size: var(--fs-body);
    background: var(--bg);
    border: 1px solid var(--border);
    color: var(--fg);
  }
  .google-btn.busy {
    opacity: 0.6;
    pointer-events: none;
  }
  .g-mark {
    display: block;
    inline-size: 20px;
    block-size: 20px;
    flex: none;
  }
  .dummy {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    text-align: start;
  }
  .field-group { display: flex; flex-direction: column; }
  .dummy-btn { inline-size: 100%; min-block-size: 48px; }
  .login-note {
    margin: 0;
    font-size: var(--fs-meta);
    line-height: 1.5;
    color: var(--muted);
    text-wrap: pretty;
  }
  .login-error {
    margin: 0;
    font-size: var(--fs-meta);
    line-height: 1.4;
    color: var(--danger);
    text-wrap: pretty;
  }
  .login-foot {
    min-inline-size: 0;
    padding-block-start: var(--space-4);
    border-block-start: 1px solid var(--border-soft);
  }
  .credit {
    margin: 0;
    text-align: center;
    font-size: var(--fs-meta);
    line-height: 1.5;
    color: var(--muted);
    text-wrap: pretty;
  }
  .credit a { color: var(--fg-2); font-weight: 600; }
  .credit a:hover { color: var(--accent); }
  @keyframes login-enter {
    from { opacity: 0; transform: translateY(8px); }
    to { opacity: 1; transform: none; }
  }
  @media (prefers-reduced-motion: no-preference) {
    .brand-tile,
    .login-title,
    .login-lead,
    .login-action,
    .login-foot {
      animation: login-enter var(--dur-med) var(--ease-out) both;
    }
    .brand-tile { animation-delay: 0ms; }
    .login-title { animation-delay: var(--stagger); }
    .login-lead { animation-delay: calc(var(--stagger) * 2); }
    .login-action { animation-delay: calc(var(--stagger) * 3); }
    .login-foot { animation-delay: calc(var(--stagger) * 4); }
  }
  @media (max-height: 32rem) {
    .login-main { justify-content: flex-start; padding-block-start: var(--space-2); }
  }
</style>
