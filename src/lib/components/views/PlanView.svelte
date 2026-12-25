<script lang="ts">
  import AnimatedNumber from '$lib/components/AnimatedNumber.svelte';
  import { onDestroy, onMount } from 'svelte';
  import { fade, fly } from 'svelte/transition';
  import { flip } from 'svelte/animate';
  import { DUR, STAGGER_MS, easeAppleOut, takeMountIntro } from '$lib/motion';
  import { motionPrefs } from '$lib/motionState.svelte';
  import { copyPlanToMonth, isViewer, renamePlanItem, setPlanned, deletePlanItem } from '$lib/stores/budget.svelte';
  import { auth } from '$lib/stores/auth.svelte';
  import { askConfirm } from '$lib/stores/confirm.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { theme, setTheme, type ThemePref } from '$lib/stores/theme.svelte';
  import { formatNumber, parseAmount, shiftMonth } from '$lib/money';
  import { api } from '$lib/api';
  import { amountInput } from '$lib/amountInput';
  import type { PlanSummary } from '$lib/budget';
  import type { BudgetState, Category, CategoryGroup } from '$lib/types';

  let {
    data,
    summary,
    incomes,
    fixedExpenses,
    variableExpenses,
    onOpenPlanItem,
    onOpenSplitAllocation,
    onOpenFamily,
    onLogout,
    loggingOut = false,
    onInstall,
    installAvailable = false,
    reloading = false,
    onReload
  }: {
    data: BudgetState;
    summary: PlanSummary;
    incomes: Category[];
    fixedExpenses: Category[];
    variableExpenses: Category[];
    onOpenPlanItem: (type: CategoryGroup) => void;
    onOpenSplitAllocation: () => void;
    onOpenFamily: () => void;
    onLogout: () => void;
    loggingOut?: boolean;
    onInstall: () => void;
    installAvailable?: boolean;
    reloading?: boolean;
    onReload: () => void;
  } = $props();

  const themeOptions: [ThemePref, string][] = [
    ['system', 'Sistem'],
    ['light', 'Terang'],
    ['dark', 'Gelap']
  ];
  const initial = $derived((auth.user?.name ?? auth.user?.email ?? '?').slice(0, 1).toUpperCase());
  const viewer = $derived(isViewer());
  const roleLabel = $derived(
    data.household?.role === 'owner' ? 'Pemilik' : data.household?.role === 'viewer' ? 'Hanya lihat' : 'Penyunting'
  );
  let copyingPrev = $state(false);
  let exporting = $state<'csv' | null>(null);
  let busyCatId = $state<string | null>(null);
  let editKey = $state<string | null>(null);
  let pingId = $state<string | null>(null);
  let pingTimer: number | undefined;
  let mounted = $state(false);
  onMount(() => {
    mounted = true;
  });

  function pingRow(id: string) {
    clearTimeout(pingTimer);
    pingId = id;
    pingTimer = window.setTimeout(() => {
      pingId = null;
      pingTimer = undefined;
    }, 300);
  }

  onDestroy(() => clearTimeout(pingTimer));

  const intro = takeMountIntro('plan');
  const rowIn = $derived({
    duration: !mounted || motionPrefs.reduced ? 0 : DUR.med,
    easing: easeAppleOut
  });
  const rowOut = $derived({
    duration: motionPrefs.reduced ? 0 : DUR.fast,
    easing: easeAppleOut
  });
  const rowFlip = $derived({
    duration: motionPrefs.reduced ? 0 : DUR.med,
    easing: easeAppleOut
  });
  const sectionIn = (i: number) => ({
    y: 6,
    opacity: 0,
    duration: !mounted || motionPrefs.reduced ? 0 : DUR.med,
    delay: !mounted || motionPrefs.reduced ? 0 : i * STAGGER_MS,
    easing: easeAppleOut
  });

  function startEdit(id: string, field: 'name' | 'amount') {
    if (busyCatId || viewer) return;
    editKey = `${id}:${field}`;
  }

  function focusOnMount(node: HTMLInputElement) {
    node.focus();
    node.select();
  }

  async function copyPlanFromPrevMonth() {
    if (copyingPrev || viewer) return;
    const target = shiftMonth(data.month, -1);
    copyingPrev = true;
    try {
      await copyPlanToMonth(data.month, { from: target, keepAmounts: true });
      showToast('Rencana bulan lalu disalin');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyalin rencana.', 'error');
    } finally {
      copyingPrev = false;
    }
  }

  async function exportData(format: 'csv') {
    if (exporting) return;
    exporting = format;
    try {
      const { blob, filename } = await api.downloadExport(format);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Data diekspor');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengekspor data.', 'error');
    } finally {
      exporting = null;
    }
  }

  async function commitRename(cat: Category, el: HTMLInputElement) {
    editKey = null;
    const value = el.value.trim();
    if (!value || value === cat.name) return;
    if (busyCatId) return;
    busyCatId = cat.id;
    try {
      await renamePlanItem(cat.id, value);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengubah nama pos.', 'error');
    } finally {
      busyCatId = null;
    }
  }

  async function onPlannedChange(cat: Category, raw: string, el: HTMLInputElement) {
    const value = parseAmount(raw);
    if (value === cat.planned) return;
    if (busyCatId) {
      el.value = formatNumber(cat.planned);
      return;
    }
    busyCatId = cat.id;
    try {
      await setPlanned(cat.id, value);
      pingRow(cat.id);
    } catch (err) {
      el.value = formatNumber(cat.planned);
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan rencana.', 'error');
    } finally {
      busyCatId = null;
    }
  }

  function removePlanItem(group: CategoryGroup, cat: Category) {
    if (viewer) return;
    const label = group === 'income' ? 'Pemasukan' : group === 'fixed' ? 'Pengeluaran Tetap' : 'Pengeluaran Harian';
    askConfirm(`Hapus ${label}?`, `Pos "${cat.name}" beserta datanya pada bulan ini akan dihapus.`, async () => {
      await deletePlanItem(cat.id);
      showToast('Pos dihapus');
    });
  }

</script>

{#snippet planList(cats: Category[], group: CategoryGroup, tone: 'green' | 'blue', emptyText: string)}
  <div class="list-card editor-card">
    {#each cats as cat, i (cat.id)}
      {@const editingName = editKey === `${cat.id}:name`}
      {@const editingAmount = editKey === `${cat.id}:amount`}
      <div
        class="row"
        class:busy={busyCatId === cat.id}
        class:ping={pingId === cat.id}
        aria-busy={busyCatId === cat.id}
        in:fly={{ y: 4, ...rowIn, delay: !mounted || motionPrefs.reduced ? 0 : Math.min(i, 5) * STAGGER_MS }}
        out:fade={rowOut}
        animate:flip={rowFlip}
      >
        {#if editingName}
          <input
            class="inline-name"
            value={cat.name}
            aria-label="Nama pos"
            use:focusOnMount
            onkeydown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
              else if (e.key === 'Escape') { e.preventDefault(); e.currentTarget.value = cat.name; e.currentTarget.blur(); }
            }}
            onblur={(e) => commitRename(cat, e.currentTarget)}
            disabled={busyCatId !== null}
          />
          {:else}
            <button
              type="button"
              class="inline-name as-text"
              aria-label="Ubah nama {cat.name}"
              onclick={() => startEdit(cat.id, 'name')}
              disabled={busyCatId !== null || viewer}
              in:fly={{ y: 2, opacity: 0, duration: !mounted || motionPrefs.reduced ? 0 : DUR.fast, easing: easeAppleOut }}
            >{cat.name}</button>
          {/if}
        <div class="amount-edit">
          <span class="rp-mini">Rp</span>
          {#if editingAmount}
            <input
              class="inline-amount {tone}"
              type="text"
              inputmode="numeric"
              aria-label="Rencana {cat.name}"
              use:focusOnMount
              use:amountInput={{
                value: String(cat.planned),
                onblur: (v, el) => {
                  editKey = null;
                  onPlannedChange(cat, v, el);
                },
                zeroOnEmpty: true
              }}
              disabled={busyCatId !== null}
            />
          {:else}
            <button
              type="button"
              class="inline-amount as-text {tone}"
              aria-label="Ubah rencana {cat.name}"
              onclick={() => startEdit(cat.id, 'amount')}
              disabled={busyCatId !== null || viewer}
              in:fly={{ y: 2, opacity: 0, duration: !mounted || motionPrefs.reduced ? 0 : DUR.fast, easing: easeAppleOut }}
            ><AnimatedNumber value={cat.planned} /></button>
          {/if}
          {#if !viewer}
            <button type="button" class="x-btn" aria-label="Hapus {cat.name}" onclick={() => removePlanItem(group, cat)} disabled={busyCatId !== null}>✕</button>
          {/if}
        </div>
      </div>
    {:else}
      <div class="empty-row">{emptyText}</div>
    {/each}
  </div>
{/snippet}

<section class="view">
  {#if data.categories.length === 0}
    <div class="plan-empty-hint">
      <p class="row-sub">Bulan ini belum punya pos anggaran.</p>
      <div class="plan-empty-actions">
        <button type="button" class="ghost-pill" onclick={copyPlanFromPrevMonth} disabled={copyingPrev || viewer} aria-busy={copyingPrev}>
          {copyingPrev ? 'Menyalin…' : 'Salin Bulan Lalu'}
        </button>
      </div>
    </div>
  {/if}

  <div class="section" in:fly={sectionIn(1)}>
    <div class="section-head plan-head">
      <h2>Pemasukan</h2>
      <span class="plan-total green">Rp <AnimatedNumber animateOnMount={intro} value={summary.income} /></span>
      {#if data.accounts.length > 1}
        <button type="button" class="ghost-pill plan-split-btn" onclick={onOpenSplitAllocation} disabled={busyCatId !== null || viewer}>
          Bagi Rekening
        </button>
      {/if}
      <button type="button" class="plan-add-btn" aria-label="Tambah pemasukan" title="Tambah pemasukan" onclick={() => onOpenPlanItem('income')} disabled={viewer}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
      </button>
    </div>
    {@render planList(incomes, 'income', 'green', 'Belum ada pemasukan.')}
  </div>

  <div class="section" in:fly={sectionIn(2)}>
    <div class="section-head plan-head">
      <h2>Pengeluaran Tetap</h2>
      <span class="plan-total">Rp <AnimatedNumber animateOnMount={intro} value={summary.fixedPlanned} /></span>
      <button type="button" class="plan-add-btn" aria-label="Tambah pengeluaran tetap" title="Tambah pengeluaran tetap" onclick={() => onOpenPlanItem('fixed')} disabled={viewer}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
      </button>
    </div>
    {@render planList(fixedExpenses, 'fixed', 'blue', 'Belum ada pengeluaran tetap.')}
  </div>

  <div class="section" in:fly={sectionIn(3)}>
    <div class="section-head plan-head">
      <h2>Pengeluaran Harian</h2>
      <span class="plan-total">Rp <AnimatedNumber animateOnMount={intro} value={summary.variablePlanned} /></span>
      <button type="button" class="plan-add-btn" aria-label="Tambah pengeluaran harian" title="Tambah pengeluaran harian" onclick={() => onOpenPlanItem('variable')} disabled={viewer}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
      </button>
    </div>
    {@render planList(variableExpenses, 'variable', 'blue', 'Belum ada pengeluaran harian.')}
  </div>

  <div class="list-card" in:fly={sectionIn(4)}>
    <button type="button" class="settings-row" onclick={onOpenFamily}>
      <span class="settings-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d="M16 20v-1.5a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4V20M9 10.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M22 20v-1.5a4 4 0 0 0-3-3.87M16 3.63a4 4 0 0 1 0 7.75" /></svg>
      </span>
      <span class="row-main">
        <span class="row-title">Keluarga</span>
        <span class="row-sub">{data.household?.name ?? 'Keluarga'} · {roleLabel}</span>
      </span>
      <svg class="settings-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
    </button>

    <a class="settings-row" href="/laporan" aria-label="Laporan bulanan">
      <span class="settings-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>
      </span>
      <span class="row-main">
        <span class="row-title">Laporan bulanan</span>
      </span>
      <svg class="settings-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
    </a>

    <div class="settings-row theme-row">
      <span class="settings-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 100 18 9 9 0 000-18zM12 3v18" /></svg>
      </span>
      <div class="row-main">
        <span class="row-title" id="theme-label">Tema</span>
        <div class="theme-pills" role="radiogroup" aria-labelledby="theme-label">
          {#each themeOptions as [value, label]}
            <button
              type="button"
              role="radio"
              aria-checked={theme.pref === value}
              class:active={theme.pref === value}
              onclick={() => setTheme(value)}
            >{label}</button>
          {/each}
        </div>
      </div>
    </div>

    <button type="button" class="settings-row" onclick={onReload} disabled={reloading} aria-busy={reloading}>
      <span class="settings-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 11-2.34-5.66M20 4v5h-5" /></svg>
      </span>
      <span class="row-main">
        <span class="row-title">Muat ulang aplikasi</span>
        <span class="row-sub">{reloading ? 'Memuat ulang…' : 'Bersihkan cache'}</span>
      </span>
    </button>

    {#if installAvailable}
      <button type="button" class="settings-row" onclick={onInstall}>
        <span class="settings-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M12 4v11m0 0l-4-4m4 4l4-4M5 20h14" /></svg>
        </span>
        <span class="row-main">
          <span class="row-title">Pasang aplikasi</span>
        </span>
      </button>
    {/if}

    <div class="settings-row export-row">
      <span class="settings-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d="M12 16V5m0 0l-4 4m4-4l4 4M5 20h14" /></svg>
      </span>
      <span class="row-main">
        <span class="row-title">Ekspor Data</span>
      </span>
      <button type="button" class="ghost-pill export-btn" onclick={() => exportData('csv')} disabled={exporting !== null} aria-busy={exporting === 'csv'}>
        {exporting === 'csv' ? 'Menyiapkan…' : 'Ekspor CSV'}
      </button>
    </div>

    {#if auth.user}
      <div class="row account-row">
        {#if auth.user.picture}
          <img class="avatar" src={auth.user.picture} alt="" width="36" height="36" />
        {:else}
          <span class="avatar fallback" aria-hidden="true">{initial}</span>
        {/if}
        <div class="account-who">
          <strong>{auth.user.name ?? auth.user.email}</strong>
          <span class="row-sub">{auth.user.email}</span>
        </div>
        <button type="button" class="ghost-pill logout-btn" onclick={onLogout} disabled={loggingOut} aria-busy={loggingOut}>
          {#if loggingOut}<span class="spinner" aria-hidden="true"></span>{/if}
          {loggingOut ? 'Keluar…' : 'Keluar'}
        </button>
      </div>
    {/if}
  </div>
</section>
