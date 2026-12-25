# AGENTS.md

Panduan agen coding di repo ini. Bahasa UI: Indonesia. Kode dan komentar: Inggris.

> **Baca `DESIGN.md` sebelum mengubah tampilan apa pun.** Itu sumber kebenaran
> untuk warna, tipografi, spacing, radius, elevasi, dan komponen.

## Cara kerja agen

- **Pertanyaan ≠ perintah kerja.** Kalau user bertanya ("kenapa…", "apa itu…"),
  jawab dari 2–3 file/query yang relevan lalu berhenti; jangan masuk mode
  investigasi, jangan ubah kode, jangan jalankan check/build.
- **Query struktural lewat codebase-memory MCP** (proyek `data-home-budget-pwa`),
  bukan `grep`/`read` berantai:
  - "di mana X" → `search_graph --query X` / `--name-pattern '^X$'`
  - "siapa memanggil X / X manggil apa" → `trace_path X --direction inbound|outbound`
  - "isi file ini" → `get_file_outline`; perubahan → `detect_changes`
  - `read`/`grep` tetap untuk isi implementasi, konfigurasi, `.env`, dan teks.
- **Jangan menebak.** Verifikasi simbol/route yang disebut sebelum mengklaim;
  berhenti saat jawaban sudah cukup.
- **Perubahan kode:** kumpulkan edit, verifikasi sekali setelah edit terakhir,
  bukan di tengah. Setelah perubahan: `npm run check`, `npm run build`,
  `docker compose up -d --build`. Tidak ada test suite; jangan buka browser.
  Edge case yang disebut user wajib dijalankan eksplisit.
- **Commit** langsung di-push ke `origin` (`.githooks/post-commit`; aktifkan
  sekali dengan `git config core.hooksPath .githooks`). Jangan biarkan commit
  tertahan lokal.

## What this is

`Dompet Keluarga` — budget PWA keluarga: amplop bulanan (income / fixed /
variable), input transaksi cepat, rencana per kategori.

- Frontend: SvelteKit + Svelte 5 runes, TypeScript, static adapter (SPA).
- API: Express + `pg` di `server/`, juga menyajikan SPA hasil build.
- DB: Postgres lokal (container `db`, `postgres:18-alpine`, volume `pgdata`)
  via `DATABASE_URL`. User maksimal di satu household; semua data di-scope oleh
  `household_id`.

## Commands

Run dari root repo.

| Command | Purpose |
|---|---|
| `npm run check` | `svelte-kit sync` + `svelte-check` (types, a11y) |
| `npm run build` | static build ke `build/` |
| `npm run dev` | Vite dev server |
| `npm run preview` | serve build produksi |
| `docker compose up -d --build` | stack app di :3000 pakai DB di `.env` |

## Layout

| Path | Isi |
|---|---|
| `src/app.css` | Design tokens + global primitives. |
| `src/routes/+layout.svelte` | Auth gate (login vs app). |
| `src/routes/+page.svelte` | Composition root: tab, sheet, view. |
| `src/routes/styles/` | Style per surface (`index.css` mengimpor semuanya). |
| `src/routes/login/`, `src/routes/invite/[token]/` | Login, terima undangan. |
| `src/lib/types.ts`, `budget.ts`, `money.ts` | Tipe domain, math uang murni, format IDR/tanggal/bulan. |
| `src/lib/image.ts`, `amountInput.ts` | Kompres foto struk; formatter input nominal. |
| `src/lib/stores/*.svelte.ts` | State klien (budget, toast, confirm, auth, network, pwa). |
| `src/lib/api.ts` | Wrapper HTTP API bertipe. |
| `src/lib/components/` | Shell + shared (`AppHeader`, `TabBar`, `Toast`, `BottomSheet`, `ConfirmSheet`), `views/` (Home, Accounts, Plan, Onboarding), `sheets/` (satu komponen per bottom sheet). |
| `server/index.mjs` | Bootstrap: mount router, static, fallback, start. |
| `server/db.mjs`, `auth.mjs` | Query helpers (termasuk `ensureBudgetMonth`, `upsertBudgetLine`) dan auth/session. |
| `server/households.mjs` | Membership, `requireHousehold`, route household/invite. |
| `server/routes/` | `auth.mjs`, `state.mjs`, `plan.mjs`, `accounts.mjs`, `ai.mjs`. |
| `server/schema.sql`, `seed.mjs` | Schema idempotent tiap boot; seed akun default `Tunai`. |
| `ocr/` | Service PaddleOCR (`POST /ocr`, `GET /health`) untuk scan struk AI. |

## Money invariants (jangan dilanggar)

- Semua transaksi adalah **expense**. Income adalah kategori rencana
  (`group_kind = 'income'`) dengan planned amount, bukan transaksi. Transfer
  dan tabungan tidak dimodelkan; baris lama di-soft-delete oleh migrasi.
- Actuals selalu agregasi transaksi, tidak pernah diketik manual. "Terbayar"
  fixed-line = satu transaksi expense yang diganti via
  `PATCH /api/categories/:id/actual`; actual akun = agregasi transaksi akun itu.
- Delete = soft delete (`deleted_at`); device lain harus bisa melihatnya.
- `client_id` unik per household transaksi; POST idempoten pada
  `(household_id, client_id)` sehingga retry offline tidak double-count.
- `accounts[].balance` per bulan: negatif dari total expense bulan itu pada
  akun; UI menampilkan pemakaian sebagai nilai positif (`-balance`). Tidak ada
  opening balance atau carry-over.

## Conventions

- Money math di `src/lib/budget.ts` sebagai fungsi murni; komponen hanya render.
- Jangan hardcode warna/spacing/radius: pakai token `src/app.css` (`--fg`,
  `--surface-warm`, `--radius-lg`, `--space-4`, …) sesuai `DESIGN.md`.
- Warna status (`--success`, `--warning`, `--danger`) hanya untuk state budget
  dan selalu ditemani teks, bukan dekorasi/aksen.
- Mobile-first: shell 393px; `@media (min-width: 640px)` jadi bingkai ponsel di
  atas stage. Tab di bottom bar (Ringkasan / Kantong / Rencana) + tombol + biru.
- Jaga app generik: jangan masukkan nama orang/keluarga/anak ke route, label,
  atau seed.
- HTML semantik + a11y: label input, `aria-current` nav aktif,
  `role="progressbar"` + value di bar budget. Angka sejajar pakai `.money`.

## Household & auth

- Single-family: unique index `household_members.user_id` — user hanya owner
  atau member dari tepat satu household. Tidak ada switching household.
- Login baru tanpa household: `GET /api/state` → `{ household: null }`, UI
  onboarding, write → 409 `no_household`.
- `POST /api/households` membuat household + akun `Tunai` (409
  `already_in_household` jika sudah punya). `GET /api/households` mengembalikan
  household tunggal (atau list kosong); `PATCH /api/households/:id` rename.
- Invite one-time 7 hari; `GET /api/invites/:token` publik; `POST
  /api/invites/:token/accept` hanya jika belum punya household (409
  `already_in_household`, invite tidak hangus).
- Owner hapus member via `DELETE /api/households/:id/members/:userId`; member
  keluar via `POST /api/households/:id/leave`. Owner keluar → member paling awal
  dipromosikan; owner tunggal tidak bisa keluar (409). Owner bisa hapus permanen
  household + semua data via `DELETE /api/households/:id` (cascade; semua member
  kembali ke onboarding).
- Login Google-only, OAuth authorization-code + PKCE:
  `/api/auth/google/start` → Google → `/auth/google/callback`. Set
  `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` di `.env` (lihat `.env.example`);
  redirect URI dari origin request (atau `GOOGLE_REDIRECT_URI`) harus sama persis
  dengan Authorized redirect URI di Google Cloud (staging:
  `https://dompet-staging.lunara-pos.web.id/auth/google/callback`). Tanpa
  kredensial Google, login fallback ke dummy; dengan satu kredensial saja muncul
  hint konfigurasi. Set `COOKIE_SECURE=1` di belakang HTTPS (otomatis jika
  `x-forwarded-proto: https`). Origin staging juga harus ada di authorized
  JavaScript origins OAuth client jika memakai Google API sisi browser.
- Semua `/api/*` data route wajib session cookie + membership (`requireUser` /
  `requireHousehold`); hanya `/api/health`, `/api/auth/*`,
  `/auth/google/callback`, dan `GET /api/invites/:token` yang terbuka.

## Data & schema

- Isolasi data: semua route data pakai `requireHousehold(pool)` dan filter/tulis
  dengan `req.household.id`. Jangan query `accounts`, `categories`,
  `transactions`, `budget_months` tanpa scope household. Child rows
  (`budget_lines`, `account_budgets`) di-scope via parent dan divalidasi saat write.
- `seed.mjs` hanya memastikan akun default `Tunai`; household baru mulai kosong.
  `POST /api/households` dengan `sampleData: true` (checkbox onboarding,
  default mati) mengisi data contoh lengkap: multi rekening, kategori, rencana,
  alokasi akun, dan transaksi bulan berjalan.
- Plan lines & account envelopes per bulan: `budget_lines` (per kategori,
  `planned`) dan `account_budgets` (per akun, `allocation`) join lewat
  `budget_months`. `GET /api/state?month=YYYY-MM` mengembalikan data per bulan.
- `server/schema.sql` memigrasikan DB lama (baris unscoped → legacy household,
  membership ganda didedupe, orphan household kosong dihapus). Jangan hapus jalur
  migrasi ini selama deployment lama masih ada.
- Tabel/kolom retired (`kantongs`, `kantong_logs`, `kantong_budgets`,
  `item_templates`, `budget_lines.rollover`, `transactions.item_template_id`,
  `transactions.qty`, `transactions.unit_price`, `budget_months.status`,
  `v_month_spend`, `transactions.kind`, `transactions.counter_account_id`,
  `transactions.created_by`, `households.currency`, `households.created_by`,
  `accounts.opening_balance`) di-drop di blok cleanup akhir `schema.sql`; jangan
  ditulis/dibaca lagi.

## AI & OCR

- `POST /api/ai/chat` is the only AI endpoint (unified
  transaction/plan/summary/chat). In-memory per-minute rate limit per user
  (`AI_RATE_LIMIT_MAX` default 10 per `AI_RATE_LIMIT_WINDOW_MS` default 60000
  ms); excess returns 429 `rate_limited` with `Retry-After`. PII (email, phone,
  10+ digit numbers) is redacted from text/OCR text before AI calls (image
  pixels still go to OCR). Moderation intent `blocked` is returned as `chat`
  with a polite refusal. OCR: `OCR_URL` (default `http://ocr:8000`). AI provider
  OpenAI-compatible via `AI_API_KEY`, `AI_MODEL`, `AI_BASE_URL`.
