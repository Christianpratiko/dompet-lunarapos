import type {
  Account,
  AiChatResponse,
  Category,
  CategoryGroup,
  HouseholdRef,
  HouseholdRole,
  HouseholdWithMembers,
  InviteInfo,
  HistoryQuery,
  HistoryResponse,
  ImportPreview,
  ImportResult,
  RecentTransaction,
  ReportsResponse,
  Transaction,
  TrendMonth,
  TxPatch
} from './types';
import { trackRequest } from './stores/network.svelte';

export class NetworkError extends Error {}

interface StateResponse {
  month: string;
  household: HouseholdRef | null;
  /** The signed-in user's preferred account for new transactions, if any. */
  defaultAccountId: string | null;
  /** True once any account allocation this month was set manually. */
  allocationManual?: boolean;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  recent: RecentTransaction[];
  trend: TrendMonth[];
}

/** Maps a non-ok response to the user-facing Error shared by req and downloadExport. */
async function errorFromResponse(res: Response): Promise<Error> {
  let code = '';
  try {
    const body = (await res.json()) as { error?: unknown };
    if (typeof body?.error === 'string') code = body.error;
  } catch {
    // Non-JSON error response; fall through to status-based messages.
  }
  if (res.status === 401) return new Error('Sesi berakhir. Silakan masuk lagi.');
  if (code === 'already_in_household') {
    return new Error('Sudah tergabung di keluarga lain.');
  }
  if (code === 'cannot_leave_only_member') return new Error('Pemilik tunggal tidak bisa keluar.');
  if (code === 'owner_only') return new Error('Hanya pemilik yang bisa melakukan ini.');
  if (code === 'read_only') return new Error('Peran Anda hanya bisa melihat data.');
  if (code === 'forbidden') return new Error('Anda tidak diizinkan melakukan ini.');
  if (code === 'invalid_role') return new Error('Peran tidak valid.');
  if (code === 'invalid_amount') return new Error('Nominal tidak valid.');
  if (code === 'invalid_csv') return new Error('CSV tidak valid. Periksa header kolom.');
  if (code === 'empty_csv') return new Error('CSV kosong.');
  if (code === 'cannot_change_owner') return new Error('Peran pemilik tidak bisa diubah.');
  if (code === 'invite_used') return new Error('Undangan ini sudah pernah dipakai.');
  if (code === 'invite_expired') return new Error('Undangan sudah kedaluwarsa.');
  if (code === 'invite_not_found') return new Error('Undangan tidak ditemukan.');
  if (code === 'no_household') return new Error('Buat atau gabung keluarga dulu.');
  if (code === 'ai_not_configured') return new Error('Fitur AI belum dikonfigurasi.');
  if (code === 'ai_failed') return new Error('Gagal menganalisis. Coba lagi.');
  if (code === 'ocr_failed') return new Error('Layanan OCR bermasalah. Coba lagi.');
  if (code === 'ocr_empty') return new Error('Struk tidak terbaca. Coba foto ulang.');
  if (code === 'no_categories') return new Error('Buat pos di Rencana dulu.');
  if (code === 'rate_limited' || res.status === 429) return new Error('Terlalu banyak permintaan. Coba lagi nanti.');
  if (code === 'invalid_image') return new Error('Gunakan foto JPG, PNG, atau WebP.');
  if (code === 'invalid_text') return new Error('Teks kosong. Tempel struk atau catatan.');
  if (code === 'empty_state') return new Error('Belum ada data anggaran untuk bulan ini.');
  if (code === 'invalid_plan') return new Error('Rencana dari AI tidak valid. Coba lagi.');
  if (code === 'image_too_large' || res.status === 413) return new Error('Ukuran gambar terlalu besar.');
  if (code === 'invalid_month') return new Error('Bulan tidak valid.');
  if (code === 'invalid_date') return new Error('Tanggal tidak valid.');
  if (code === 'invalid_format') return new Error('Format tidak valid.');
  if (code === 'invalid_id') return new Error('ID tidak valid.');
  if (code === 'income_category') return new Error('Kategori pemasukan tidak bisa dipakai.');
  if (code === 'transaction_deleted') return new Error('Transaksi ini sudah dihapus.');
  if (code === 'actual_below_recorded') {
    return new Error('Tidak boleh kurang dari pembayaran tercatat.');
  }
  if (res.status === 404) return new Error('Data tidak ditemukan.');
  if (res.status >= 500) return new Error('Server sedang bermasalah. Coba lagi.');
  return new Error('Permintaan tidak valid.');
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  return trackRequest(async () => {
    let res: Response;
    try {
      res = await fetch(path, {
        ...init,
        headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) }
      });
    } catch {
      throw new NetworkError('Tidak dapat terhubung ke server. Periksa koneksi.');
    }
    if (!res.ok) throw await errorFromResponse(res);
    return (res.status === 204 ? undefined : await res.json()) as T;
  });
}

export const api = {
  state: (month: string) => req<StateResponse>(`/api/state?month=${month}`),

  aiChat: (body: { text?: string; image?: string; month: string; today: string }) =>
    req<AiChatResponse>('/api/ai/chat', { method: 'POST', body: JSON.stringify(body) }),
  applyPlan: (body: { month: string; items: Array<{ group: CategoryGroup; name: string; amount: number }> }) =>
    req<{ ok: boolean; count: number }>('/api/plan/apply', { method: 'POST', body: JSON.stringify(body) }),
  createTx: (body: Record<string, unknown>) =>
    req<Transaction>('/api/transactions', { method: 'POST', body: JSON.stringify(body) }),
  deleteTx: (id: string) => req<void>(`/api/transactions/${id}`, { method: 'DELETE' }),
  updateTx: (id: string, body: TxPatch) =>
    req<Transaction>(`/api/transactions/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  restoreTx: (id: string) =>
    req<Transaction>(`/api/transactions/${id}/restore`, { method: 'POST', body: JSON.stringify({}) }),
  history: (params: HistoryQuery) => {
    const sp = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') sp.set(key, String(value));
    }
    const qs = sp.toString();
    return req<HistoryResponse>(`/api/transactions${qs ? `?${qs}` : ''}`);
  },
  reports: (params: { months?: number; end?: string }) => {
    const sp = new URLSearchParams();
    if (params.months !== undefined) sp.set('months', String(params.months));
    if (params.end) sp.set('end', params.end);
    const qs = sp.toString();
    return req<ReportsResponse>(`/api/reports${qs ? `?${qs}` : ''}`);
  },
  importPreview: (body: { csv: string; accountId?: string }) =>
    req<ImportPreview>('/api/import/preview', { method: 'POST', body: JSON.stringify(body) }),
  importCommit: (body: { csv: string; accountId?: string }) =>
    req<ImportResult>('/api/import', { method: 'POST', body: JSON.stringify(body) }),
  downloadExport: async (
    format: 'csv',
    range?: { from?: string; to?: string }
  ): Promise<{ blob: Blob; filename: string }> => {
    const sp = new URLSearchParams({ format });
    if (range?.from) sp.set('from', range.from);
    if (range?.to) sp.set('to', range.to);
    let res: Response;
    try {
      res = await fetch(`/api/export?${sp.toString()}`);
    } catch {
      throw new NetworkError('Tidak dapat terhubung ke server. Periksa koneksi.');
    }
    if (!res.ok) throw await errorFromResponse(res);
    const blob = await res.blob();
    const disposition = res.headers.get('content-disposition') ?? '';
    const match = /filename="?([^";]+)"?/i.exec(disposition);
    const filename = match?.[1] ?? `dompet-export.${format}`;
    return { blob, filename };
  },

  addCategory: (body: { name: string; group: CategoryGroup; planned: number; month: string }) =>
    req<Category>('/api/categories', { method: 'POST', body: JSON.stringify(body) }),
  renameCategory: (id: string, name: string) =>
    req<{ ok: boolean }>(`/api/categories/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
  deleteCategory: (id: string, month: string) =>
    req<void>(`/api/categories/${id}?month=${month}`, { method: 'DELETE' }),
  setPlanned: (categoryId: string, planned: number, month: string) =>
    req<{ ok: boolean; planned: number }>(`/api/categories/${categoryId}/planned`, {
      method: 'PATCH',
      body: JSON.stringify({ planned, month })
    }),
  setFixedActual: (categoryId: string, actual: number, month: string, accountId?: string) =>
    req<{ ok: boolean; actual: number }>(`/api/categories/${categoryId}/actual`, {
      method: 'PATCH',
      body: JSON.stringify({ actual, month, accountId })
    }),
  copyMonth: (from: string, to: string, keepAmounts?: boolean) =>
    req<{ ok: boolean }>('/api/months/copy', {
      method: 'POST',
      body: JSON.stringify({ from, to, keepAmounts })
    }),

  createAccount: (body: {
    name: string;
    kind: Account['kind'];
    allocation?: number;
    month: string;
  }) => req<Account>('/api/accounts', { method: 'POST', body: JSON.stringify(body) }),
  updateAccount: (id: string, body: { name?: string; kind?: Account['kind']; allocation?: number; month?: string }) =>
    req<{ ok: boolean }>(`/api/accounts/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteAccount: (id: string) => req<void>(`/api/accounts/${id}`, { method: 'DELETE' }),
  setDefaultAccount: (accountId: string | null) =>
    req<{ ok: boolean; accountId: string | null }>('/api/accounts/default', {
      method: 'PATCH',
      body: JSON.stringify({ accountId })
    }),

  households: () => req<{ activeId: string | null; households: HouseholdWithMembers[] }>('/api/households'),
  createHousehold: (name: string, sampleData = false) =>
    req<HouseholdRef>('/api/households', { method: 'POST', body: JSON.stringify({ name, sampleData }) }),
  renameHousehold: (id: string, name: string) =>
    req<{ ok: boolean; name: string }>(`/api/households/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
  setHouseholdCycle: (id: string, cycleStartDay: number) =>
    req<{ ok: boolean; cycleStartDay: number; name: string }>(`/api/households/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ cycleStartDay })
    }),
  removeHouseholdMember: (householdId: string, userId: string) =>
    req<void>(`/api/households/${householdId}/members/${userId}`, { method: 'DELETE' }),
  setMemberRole: (householdId: string, userId: string, role: HouseholdRole) =>
    req<{ ok: boolean; role: HouseholdRole }>(`/api/households/${householdId}/members/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify({ role })
    }),
  deleteHousehold: (householdId: string) =>
    req<void>(`/api/households/${householdId}`, { method: 'DELETE' }),
  leaveHousehold: (householdId: string) =>
    req<{ ok: boolean; activeHouseholdId: string | null }>(`/api/households/${householdId}/leave`, {
      method: 'POST'
    }),
  createInvite: (householdId: string, role: 'editor' | 'viewer' = 'editor') =>
    req<{ token: string; path: string; url: string; expiresAt: string }>(
      `/api/households/${householdId}/invites`,
      { method: 'POST', body: JSON.stringify({ role }) }
    ),
  inviteInfo: (token: string) => req<InviteInfo>(`/api/invites/${encodeURIComponent(token)}`),
  acceptInvite: (token: string) =>
    req<{ ok: boolean; household: { id: string; name: string } }>(
      `/api/invites/${encodeURIComponent(token)}/accept`,
      { method: 'POST' }
    )
};
