<script lang="ts">
  import AnimatedNumber from '$lib/components/AnimatedNumber.svelte';
  import { fade, fly } from 'svelte/transition';
  import { flip } from 'svelte/animate';
  import { easeAppleOut, prefersReducedMotion } from '$lib/motion';
  import { copyPlanToMonth, renamePlanItem, setPlanned, deletePlanItem } from '$lib/stores/budget.svelte';
  import { auth } from '$lib/stores/auth.svelte';
  import { askConfirm } from '$lib/stores/confirm.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { formatNumber, parseAmount, shiftMonth, monthLabel } from '$lib/money';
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
    onOpenFamily,
    onLogout,
    loggingOut = false
  }: {
    data: BudgetState;
    summary: PlanSummary;
    incomes: Category[];
    fixedExpenses: Category[];
    variableExpenses: Category[];
    onOpenPlanItem: (type: CategoryGroup) => void;
    onOpenFamily: () => void;
    onLogout: () => void;
    loggingOut?: boolean;
  } = $props();

  const initial = $derived((auth.user?.name ?? auth.user?.email ?? '?').slice(0, 1).toUpperCase());
  let copying = $state(false);
  let busyCatId = $state<string | null>(null);
  let editKey = $state<string | null>(null);

  const reducedMotion = prefersReducedMotion();
  const rowIn = { duration: reducedMotion ? 0 : 200, easing: easeAppleOut };
  const rowOut = { duration: reducedMotion ? 0 : 150, easing: easeAppleOut };
  const rowFlip = { duration: reducedMotion ? 0 : 220, easing: easeAppleOut };

  function startEdit(id: string, field: 'name' | 'amount') {
    if (busyCatId) return;
    editKey = `${id}:${field}`;
  }

  function focusOnMount(node: HTMLInputElement) {
    node.focus();
    node.select();
  }

  async function copyPlanToNextMonth() {
    if (copying) return;
    const target = shiftMonth(data.month, 1);
    copying = true;
    try {
      await copyPlanToMonth(target);
      showToast(`Rencana disalin ke ${monthLabel(target)}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyalin rencana.', 'error');
    } finally {
      copying = false;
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
    } catch (err) {
      el.value = formatNumber(cat.planned);
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan rencana.', 'error');
    } finally {
      busyCatId = null;
    }
  }

  function removePlanItem(group: CategoryGroup, cat: Category) {
    const label = group === 'income' ? 'Pemasukan' : group === 'fixed' ? 'Pengeluaran Tetap' : 'Pengeluaran Harian';
    askConfirm(`Hapus ${label}?`, `Pos "${cat.name}" beserta datanya pada bulan ini akan dihapus.`, async () => {
      await deletePlanItem(cat.id);
      showToast('Pos dihapus');
    });
  }

</script>

{#snippet planList(cats: Category[], group: CategoryGroup, tone: 'green' | 'blue', emptyText: string)}
  <div class="list-card editor-card">
    {#each cats as cat (cat.id)}
      {@const editingName = editKey === `${cat.id}:name`}
      {@const editingAmount = editKey === `${cat.id}:amount`}
      <div
        class="row"
        class:busy={busyCatId === cat.id}
        aria-busy={busyCatId === cat.id}
        in:fly={{ y: 4, ...rowIn }}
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
            disabled={busyCatId !== null}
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
              disabled={busyCatId !== null}
            >{formatNumber(cat.planned)}</button>
          {/if}
          <button type="button" class="x-btn" aria-label="Hapus {cat.name}" onclick={() => removePlanItem(group, cat)} disabled={busyCatId !== null}>✕</button>
        </div>
      </div>
    {:else}
      <div class="empty-row">{emptyText}</div>
    {/each}
  </div>
{/snippet}

<section class="view">
  <div class="zero-card">
    <div>
      <span class="row-title">Alokasi Berbasis Nol</span>
      <span class="zero-sub" class:red={summary.unallocated < 0} class:blue={summary.unallocated > 0}>
        {#if summary.unallocated === 0}
          Belum teralokasi: Rp 0 (Seimbang)
        {:else if summary.unallocated > 0}
          Tersisa Rp <AnimatedNumber value={summary.unallocated} /> belum dialokasikan
        {:else}
          Melebihi pemasukan Rp <AnimatedNumber value={Math.abs(summary.unallocated)} />
        {/if}
      </span>
    </div>
    <button type="button" class="small-primary" onclick={copyPlanToNextMonth} disabled={copying}>{copying ? 'Menyalin…' : 'Salin ke Bulan Baru'}</button>
  </div>

  <div class="section">
    <div class="section-head plan-head">
      <div>
        <h2>1. Pemasukan</h2>
        <span class="plan-total green">Rp <AnimatedNumber value={summary.income} /></span>
      </div>
      <button type="button" class="soft-link-btn blue" onclick={() => onOpenPlanItem('income')}>+ Tambah</button>
    </div>
    {@render planList(incomes, 'income', 'green', 'Belum ada pemasukan.')}
  </div>

  <div class="section">
    <div class="section-head plan-head">
      <div>
        <h2>2. Pengeluaran Tetap</h2>
        <span class="plan-total">Rp <AnimatedNumber value={summary.fixedPlanned} /></span>
      </div>
      <button type="button" class="soft-link-btn blue" onclick={() => onOpenPlanItem('fixed')}>+ Tambah</button>
    </div>
    {@render planList(fixedExpenses, 'fixed', 'blue', 'Belum ada pengeluaran tetap.')}
  </div>

  <div class="section">
    <div class="section-head plan-head">
      <div>
        <h2>3. Pengeluaran Harian</h2>
        <span class="plan-total">Rp <AnimatedNumber value={summary.variablePlanned} /></span>
      </div>
      <button type="button" class="soft-link-btn blue" onclick={() => onOpenPlanItem('variable')}>+ Tambah</button>
    </div>
    {@render planList(variableExpenses, 'variable', 'blue', 'Belum ada pengeluaran harian.')}
  </div>

  <div class="section">
    <div class="section-head plan-head">
      <div>
        <h2>Keluarga</h2>
        <span class="row-sub">
          {data.household?.name ?? 'Keluarga'} · {data.household?.role === 'owner' ? 'Pemilik' : 'Anggota'}
        </span>
      </div>
      <button type="button" class="soft-link-btn blue" onclick={onOpenFamily}>Kelola</button>
    </div>
  </div>

  {#if auth.user}
    <section class="account-card">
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
    </section>
  {/if}
</section>
