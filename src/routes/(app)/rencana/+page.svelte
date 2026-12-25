<script lang="ts">
  import { getContext } from 'svelte';
  import { budget } from '$lib/stores/budget.svelte';
  import { summarizePlan, byGroup } from '$lib/budget';
  import PlanView from '$lib/components/views/PlanView.svelte';
  import type { Shell } from '$lib/shell';

  const shell = getContext<Shell>('shell');
  const data = $derived(budget.state);
  const summary = $derived(summarizePlan(budget.state));
  const incomes = $derived(byGroup(budget.state.categories, 'income'));
  const fixedExpenses = $derived(byGroup(budget.state.categories, 'fixed'));
  const variableExpenses = $derived(byGroup(budget.state.categories, 'variable'));
</script>

<PlanView
  {data}
  {summary}
  {incomes}
  {fixedExpenses}
  {variableExpenses}
  onOpenPlanItem={shell.openPlanItem}
  onOpenSplitAllocation={shell.openSplitAllocation}
  onOpenFamily={shell.openFamily}
  onLogout={shell.handleLogout}
  loggingOut={shell.loggingOut}
  onInstall={shell.handleInstall}
  installAvailable={shell.isInstallAvailable()}
  reloading={shell.isReloading()}
  onReload={shell.handleReload}
/>
