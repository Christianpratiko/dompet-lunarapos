<script lang="ts">
  import AnimatedNumber from '$lib/components/AnimatedNumber.svelte';
  import { fade, fly } from 'svelte/transition';
  import { flip } from 'svelte/animate';
  import { easeAppleOut, prefersReducedMotion } from '$lib/motion';
  import { removeTransaction, setDefaultAccount } from '$lib/stores/budget.svelte';
  import { askConfirm } from '$lib/stores/confirm.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { accountStats, budgetStatus, accountTransactions } from '$lib/budget';
  import { formatBalance, formatNumber, shortDate } from '$lib/money';
  import type { BudgetState } from '$lib/types';

  let {
    data,
    activeId = $bindable(),
    onOpenAccount,
    onEditAccount
  }: {
    data: BudgetState;
    activeId: string | null;
    onOpenAccount: () => void;
    onEditAccount: (accountId: string) => void;
  } = $props();

  // Until the user picks a card, show the default account (else the first).
  const activeAccount = $derived(
    data.accounts.find((a) => a.id === activeId) ??
      data.accounts.find((a) => a.id === data.defaultAccountId) ??
      data.accounts[0] ??
      null
  );
  const history = $derived(activeAccount ? accountTransactions(data, activeAccount.id) : []);
  const isDefault = $derived(!!activeAccount && activeAccount.id === data.defaultAccountId);
  let savingDefault = $state(false);

  const reducedMotion = prefersReducedMotion();
  const rowIn = { duration: reducedMotion ? 0 : 200, easing: easeAppleOut };
  const rowOut = { duration: reducedMotion ? 0 : 150, easing: easeAppleOut };
  const rowFlip = { duration: reducedMotion ? 0 : 220, easing: easeAppleOut };

  // One account card per page: the track snaps a full-width card into the
  // view's padding box, so a slide lands edge to edge.
  let track = $state<HTMLElement>();
  let slide = $state(0);

  function selectAccount(id: string) {
    activeId = id;
  }

  function alignSlide(node: HTMLElement, index: number, behavior: ScrollBehavior = 'auto') {
    const card = node.children[index] as HTMLElement | undefined;
    if (card) node.scrollTo({ left: card.offsetLeft, behavior });
  }

  /** Index of the card the track is snapped to (nearest to its left edge). */
  function syncSlide(node: HTMLElement) {
    const left = node.getBoundingClientRect().left;
    let nearest = 0;
    let best = Infinity;
    for (let i = 0; i < node.children.length; i++) {
      const distance = Math.abs((node.children[i] as HTMLElement).getBoundingClientRect().left - left);
      if (distance < best) {
        best = distance;
        nearest = i;
      }
    }
    slide = nearest;
  }

  function showAccount(index: number) {
    if (!track) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    alignSlide(track, index, reduce ? 'auto' : 'smooth');
  }

  /** Track behaviour: open on the selected account, keep the dots in sync, and
   *  select the card a swipe settles on. */
  function slides(node: HTMLElement) {
    const selected = [...node.children].findIndex((el) => el.classList.contains('active'));
    if (selected > 0) alignSlide(node, selected);
    syncSlide(node);

    let settle = 0;
    const land = () => {
      syncSlide(node);
      const id = (node.children[slide] as HTMLElement | undefined)?.dataset.accountId;
      if (id && id !== activeId) activeId = id;
    };
    const onScroll = () => {
      syncSlide(node);
      window.clearTimeout(settle);
      settle = window.setTimeout(land, 140);
    };
    const resize = new ResizeObserver(() => {
      if (slide > 0) alignSlide(node, slide);
      syncSlide(node);
    });
    node.addEventListener('scroll', onScroll, { passive: true });
    node.addEventListener('scrollend', land);
    resize.observe(node);

    return {
      destroy() {
        node.removeEventListener('scroll', onScroll);
        node.removeEventListener('scrollend', land);
        resize.disconnect();
        window.clearTimeout(settle);
      }
    };
  }

  async function makeDefault(accountId: string) {
    if (savingDefault) return;
    savingDefault = true;
    try {
      await setDefaultAccount(accountId);
      showToast('Rekening default diperbarui');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan rekening default.', 'error');
    } finally {
      savingDefault = false;
    }
  }

  function removeTx(id: string, title: string, amount: number) {
    askConfirm('Hapus Transaksi?', `"${title}" senilai Rp ${formatNumber(amount)} akan dihapus.`, async () => {
      await removeTransaction(id);
      showToast('Transaksi dihapus');
    });
  }
</script>

<section class="view">
  <div class="section-head overlay-head">
    <h2>Rekening</h2>
    <button type="button" class="soft-link-btn blue" onclick={onOpenAccount}>+ Rekening Baru</button>
  </div>

  {#if data.accounts.length === 0}
    <div class="empty-card">
      <p>Belum ada rekening.</p>
      <button type="button" class="primary-btn" onclick={onOpenAccount}>+ Buat Rekening</button>
    </div>
  {:else}
    <div class="acct-carousel" bind:this={track} use:slides>
      {#each data.accounts as a (a.id)}
        {@const stats = accountStats(data, a)}
        {@const status = budgetStatus(stats.planned, stats.actual)}
        {@const pct = stats.planned > 0 ? Math.min(100, Math.round((stats.actual / stats.planned) * 100)) : 0}
        <button type="button" class="acct-card" data-account-id={a.id} class:active={activeAccount?.id === a.id} onclick={() => selectAccount(a.id)}>
          <span class="acct-top">
            <span class="acct-name">
              {a.name}
              {#if a.id === data.defaultAccountId}<span class="acct-default">Default</span>{/if}
            </span>
            <span class="badge {status.status === 'over' ? 'red' : status.status === 'tight' ? 'amber' : status.status === 'safe' ? 'green' : 'blue'}">{status.label}</span>
          </span>
          <span class="acct-main">
            <span class="row-sub">Sisa Anggaran</span>
            <span class="acct-amount" class:negative={stats.remaining < 0}>
              <AnimatedNumber value={stats.remaining} format={(n) => `${n < 0 ? '-' : ''}Rp ${formatNumber(Math.abs(n))}`} />
            </span>
          </span>
          <span class="mini-bar" aria-hidden="true">
            <span class="mini-fill {status.status === 'over' ? 'red' : status.status === 'tight' ? 'amber' : 'blue'}" style="--fill: {pct / 100}"></span>
          </span>
          <span class="acct-stats">
            <span>
              <span class="row-sub">Alokasi Bulan Ini</span>
              <span class="row-amount">Rp <AnimatedNumber value={stats.planned} /></span>
            </span>
            <span class="separated">
              <span class="row-sub">Terpakai</span>
              <span class="row-amount">Rp <AnimatedNumber value={stats.actual} /></span>
            </span>
          </span>
        </button>
      {/each}
    </div>

    {#if data.accounts.length > 1}
      <div class="acct-dots">
        {#each data.accounts as a, i (a.id)}
          <button
            type="button"
            class="acct-dot"
            class:active={i === slide}
            aria-label="Tampilkan {a.name}"
            aria-current={i === slide ? 'true' : undefined}
            onclick={() => showAccount(i)}
          ></button>
        {/each}
      </div>
    {/if}

    {#if activeAccount}
      {@const a = activeAccount}
      {@const stats = accountStats(data, a)}
      <div class="acct-toolbar">
        <button
          type="button"
          class="soft-link-btn blue"
          disabled={isDefault || savingDefault}
          onclick={() => makeDefault(a.id)}
        >{isDefault ? 'Rekening Default' : 'Jadikan Default'}</button>
        <button type="button" class="soft-link-btn blue" onclick={() => onEditAccount(a.id)}>Kelola Rekening</button>
      </div>

      <div class="section">
        <div class="section-head">
          <h3>Riwayat {a.name}</h3>
          <span class="muted-small">bulan ini · {history.length} transaksi</span>
        </div>
        <div class="list-card">
          {#each history as tx (tx.id)}
            <div
              class="row"
              in:fly={{ y: 4, ...rowIn }}
              out:fade={rowOut}
              animate:flip={rowFlip}
            >
              <div class="row-main">
                <span class="row-title">{tx.note ?? 'Pengeluaran'}</span>
                <span class="log-meta">
                  <span>{shortDate(tx.occurredOn)}</span>
                </span>
              </div>
              <div class="row-right inline">
                <span class="row-amount">−Rp {formatNumber(tx.amount)}</span>
                <button type="button" class="x-btn" aria-label="Hapus transaksi" onclick={() => removeTx(tx.id, tx.note ?? 'Pengeluaran', tx.amount)}>✕</button>
              </div>
            </div>
          {:else}
            <div class="empty-row">Belum ada riwayat di rekening ini.</div>
          {/each}
        </div>
      </div>

      <div class="section">
        <div class="account-total">
          <span class="muted-small">Saldo rekening</span>
          <span class="account-total-amount" class:negative={a.balance < 0}><AnimatedNumber value={a.balance} format={formatBalance} /></span>
        </div>
        <div class="account-total">
          <span class="muted-small">Sisa anggaran</span>
          <span class="account-total-amount" class:negative={stats.remaining < 0}><AnimatedNumber value={stats.remaining} format={formatBalance} /></span>
        </div>
      </div>
    {/if}
  {/if}
</section>
