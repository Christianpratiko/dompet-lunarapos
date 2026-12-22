# Dompet Keluarga

Budgeting bulanan keluarga sebagai PWA responsif (HP / tablet / PC), dengan data di Postgres.

## Jalankan

```bash
docker compose up --build -d
```

- App: http://localhost:3000
- API: `/api/health`, `/api/state?month=YYYY-MM`, `/api/transactions`, `/api/categories/:id/planned`, `/api/households`, `/api/invites/:token`, `/api/ai/receipt`
- DB: Postgres eksternal via `DATABASE_URL` di `.env`

## Scan struk AI

Tombol **Transaksi Baru** (FAB +) memuat kartu **Scan Struk AI**: ambil foto
atau unggah gambar struk, lalu AI mengisi nominal, pos anggaran, keterangan, dan
tanggal di form. Tidak ada yang tersimpan sampai pengguna menekan **Simpan**.
Gambar diperkecil di browser, dibaca teksnya oleh **PaddleOCR** (layanan
`ocr/`), lalu teks struk dikirim ke provider AI untuk menentukan pos anggaran.
Jika scan gagal, tombol **Coba Scan Lagi** mengulang analisis pada gambar yang
sama tanpa memilih file ulang.

Aktifkan dengan variabel env di `.env` (lihat `.env.example`):

- `AI_API_KEY` (wajib; tanpa ini endpoint mengembalikan `ai_not_configured`)
- `AI_MODEL` (default `gpt-4o-mini`)
- `AI_BASE_URL` (default `https://api.openai.com/v1`; bisa diarahkan ke provider
  OpenAI-compatible lain seperti OpenRouter)

Pos anggaran yang ditawarkan ke AI sama dengan pilihan di form transaksi:
kategori variabel keluarga dan kantong (global atau per barang).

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
- `server/` API Express + `pg`, skema di `server/schema.sql`, helper keluarga
  & undangan di `server/households.mjs`, bootstrap akun default per keluarga
  di `server/seed.mjs` (tanpa data demo).
- `Dockerfile` multi-stage: build PWA lalu jalankan API yang juga menyajikan file statis.


## Invarian uang

- Transfer dan tabungan tidak pernah dihitung sebagai pengeluaran (constraint DB + view `v_month_spend`).
- Actual selalu agregat transaksi, tidak pernah diketik manual.
- Hapus = soft delete (`deleted_at`), jadi device lain bisa melihat penghapusan.
- `client_id` unik per keluarga: retry offline tidak bisa menggandakan uang.

## Responsif

| Lebar | Layout |
|---|---|
| < 640 | satu kolom, bottom nav, gutter 16px |
| 640–1023 | dua kolom amplop, gutter 18px |
| ≥ 1024 | sidebar nav, gutter 22px |
