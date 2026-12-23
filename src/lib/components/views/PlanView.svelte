<script lang="ts">
  import AnimatedNumber from '$lib/components/AnimatedNumber.svelte';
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

  async function onRename(cat: Category, e: Event) {
    const el = e.currentTarget as HTMLInputElement;
    const value = el.value.trim();
    if (!value || value === cat.name) {
      el.value = cat.name;
      return;
    }
    if (busyCatId) return;
    busyCatId = cat.id;
    try {
      await renamePlanItem(cat.id, value);
    } catch (err) {
      el.value = cat.name;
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
    <div class="list-card editor-card">
      {#each incomes as cat (cat.id)}
        <div class="row" class:busy={busyCatId === cat.id} aria-busy={busyCatId === cat.id}>
          <input class="inline-name" value={cat.name} aria-label="Nama pos pemasukan" onchange={(e) => onRename(cat, e)} disabled={busyCatId !== null} />
          <div class="amount-edit">
            <span class="rp-mini">Rp</span>
            <input class="inline-amount green" type="text" inputmode="numeric" aria-label="Rencana {cat.name}" use:amountInput={{ value: String(cat.planned), onblur: (v, el) => onPlannedChange(cat, v, el), zeroOnEmpty: true }} disabled={busyCatId !== null} />
            <button type="button" class="x-btn" aria-label="Hapus {cat.name}" onclick={() => removePlanItem('income', cat)} disabled={busyCatId !== null}>✕</button>
          </div>
        </div>
      {:else}
        <div class="empty-row">Belum ada pemasukan.</div>
      {/each}
    </div>
  </div>

  <div class="section">
    <div class="section-head plan-head">
      <div>
        <h2>2. Pengeluaran Tetap</h2>
        <span class="plan-total">Rp <AnimatedNumber value={summary.fixedPlanned} /></span>
      </div>
      <button type="button" class="soft-link-btn blue" onclick={() => onOpenPlanItem('fixed')}>+ Tambah</button>
    </div>
    <div class="list-card editor-card">
      {#each fixedExpenses as cat (cat.id)}
        <div class="row" class:busy={busyCatId === cat.id} aria-busy={busyCatId === cat.id}>
          <input class="inline-name" value={cat.name} aria-label="Nama pos pengeluaran tetap" onchange={(e) => onRename(cat, e)} disabled={busyCatId !== null} />
          <div class="amount-edit">
            <span class="rp-mini">Rp</span>
            <input class="inline-amount blue" type="text" inputmode="numeric" aria-label="Rencana {cat.name}" use:amountInput={{ value: String(cat.planned), onblur: (v, el) => onPlannedChange(cat, v, el), zeroOnEmpty: true }} disabled={busyCatId !== null} />
            <button type="button" class="x-btn" aria-label="Hapus {cat.name}" onclick={() => removePlanItem('fixed', cat)} disabled={busyCatId !== null}>✕</button>
          </div>
        </div>
      {:else}
        <div class="empty-row">Belum ada pengeluaran tetap.</div>
      {/each}
    </div>
  </div>

  <div class="section">
    <div class="section-head plan-head">
      <div>
        <h2>3. Pengeluaran Harian</h2>
        <span class="plan-total">Rp <AnimatedNumber value={summary.variablePlanned} /></span>
      </div>
      <button type="button" class="soft-link-btn blue" onclick={() => onOpenPlanItem('variable')}>+ Tambah</button>
    </div>
    <div class="list-card editor-card">
      {#each variableExpenses as cat (cat.id)}
        <div class="row" class:busy={busyCatId === cat.id} aria-busy={busyCatId === cat.id}>
          <input class="inline-name" value={cat.name} aria-label="Nama pos pengeluaran harian" onchange={(e) => onRename(cat, e)} disabled={busyCatId !== null} />
          <div class="amount-edit">
            <span class="rp-mini">Rp</span>
            <input class="inline-amount blue" type="text" inputmode="numeric" aria-label="Rencana {cat.name}" use:amountInput={{ value: String(cat.planned), onblur: (v, el) => onPlannedChange(cat, v, el), zeroOnEmpty: true }} disabled={busyCatId !== null} />
            <button type="button" class="x-btn" aria-label="Hapus {cat.name}" onclick={() => removePlanItem('variable', cat)} disabled={busyCatId !== null}>✕</button>
          </div>
        </div>
      {:else}
        <div class="empty-row">Belum ada pengeluaran harian.</div>
      {/each}
    </div>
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
