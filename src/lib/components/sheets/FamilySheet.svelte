<script lang="ts">
  import { onMount } from 'svelte';
  import { fade, fly } from 'svelte/transition';
  import { flip } from 'svelte/animate';
  import BottomSheet from '$lib/components/BottomSheet.svelte';
  import { DUR, STAGGER_MS, easeAppleOut } from '$lib/motion';
  import { motionPrefs } from '$lib/motionState.svelte';
  import { api } from '$lib/api';
  import { budget, deleteHousehold, leaveHousehold, load, renameHousehold, setHouseholdCycleStartDay } from '$lib/stores/budget.svelte';
  import { askConfirm } from '$lib/stores/confirm.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import type { HouseholdMember, HouseholdRole, HouseholdWithMembers } from '$lib/types';

  let { onClose, onActiveChanged }: { onClose: () => void; onActiveChanged: () => void } = $props();

  const reducedMotion = $derived(motionPrefs.reduced);
  const rowFlip = $derived({ duration: reducedMotion ? 0 : DUR.med, easing: easeAppleOut });
  let loading = $state(true);
  let error = $state<string | null>(null);
  let active = $state<HouseholdWithMembers | null>(null);
  let nameDraft = $state('');
  let savingName = $state(false);
  let cycleDraft = $state<number | null>(1);
  let savingCycle = $state(false);
  let inviting = $state(false);
  let inviteRole = $state<'editor' | 'viewer'>('editor');
  let inviteUrl = $state('');
  let inviteUrlRole = $state<'editor' | 'viewer'>('editor');
  let updatingRoleId = $state<string | null>(null);
  let inviteOpen = $state(false);
  let dangerOpen = $state(false);

  const isOwner = $derived(active?.role === 'owner');
  const inviteCode = $derived.by(() => {
    const match = /\/invite\/([^/?#]+)/.exec(inviteUrl);
    return match ? decodeURIComponent(match[1]) : '';
  });
  const roleLabel = (role: HouseholdRole): string =>
    role === 'owner' ? 'Pemilik' : role === 'viewer' ? 'Hanya lihat' : 'Penyunting';
  const cycleValid = $derived(cycleDraft !== null && Number.isInteger(cycleDraft) && cycleDraft >= 1 && cycleDraft <= 31);
  const cycleChanged = $derived(cycleValid && cycleDraft !== (active?.cycleStartDay ?? 1));
  const canLeave = $derived(!!active && (!isOwner || active.members.length > 1));

  async function loadFamily() {
    loading = true;
    error = null;
    try {
      const data = await api.households();
      const current = data.households.find((h) => h.id === data.activeId) ?? data.households[0] ?? null;
      active = current;
      nameDraft = current?.name ?? '';
      cycleDraft = current?.cycleStartDay ?? 1;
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

  async function saveCycle() {
    const current = active;
    if (!current || !cycleValid || cycleDraft === null || !cycleChanged || savingCycle) return;
    const day = cycleDraft;
    savingCycle = true;
    error = null;
    try {
      await setHouseholdCycleStartDay(current.id, day);
      active = { ...current, cycleStartDay: day };
      showToast('Periode diperbarui');
    } catch (e) {
      error = e instanceof Error ? e.message : 'Gagal menyimpan periode';
    } finally {
      savingCycle = false;
    }
  }

  async function makeInvite() {
    if (!active) return;
    inviting = true;
    error = null;
    try {
      const inv = await api.createInvite(active.id, inviteRole);
      inviteUrl = inv.url;
      inviteUrlRole = inviteRole;
    } catch (e) {
      error = e instanceof Error ? e.message : 'Gagal membuat tautan undangan';
    } finally {
      inviting = false;
    }
  }

  function toggleInvite() {
    if (!isOwner) return;
    if (inviteOpen) {
      inviteOpen = false;
      return;
    }
    inviteOpen = true;
    if (!inviteUrl) void makeInvite();
  }

  async function changeRole(member: HouseholdMember, role: 'editor' | 'viewer') {
    const current = active;
    if (!current || !isOwner || member.role === 'owner' || updatingRoleId) return;
    if (member.role === role) return;
    updatingRoleId = member.id;
    error = null;
    try {
      await api.setMemberRole(current.id, member.id, role);
      showToast('Peran diperbarui');
      await loadFamily();
      void load(budget.state.month, { quiet: true });
    } catch (e) {
      error = e instanceof Error ? e.message : 'Gagal mengubah peran anggota.';
    } finally {
      updatingRoleId = null;
    }
  }

  async function copyInvite() {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      showToast('Tautan undangan disalin');
    } catch {
      showToast('Salin tautan secara manual');
    }
  }

  async function copyInviteCode() {
    if (!inviteCode) return;
    try {
      await navigator.clipboard.writeText(inviteCode);
      showToast('Kode undangan disalin');
    } catch {
      showToast('Salin kode secara manual');
    }
  }

  function removeMember(member: HouseholdMember) {
    const current = active;
    if (!current || !isOwner) return;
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
        showToast('Keluar dari keluarga');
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
        showToast('Keluarga dihapus');
        onActiveChanged();
        onClose();
      },
      { confirm: 'Hapus Keluarga', busy: 'Menghapus…' }
    );
  }
</script>

<BottomSheet label="Kelola Keluarga" tall onclose={onClose}>
  <div class="sheet-head">
    <span class="handle" aria-hidden="true"></span>
    <div class="sheet-head-row">
      <h3>Kelola Keluarga</h3>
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

      <form class="card family-card" onsubmit={(e) => { e.preventDefault(); void saveName(); }}>
        <label class="family-label" for="family-name">Nama keluarga</label>
        <div class="family-name-edit">
          <input id="family-name" type="text" maxlength="80" bind:value={nameDraft} disabled={!isOwner} />
          <button
            type="submit"
            class="inline-save"
            disabled={!isOwner || savingName || !nameDraft.trim() || nameDraft.trim() === active.name}
          >
            {savingName ? 'Menyimpan…' : 'Simpan'}
          </button>
        </div>
      </form>

      <form class="card family-card" onsubmit={(e) => { e.preventDefault(); void saveCycle(); }}>
        <label class="family-label" for="family-cycle-day">Tanggal mulai periode</label>
        <div class="family-name-edit">
          <input
            id="family-cycle-day"
            class="cycle-input"
            type="number"
            inputmode="numeric"
            min="1"
            max="31"
            step="1"
            bind:value={cycleDraft}
            disabled={!isOwner}
          />
          <button
            type="submit"
            class="inline-save"
            disabled={!isOwner || savingCycle || !cycleChanged}
          >
            {savingCycle ? 'Menyimpan…' : 'Simpan'}
          </button>
        </div>
        <p class="family-hint">Pakai tanggal gajian, misal 27 berarti periode 27–26. Tanggal 1 = bulan kalender.</p>
      </form>

      {#if !isOwner}
        <p class="family-hint owner-hint">Hanya pemilik yang bisa mengelola nama, periode, peran, dan undangan keluarga.</p>
      {/if}

      <section class="section">
        <div class="section-head members-head">
          <div class="members-heading">
            <h3>Anggota</h3>
            <span class="muted-small">{active.members.length} orang</span>
          </div>
          <button
            type="button"
            class="soft-link-btn blue"
            aria-expanded={inviteOpen}
            aria-controls="family-invite-panel"
            disabled={!isOwner || inviting}
            onclick={toggleInvite}
          >
            {inviting ? 'Membuat…' : inviteOpen ? 'Tutup' : '+ Undang'}
          </button>
        </div>
        <div class="list-card">
          {#each active.members as m, i (m.id)}
            <div
              class="row member-row"
              in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, delay: reducedMotion ? 0 : Math.min(i, 4) * STAGGER_MS, easing: easeAppleOut }}
              animate:flip={rowFlip}
            >
              {#if m.picture}
                <img class="avatar member-avatar" src={m.picture} alt="" width="30" height="30" />
              {:else}
                <span class="avatar fallback member-avatar" aria-hidden="true">{(m.name ?? m.email).slice(0, 1).toUpperCase()}</span>
              {/if}
              <div class="row-main">
                <span class="row-title">{m.name ?? m.email}</span>
                <span class="row-sub member-meta">
                  <span class="member-email">{m.email}</span>
                  <span class="role-tag" class:readonly={m.role === 'viewer'}>{roleLabel(m.role)}</span>
                </span>
              </div>
              {#if isOwner && m.role !== 'owner'}
                <label class="sr-only" for="member-role-{m.id}">Peran {m.name ?? m.email}</label>
                <select
                  id="member-role-{m.id}"
                  class="role-select"
                  value={m.role}
                  disabled={updatingRoleId !== null}
                  onchange={(e) => changeRole(m, e.currentTarget.value as 'editor' | 'viewer')}
                >
                  <option value="editor">Penyunting</option>
                  <option value="viewer">Hanya lihat</option>
                </select>
              {/if}
              {#if isOwner && m.role !== 'owner'}
                <button
                  type="button"
                  class="x-btn member-kick"
                  aria-label="Keluarkan {m.name ?? m.email}"
                  title="Keluarkan anggota"
                  onclick={() => removeMember(m)}
                >✕</button>
              {/if}
            </div>
          {:else}
            <div class="empty-row">Belum ada anggota.</div>
          {/each}
        </div>

        {#if inviteOpen}
          <div
            id="family-invite-panel"
            class="invite-panel"
            in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, easing: easeAppleOut }}
            out:fade={{ duration: reducedMotion ? 0 : DUR.fast, easing: easeAppleOut }}
          >
            {#if isOwner}
              <div class="invite-role-row" role="group" aria-label="Peran undangan">
                <label class="invite-role-option">
                  <input type="radio" name="invite-role" value="editor" bind:group={inviteRole} disabled={inviting} />
                  <span>Penyunting</span>
                </label>
                <label class="invite-role-option">
                  <input type="radio" name="invite-role" value="viewer" bind:group={inviteRole} disabled={inviting} />
                  <span>Hanya lihat</span>
                </label>
              </div>
            {/if}
            {#if inviteUrl}
              <p class="invite-copy">Untuk {roleLabel(inviteUrlRole)} · berlaku 7 hari dan hanya bisa dipakai sekali.</p>
              <div class="invite-link-row">
                <p class="invite-code">{inviteCode}</p>
                <button type="button" class="invite-copy-btn" onclick={copyInviteCode}>Salin Kode</button>
              </div>
              <div class="invite-link-row">
                <p class="invite-url">{inviteUrl}</p>
                <button type="button" class="invite-copy-btn" onclick={copyInvite}>Salin Tautan</button>
              </div>
              <button type="button" class="invite-renew" onclick={makeInvite} disabled={inviting}>
                {inviting ? 'Membuat…' : 'Buat tautan baru'}
              </button>
            {:else if inviting}
              <p class="invite-status"><span class="spinner" aria-hidden="true"></span> Membuat tautan undangan…</p>
            {:else}
              <button type="button" class="primary-btn wide" onclick={makeInvite}>Coba Lagi</button>
            {/if}
          </div>
        {/if}
      </section>

      {#if canLeave || isOwner}
        <div class="danger-zone">
          <button
            type="button"
            class="danger-toggle"
            aria-expanded={dangerOpen}
            aria-controls="family-danger-actions"
            onclick={() => (dangerOpen = !dangerOpen)}
          >
            Keluar atau hapus keluarga
          </button>
          {#if dangerOpen}
            <div
              id="family-danger-actions"
              class="danger-actions"
              in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, easing: easeAppleOut }}
              out:fade={{ duration: reducedMotion ? 0 : DUR.fast, easing: easeAppleOut }}
            >
              {#if canLeave}
                <button type="button" class="danger-btn" onclick={leaveFamily}>Keluar dari Keluarga</button>
                {#if isOwner}
                  <p class="leave-note">
                    Kepemilikan keluarga akan pindah ke anggota yang paling lama bergabung.
                  </p>
                {/if}
              {/if}
              {#if isOwner}
                <button type="button" class="danger-btn delete-btn" onclick={deleteFamily}>Hapus Keluarga</button>
                <p class="leave-note">
                  Menghapus keluarga menghapus seluruh pos, transaksi, rekening, dan riwayatnya secara permanen.
                </p>
              {/if}
            </div>
          {/if}
        </div>
      {/if}
    {:else if error}
      <p class="form-error" role="alert">{error}</p>
    {/if}
  </div>
</BottomSheet>

<style>
  .loading-row { display: inline-flex; align-items: center; gap: var(--space-2); font-size: 0.75rem; color: var(--meta); }
  .family-card { padding: 14px 16px; display: flex; flex-direction: column; gap: 8px; }
  .family-label { font-size: 0.75rem; font-weight: 500; color: var(--muted); }
  .family-name-edit { display: flex; align-items: center; gap: 8px; }
  .family-name-edit input {
    flex: 1;
    min-width: 0;
    min-block-size: 40px;
    padding: 8px 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--bg);
    color: var(--fg);
    font-size: 0.875rem;
    outline: none;
  }
  .family-name-edit input:focus { border-color: var(--accent); box-shadow: var(--focus-ring); }
  .inline-save {
    flex: none;
    min-block-size: 40px;
    padding: 0 14px;
    border: 0;
    border-radius: var(--radius-pill);
    background: var(--accent);
    color: var(--accent-on);
    font-size: 0.75rem;
    font-weight: 600;
    white-space: nowrap;
  }
  .inline-save:disabled { opacity: 0.4; cursor: default; }
  .family-name-edit .cycle-input { flex: none; inline-size: 84px; }
  .family-hint { margin: 0; font-size: 0.6875rem; line-height: 1.45; color: var(--meta); }

  .members-head { align-items: center; }
  .members-heading { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
  .member-row { padding: 10px 12px 10px 16px; }
  .member-avatar { width: 30px; height: 30px; font-size: 0.75rem; }
  .member-meta { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .member-email { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .role-tag {
    flex: none;
    padding: 1px 6px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--fg) 6%, transparent);
    color: var(--fg-2);
    font-size: 0.625rem;
    font-weight: 600;
    line-height: 1.4;
  }
  .member-kick { width: 30px; height: 30px; font-size: 0.6875rem; }
  .role-tag.readonly { background: color-mix(in srgb, var(--fg) 10%, transparent); }
  .role-select {
    flex: none;
    min-block-size: 30px;
    max-inline-size: 108px;
    padding: 0 6px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--bg);
    color: var(--fg);
    font-family: inherit;
    font-size: 0.6875rem;
    font-weight: 500;
  }
  .role-select:disabled { opacity: 0.5; }
  .owner-hint { padding-inline: 4px; }
  .invite-role-row { display: flex; gap: 6px; }
  .invite-role-option {
    flex: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-block-size: 36px;
    padding: 0 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius-pill);
    background: var(--bg);
    color: var(--fg-2);
    font-size: 0.6875rem;
    font-weight: 600;
    cursor: pointer;
  }
  .invite-role-option:has(input:checked) {
    border-color: var(--accent);
    color: var(--accent);
  }
  .invite-role-option input { accent-color: var(--accent); }

  .invite-panel {
    background: var(--bg);
    border: 1px solid color-mix(in srgb, var(--fg) 5%, transparent);
    border-radius: var(--radius-md);
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .invite-copy { font-size: 0.75rem; color: var(--meta); line-height: 1.45; }
  .invite-link-row { display: flex; align-items: center; gap: 8px; }
  .invite-code {
    flex: 1;
    min-width: 0;
    margin: 0;
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    background: var(--surface-warm);
    border: 1px solid var(--border-soft);
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.9375rem;
    font-weight: 600;
    letter-spacing: 0.08em;
    line-height: 1.4;
    color: var(--fg);
    user-select: all;
  }
  .invite-url {
    flex: 1;
    min-width: 0;
    margin: 0;
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    background: var(--surface-warm);
    border: 1px solid var(--border-soft);
    font-size: 0.6875rem;
    line-height: 1.4;
    color: var(--fg-2);
    word-break: break-all;
    user-select: all;
  }
  .invite-copy-btn {
    flex: none;
    min-block-size: 36px;
    padding: 0 14px;
    border: 0;
    border-radius: var(--radius-pill);
    background: var(--accent);
    color: var(--accent-on);
    font-size: 0.75rem;
    font-weight: 600;
  }
  .invite-renew {
    align-self: center;
    border: 0;
    background: transparent;
    color: var(--accent);
    padding: 4px 8px;
    font-size: 0.75rem;
    font-weight: 600;
  }
  .invite-renew:disabled { opacity: 0.5; cursor: default; }
  .invite-status { display: flex; align-items: center; gap: 8px; font-size: 0.75rem; color: var(--meta); }

  .danger-zone { border-top: 1px solid var(--border-soft); padding-top: 4px; }
  .danger-toggle {
    inline-size: 100%;
    border: 0;
    background: transparent;
    font-family: inherit;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 10px 0;
    color: var(--danger);
    font-size: 0.75rem;
    font-weight: 600;
  }
  .danger-toggle::after {
    content: '';
    width: 6px;
    height: 6px;
    border-right: 1.5px solid currentColor;
    border-bottom: 1.5px solid currentColor;
    transform: rotate(45deg) translateY(-1px);
  }
  .danger-toggle[aria-expanded="true"]::after { transform: rotate(-135deg) translateY(-1px); }
  .danger-actions { display: flex; flex-direction: column; gap: 8px; padding-top: 4px; }
  .danger-actions .danger-btn { font-size: 0.8125rem; }
  .delete-btn { background: var(--danger); color: var(--accent-on); border-color: transparent; }
  .leave-note { margin: 0 4px; font-size: 0.6875rem; line-height: 1.45; color: var(--meta); text-align: center; }
  @media (prefers-reduced-motion: no-preference) {
    .family-name-edit input { transition: border-color var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out); }
    .inline-save, .invite-copy-btn { transition: background-color var(--dur-fast) var(--ease-out); }
    .danger-toggle::after { transition: transform var(--dur-fast) var(--ease-out); }
  }
</style>
