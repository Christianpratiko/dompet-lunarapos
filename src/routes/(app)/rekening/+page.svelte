<script lang="ts">
  import { getContext } from 'svelte';
  import { budget } from '$lib/stores/budget.svelte';
  import AccountsView from '$lib/components/views/AccountsView.svelte';
  import type { Shell } from '$lib/shell';

  const shell = getContext<Shell>('shell');
  const data = $derived(budget.state);
</script>

<AccountsView
  {data}
  bind:activeId={shell.activeAccountId}
  onOpenAccount={shell.openAccount}
  onEditAccount={shell.openEditAccount}
  onEditTx={shell.openEditTx}
/>
