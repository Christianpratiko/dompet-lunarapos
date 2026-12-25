<script lang="ts">
  import '../styles/index.css';
  import { onDestroy, onMount, setContext, tick } from 'svelte';
  import { fade } from 'svelte/transition';
  import { goto, onNavigate, preloadCode } from '$app/navigation';
  import { navigating, page } from '$app/state';
  import { budget, isViewer, load, retryLoad, syncPending, VIEWER_ERROR } from '$lib/stores/budget.svelte';
  import { startRealtime, stopRealtime } from '$lib/stores/realtime.svelte';
  import { initOutbox, outbox } from '$lib/stores/outbox.svelte';
  import { network } from '$lib/stores/network.svelte';
  import { signOut } from '$lib/stores/auth.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { clearAssistant } from '$lib/stores/assistant.svelte';
  import { hardReload, promptInstall, shouldOfferInstall } from '$lib/stores/pwa.svelte';
  import { currentPeriod, periodLabel, shiftMonth } from '$lib/money';
  import AppHeader from '$lib/components/AppHeader.svelte';
  import TabBar from '$lib/components/TabBar.svelte';
  import Toast from '$lib/components/Toast.svelte';
  import ConfirmSheet from '$lib/components/ConfirmSheet.svelte';
  import DetailSheet from '$lib/components/sheets/DetailSheet.svelte';
  import AddTransactionSheet from '$lib/components/sheets/AddTransactionSheet.svelte';
  import PlanItemSheet from '$lib/components/sheets/PlanItemSheet.svelte';
  import AssistantSheet from '$lib/components/sheets/AssistantSheet.svelte';
  import PlanApplySheet from '$lib/components/sheets/PlanApplySheet.svelte';
  import AccountSheet from '$lib/components/sheets/AccountSheet.svelte';
  import AccountEditSheet from '$lib/components/sheets/AccountEditSheet.svelte';
  import SplitAllocationSheet from '$lib/components/sheets/SplitAllocationSheet.svelte';
  import FixedActualSheet from '$lib/components/sheets/FixedActualSheet.svelte';
  import EditTransactionSheet from '$lib/components/sheets/EditTransactionSheet.svelte';
  import MonthSheet from '$lib/components/sheets/MonthSheet.svelte';
  import HistoryFilterSheet from '$lib/components/sheets/HistoryFilterSheet.svelte';
  import { historyFilter } from '$lib/stores/historyFilter.svelte';
  import FamilySheet from '$lib/components/sheets/FamilySheet.svelte';
  import InstallSheet from '$lib/components/sheets/InstallSheet.svelte';
  import OnboardingView from '$lib/components/views/OnboardingView.svelte';
  import { DUR } from '$lib/motion';
  import { motionPrefs } from '$lib/motionState.svelte';
  import { TABS, tabPath } from '$lib/tabs';
  import type { Shell } from '$lib/shell';
  import type { Category, CategoryGroup, PlanSuggestion, ReceiptSuggestion, Transaction } from '$lib/types';

  let { children } = $props();

  let scrollEl = $state<HTMLElement>();

  let monthOpen = $state(false);
  let detailCatId = $state<string | null>(null);
  let addOpen = $state(false);
  let addPrefillCategory = $state('');
  let fixedId = $state('');
  let editTx = $state<Transaction | null>(null);
  let syncingPending = $state(false);
  let planOpen = $state(false);
  let aiOpen = $state(false);
  let addSuggestion = $state<ReceiptSuggestion | null>(null);
  let planApply = $state<PlanSuggestion | null>(null);
  let planType = $state<CategoryGroup>('variable');
  let accountOpen = $state(false);
  let accountEditId = $state<string | null>(null);
  let splitOpen = $state(false);
  let familyOpen = $state(false);
  let installOpen = $state(false);
  let installBusy = $state(false);
  let reloading = $state(false);

  const data = $derived(budget.state);
  const activeDetail = $derived(data.categories.find((c) => c.id === detailCatId) ?? null);
  const showInstall = $derived(shouldOfferInstall());
  const editAccount = $derived(data.accounts.find((a) => a.id === accountEditId) ?? null);
  const fixedCat = $derived(data.categories.find((c) => c.id === fixedId) ?? null);
  const cycleDay = $derived(data.household?.cycleStartDay ?? 1);
  const monthText = $derived(periodLabel(data.month, cycleDay));
  const isCurrentMonth = $derived(data.month === currentPeriod(new Date(), cycleDay));
  const currentTab = $derived(tabPath(page.url.pathname));
  const isReport = $derived(page.url.pathname === '/laporan' || page.url.pathname.startsWith('/laporan/'));
  // True while SvelteKit fetches the target route's code chunk (slow links).
  const navBusy = $derived(navigating.to !== null);
  const sheetOpen = $derived(
    detailCatId !== null ||
      addOpen ||
      planOpen ||
      aiOpen ||
      accountOpen ||
      accountEditId !== null ||
      splitOpen ||
      fixedId !== '' ||
      editTx !== null ||
      monthOpen ||
      familyOpen ||
      installOpen ||
      historyFilter.open
  );
  const skeletonMotion = $derived({ duration: motionPrefs.reduced ? 0 : DUR.fast });

  // Keyed view: tab switches enter vertically, month changes slide sideways in
  // the direction of travel. Computed before DOM updates so the keyed block
  // mounts with the right entering animation.
  let viewKey = $state(`${page.url.pathname}|${budget.state.month}`);
  let viewAnim = $state<'route' | 'next' | 'prev' | 'none'>('route');
  let monthDir = $state<'next' | 'prev'>('next');
  let lastPath = page.url.pathname;
  let lastMonth = budget.state.month;

  // Same-document View Transition for tab switches. While one is active the
  // keyed view-stage skips its own route-in animation so the two effects don't
  // double up; month slides are untouched.
  const tabPaths = new Set(TABS.map((t) => t.path));
  let vtActive = false;
  let vtToken = 0;

  // WebKit iOS snapshotting during same-document View Transitions can capture
  // an empty frame, which reads as a blink when switching tabs. Fall back to
  // the composited CSS entrance animation there.
  function isIOSWebKit(): boolean {
    if (typeof navigator === 'undefined') return false;
    return (
      /iP(hone|ad|od)/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    );
  }

  // Keep the outgoing view fully opaque underneath the incoming one so the
  // screen never dips to the stage background mid-switch.
  function holdOut(_node: Element, { duration }: { duration: number }) {
    return { duration, css: () => 'opacity: 1;' };
  }

  onNavigate((navigation) => {
    const from = navigation.from?.url;
    const to = navigation.to?.url;
    if (
      !from ||
      !to ||
      from.pathname === to.pathname ||
      from.origin !== to.origin ||
      to.origin !== location.origin ||
      !tabPaths.has(from.pathname) ||
      !tabPaths.has(to.pathname)
    ) {
      return;
    }
    if (motionPrefs.reduced) return;
    if (isIOSWebKit()) return;
    if (typeof document === 'undefined' || typeof document.startViewTransition !== 'function') return;

    const tabIndex = (pathname: string) => TABS.findIndex((t) => t.path === pathname);
    const dir = tabIndex(to.pathname) >= tabIndex(from.pathname) ? 'forward' : 'back';
    const root = document.documentElement;
    const token = ++vtToken;
    vtActive = true;
    return new Promise<void>((resolve) => {
      let transition: ViewTransition;
      try {
        root.dataset.vtKind = 'tab';
        root.dataset.vtDir = dir;
        transition = document.startViewTransition(async () => {
          // Unblock SvelteKit so it swaps the DOM before the new snapshot is taken.
          resolve();
          await navigation.complete;
        });
      } catch {
        delete root.dataset.vtKind;
        delete root.dataset.vtDir;
        if (vtToken === token) vtActive = false;
        resolve();
        return;
      }
      transition.finished
        .catch(() => {})
        .finally(() => {
          if (vtToken === token) {
            vtActive = false;
            delete root.dataset.vtKind;
            delete root.dataset.vtDir;
          }
        });
      transition.updateCallbackDone.catch(() => {});
    });
  });

  $effect.pre(() => {
    const path = page.url.pathname;
    const month = data.month;
    if (path === lastPath && month === lastMonth) return;
    if (path !== lastPath) {
      viewAnim = vtActive ? 'none' : 'route';
      vtActive = false;
    } else {
      viewAnim = month > lastMonth ? 'next' : 'prev';
      monthDir = month > lastMonth ? 'next' : 'prev';
    }
    lastPath = path;
    lastMonth = month;
    viewKey = `${path}|${month}`;
  });

  const shell: Shell = $state({
    activeAccountId: null,
    loggingOut: false,
    openAdd,
    openAddForCategory,
    openEditTx: (tx: Transaction) => {
      editTx = tx;
    },
    openFixed: (cat: Category) => {
      fixedId = cat.id;
    },
    openPlanItem: (type: CategoryGroup) => {
      planType = type;
      planOpen = true;
    },
    openFamily: () => {
      familyOpen = true;
    },
    openDetail: (categoryId: string) => {
      detailCatId = categoryId;
    },
    openAccount: () => {
      accountOpen = true;
    },
    openEditAccount: openEditAccountWithMotion,
    openSplitAllocation: () => {
      splitOpen = true;
    },
    isReloading: () => reloading,
    isInstallAvailable: () => showInstall,
    handleInstall,
    handleReload,
    handleLogout
  });

  setContext<Shell>('shell', shell);

  // Shared-element View Transition: the active account card morphs into the
  // edit sheet and back. Only one element carries the name at a time.
  const SHARED_ACCOUNT_VT = 'account-card';

  function accountCardEl(accountId: string): HTMLElement | null {
    return document.querySelector<HTMLElement>(
      `[data-account-id="${CSS.escape(accountId)}"] .acct-card`
    );
  }

  function openEditAccountWithMotion(accountId: string) {
    const card = accountCardEl(accountId);
    if (motionPrefs.reduced || !card || typeof document.startViewTransition !== 'function') {
      accountEditId = accountId;
      return;
    }
    const root = document.documentElement;
    root.dataset.vtKind = 'account';
    card.style.viewTransitionName = SHARED_ACCOUNT_VT;
    try {
      const transition = document.startViewTransition(async () => {
        card.style.viewTransitionName = '';
        accountEditId = accountId;
        await tick();
      });
      transition.finished
        .catch(() => {})
        .finally(() => {
          card.style.viewTransitionName = '';
          if (root.dataset.vtKind === 'account') delete root.dataset.vtKind;
        });
    } catch {
      card.style.viewTransitionName = '';
      delete root.dataset.vtKind;
      accountEditId = accountId;
    }
  }

  function closeEditAccountWithMotion() {
    const id = accountEditId;
    const card = id ? accountCardEl(id) : null;
    if (
      !id ||
      !card ||
      !data.accounts.some((a) => a.id === id) ||
      motionPrefs.reduced ||
      typeof document.startViewTransition !== 'function'
    ) {
      accountEditId = null;
      return;
    }
    const root = document.documentElement;
    root.dataset.vtKind = 'account';
    try {
      const transition = document.startViewTransition(async () => {
        accountEditId = null;
        await tick();
        card.style.viewTransitionName = SHARED_ACCOUNT_VT;
      });
      transition.finished
        .catch(() => {})
        .finally(() => {
          card.style.viewTransitionName = '';
          if (root.dataset.vtKind === 'account') delete root.dataset.vtKind;
        });
    } catch {
      card.style.viewTransitionName = '';
      delete root.dataset.vtKind;
      accountEditId = null;
    }
  }

  let cleanupOutbox: (() => void) | null = null;
  onDestroy(() => {
    cleanupOutbox?.();
    cleanupOutbox = null;
    historyFilter.open = false;
    stopRealtime();
  });

  const viewer = $derived(isViewer());

  $effect(() => {
    const id = budget.loaded ? (budget.state.household?.id ?? null) : null;
    if (id) startRealtime(id);
    else stopRealtime();
  });

  onMount(() => {
    load();
    cleanupOutbox = initOutbox(async () => {
      await syncPending();
      showToast('Transaksi tertunda terkirim');
    });
    // Tab pages are lazily loaded chunks: warm them so a slow connection
    // doesn't stall the tab switch after the first tap.
    for (const t of TABS) {
      if (t.path !== page.url.pathname) preloadCode(t.path).catch(() => {});
    }
  });

  // Layout persists across tab routes: reset the scroll container on navigation,
  // and close the history filter sheet when leaving its route.
  $effect(() => {
    const path = page.url.pathname;
    if (scrollEl) scrollEl.scrollTop = 0;
    if (path !== '/riwayat') historyFilter.open = false;
  });

  async function changeMonth(delta: number) {
    const target = shiftMonth(data.month, delta);
    if (await load(target)) showToast(periodLabel(target, cycleDay));
  }

  async function changeMonthTo(month: string) {
    if (await load(month)) showToast(periodLabel(month, cycleDay));
  }

  async function goToCurrentMonth() {
    const target = currentPeriod(new Date(), cycleDay);
    if (await load(target)) showToast(periodLabel(target, cycleDay));
  }

  function openAdd(prefillCategory?: string) {
    if (isViewer()) {
      showToast(VIEWER_ERROR, 'error');
      return;
    }
    addSuggestion = null;
    addPrefillCategory = prefillCategory ?? '';
    addOpen = true;
  }

  function openAddForCategory(categoryId: string) {
    if (isViewer()) {
      showToast(VIEWER_ERROR, 'error');
      return;
    }
    detailCatId = null;
    openAdd(`var:${categoryId}`);
  }

  async function handleInstall() {
    if (installBusy) return;
    installBusy = true;
    try {
      const outcome = await promptInstall();
      if (outcome === 'instructions') installOpen = true;
      else if (outcome === 'accepted') showToast('Aplikasi dipasang');
    } catch {
      installOpen = true;
    } finally {
      installBusy = false;
    }
  }

  async function handleReload() {
    if (reloading) return;
    reloading = true;
    try {
      await hardReload();
    } finally {
      reloading = false;
    }
  }

  async function flushPending() {
    if (syncingPending || outbox.flushing) return;
    syncingPending = true;
    try {
      const ok = await syncPending();
      if (ok) showToast('Perubahan terkirim');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengirim perubahan.', 'error');
    } finally {
      syncingPending = false;
    }
  }

  function handleHouseholdChanged() {
    shell.activeAccountId = null;
    detailCatId = null;
    addOpen = false;
    fixedId = '';
    editTx = null;
    planOpen = false;
    aiOpen = false;
    addSuggestion = null;
    planApply = null;
    clearAssistant();
    accountOpen = false;
    accountEditId = null;
    splitOpen = false;
    monthOpen = false;
    if (page.url.pathname !== '/') goto('/', { replaceState: true });
  }

  function handleAiTransaction(s: ReceiptSuggestion) {
    aiOpen = false;
    addSuggestion = s;
    addPrefillCategory = '';
    addOpen = true;
  }

  function handleAiPlan(p: PlanSuggestion) {
    aiOpen = false;
    planApply = p;
  }

  async function handleLogout() {
    if (shell.loggingOut) return;
    stopRealtime();
    shell.loggingOut = true;
    try {
      await signOut();
    } catch {
      // Local auth is cleared even if the logout request fails.
    }
    try {
      await goto('/login', { replaceState: true });
    } finally {
      shell.loggingOut = false;
    }
    clearAssistant();
  }
</script>

<svelte:head><title>Dompet Lunara - by LunaraPOS</title></svelte:head>

{#snippet skeleton()}
  <div class="sk-layer" role="status" aria-label="Memuat data" out:fade={skeletonMotion}>
    <div class="view">
      <div class="hero-card skeleton-card" aria-hidden="true">
        <span class="sk sk-short"></span>
        <span class="sk sk-xl"></span>
        <span class="sk sk-bar"></span>
        <div class="sk-metrics">
          <span class="sk sk-metric"></span>
          <span class="sk sk-metric"></span>
          <span class="sk sk-metric"></span>
        </div>
      </div>
      <span class="sk sk-title" aria-hidden="true"></span>
      <div class="list-card" aria-hidden="true">
        {#each Array(4) as _}
          <div class="sk-row">
            <span class="sk sk-row-main"></span>
            <span class="sk sk-row-amount"></span>
          </div>
        {/each}
      </div>
      <span class="sr-only">Memuat data…</span>
    </div>
  </div>
{/snippet}

<div class="stage">
  <div class="app-shell">
    {#if (!budget.loaded || data.household) && !isReport}
      <AppHeader
        {monthText}
        {monthDir}
        {isCurrentMonth}
        busy={budget.loading}
        monthOpen={monthOpen}
        aiOpen={aiOpen}
        onToday={goToCurrentMonth}
        onPrev={() => changeMonth(-1)}
        onNext={() => changeMonth(1)}
        onPickMonth={() => (monthOpen = true)}
        onAi={data.household ? () => (aiOpen = true) : undefined}
        readonly={viewer}
      />
    {/if}

    {#if budget.loading || network.pending > 0 || navBusy}
      <div class="top-progress" role="progressbar" aria-label="Memuat data"><span></span></div>
    {/if}

    <Toast />

    <main
      class="scroll"
      class:busy={budget.loading && budget.loaded}
      class:no-nav={!data.household || isReport}
      bind:this={scrollEl}
      aria-busy={budget.loading}
    >
      {#if !budget.loaded && !budget.error}
        {@render skeleton()}
      {:else if !budget.loaded && budget.error}
        <div class="load-error" role="alert">
          <p class="load-error-title">Gagal memuat data</p>
          <p class="load-error-msg">{budget.error}</p>
          <button type="button" class="primary-btn" onclick={() => retryLoad()}>Coba Lagi</button>
        </div>
      {:else}
        {#if outbox.ops.length > 0}
          <div class="outbox-banner" role="status" aria-live="polite">
            <span>{outbox.ops.length} perubahan menunggu koneksi</span>
            <button type="button" onclick={flushPending} disabled={outbox.flushing || syncingPending}>
              {#if outbox.flushing || syncingPending}
                <span class="spinner" aria-hidden="true"></span>
              {/if}
              Kirim sekarang
            </button>
          </div>
        {/if}
        <div class="view-stack">
          {#key viewKey}
            <div
              class="view-stage"
              class:route-in={viewAnim === 'route'}
              class:month-next={viewAnim === 'next'}
              class:month-prev={viewAnim === 'prev'}
              out:holdOut={{ duration: motionPrefs.reduced || viewAnim === 'none' ? 0 : DUR.med }}
            >
              {#if budget.error}
                <div class="error-banner" role="alert">
                  <span>Gagal memuat data: {budget.error}</span>
                  <button type="button" onclick={() => retryLoad()} disabled={budget.loading}>Coba lagi</button>
                </div>
              {/if}

              {#if !data.household}
                <OnboardingView onLogout={handleLogout} loggingOut={shell.loggingOut} />
              {:else}
                {@render children()}
              {/if}
            </div>
          {/key}
        </div>
      {/if}
    </main>

    {#if data.household && !isReport}
      <TabBar tab={currentTab} open={sheetOpen} onAdd={viewer ? undefined : () => openAdd()} />
      {#if navBusy}
        <div class="nav-loading" role="status" aria-live="polite">
          <span class="nav-spinner" aria-hidden="true"></span>
          Memuat halaman…
        </div>
      {/if}
    {/if}

    {#if activeDetail}
      <DetailSheet
        category={activeDetail}
        onClose={() => (detailCatId = null)}
        onAdd={openAddForCategory}
        onEdit={(tx) => (editTx = tx)}
      />
    {/if}
    {#if editTx}
      <EditTransactionSheet transaction={editTx} onClose={() => (editTx = null)} />
    {/if}
    {#if addOpen}
      <AddTransactionSheet
        prefillCategory={addPrefillCategory}
        suggestion={addSuggestion}
        onClose={() => { addOpen = false; addSuggestion = null; }}
      />
    {/if}
    {#if planOpen}
      <PlanItemSheet type={planType} onClose={() => (planOpen = false)} />
    {/if}
    {#if accountOpen}
      <AccountSheet onClose={() => (accountOpen = false)} onCreated={(a) => (shell.activeAccountId = a.id)} />
    {/if}
    {#if editAccount}
      <AccountEditSheet account={editAccount} onClose={closeEditAccountWithMotion} onDeleted={() => (shell.activeAccountId = null)} />
    {/if}
    {#if splitOpen}
      <SplitAllocationSheet onClose={() => (splitOpen = false)} />
    {/if}
    {#if fixedCat}
      <FixedActualSheet
        category={fixedCat}
        onClose={() => (fixedId = '')}
        onAddPayment={(categoryId) => {
          fixedId = '';
          openAdd(`fixed:${categoryId}`);
        }}
      />
    {/if}
    {#if monthOpen}
      <MonthSheet currentMonth={data.month} cycleStartDay={cycleDay} onClose={() => (monthOpen = false)} onSelect={changeMonthTo} />
    {/if}
    {#if familyOpen && data.household}
      <FamilySheet onClose={() => (familyOpen = false)} onActiveChanged={handleHouseholdChanged} />
    {/if}
    {#if historyFilter.open && data.household && page.url.pathname === '/riwayat'}
      <HistoryFilterSheet onClose={() => (historyFilter.open = false)} />
    {/if}
    {#if installOpen}
      <InstallSheet onClose={() => (installOpen = false)} />
    {/if}
    {#if planApply}
      <PlanApplySheet suggestion={planApply} onClose={() => (planApply = null)} />
    {/if}
    {#if aiOpen}
      <AssistantSheet onClose={() => (aiOpen = false)} onTransaction={handleAiTransaction} onPlan={handleAiPlan} />
    {/if}
    <ConfirmSheet />
  </div>
</div>
