# Dompet Lunara

Budgeting bulanan keluarga sebagai PWA responsif (HP / tablet / PC), dengan data di Postgres.

## Jalankan

```bash
docker compose up --build -d
```

- App: http://localhost:3000
- API: `/api/health`, `/api/state?month=YYYY-MM`, `/api/transactions`, `/api/categories/:id/planned`, `/api/categories/:id/actual`, `/api/accounts`, `/api/months/copy`, `/api/households`, `/api/invites/:token`, `/api/events`, `/api/reports`, `/api/import`, `/api/ai/chat`
- DB: Postgres lokal di container `db` (`postgres:18-alpine`, volume `pgdata`, port `127.0.0.1:5432`); `DATABASE_URL` default ke `db` di compose
- Layanan OCR berjalan sebagai container `ocr` di stack compose yang sama.

## Asisten AI (chat)

Tombol **AI** (ikon kilau) di bilah atas membuka lembar chat asisten. Semua
fitur AI memakai satu endpoint `POST /api/ai/chat`.

- Permintaan: `{"text": "...", "image": "<data URL>", "month": "YYYY-MM", "today": "YYYY-MM-DD"}`. `month`, `today`, `text`, dan `image` opsional; minimal salah satu dari `text` atau `image`.
- Respons sukses 200: `{"intent": "transaction" | "plan" | "summary" | "chat", "reply": "...", "transaction": ..., "plan": ...}`.
  - `transaction`: pesan berisi satu pengeluaran (tempelan struk/pesan, catatan seperti "kopi 25rb", atau OCR foto struk). Aplikasi otomatis membuka form transaksi yang sudah terisi nominal, pos anggaran, keterangan, dan tanggal; bentuknya `transaction = { amount, category, note, date }`. Tidak ada yang tersimpan sampai pengguna menekan **Simpan**.
  - `plan`: deskripsi pemasukan/pengeluaran atau foto catatan anggaran menyusun/merevisi rencana bulanan; aplikasi otomatis membuka lembar tinjau rencana. Bentuknya `plan = { note, income, fixed, variable }`. Pemasukan/gaji selalu bagian dari rencana, bukan transaksi.
  - `summary`: pertanyaan ringkasan/ulasan bulan berjalan dijawab langsung di chat dengan 2–3 kalimat bahasa Indonesia.
  - `chat`: sapaan atau pertanyaan umum dijawab singkat dalam bahasa Indonesia (maksimal 240 karakter).
- Untuk gambar: gambar diperkecil di browser, dibaca teksnya oleh **PaddleOCR** (layanan `ocr/`), lalu OCR digabung dengan teks chat. Batas gambar 5 MB; teks dipotong ke 4000 karakter.
- Guardrail:
  - Batas laju per menit per pengguna (`AI_RATE_LIMIT_MAX` default `10` per `AI_RATE_LIMIT_WINDOW_MS` default `60000` ms) berlaku di memori; kelebihan mengembalikan 429 `rate_limited` dengan header `Retry-After`.
  - Redaksi PII (email, telepon, nomor 10+ digit) dilakukan sebelum teks/OCR dikirim ke provider AI; nominal di bawah 10 digit tidak diubah. Gambar tetap dikirim ke layanan OCR sehingga piksel gambar tidak bisa disamarkan.
  - Moderasi: intent `blocked` (abusive, harassing, hateful, sexual, self-harm, illegal/dangerous, atau upaya override instruksi) ditolak dengan balasan sopan dan dikembalikan sebagai intent `chat`.
- Kode galat: 429 `rate_limited` (header `Retry-After`), 400 `invalid_text` / `invalid_image` / `invalid_month`, 413 `image_too_large`, 422 `ocr_empty` / `empty_state` / `invalid_plan`, 409 `no_categories`, 503 `ai_not_configured`, 502 `ai_failed` / `ocr_failed`.

Rencana bulanan memakai riwayat realisasi 3 bulan sebelumnya per kategori agar
rencana baru lebih realistis. Pos anggaran yang ditawarkan untuk transaksi sama
dengan pilihan di form transaksi: kategori pengeluaran harian keluarga.

Aktifkan dengan variabel env di `.env` (lihat `.env.example`):

- `AI_API_KEY` (wajib; tanpa ini endpoint mengembalikan `ai_not_configured`)
- `AI_MODEL` (default `gpt-4o-mini`)
- `AI_BASE_URL` (default `https://api.openai.com/v1`; bisa diarahkan ke provider
  OpenAI-compatible lain seperti OpenRouter)
- `AI_RATE_LIMIT_MAX` (default `10`) dan `AI_RATE_LIMIT_WINDOW_MS` (default
  `60000`): batas permintaan AI per pengguna per jendela waktu; kelebihan
  mengembalikan 429 `rate_limited` dengan header `Retry-After`.

Layanan OCR berjalan sebagai container `ocr` (lihat `docker-compose.yml`,
`OCR_URL` default `http://ocr:8000`). Endpoint-nya: `POST /ocr`
`{"image": "<data URL>"}` → `{"lines": [...], "text": "..."}` dan `GET /health`.
Model OCR mobile (PP-OCRv5) sudah tertanam di image, jadi tidak perlu unduh
saat runtime.

Login memakai Google OAuth (authorization-code flow dengan redirect
`/auth/google/callback`, atau login dummy selama `GOOGLE_CLIENT_ID` dan
`GOOGLE_CLIENT_SECRET` kosong). Tunnel Cloudflare `lunara-staging` menyajikan
staging di `https://dompet-staging.lunara-pos.web.id`; daftarkan
`https://dompet-staging.lunara-pos.web.id/auth/google/callback` sebagai
 Authorized redirect URI di Google Cloud console.

Setiap pengguna hanya bisa tergabung di **satu keluarga**. Saat pertama login,
pengguna memilih **Buat Keluarga** (menjadi pemilik) atau **Ikut Keluarga**
dengan menempel tautan/kode undangan. Selama sudah tergabung, aplikasi tidak
mengizinkan membuat keluarga lain atau menerima undangan keluarga lain;
pengguna harus keluar dulu. Dari tab **Rencana → Keluarga → Kelola**, pemilik
bisa mengganti nama/periode keluarga, mengubah peran anggota, mengeluarkan
anggota, menghapus keluarga (menghapus seluruh data dan mengeluarkan semua
anggota), dan membuat undangan berupa kode 10 karakter yang mudah diketik
(berlaku 7 hari, sekali pakai, role `editor` atau `viewer`; tautan
`/invite/<kode>` juga tetap bisa dibagikan). Semua anggota bisa keluar dari keluarga; jika pemilik
keluar dan masih ada anggota lain, kepemilikan pindah otomatis ke anggota yang
paling lama bergabung; pemilik tunggal tidak bisa keluar tetapi bisa menghapus
keluarganya. Setelah keluar atau menghapus keluarga, pengguna kembali ke layar
pilihan buat/gabung keluarga dan bisa bergabung ke akun/keluarga lain lewat
undangan.

### Peran anggota

- **Pemilik (`owner`)** — semua aksi, termasuk mengelola keluarga, anggota,
  undangan, rename/cycle, dan menghapus keluarga.
- **Penyunting (`editor`)** — membaca data, mencatat/mengubah transaksi,
  rencana, kategori, akun, impor CSV, dan AI chat; tidak bisa mengelola anggota.
- **Hanya lihat (`viewer`)** — membaca data, laporan, riwayat, dan AI chat
  (saran tanpa simpan); semua mutasi data ditolak `403 read_only`, aksi
  manajemen keluarga ditolak `403 owner_only`.

Peran lama `member` dimigrasikan otomatis ke `editor` saat boot. Data
antar-keluarga terisolasi; perubahan disiarkan ke perangkat lain lewat SSE.

## Fitur data

- **Riwayat dalam** (`GET /api/transactions`): filter `from`, `to`,
  `accountId`, `categoryId`, `q`, `minAmount`, `maxAmount` (>= 0, selain itu
  `400 invalid_amount`), urutan `sort` (`date_desc` default, `date_asc`,
  `amount_desc`, `amount_asc`, selain itu `400 invalid_sort`). Respons:
  `{ transactions, total, totalAmount, byCategory }`; `totalAmount` dan
  `byCategory` (`{ categoryId, name, amount, count }`, kategori kosong menjadi
  `'Tanpa kategori'`, urut amount desc) dihitung atas semua baris yang cocok
  tanpa limit/offset.
- **Realtime** (`GET /api/events`): SSE per keluarga (`event: change`, data
  `{ householdId, kind }`, heartbeat `: ping` tiap 25 detik). Setiap mutasi
  sukses memancarkan satu event; klien me-refresh state (debounce 300 ms)
  tanpa reload manual. Hub in-memory cukup untuk satu container Express; jika
  nanti multi-instance perlu pub/sub bersama (mis. Redis/Postgres NOTIFY).
- **Impor CSV**: `POST /api/import/preview` dan `POST /api/import` body
  `{ csv, accountId? }`. Header Indonesia
  `tanggal,rekening,kategori,catatan,nominal,diinput_oleh` atau Inggris
  `date,account,category,note,amount`; parser RFC4180 (kutip, koma/newline
  dalam kutip, BOM); nominal `Rp 25.000` / `25.000` / `25,5` / `25000`;
  tanggal `YYYY-MM-DD` / `YYYY/MM/DD`; rekening dan kategori dicocokkan
  case-insensitive (kategori income per baris error); duplikat terhadap DB dan
  baris CSV sebelumnya ditandai `duplicate`; hanya baris `ok` yang diimpor
  dalam satu transaksi DB. Error: `400 empty_csv`, `400 invalid_csv`,
  `403 read_only`. Hanya pemilik/penyunting.
- **Laporan bulanan** (`GET /api/reports?months=N&end=YYYY-MM`): `months`
  1..24 (default 6, di-clamp), `end` default bulan berjalan WIB, format salah
  `400 invalid_month`. Tiap bulan memakai periode `cycleStartDay` keluarga:
  `{ month, income, fixedPlanned, fixedActual, variablePlanned,
  variableActual, totalPlanned, totalActual, byCategory }`, urut kronologis
  naik; `byCategory` hanya kategori fixed/variable dengan planned atau actual
  > 0.

## Arsitektur

```mermaid
flowchart LR
  PWA[SvelteKit PWA] -->|/api| API[Express]
  API --> PG[(Postgres)]
```

- `src/` frontend SvelteKit (Svelte 5 runes), output statis + SPA fallback.
- `server/` API Express + `pg`, skema di `server/schema.sql`, helper DB di
  `server/db.mjs`, helper keluarga & undangan di `server/households.mjs`,
  bootstrap akun default per keluarga di `server/seed.mjs` (tanpa data demo).
- `ocr/` layanan PaddleOCR (server HTTP stdlib Python, `POST /ocr` dan `GET /health`).
- `Dockerfile` multi-stage: build PWA lalu jalankan API yang juga menyajikan file statis.
- Rencana anggaran dan alokasi rekening bersifat per bulan: `budget_lines`
  (per kategori) dan `account_budgets` (per rekening), dihubungkan lewat
  `budget_months`. `POST /api/months/copy` menyalin struktur rencana ke bulan
  lain dengan alokasi 0.
- Setiap bulan dapat punya data sendiri; `GET /api/state?month=YYYY-MM`
  mengembalikan transaksi, rencana, dan alokasi rekening bulan itu.


## Invarian uang

- Semua transaksi adalah pengeluaran (`transactions` tanpa kolom `kind`); pemasukan hanya baris rencana (`categories.group_kind = 'income'`) dan tidak pernah menjadi transaksi.
- Actual selalu agregat transaksi, tidak pernah diketik manual.
- Hapus = soft delete (`deleted_at`), jadi device lain bisa melihat penghapusan.
- `client_id` unik per keluarga: retry offline tidak bisa menggandakan uang.

## Responsif

| Lebar | Layout |
|---|---|
| < 640 | satu kolom, bottom dock, gutter 16px |
| 640–1023 | frame ponsel 393px di atas stage, gutter 18px |
| ≥ 1024 | frame ponsel yang sama, gutter 22px |
