<script lang="ts">
  import { onMount } from 'svelte';
  import AnimatedNumber from '$lib/components/AnimatedNumber.svelte';
  import { fade, fly } from 'svelte/transition';
  import { flip } from 'svelte/animate';
  import { DUR, STAGGER_MS, easeAppleOut, takeMountIntro } from '$lib/motion';
  import { motionPrefs } from '$lib/motionState.svelte';
  import { recentTxIds, removeTransaction, restoreTransaction, setDefaultAccount } from '$lib/stores/budget.svelte';
    import { showToast } from '$lib/stores/toast.svelte';
  import { auth } from '$lib/stores/auth.svelte';
  import { api } from '$lib/api';
  import { accountStats, budgetStatus, accountTransactions } from '$lib/budget';
  import { formatNumber, shortDate, txActors } from '$lib/money';
  import { goto } from '$app/navigation';
  import type { BudgetState, HouseholdMember, Transaction } from '$lib/types';

  let {
    data,
    activeId = $bindable(),
    onOpenAccount,
    onEditAccount,
    onEditTx
  }: {
    data: BudgetState;
    activeId: string | null;
    onOpenAccount: () => void;
    onEditAccount: (accountId: string) => void;
    onEditTx: (tx: Transaction) => void;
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

  let members = $state<HouseholdMember[] | null>(null);
  $effect(() => {
    let cancelled = false;
    void api
      .households()
      .then((res) => {
        if (cancelled) return;
        const active = res.households.find((h) => h.id === res.activeId) ?? res.households[0];
        members = active?.members ?? [];
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  });

  function actorName(tx: Transaction): string {
    const actor = txActors(tx, members, auth.user?.id ?? null).created;
    if (!actor) return '';
    return actor.you ? 'Anda' : actor.name;
  }

  const intro = takeMountIntro('accounts');
  let mounted = $state(false);
  onMount(() => {
    mounted = true;
  });
  const sectionIn = $derived({
    y: 4,
    opacity: 0,
    duration: motionPrefs.reduced ? 0 : mounted ? DUR.med : 0,
    easing: easeAppleOut
  });
  const rowIn = $derived({
    duration: motionPrefs.reduced ? 0 : mounted ? DUR.med : 0,
    easing: easeAppleOut
  });
  const rowOut = $derived({ duration: motionPrefs.reduced ? 0 : DUR.fast, easing: easeAppleOut });
  const rowFlip = $derived({ duration: motionPrefs.reduced ? 0 : DUR.med, easing: easeAppleOut });

  // One account card per page: the track snaps a full-width card into the
  // view's padding box, so a slide lands edge to edge.
  let track = $state<HTMLElement>();
  let slide = $state(0);

  function selectAccount(id: string) {
    activeId = id;
  }

  /** Scale and fade each card by its distance from the track's left edge. */
  function applyCardMotion(node: HTMLElement) {
    if (motionPrefs.reduced) return;
    const width = node.clientWidth;
    if (!width) return;
    const left = node.getBoundingClientRect().left;
    for (const child of node.children) {
      const slide = child as HTMLElement;
      const card = slide.firstElementChild as HTMLElement | null;
      if (!card) continue;
      // Measure the untransformed slide so scaling never feeds back into distance.
      const distance = Math.abs(slide.getBoundingClientRect().left - left) / width;
      const p = Math.min(1, Math.max(0, distance));
      card.style.setProperty('--card-scale', String(1 - 0.04 * p));
      card.style.setProperty('--card-opacity', String(1 - 0.15 * p));
    }
  }

  function alignSlide(node: HTMLElement, index: number, behavior: ScrollBehavior = 'auto') {
    const slide = node.children[index] as HTMLElement | undefined;
    if (slide) node.scrollTo({ left: slide.offsetLeft, behavior });
    applyCardMotion(node);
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
    alignSlide(track, index, motionPrefs.reduced ? 'auto' : 'smooth');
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
    let frame = 0;
    const updateCards = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        applyCardMotion(node);
      });
    };
    applyCardMotion(node);
    const onScroll = () => {
      updateCards();
      syncSlide(node);
      window.clearTimeout(settle);
      settle = window.setTimeout(land, 140);
    };
    const onResize = () => {
      if (slide > 0) alignSlide(node, slide);
      syncSlide(node);
      updateCards();
    };
    const resize = new ResizeObserver(onResize);
    node.addEventListener('scroll', onScroll, { passive: true });
    node.addEventListener('scrollend', land);
    resize.observe(node);

    return {
      destroy() {
        node.removeEventListener('scroll', onScroll);
        node.removeEventListener('scrollend', land);
        resize.disconnect();
        window.clearTimeout(settle);
        cancelAnimationFrame(frame);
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

  function categoryNameOf(tx: Transaction): string | undefined {
    if (!tx.categoryId) return undefined;
    return data.categories.find((c) => c.id === tx.categoryId)?.name;
  }

  async function undoDelete(removed: Transaction) {
    try {
      await restoreTransaction(removed);
      showToast('Transaksi dipulihkan');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memulihkan transaksi.', 'error');
    }
  }

  async function removeTx(tx: Transaction) {
    try {
      const removed = await removeTransaction(tx.id);
      showToast(
        'Transaksi dihapus',
        'ok',
        removed ? { label: 'Urungkan', onClick: () => void undoDelete(removed) } : undefined
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus transaksi.', 'error');
    }
  }
</script>

<section class="view">
  {#if data.accounts.length === 0}
    <div class="empty-card">
      <p>Belum ada rekening.</p>
      <button type="button" class="primary-btn" onclick={onOpenAccount}>+ Buat Rekening</button>
    </div>
  {:else}
    <div class="acct-stage">
      <div class="acct-carousel" bind:this={track} use:slides>
        {#each data.accounts as a (a.id)}
          {@const stats = accountStats(data, a)}
          {@const status = budgetStatus(stats.planned, stats.actual)}
          {@const pct = stats.planned > 0 ? Math.min(100, Math.round((stats.actual / stats.planned) * 100)) : 0}
          <div class="acct-slide" data-account-id={a.id}>
            <button type="button" class="acct-card {a.color ? `tint-${a.color}` : ''}" class:active={activeAccount?.id === a.id} onclick={() => selectAccount(a.id)}>
              <span class="acct-top">
                <span class="acct-name">
                  {a.name}
                  {#if a.id === data.defaultAccountId}<span class="acct-default">Default</span>{/if}
                </span>
                <span class="badge {status.status === 'over' ? 'red' : status.status === 'tight' ? 'amber' : status.status === 'safe' ? 'green' : 'blue'}">{status.label}</span>
              </span>
              <span class="acct-main">
                <span class="acct-balance">
                  <span class="row-sub">Sisa Anggaran</span>
                  <span class="acct-amount" class:negative={stats.remaining < 0}>
                    <AnimatedNumber value={stats.remaining} format={(n) => `${n < 0 ? '-' : ''}Rp ${formatNumber(Math.abs(n))}`} animateOnMount={intro} />
                  </span>
                </span>
              </span>
              <span class="mini-bar" aria-hidden="true">
                <span class="mini-fill {status.status === 'over' ? 'red' : status.status === 'tight' ? 'amber' : 'blue'}" style="--fill: {pct / 100}"></span>
              </span>
              <span class="acct-stats">
                <span>
                  <span class="row-sub">Alokasi</span>
                  <span class="row-amount">Rp <AnimatedNumber value={stats.planned} animateOnMount={intro} /></span>
                </span>
                <span class="separated">
                  <span class="row-sub">Terpakai</span>
                  <span class="row-amount">Rp <AnimatedNumber value={stats.actual} animateOnMount={intro} /></span>
                </span>
              </span>
            </button>
          </div>
        {/each}
      </div>

      {#if activeAccount}
        {@const a = activeAccount}
        <div class="acct-controls">
          {#if data.accounts.length > 1}
            <div class="acct-dots">
              {#each data.accounts as account, i (account.id)}
                <button
                  type="button"
                  class="acct-dot"
                  class:active={i === slide}
                  aria-label="Tampilkan {account.name}"
                  aria-current={i === slide ? 'true' : undefined}
                  onclick={() => showAccount(i)}
                ></button>
              {/each}
            </div>
          {/if}

          <div class="acct-actions" role="group" aria-label={`Aksi rekening ${a.name}`}>
            <button type="button" class="acct-action primary" aria-label="Tambah rekening" onclick={onOpenAccount}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
              <span>Rekening</span>
            </button>
            <button
              type="button"
              class="acct-action"
              class:is-default={isDefault}
              disabled={isDefault || savingDefault}
              aria-busy={savingDefault}
              aria-label={isDefault ? `${a.name} adalah rekening default` : `Jadikan ${a.name} rekening default`}
              onclick={() => makeDefault(a.id)}
            >
              {#if savingDefault}
                <span class="spinner" aria-hidden="true"></span>
              {:else}
                <svg class="icon-star" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.6l2.55 5.17 5.7.83-4.13 4.02.98 5.68L12 16.62 6.9 19.3l.98-5.68L3.75 9.6l5.7-.83L12 3.6z" /></svg>
              {/if}
              <span>Default</span>
            </button>
            <button type="button" class="acct-action" onclick={() => onEditAccount(a.id)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L18.5 9.5a2.12 2.12 0 0 0-3-3L5 17v3zM13.5 6.5l3 3" /></svg>
              <span>Kelola</span>
            </button>
          </div>
        </div>
      {/if}
    </div>

    {#if activeAccount}
      {@const a = activeAccount}
      <div class="section" in:fly={sectionIn}>
        <div class="section-head">
          <h3>Riwayat {a.name}</h3>
          <span class="muted-small">bulan ini · {history.length} transaksi</span>
        </div>
        <div class="list-card">
          {#each history as tx, i (tx.id)}
            <div
              class="row"
              class:new-row={recentTxIds.ids.includes(tx.id)}
              in:fly={{ y: 4, ...rowIn, delay: motionPrefs.reduced || !mounted ? 0 : Math.min(i, 4) * STAGGER_MS }}
              out:fade={rowOut}
              animate:flip={rowFlip}
            >
              <button
                type="button"
                class="row-main as-button"
                aria-label={`Ubah transaksi ${tx.note ?? 'Pengeluaran'}`}
                onclick={() => onEditTx(tx)}
              >
                <span class="row-title">{tx.note ?? 'Pengeluaran'}</span>
                <span class="log-meta">
                  <span>{shortDate(tx.occurredOn)}</span>
                  {#if actorName(tx)}
                    <span>· {actorName(tx)}</span>
                  {/if}
                  {#if tx.pending}
                    <span>· Menunggu koneksi</span>
                  {:else if categoryNameOf(tx)}
                    <span>· {categoryNameOf(tx)}</span>
                  {/if}
                </span>
              </button>
              <div class="row-right inline">
                <span class="row-amount">−Rp <AnimatedNumber value={tx.amount} /></span>
                <button type="button" class="x-btn" aria-label="Hapus transaksi" onclick={() => removeTx(tx)}>✕</button>
              </div>
            </div>
          {:else}
            <div class="empty-row">Belum ada riwayat di rekening ini.</div>
          {/each}
        </div>
        <button type="button" class="ghost-pill wide history-all-btn" onclick={() => goto('/riwayat')}>Lihat semua riwayat</button>
      </div>
    {/if}
  {/if}
</section>
