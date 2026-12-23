# Dompet Lunara

Budgeting bulanan keluarga sebagai PWA responsif (HP / tablet / PC), dengan data di Postgres.

## Jalankan

```bash
docker compose up --build -d
```

- App: http://localhost:3000
- API: `/api/health`, `/api/state?month=YYYY-MM`, `/api/transactions`, `/api/categories/:id/planned`, `/api/categories/:id/actual`, `/api/accounts`, `/api/months/copy`, `/api/households`, `/api/invites/:token`, `/api/ai/receipt`, `/api/ai/text`
- DB: Postgres eksternal via `DATABASE_URL` di `.env`
- Layanan OCR berjalan sebagai container `ocr` di stack compose yang sama.

## Isi cepat AI (scan struk / tempel teks)

Tombol **Transaksi Baru** (FAB +) memuat kartu isi cepat dengan dua mode:

- **Scan Struk**: ambil foto atau unggah gambar struk. Gambar diperkecil di
  browser, dibaca teksnya oleh **PaddleOCR** (layanan `ocr/`), lalu teks struk
  dikirim ke provider AI untuk menentukan pos anggaran. Jika scan gagal, tombol
  **Coba Lagi** mengulang analisis pada gambar yang sama tanpa memilih file
  ulang.
- **Tempel Teks**: tempel teks dari mana saja (pesan GoFood, notifikasi
  transfer, struk digital, catatan belanja), lalu tekan **Analisa Teks**
  (`POST /api/ai/text` `{"text": "...", "today": "YYYY-MM-DD"}`).

Kedua mode mengisi nominal, pos anggaran, keterangan, dan tanggal di form.
Tanggal dibatasi ke bulan yang sedang dibuka. Tidak ada yang tersimpan sampai
pengguna menekan **Simpan**. Teks dipotong ke 4000 karakter; teks kosong
ditolak dengan `invalid_text`.

Aktifkan dengan variabel env di `.env` (lihat `.env.example`):

- `AI_API_KEY` (wajib; tanpa ini endpoint mengembalikan `ai_not_configured`)
- `AI_MODEL` (default `gpt-4o-mini`)
- `AI_BASE_URL` (default `https://api.openai.com/v1`; bisa diarahkan ke provider
  OpenAI-compatible lain seperti OpenRouter)
- `AI_RATE_LIMIT_MAX` (default `10`) dan `AI_RATE_LIMIT_WINDOW_MS` (default
  `60000`): batas scan per pengguna per jendela waktu; kelebihan mengembalikan
  429 `rate_limited` dengan header `Retry-After`.

Pos anggaran yang ditawarkan ke AI sama dengan pilihan di form transaksi:
kategori pengeluaran harian keluarga.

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
dengan menempel tautan/kode undangan (menjadi anggota). Selama sudah tergabung,
aplikasi tidak mengizinkan membuat keluarga lain atau menerima undangan
keluarga lain; pengguna harus keluar dulu. Dari tab **Rencana → Keluarga →
Kelola**, pengguna bisa mengganti nama keluarga, mengeluarkan anggota (khusus
pemilik), keluar dari keluarga, menghapus keluarga (khusus pemilik; menghapus
seluruh data dan mengeluarkan semua anggota), dan membuat tautan undangan
(berlaku 7 hari, sekali pakai). Jika pemilik keluar dan masih ada anggota lain,
kepemilikan pindah otomatis ke anggota yang paling lama bergabung; pemilik
tunggal tidak bisa keluar tetapi bisa menghapus keluarganya. Setelah keluar
atau menghapus keluarga, pengguna kembali ke layar pilihan buat/gabung
keluarga dan bisa bergabung ke akun/keluarga lain lewat undangan. Anggota
keluarga melihat dan mengubah data yang sama; data antar-keluarga terisolasi.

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
