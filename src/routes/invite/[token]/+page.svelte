<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { api } from '$lib/api';
  import { acceptInvite } from '$lib/stores/budget.svelte';
  import AuthShell from '$lib/components/AuthShell.svelte';
  import type { InviteInfo } from '$lib/types';
  import logo from '$lib/assets/logo.png';

  let loading = $state(true);
  let info = $state<InviteInfo | null>(null);
  let error = $state<string | null>(null);
  let accepting = $state(false);

  const token = $derived(page.params.token ?? '');

  onMount(async () => {
    try {
      info = await api.inviteInfo(token);
    } catch {
      info = { valid: false, reason: 'not_found' };
    } finally {
      loading = false;
    }
  });

  async function join() {
    if (!info?.valid || accepting) return;
    accepting = true;
    error = null;
    try {
      await acceptInvite(token);
      await goto('/', { replaceState: true });
    } catch (e) {
      error = e instanceof Error ? e.message : 'Gagal bergabung ke keluarga';
    } finally {
      accepting = false;
    }
  }

  const invalidMessage = $derived.by(() => {
    if (info?.valid) return '';
    if (info?.reason === 'used') return 'Undangan ini sudah pernah dipakai.';
    if (info?.reason === 'expired') return 'Undangan sudah kedaluwarsa. Minta tautan baru dari anggota keluarga.';
    return 'Undangan tidak ditemukan.';
  });
</script>

<svelte:head><title>Undangan · Dompet Lunara - by LunaraPOS</title></svelte:head>

<AuthShell>
  <div class="auth-page">
    <header class="showcase">
      <p class="showcase-kicker">Undangan keluarga</p>
      {#if loading}
        <h1 class="showcase-title">Memeriksa undangan</h1>
        <p class="showcase-sub">Sebentar, kami memastikan tautan ini masih berlaku.</p>
      {:else if info?.valid}
        <h1 class="showcase-title">{info.householdName}</h1>
        <p class="showcase-sub">Anda diundang bergabung ke keluarga ini.</p>
      {:else}
        <h1 class="showcase-title">Undangan tidak berlaku</h1>
        <p class="showcase-sub">Tautan ini mungkin sudah dipakai, kedaluwarsa, atau tidak ditemukan.</p>
      {/if}
    </header>

    <div class="auth-body invite-body">
      <div class="invite-content">
        {#if loading}
          <div class="auth-card">
            <p class="loading-row" role="status">
              <span class="spinner" aria-hidden="true"></span> Memeriksa undangan…
            </p>
          </div>
        {:else if info?.valid}
          <div class="auth-card">
            <p class="lead">
              Setelah bergabung, Anda bisa melihat dan mencatat anggaran bersama anggota keluarga lain.
            </p>
            {#if error}
              <p class="field-error" role="alert">{error}</p>
            {/if}
            <div class="action">
              <button type="button" class="btn btn-primary btn-pill wide-btn" onclick={join} disabled={accepting}>
                {accepting ? 'Bergabung…' : 'Gabung Keluarga'}
              </button>
              <button type="button" class="btn btn-ghost btn-pill wide-btn" onclick={() => goto('/')}>Batal</button>
            </div>
          </div>
        {:else}
          <div class="auth-card">
            <p class="lead">{invalidMessage}</p>
            <div class="action">
              <button type="button" class="btn btn-primary btn-pill wide-btn" onclick={() => goto('/')}>Buka Aplikasi</button>
            </div>
          </div>
        {/if}
      </div>

      <p class="brand-line">
        <img src={logo} alt="" width="28" height="28" aria-hidden="true" />
        <span>Dompet Lunara</span>
      </p>
    </div>
  </div>
</AuthShell>

<style>
  .invite-body {
    justify-content: space-between;
    gap: var(--space-6);
    padding-bottom: var(--space-8);
  }
  .invite-content {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .lead {
    margin: 0;
    font-size: var(--fs-body);
    line-height: var(--leading-body);
    color: var(--fg-2);
  }
  .action {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .wide-btn { width: 100%; min-height: 48px; }
  .loading-row {
    margin: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    font-size: var(--fs-meta);
    color: var(--muted);
  }
  .brand-line {
    margin: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    font-size: 12px;
    font-weight: 500;
    color: var(--muted);
  }
  .brand-line img {
    width: 28px;
    height: 28px;
    display: block;
  }

  @keyframes showcase-enter {
    from { opacity: 0; transform: translateY(8px); }
    to { opacity: 1; transform: none; }
  }

  @media (prefers-reduced-motion: no-preference) {
    .showcase-kicker,
    .showcase-title,
    .showcase-sub,
    .invite-content {
      animation: showcase-enter var(--dur-med) var(--ease-out) both;
    }
    .showcase-kicker { animation-delay: 0ms; }
    .showcase-title { animation-delay: 50ms; }
    .showcase-sub { animation-delay: 100ms; }
    .invite-content { animation-delay: 150ms; }
  }
</style>
