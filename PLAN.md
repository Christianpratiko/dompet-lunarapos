# Rencana Fitur — Dompet Keluarga

Status: rancangan, belum diimplementasikan/divalidasi. Lima fitur dalam satu batch:
pencarian riwayat dalam, sinkronisasi realtime multi-perangkat, impor CSV, laporan
bulanan + perbandingan, dan peran anggota lebih rinci.

> Catatan worktree: sesi sebelumnya sempat mulai implementasi lalu dibatalkan. Ada
> perubahan belum di-commit (lihat `git status`) dari percobaan itu — tinjau atau
> kembalikan dulu (`git checkout -- <file>` / `git clean`) sebelum eksekusi rencana
> ini. Kontrak di bawah adalah sumber kebenaran; jangan bergantung pada diff lama.

## Prinsip yang wajib dipegang

- Patuhi `AGENTS.md`: semua transaksi = expense, soft delete, `client_id` unik per
  household, isolasi `household_id`, math uang murni di `src/lib/budget.ts`, UI
  Indonesia, kode Inggris, token CSS dari `src/app.css`, baca `DESIGN.md` sebelum
  menyentuh tampilan.
- Perubahan skema hanya idempotent di `server/schema.sql`; jangan hapus jalur
  migrasi lama.
- Setelah semua edit: `npm run check`, `npm run build`, `docker compose up -d --build`,
  lalu uji endpoint baru dengan `curl` (edge case di bawah) sebelum push.

## Kontrak bersama (ditetapkan sebelum slice dimulai)

Tipe di `src/lib/types.ts` dan wrapper di `src/lib/api.ts` ditulis sekali sebagai
prasyarat bersama (atau dimiliki satu agen) sebelum slice frontend berjalan:

- `HouseholdRole = 'owner' | 'editor' | 'viewer'`
- `HistoryQuery` + `minAmount?`, `maxAmount?`, `sort?: HistorySort`
- `HistoryResponse { transactions, total, totalAmount, byCategory: HistoryCategoryTotal[] }`
- `ReportsResponse { end: string, months: MonthReport[] }`
- `ImportPreview`, `ImportRow`, `ImportResult`
- `api.history` (bentuk respons baru), `api.reports`, `api.importPreview`,
  `api.importCommit`, `api.setMemberRole`
- Pemetaan error baru di `errorFromResponse`: `read_only`, `forbidden`,
  `invalid_role`, `invalid_amount`, `invalid_csv`, `empty_csv`, `invalid_sort`.

### 1. Pencarian & filter riwayat lebih dalam

**Backend** — perluas `GET /api/transactions` di `server/routes/plan.mjs`:
- Parameter baru: `minAmount`, `maxAmount` (≥ 0, selain itu 400 `invalid_amount`),
  `sort` ∈ `date_desc` (default) | `date_asc` | `amount_desc` | `amount_asc`
  (selain itu 400 `invalid_sort`).
- Respons tambah `totalAmount` dan `byCategory` dihitung atas **semua** baris yang
  cocok filter (tanpa limit/offset); kategori null dikelompokkan `'Tanpa kategori'`;
  urut amount desc. `byCategory` berisi `{categoryId, name, amount, count}`.

**Frontend** — `src/routes/(app)/riwayat/+page.svelte` + style:
- Filter nominal min/max; pilihan urutan; ringkasan total + jumlah transaksi;
  daftar ringkas per kategori (`byCategory`) yang bisa diklik untuk mengisi filter
  kategori.
- Pertahankan pencarian debounce, paginasi, refresh setelah mutasi yang ada.
- A11y: label tiap input.

**Edge case uji:** min > max (hasil kosong, bukan error), nominal Rp berformat,
kombinasi filter + pencarian + sort + halaman, transaksi soft-deleted tidak ikut.

### 2. Sinkronisasi realtime multi-perangkat

**Backend:**
- `server/events.mjs`: hub in-memory `Map<householdId, Set<res>>` dengan `subscribe`
  dan `publish(householdId, kind)`; heartbeat `: ping\n\n` tiap 25 detik; bersihkan
  listener saat koneksi tutup.
- `GET /api/events` (session + membership, `requireHousehold`): SSE
  `text/event-stream`, header `Cache-Control: no-cache`, `Connection: keep-alive`,
  `X-Accel-Buffering: no`. Event `change` dengan data
  `{"householdId":"...","kind":"..."}` dipancarkan setelah setiap mutasi sukses
  (transaksi, kategori/rencana, akun, household/member, impor) — satu publish per
  request sukses, hanya jika status 2xx.
- Satu container Express, jadi in-memory cukup; dokumentasikan batasan jika nanti
  multi-instance.

**Frontend:**
- `src/lib/stores/realtime.svelte.ts`: `EventSource('/api/events')`, dengarkan
  `change`, debounce ~300 ms, panggil `load(budget.state.month, { quiet: true })`.
- Mulai koneksi di `src/routes/(app)/+layout.svelte` saat state sudah load dan
  household ada; tutup saat destroy/logout. Jangan reload saat outbox sedang flush.
- Hindari loop publish→reload→publish; reload hanya membaca (`GET /state`).

**Edge case uji:** dua browser/perangkat (atau curl + browser) — buat transaksi di
satu, perangkat kedua ter-refresh tanpa reload manual; logout menutup stream;
koneksi putus tersambung ulang (perilaku bawaan EventSource).

### 3. Impor CSV/statement rekening

**Backend** — `server/routes/import.mjs` (factory `importRouter(pool)`), body limit
khusus ~1 MB:
- `POST /api/import/preview { csv, accountId? }` → `ImportPreview`.
- `POST /api/import { csv, accountId? }` → `ImportResult`.
- Parser CSV RFC4180 sederhana (kutip ganda, newline dalam kutip, BOM). Header
  Indonesia (`tanggal,rekening,kategori,catatan,nominal,diinput_oleh`) atau Inggris
  (`date,account,category,note,amount`). 400 `empty_csv` jika tanpa baris data,
  400 `invalid_csv` jika header tak dikenali.
- Nominal: dukung `Rp 25.000`, `25.000`, `25,5`, `25000`. Tanggal: `YYYY-MM-DD` dan
  `YYYY/MM/DD`.
- Rekening: cocokkan nama case-insensitive dengan akun aktif household; `accountId`
  menjadi fallback bila kolom rekening kosong/tidak cocok; tidak dikenal → baris
  `error`. Kategori: cocok case-insensitive dengan kategori non-archived; kosong/
  tidak dikenal → `categoryId = null` (baris tetap `ok`); kategori income → `error`.
- Duplikat: transaksi non-deleted dengan `(occurred_on, amount, account_id,
  lower(coalesce(note,'')), category_id)` sama, atau sama dengan baris sebelumnya di
  CSV yang sama → `duplicate`, tidak diimpor.
- Commit hanya baris `ok`, dalam satu transaksi DB, `client_id` uuid uuid baru,
  `created_by = req.user.id`, `created_at` default. `skipped = total - imported`.
- Role: hanya owner/editor; viewer 403 `read_only`.

**Frontend** — route baru `src/routes/(app)/impor/+page.svelte`:
- Textarea tempel CSV atau input file (baca via FileReader), opsional pilih rekening
  default.
- Tombol "Pratinjau" → tabel baris (baris, tanggal, rekening, kategori, catatan,
  nominal, status + alasan) dan ringkasan; tombol "Impor N baris" → commit, toast
  sukses, `load(budget.state.month, { quiet: true })`, tampilkan hasil.
- Jelaskan format CSV yang diterima. Tautan dari `AccountsView.svelte`.

**Edge case uji:** CSV ekspor sendiri diimpor ulang → semua `duplicate`; kutip dan
koma dalam catatan; nominal `Rp`; rekening tak dikenal; kategori income; CSV kosong;
header salah; viewer ditolak.

### 4. Laporan bulanan & perbandingan multi-bulan

**Backend** — `server/routes/reports.mjs` (factory `reportsRouter(pool)`, mount di
`server/index.mjs`):
- `GET /api/reports?months=N&end=YYYY-MM`; `months` 1..24 (default 6), `end` default
  bulan berjalan WIB. 400 `invalid_month` untuk format salah.
- Per bulan: periode aktual memakai `periodRange(month, household.cycleStartDay)`;
  planned dari `budget_lines` bulan itu + `monthStart(month)`.
- `MonthReport`: `{ month, income, fixedPlanned, fixedActual, variablePlanned,
  variableActual, totalPlanned, totalActual, byCategory }`; `byCategory` hanya
  kategori fixed/variable yang punya planned > 0 atau actual > 0 di periode itu.
  Urut kronologis naik.

**Frontend** — route baru `src/routes/(app)/laporan/+page.svelte`:
- Pemilih rentang 3/6/12 bulan; ringkasan bulan berjalan (income, planned, actual,
  sisa/over dengan `--success/--danger` + teks); grafik batang planned vs actual per
  bulan (HTML/CSS murni, tanpa library); perbandingan naik/turun antar bulan; rincian
  per kategori bulan terpilih; tombol unduh CSV rentang terpilih via
  `api.downloadExport`.
- Tautan dari `PlanView.svelte`.

**Edge case uji:** household dengan cycle_start_day ≠ 1 (transaksi di awal bulan
masuk periode yang benar), bulan tanpa data (nol, bukan error), `months` di luar
rentang di-clamp/di-400, kategori income tidak masuk `byCategory` tapi masuk income.

### 5. Peran izin lebih rinci

**Model peran:** `owner` | `editor` | `viewer` (migrasi `member` → `editor`).

| Kemampuan | owner | editor | viewer |
|---|---|---|---|
| Lihat data (state, history, reports) | ✅ | ✅ | ✅ |
| Transaksi, rencana, kategori, akun, bulan, impor | ✅ | ✅ | ❌ 403 `read_only` |
| AI chat (saran, tanpa simpan) | ✅ | ✅ | ✅ |
| Keluar household | ✅ (kecuali anggota tunggal) | ✅ | ✅ |
| Undang, rename/cycle, ubah peran, hapus anggota | ✅ | ❌ `owner_only` | ❌ `owner_only` |
| Hapus household | ✅ | ❌ | ❌ |

**Backend:**
- `server/schema.sql` idempotent: drop check lama `household_members_role_check`,
  `update household_members set role='editor' where role='member'`, tambah check
  `('owner','editor','viewer')`. `household_invites` tambah kolom `role text not
  null default 'editor' check (role in ('editor','viewer'))`.
- `server/households.mjs`: `requireHousehold` sudah mengisi `req.household.role`;
  tambah middleware `requireEditor` (viewer → 403 `read_only`); pasang di semua route
  mutasi data di `plan.mjs`, `accounts.mjs`, `import.mjs`; `requireOwner` untuk aksi
  manajemen keluarga. Rename/cycle jadi owner-only.
- `PATCH /api/households/:id/members/:userId { role: 'editor'|'viewer' }` owner-only;
  tolak target owner `400 cannot_change_owner`, role lain `400 invalid_role`.
- `POST /api/households/:id/invites` terima body opsional `{ role }` (default
  `editor`); `accept` memakai role undangan.
- `GET /api/households` dan `GET /api/state` mengembalikan role terbaru.

**Frontend:**
- Guard di store budget: semua fungsi mutasi menolak lebih awal untuk viewer dengan
  pesan `Peran Anda hanya bisa melihat data.`
- `+layout.svelte`: sembunyikan/tombol "+ transaksi" nonaktif untuk viewer, tampilkan
  indikator "Hanya lihat".
- Komponen dengan aksi mutasi (view, sheet edit/hapus) menonaktifkan aksi bagi viewer.
- `FamilySheet.svelte`: tampilkan label peran (Pemilik / Penyunting / Hanya lihat);
  owner dapat mengubah peran anggota non-owner via `api.setMemberRole` dan refresh
  daftar; owner tidak bisa diubah; viewer tetap bisa keluar.
- Pesan error `read_only` sudah dipetakan di `api.ts`.

**Edge case uji:** viewer mencoba POST/PATCH/DELETE langsung via curl → 403
`read_only`; editor mencoba kelola member → 403 `owner_only`; owner mengubah
editor ↔ viewer; owner keluar → promosi owner paling awal tetap jadi `owner`;
invite role viewer menghasilkan anggota viewer; migrasi DB lama dengan role `member`
menjadi `editor` tanpa merusak data.

## Pembagian kerja (bila didelegasikan ke subagen)

Kontrak di bagian atas ditulis lebih dulu oleh pemilik integrasi (parent).

1. **BackendFeatures** — `server/**` + `README.md`: seluruh backend 5 fitur
   (`schema.sql`, `households.mjs`, `routes/plan.mjs`, `routes/accounts.mjs`,
   `routes/state.mjs`, modul baru `events.mjs`, `routes/reports.mjs`,
   `routes/import.mjs`, `index.mjs`). Tidak menyentuh `src/**`.
2. **FrontendPages** — riwayat, `laporan`, `impor`, style, tautan di PlanView /
   AccountsView; hanya file route & style terkait.
3. **FrontendRealtimeRoles** — store realtime, `+layout.svelte`, `FamilySheet`,
   guard store budget, penonaktifan aksi viewer. Tidak menyentuh file milik
   FrontendPages atau `server/**`.

File yang dimiliki bersama tidak boleh diedit dua agen sekaligus: `api.ts` &
`types.ts` hanya parent; `+layout.svelte` hanya agen realtime/role.

## Urutan verifikasi akhir

1. `npm run check` — tanpa error tipe/a11y.
2. `npm run build` — build statis sukses.
3. `docker compose up -d --build` — stack naik, migrasi schema jalan (cek log).
4. Uji API dengan session cookie: history filter/sort/byCategory; reports periode
   cycle_start_day; import preview/commit + ulang (duplikat); SSE `/api/events`
   menerima `change` saat transaksi dibuat; role matrix owner/editor/viewer.
5. Uji UI: riwayat dalam, laporan, impor, reload otomatis antar-tab/perangkat,
   tampilan viewer read-only di 393px.
6. Update `README.md` (API baru + peran) dan commit lalu push ke `origin`.
