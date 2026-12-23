<script lang="ts">
  import { getContext } from 'svelte';
  import { budget } from '$lib/stores/budget.svelte';
  import { summarizePlan, byGroup } from '$lib/budget';
  import HomeView from '$lib/components/views/HomeView.svelte';
  import type { Shell } from '$lib/shell';

  const shell = getContext<Shell>('shell');
  const data = $derived(budget.state);
  const summary = $derived(summarizePlan(budget.state));
  const fixedExpenses = $derived(byGroup(budget.state.categories, 'fixed'));
  const variableExpenses = $derived(byGroup(budget.state.categories, 'variable'));
</script>

<HomeView
  {data}
  {summary}
  {fixedExpenses}
  {variableExpenses}
  onFixed={shell.openFixed}
  onDetail={shell.openDetail}
/>
