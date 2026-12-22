<script lang="ts">
  import { onMount } from 'svelte';
  import BottomSheet from '$lib/components/BottomSheet.svelte';
  import { api } from '$lib/api';
  import { deleteHousehold, leaveHousehold, renameHousehold } from '$lib/stores/budget.svelte';
  import { askConfirm } from '$lib/stores/confirm.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import type { HouseholdMember, HouseholdWithMembers } from '$lib/types';

  let { onClose, onActiveChanged }: { onClose: () => void; onActiveChanged: () => void } = $props();

  let loading = $state(true);
  let error = $state<string | null>(null);
  let active = $state<HouseholdWithMembers | null>(null);
  let nameDraft = $state('');
  let savingName = $state(false);
  let inviting = $state(false);
  let inviteUrl = $state('');

  const isOwner = $derived(active?.role === 'owner');
  const canLeave = $derived(!!active && (!isOwner || active.members.length > 1));

  async function loadFamily() {
    loading = true;
    error = null;
    try {
      const data = await api.households();
      const current = data.households.find((h) => h.id === data.activeId) ?? data.households[0] ?? null;
      active = current;
      nameDraft = current?.name ?? '';
    } catch (e) {
      error = e instanceof Error ? e.message : 'Gagal memuat data keluarga';
    } finally {
      loading = false;
    }
  }

  onMount(loadFamily);

  async function saveName() {
    const current = active;
    if (!current) return;
    const trimmed = nameDraft.trim();
    if (!trimmed || trimmed === current.name) return;
    savingName = true;
    error = null;
    try {
      await renameHousehold(current.id, trimmed);
      active = { ...current, name: trimmed };
      showToast('Nama keluarga diperbarui');
    } catch (e) {
      error = e instanceof Error ? e.message : 'Gagal menyimpan nama keluarga';
    } finally {
      savingName = false;
    }
  }

  async function makeInvite() {
    if (!active) return;
    inviting = true;
    error = null;
    try {
      const inv = await api.createInvite(active.id);
      inviteUrl = inv.url;
    } catch (e) {
      error = e instanceof Error ? e.message : 'Gagal membuat tautan undangan';
    } finally {
      inviting = false;
    }
  }

  async function copyInvite() {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      showToast('Tautan undangan disalin');
    } catch {
      showToast('Salin manual dari tautan yang tampil');
    }
  }

  function removeMember(member: HouseholdMember) {
    const current = active;
    if (!current) return;
    askConfirm(
      'Keluarkan Anggota?',
      `${member.name ?? member.email} akan dikeluarkan dari ${current.name} dan tidak lagi bisa melihat data keluarga ini.`,
      async () => {
        await api.removeHouseholdMember(current.id, member.id);
        showToast('Anggota dikeluarkan');
        await loadFamily();
      },
      { confirm: 'Keluarkan', busy: 'Mengeluarkan…' }
    );
  }

  function leaveFamily() {
    const current = active;
    if (!current) return;
    askConfirm(
      'Keluar dari Keluarga?',
      isOwner
        ? `Anda akan keluar dari ${current.name}. Kepemilikan keluarga pindah ke anggota yang paling lama bergabung.`
        : `Anda akan keluar dari ${current.name} dan tidak lagi bisa melihat datanya.`,
      async () => {
        await leaveHousehold(current.id);
        showToast(`Keluar dari ${current.name}`);
        onActiveChanged();
        onClose();
      },
      { confirm: 'Keluar', busy: 'Keluar…' }
    );
  }

  function deleteFamily() {
    const current = active;
    if (!current) return;
    askConfirm(
      'Hapus Keluarga?',
      `Keluarga "${current.name}" beserta seluruh pos, transaksi, rekening, dan riwayatnya akan dihapus permanen. Semua anggota akan keluar dan harus membuat atau bergabung ke keluarga lain.`,
      async () => {
        await deleteHousehold(current.id);
        showToast(`Keluarga "${current.name}" dihapus`);
        onActiveChanged();
        onClose();
      },
      { confirm: 'Hapus Keluarga', busy: 'Menghapus…' }
    );
  }
</script>

<BottomSheet label="Keluarga" tall onclose={onClose}>
  <div class="sheet-head">
    <span class="handle" aria-hidden="true"></span>
    <div class="sheet-head-row">
      <h3>Keluarga</h3>
      <button type="button" class="close-round" aria-label="Tutup" onclick={onClose}>✕</button>
    </div>
  </div>
  <div class="sheet-body form-stack">
    {#if loading}
      <p class="loading-row"><span class="spinner" aria-hidden="true"></span> Memuat…</p>
    {:else if active}
      {#if error}
        <p class="form-error" role="alert">{error}</p>
      {/if}

      <section class="section">
        <div class="section-head"><h3>Keluarga</h3></div>
        <div class="list-card form-card">
          <div class="form-row">
            <label for="family-name">Nama Keluarga</label>
            <input id="family-name" type="text" maxlength="80" bind:value={nameDraft} />
          </div>
        </div>
        <button
          type="button"
          class="ghost-pill"
          onclick={saveName}
          disabled={savingName || nameDraft.trim() === active.name}
        >
          {savingName ? 'Menyimpan…' : 'Simpan Nama'}
        </button>
      </section>

      <section class="section">
        <div class="section-head">
          <h3>Anggota</h3>
          <span class="muted-small">{active.members.length} orang</span>
        </div>
        <div class="list-card">
          {#each active.members as m (m.id)}
            <div class="row">
              {#if m.picture}
                <img class="avatar member-avatar" src={m.picture} alt="" width="30" height="30" />
              {:else}
                <span class="avatar fallback member-avatar" aria-hidden="true">{(m.name ?? m.email).slice(0, 1).toUpperCase()}</span>
              {/if}
              <div class="row-main">
                <span class="row-title">{m.name ?? m.email}</span>
                <span class="row-sub">{m.email}</span>
              </div>
              <div class="member-actions">
                <span class="mode-pill">{m.role === 'owner' ? 'Pemilik' : 'Anggota'}</span>
                {#if isOwner && m.role !== 'owner'}
                  <button
                    type="button"
                    class="kick-btn"
                    aria-label="Keluarkan {m.name ?? m.email}"
                    onclick={() => removeMember(m)}
                  >
                    Keluarkan
                  </button>
                {/if}
              </div>
            </div>
          {:else}
            <div class="empty-row">Belum ada anggota.</div>
          {/each}
        </div>
      </section>

      <section class="section">
        <div class="section-head"><h3>Undang Anggota</h3></div>
        {#if inviteUrl}
          <p class="invite-copy">Tautan berlaku 7 hari dan hanya bisa dipakai sekali.</p>
          <p class="invite-url">{inviteUrl}</p>
          <button type="button" class="primary-btn wide" onclick={copyInvite}>Salin Tautan Undangan</button>
          <button type="button" class="soft-link-btn blue invite-new" onclick={makeInvite} disabled={inviting}>
            Buat tautan baru
          </button>
        {:else}
          <button type="button" class="primary-btn wide" onclick={makeInvite} disabled={inviting}>
            {inviting ? 'Membuat tautan…' : 'Buat Tautan Undangan'}
          </button>
        {/if}
      </section>

      {#if canLeave}
        <section class="section leave-section">
          <button type="button" class="danger-btn" onclick={leaveFamily}>Keluar dari Keluarga</button>
          {#if isOwner}
            <p class="leave-note">
              Kepemilikan keluarga akan pindah ke anggota yang paling lama bergabung.
            </p>
          {/if}
        </section>
      {/if}

      {#if isOwner}
        <section class="section leave-section">
          <button type="button" class="danger-btn delete-btn" onclick={deleteFamily}>Hapus Keluarga</button>
          <p class="leave-note">
            Menghapus keluarga akan menghilangkan seluruh data anggotanya secara permanen. Setelah itu Anda kembali
            ke layar pilih buat/gabung keluarga.
          </p>
        </section>
      {/if}
    {:else if error}
      <p class="form-error" role="alert">{error}</p>
    {/if}
  </div>
</BottomSheet>

<style>
  .member-avatar { width: 30px; height: 30px; font-size: 12px; }
  .member-actions { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; flex: none; }
  .kick-btn {
    border: 0;
    background: transparent;
    color: var(--danger);
    font-size: 11px;
    font-weight: 500;
    padding: 0;
    cursor: pointer;
  }
  .kick-btn:hover { text-decoration: underline; }
  .leave-section { padding-top: var(--space-2); }
  .leave-note { margin: 0 4px; font-size: 11px; line-height: 1.4; color: var(--meta); text-align: center; }
  .delete-btn { background: var(--danger); color: var(--accent-on); border-color: transparent; }
  .delete-btn:hover { background: color-mix(in srgb, var(--danger) 86%, var(--fg)); }
  .invite-copy { margin: 0 4px; font-size: 12px; color: var(--meta); line-height: 1.45; }
  .invite-url {
    margin: 0;
    padding: 10px 12px;
    border-radius: var(--radius-md);
    background: var(--bg);
    border: 1px solid var(--border-soft);
    font-size: 11px;
    color: var(--fg-2);
    word-break: break-all;
  }
  .invite-new { align-self: center; }
  .loading-row { display: inline-flex; align-items: center; gap: var(--space-2); font-size: 12px; color: var(--meta); }
</style>
