<script lang="ts">
  import './styles/index.css';
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { budget, load, retryLoad } from '$lib/stores/budget.svelte';
  import { network } from '$lib/stores/network.svelte';
  import { signOut } from '$lib/stores/auth.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { canInstall, promptInstall } from '$lib/stores/pwa.svelte';
  import { summarizePlan, byGroup } from '$lib/budget';
  import { monthLabel, shiftMonth } from '$lib/money';
  import AppHeader from '$lib/components/AppHeader.svelte';
  import TabBar from '$lib/components/TabBar.svelte';
  import Toast from '$lib/components/Toast.svelte';
  import ConfirmSheet from '$lib/components/ConfirmSheet.svelte';
  import SheetPending from '$lib/components/SheetPending.svelte';
  import HomeView from '$lib/components/views/HomeView.svelte';
  import AccountsView from '$lib/components/views/AccountsView.svelte';
  import PlanView from '$lib/components/views/PlanView.svelte';
  import OnboardingView from '$lib/components/views/OnboardingView.svelte';
  import type { Category, CategoryGroup } from '$lib/types';

  type Tab = 'home' | 'accounts' | 'plan';

  let tab = $state<Tab>('home');
  let activeAccountId = $state<string | null>(null);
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
  let loggingOut = $state(false);

  const data = $derived(budget.state);
  const summary = $derived(summarizePlan(budget.state));
  const incomes = $derived(byGroup(budget.state.categories, 'income'));
  const fixedExpenses = $derived(byGroup(budget.state.categories, 'fixed'));
  const variableExpenses = $derived(byGroup(budget.state.categories, 'variable'));

  const activeDetail = $derived(data.categories.find((c) => c.id === detailCatId) ?? null);
  const showInstall = $derived(canInstall());
  const editAccount = $derived(data.accounts.find((a) => a.id === accountEditId) ?? null);
  const fixedCat = $derived(data.categories.find((c) => c.id === fixedId) ?? null);
  const viewTitle = $derived(tab === 'home' ? 'Ringkasan' : tab === 'accounts' ? 'Rekening' : 'Rencana');
  const monthText = $derived(monthLabel(data.month));

  onMount(() => {
    load();
  });

  function switchTab(next: Tab) {
    tab = next;
    if (scrollEl) scrollEl.scrollTop = 0;
  }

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

  function openFixed(cat: Category) {
    fixedId = cat.id;
  }

  function openPlanItem(type: CategoryGroup) {
    planType = type;
    planOpen = true;
  }

  function handleHouseholdChanged() {
    tab = 'home';
    activeAccountId = null;
    detailCatId = null;
    addOpen = false;
    fixedId = '';
    planOpen = false;
    accountOpen = false;
    accountEditId = null;
    monthOpen = false;
  }

  async function handleLogout() {
    if (loggingOut) return;
    loggingOut = true;
    try {
      await signOut();
    } catch {
      // Local auth is cleared even if the logout request fails.
    }
    try {
      await goto('/login', { replaceState: true });
    } finally {
      loggingOut = false;
    }
  }
</script>

<svelte:head><title>Dompet Lunara - by LunaraPOS</title></svelte:head>

<div class="stage">
  <div class="app-shell">
    {#if !budget.loaded || data.household}
      <AppHeader
        title={viewTitle}
        {monthText}
        busy={budget.loading}
        showInstall={showInstall}
        onInstall={handleInstall}
        onPrev={() => changeMonth(-1)}
        onNext={() => changeMonth(1)}
        onPickMonth={() => (monthOpen = true)}
      />
    {/if}

    {#if budget.loading || network.pending > 0}
      <div class="top-progress" role="progressbar" aria-label="Memuat data"><span></span></div>
    {/if}

    <Toast />

    <main
      class="scroll"
      class:busy={budget.loading && budget.loaded}
      class:no-nav={!data.household}
      bind:this={scrollEl}
      aria-busy={budget.loading}
    >
      {#if !budget.loaded && !budget.error}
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
      {:else if !budget.loaded && budget.error}
        <div class="load-error" role="alert">
          <p class="load-error-title">Gagal memuat data</p>
          <p class="load-error-msg">{budget.error}</p>
          <button type="button" class="primary-btn" onclick={() => retryLoad()}>Coba Lagi</button>
        </div>
      {:else}
        {#if budget.error}
          <div class="error-banner" role="alert">
            <span>Gagal memuat data: {budget.error}</span>
            <button type="button" onclick={() => retryLoad()} disabled={budget.loading}>Coba lagi</button>
          </div>
        {/if}

        {#if !data.household}
          <OnboardingView onLogout={handleLogout} {loggingOut} />
        {:else if tab === 'home'}
          <HomeView
            {data}
            {summary}
            {fixedExpenses}
            {variableExpenses}
            onFixed={openFixed}
            onDetail={(id) => (detailCatId = id)}
          />
        {:else if tab === 'accounts'}
          <AccountsView
            {data}
            bind:activeId={activeAccountId}
            onOpenAccount={() => (accountOpen = true)}
            onEditAccount={(id) => (accountEditId = id)}
          />
        {:else}
          <PlanView
            {data}
            {summary}
            {incomes}
            {fixedExpenses}
            {variableExpenses}
            onOpenPlanItem={openPlanItem}
            onOpenFamily={() => (familyOpen = true)}
            onLogout={handleLogout}
            loggingOut={loggingOut}
          />
        {/if}
      {/if}
    </main>

    {#if data.household}
      <TabBar {tab} onTab={switchTab} onAdd={() => openAdd()} />
    {/if}

    {#if activeDetail}
      {#await import('$lib/components/sheets/DetailSheet.svelte')}
        <SheetPending label="Rincian" onclose={() => (detailCatId = null)} />
      {:then { default: DetailSheet }}
          <DetailSheet category={activeDetail} onClose={() => (detailCatId = null)} onAdd={openAddForCategory} />
      {:catch}
        <SheetPending label="Rincian" failed onclose={() => (detailCatId = null)} />
      {/await}
    {/if}
    {#if addOpen}
      {#await import('$lib/components/sheets/AddTransactionSheet.svelte')}
        <SheetPending label="Transaksi Baru" onclose={() => (addOpen = false)} />
      {:then { default: AddTransactionSheet }}
          <AddTransactionSheet prefillCategory={addPrefillCategory} onClose={() => (addOpen = false)} />
      {:catch}
        <SheetPending label="Transaksi Baru" failed onclose={() => (addOpen = false)} />
      {/await}
    {/if}
    {#if planOpen}
      {#await import('$lib/components/sheets/PlanItemSheet.svelte')}
        <SheetPending label="Pos Anggaran" onclose={() => (planOpen = false)} />
      {:then { default: PlanItemSheet }}
          <PlanItemSheet type={planType} onClose={() => (planOpen = false)} />
      {:catch}
        <SheetPending label="Pos Anggaran" failed onclose={() => (planOpen = false)} />
      {/await}
    {/if}
    {#if accountOpen}
      {#await import('$lib/components/sheets/AccountSheet.svelte')}
        <SheetPending label="Rekening Baru" onclose={() => (accountOpen = false)} />
      {:then { default: AccountSheet }}
          <AccountSheet
            onClose={() => (accountOpen = false)}
            onCreated={(a) => (activeAccountId = a.id)}
          />
      {:catch}
        <SheetPending label="Rekening Baru" failed onclose={() => (accountOpen = false)} />
      {/await}
    {/if}
    {#if editAccount}
      {#await import('$lib/components/sheets/AccountEditSheet.svelte')}
        <SheetPending label="Ubah Rekening" onclose={() => (accountEditId = null)} />
      {:then { default: AccountEditSheet }}
          <AccountEditSheet
            account={editAccount}
            onClose={() => (accountEditId = null)}
            onDeleted={() => (activeAccountId = null)}
          />
      {:catch}
        <SheetPending label="Ubah Rekening" failed onclose={() => (accountEditId = null)} />
      {/await}
    {/if}
    {#if fixedCat}
      {#await import('$lib/components/sheets/FixedActualSheet.svelte')}
        <SheetPending label="Realisasi" onclose={() => (fixedId = '')} />
      {:then { default: FixedActualSheet }}
          <FixedActualSheet category={fixedCat} onClose={() => (fixedId = '')} />
      {:catch}
        <SheetPending label="Realisasi" failed onclose={() => (fixedId = '')} />
      {/await}
    {/if}
    {#if monthOpen}
      {#await import('$lib/components/sheets/MonthSheet.svelte')}
        <SheetPending label="Pilih Bulan" onclose={() => (monthOpen = false)} />
      {:then { default: MonthSheet }}
          <MonthSheet currentMonth={data.month} onClose={() => (monthOpen = false)} onSelect={changeMonthTo} />
      {:catch}
        <SheetPending label="Pilih Bulan" failed onclose={() => (monthOpen = false)} />
      {/await}
    {/if}
    {#if familyOpen && data.household}
      {#await import('$lib/components/sheets/FamilySheet.svelte')}
        <SheetPending label="Keluarga" onclose={() => (familyOpen = false)} />
      {:then { default: FamilySheet }}
        <FamilySheet onClose={() => (familyOpen = false)} onActiveChanged={handleHouseholdChanged} />
      {:catch}
        <SheetPending label="Keluarga" failed onclose={() => (familyOpen = false)} />
      {/await}
    {/if}
    {#if installOpen}
      {#await import('$lib/components/sheets/InstallSheet.svelte')}
        <SheetPending label="Pasang Aplikasi" onclose={() => (installOpen = false)} />
      {:then { default: InstallSheet }}
          <InstallSheet onClose={() => (installOpen = false)} />
      {:catch}
        <SheetPending label="Pasang Aplikasi" failed onclose={() => (installOpen = false)} />
      {/await}
    {/if}
    <ConfirmSheet />
  </div>
</div>
