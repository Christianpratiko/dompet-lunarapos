<script lang="ts">
  import '../styles/index.css';
  import { onMount, setContext } from 'svelte';
  import { goto, preloadCode } from '$app/navigation';
  import { navigating, page } from '$app/state';
  import { budget, load, retryLoad } from '$lib/stores/budget.svelte';
  import { network } from '$lib/stores/network.svelte';
  import { signOut } from '$lib/stores/auth.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { canInstall, hardReload, promptInstall } from '$lib/stores/pwa.svelte';
  import { monthLabel, shiftMonth } from '$lib/money';
  import AppHeader from '$lib/components/AppHeader.svelte';
  import TabBar from '$lib/components/TabBar.svelte';
  import Toast from '$lib/components/Toast.svelte';
  import ConfirmSheet from '$lib/components/ConfirmSheet.svelte';
  import DetailSheet from '$lib/components/sheets/DetailSheet.svelte';
  import AddTransactionSheet from '$lib/components/sheets/AddTransactionSheet.svelte';
  import PlanItemSheet from '$lib/components/sheets/PlanItemSheet.svelte';
  import AccountSheet from '$lib/components/sheets/AccountSheet.svelte';
  import AccountEditSheet from '$lib/components/sheets/AccountEditSheet.svelte';
  import FixedActualSheet from '$lib/components/sheets/FixedActualSheet.svelte';
  import MonthSheet from '$lib/components/sheets/MonthSheet.svelte';
  import FamilySheet from '$lib/components/sheets/FamilySheet.svelte';
  import InstallSheet from '$lib/components/sheets/InstallSheet.svelte';
  import OnboardingView from '$lib/components/views/OnboardingView.svelte';
  import { TABS, tabPath, tabTitle } from '$lib/tabs';
  import type { Shell } from '$lib/shell';
  import type { Category, CategoryGroup } from '$lib/types';

  let { children } = $props();

  let scrollEl = $state<HTMLElement>();

  let monthOpen = $state(false);
  let detailCatId = $state<string | null>(null);
  let addOpen = $state(false);
  let addPrefillCategory = $state('');
  let fixedId = $state('');
  let planOpen = $state(false);
  let planType = $state<CategoryGroup>('variable');
  let accountOpen = $state(false);
  let accountEditId = $state<string | null>(null);
  let familyOpen = $state(false);
  let installOpen = $state(false);
  let installBusy = $state(false);
  let reloading = $state(false);

  const data = $derived(budget.state);
  const activeDetail = $derived(data.categories.find((c) => c.id === detailCatId) ?? null);
  const showInstall = $derived(canInstall());
  const editAccount = $derived(data.accounts.find((a) => a.id === accountEditId) ?? null);
  const fixedCat = $derived(data.categories.find((c) => c.id === fixedId) ?? null);
  const monthText = $derived(monthLabel(data.month));
  const currentTab = $derived(tabPath(page.url.pathname));
  const viewTitle = $derived(tabTitle(page.url.pathname));
  // True while SvelteKit fetches the target route's code chunk (slow links).
  const navBusy = $derived(navigating.to !== null);

  // Keyed view: tab switches enter vertically, month changes slide sideways in
  // the direction of travel. Computed before DOM updates so the keyed block
  // mounts with the right entering animation.
  let viewKey = $state(`${page.url.pathname}|${budget.state.month}`);
  let viewAnim = $state<'route' | 'next' | 'prev'>('route');
  let lastPath = page.url.pathname;
  let lastMonth = budget.state.month;

  $effect.pre(() => {
    const path = page.url.pathname;
    const month = data.month;
    if (path === lastPath && month === lastMonth) return;
    viewAnim = path !== lastPath ? 'route' : month > lastMonth ? 'next' : 'prev';
    lastPath = path;
    lastMonth = month;
    viewKey = `${path}|${month}`;
  });

  const shell: Shell = $state({
    activeAccountId: null,
    loggingOut: false,
    openAdd,
    openAddForCategory,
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
    openEditAccount: (accountId: string) => {
      accountEditId = accountId;
    },
    handleLogout
  });

  setContext<Shell>('shell', shell);

  onMount(() => {
    load();
    // Tab pages are lazily loaded chunks: warm them so a slow connection
    // doesn't stall the tab switch after the first tap.
    for (const t of TABS) {
      if (t.path !== page.url.pathname) preloadCode(t.path).catch(() => {});
    }
  });

  // Layout persists across tab routes: reset the scroll container on navigation.
  $effect(() => {
    page.url.pathname;
    if (scrollEl) scrollEl.scrollTop = 0;
  });

  async function changeMonth(delta: number) {
    const target = shiftMonth(data.month, delta);
    if (await load(target)) showToast(monthLabel(target));
  }

  async function changeMonthTo(month: string) {
    if (await load(month)) showToast(monthLabel(month));
  }

  function openAdd(prefillCategory?: string) {
    addPrefillCategory = prefillCategory ?? '';
    addOpen = true;
  }

  function openAddForCategory(categoryId: string) {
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

  function handleHouseholdChanged() {
    shell.activeAccountId = null;
    detailCatId = null;
    addOpen = false;
    fixedId = '';
    planOpen = false;
    accountOpen = false;
    accountEditId = null;
    monthOpen = false;
    if (page.url.pathname !== '/') goto('/', { replaceState: true });
  }

  async function handleLogout() {
    if (shell.loggingOut) return;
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
  }
</script>

<svelte:head><title>Dompet Lunara - by LunaraPOS</title></svelte:head>

{#snippet skeleton()}
  <div class="view" role="status" aria-label="Memuat data">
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
{/snippet}

<div class="stage">
  <div class="app-shell">
    {#if !budget.loaded || data.household}
      <AppHeader
        title={viewTitle}
        {monthText}
        busy={budget.loading}
        showInstall={showInstall}
        onInstall={handleInstall}
        {reloading}
        onReload={handleReload}
        onPrev={() => changeMonth(-1)}
        onNext={() => changeMonth(1)}
        onPickMonth={() => (monthOpen = true)}
      />
    {/if}

    {#if budget.loading || network.pending > 0 || navBusy}
      <div class="top-progress" role="progressbar" aria-label="Memuat data"><span></span></div>
    {/if}

    <Toast />

    <main
      class="scroll"
      class:busy={(budget.loading && budget.loaded) || navBusy}
      class:no-nav={!data.household}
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
        {#key viewKey}
          <div
            class="view-stage"
            class:route-in={viewAnim === 'route'}
            class:month-next={viewAnim === 'next'}
            class:month-prev={viewAnim === 'prev'}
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
      {/if}
    </main>

    {#if data.household}
      <TabBar tab={currentTab} onAdd={() => openAdd()} />
      {#if navBusy}
        <div class="nav-loading" role="status" aria-live="polite">
          <span class="nav-spinner" aria-hidden="true"></span>
          Memuat halaman…
        </div>
      {/if}
    {/if}

    {#if activeDetail}
      <DetailSheet category={activeDetail} onClose={() => (detailCatId = null)} onAdd={openAddForCategory} />
    {/if}
    {#if addOpen}
      <AddTransactionSheet prefillCategory={addPrefillCategory} onClose={() => (addOpen = false)} />
    {/if}
    {#if planOpen}
      <PlanItemSheet type={planType} onClose={() => (planOpen = false)} />
    {/if}
    {#if accountOpen}
      <AccountSheet onClose={() => (accountOpen = false)} onCreated={(a) => (shell.activeAccountId = a.id)} />
    {/if}
    {#if editAccount}
      <AccountEditSheet account={editAccount} onClose={() => (accountEditId = null)} onDeleted={() => (shell.activeAccountId = null)} />
    {/if}
    {#if fixedCat}
      <FixedActualSheet category={fixedCat} onClose={() => (fixedId = '')} />
    {/if}
    {#if monthOpen}
      <MonthSheet currentMonth={data.month} onClose={() => (monthOpen = false)} onSelect={changeMonthTo} />
    {/if}
    {#if familyOpen && data.household}
      <FamilySheet onClose={() => (familyOpen = false)} onActiveChanged={handleHouseholdChanged} />
    {/if}
    {#if installOpen}
      <InstallSheet onClose={() => (installOpen = false)} />
    {/if}
    <ConfirmSheet />
  </div>
</div>
