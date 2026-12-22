import type {
  Account,
  Category,
  CategoryGroup,
  HouseholdRef,
  HouseholdWithMembers,
  InviteInfo,
  ReceiptSuggestion,
  Transaction
} from './types';
import { trackRequest } from './stores/network.svelte';

interface StateResponse {
  month: string;
  household: HouseholdRef | null;
  /** The signed-in user's preferred account for new transactions, if any. */
  defaultAccountId: string | null;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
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
      throw new Error('Tidak dapat terhubung ke server. Periksa koneksi.');
    }
    if (!res.ok) {
      let code = '';
      try {
        const body = (await res.json()) as { error?: unknown };
        if (typeof body?.error === 'string') code = body.error;
      } catch {
        // Non-JSON error response; fall through to status-based messages.
      }
      if (res.status === 401) throw new Error('Sesi berakhir. Silakan masuk lagi.');
      if (code === 'already_in_household') {
        throw new Error('Anda sudah tergabung di satu keluarga. Keluar dulu untuk bergabung ke keluarga lain.');
      }
      if (code === 'cannot_leave_only_member') {
        throw new Error('Pemilik tunggal tidak bisa keluar dari keluarga.');
      }
      if (code === 'owner_only') throw new Error('Hanya pemilik keluarga yang bisa melakukan ini.');
      if (code === 'invite_used') throw new Error('Undangan ini sudah pernah dipakai.');
      if (code === 'invite_expired') throw new Error('Undangan sudah kedaluwarsa.');
      if (code === 'invite_not_found') throw new Error('Undangan tidak ditemukan.');
      if (code === 'no_household') throw new Error('Buat atau gabung keluarga terlebih dahulu.');
      if (code === 'ai_not_configured') throw new Error('Fitur AI belum dikonfigurasi di server.');
      if (code === 'ai_failed') throw new Error('Gagal menganalisis gambar. Coba lagi.');
      if (code === 'ocr_failed') throw new Error('Layanan OCR sedang bermasalah. Coba lagi.');
      if (code === 'ocr_empty') throw new Error('Teks struk tidak terbaca. Coba foto ulang dengan lebih jelas.');
      if (code === 'no_categories') throw new Error('Buat pos anggaran di Rencana dulu sebelum memakai AI.');
      if (code === 'rate_limited' || res.status === 429) throw new Error('Terlalu banyak scan. Coba lagi sebentar lagi.');
      if (code === 'invalid_image') throw new Error('Gambar tidak valid. Gunakan foto JPG, PNG, atau WebP.');
      if (code === 'invalid_text') throw new Error('Teks kosong. Tempel struk, pesan, atau catatan pengeluaran.');
      if (code === 'image_too_large' || res.status === 413) throw new Error('Ukuran gambar terlalu besar.');
      if (res.status === 404) throw new Error('Data tidak ditemukan.');
      if (res.status >= 500) throw new Error('Server sedang bermasalah. Coba lagi.');
      throw new Error('Permintaan tidak valid.');
    }
    return (res.status === 204 ? undefined : await res.json()) as T;
  });
}

export const api = {
  state: (month: string) => req<StateResponse>(`/api/state?month=${month}`),

  scanReceipt: (body: { image: string; today: string }) =>
    req<ReceiptSuggestion>('/api/ai/receipt', { method: 'POST', body: JSON.stringify(body) }),
  analyzeText: (body: { text: string; today: string }) =>
    req<ReceiptSuggestion>('/api/ai/text', { method: 'POST', body: JSON.stringify(body) }),
  createTx: (body: Record<string, unknown>) =>
    req<Transaction>('/api/transactions', { method: 'POST', body: JSON.stringify(body) }),
  deleteTx: (id: string) => req<void>(`/api/transactions/${id}`, { method: 'DELETE' }),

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
  copyMonth: (from: string, to: string) =>
    req<{ ok: boolean }>('/api/months/copy', { method: 'POST', body: JSON.stringify({ from, to }) }),

  createAccount: (body: {
    name: string;
    kind: Account['kind'];
    openingBalance?: number;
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
  createHousehold: (name: string) =>
    req<HouseholdRef>('/api/households', { method: 'POST', body: JSON.stringify({ name }) }),
  renameHousehold: (id: string, name: string) =>
    req<{ ok: boolean; name: string }>(`/api/households/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
  removeHouseholdMember: (householdId: string, userId: string) =>
    req<void>(`/api/households/${householdId}/members/${userId}`, { method: 'DELETE' }),
  deleteHousehold: (householdId: string) =>
    req<void>(`/api/households/${householdId}`, { method: 'DELETE' }),
  leaveHousehold: (householdId: string) =>
    req<{ ok: boolean; activeHouseholdId: string | null }>(`/api/households/${householdId}/leave`, {
      method: 'POST'
    }),
  createInvite: (householdId: string) =>
    req<{ token: string; path: string; url: string; expiresAt: string }>(
      `/api/households/${householdId}/invites`,
      { method: 'POST' }
    ),
  inviteInfo: (token: string) => req<InviteInfo>(`/api/invites/${encodeURIComponent(token)}`),
  acceptInvite: (token: string) =>
    req<{ ok: boolean; household: { id: string; name: string } }>(
      `/api/invites/${encodeURIComponent(token)}/accept`,
      { method: 'POST' }
    )
};
