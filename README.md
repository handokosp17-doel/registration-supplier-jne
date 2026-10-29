# JNE Vendor Registration

Portal pendaftaran supplier JNE. Supplier mendaftar dan mengunggah dokumen.
Tim internal (Procurement, Tax, Treasury) memverifikasi data per field secara
paralel, lalu data yang disetujui diekspor ke Excel format Oracle Fusion.

| Bagian | Teknologi | Folder |
| --- | --- | --- |
| Backend (API) | Go 1.25 + Gin | `backend/` |
| Frontend | Next.js 16 + React 19 + Tailwind 4 | `frontend/` |
| Database | PostgreSQL 15 | Docker (`db`) |
| Penyimpanan dokumen | SeaweedFS (S3-compatible) | Docker (`objectstore`) |
| Email lokal | Mailpit (penangkap email) | Docker (`mailpit`) |

---

## Install di laptop baru

### 1. Yang perlu dipasang dulu

| Aplikasi | Versi | Untuk |
| --- | --- | --- |
| [Git](https://git-scm.com/downloads) | bebas | mengambil kode |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | terbaru | database, storage, email, backend |
| [Node.js](https://nodejs.org/) | **20.9 atau lebih baru** (disarankan 22/24 LTS) | frontend |
| [Go](https://go.dev/dl/) | 1.25 | *opsional* — hanya bila backend dijalankan tanpa Docker |

Pastikan Docker Desktop sudah **menyala** sebelum lanjut, yaitu ikon paus di
menu bar atau taskbar tidak lagi berputar.

### 2. Ambil kode

```bash
git clone https://github.com/FadhilNurA/registration-supplier-jne.git
cd registration-supplier-jne
```

### 3. Siapkan file konfigurasi

Ada tiga file yang perlu disalin dari contohnya. File hasil salinan sudah
di-`.gitignore`, jadi tidak ikut ter-commit.

```bash
cp .env.example .env                          # variabel Docker Compose (database & storage)
cp backend/.env.example backend/.env          # konfigurasi backend
cp frontend/.env.example frontend/.env.local  # konfigurasi frontend
```

> Windows (Command Prompt): ganti `cp` dengan `copy`, dan `/` dengan `\`.

Lalu buka `.env` (yang di root) dan ganti dua nilai ini dengan password
buatan sendiri:

```
POSTGRES_PASSWORD=...   # password database
S3_SECRET_KEY=...       # kunci storage dokumen
```

Nilai lainnya boleh dibiarkan untuk pemakaian lokal.

> `POSTGRES_PASSWORD` hanya dipakai saat database **pertama kali** dibuat.
> Kalau diganti setelahnya, jalankan `docker compose down -v`. Perintah ini
> **menghapus semua data lokal**, lalu jalankan ulang langkah 4.

### 4. Jalankan backend + database + storage + email

Dari folder root repo:

```bash
docker compose up --build -d
```

Pertama kali butuh beberapa menit untuk mengunduh image dan meng-compile Go.
Cek hasilnya:

```bash
docker compose ps              # semua layanan harus "running"
docker compose logs -f backend # tunggu sampai muncul "database: migrasi selesai"
```

Saat start, backend otomatis:
- membuat semua tabel (migrasi),
- mengisi data referensi (objek pajak PPh, dropdown, wilayah),
- membuat akun staf bawaan (lihat langkah 6).

### 5. Jalankan frontend

```bash
cd frontend
npm install
npm run dev
```

Frontend jalan di **http://localhost:3000**. Panggilan `/api/*` diteruskan
otomatis ke backend di `localhost:8080` (lihat `BACKEND_URL` di
`frontend/.env.local`).

### 6. Buka aplikasinya

| Halaman | Alamat |
| --- | --- |
| Portal supplier (daftar / masuk) | http://localhost:3000 |
| Login staf internal | http://localhost:3000/staff-console/login |
| Kotak masuk email lokal (Mailpit) | http://localhost:8025 |

**Akun staf bawaan** dibuat otomatis saat backend pertama kali start:

| Username | Peran |
| --- | --- |
| `jne_admin` | superadmin: pengaturan, pengguna, persetujuan edit (Head Department), bisa mewakili semua tim |
| `jne_procurement` | verifikator Supplier Identity |
| `jne_tax` | verifikator perpajakan |
| `jne_treasury` | verifikator rekening bank |

Passwordnya diambil dari `ADMIN_PASSWORD` dan `REVIEWER_PASSWORD` di
`backend/.env`. Kalau `REVIEWER_PASSWORD` kosong, nilainya sama dengan
`ADMIN_PASSWORD`. Ganti keduanya bila laptop dipakai bersama.

**Akun supplier** dibuat sendiri lewat tombol daftar di http://localhost:3000.
Kode aktivasi 6 digit tidak benar-benar terkirim ke email. Kodenya tertangkap
di Mailpit (http://localhost:8025).

> Alamat login staf sengaja **bukan** `/internal/login` (alamat itu 404).
> Segmennya diatur `NEXT_PUBLIC_STAFF_PATH` (frontend) dan `STAFF_PATH`
> (backend), dan keduanya harus sama. Bawaannya `staff-console`.

### 7. Mematikan & menyalakan lagi

```bash
docker compose stop        # matikan (data tetap ada)
docker compose start       # nyalakan lagi
docker compose down        # hapus container (data TETAP ada di volume)
docker compose down -v     # hapus container + SELURUH DATA lokal
```

Frontend dimatikan dengan `Ctrl + C` di terminalnya, lalu `npm run dev` lagi
untuk menyalakan.

Setelah menarik kode terbaru (`git pull`), build ulang backend dengan
`docker compose up --build -d`.

---

## Alternatif: backend tanpa Docker

Butuh Go 1.25 dan PostgreSQL yang terpasang langsung di laptop.

```bash
# buat database kosong dulu, mis.: createdb mydatabase
cd backend
# sesuaikan DATABASE_URL di backend/.env dengan Postgres lokal Anda
go run .
```

Tanpa `STORAGE_DRIVER`/`S3_ENDPOINT`, dokumen disimpan di folder
`backend/uploads`. Tanpa `SMTP_HOST`, email tidak dikirim. Isinya, termasuk
kode aktivasi dan tautan reset password, dicetak ke log terminal.

---

## Masalah yang sering muncul

| Gejala | Penyebab & solusi |
| --- | --- |
| `docker compose up` berhenti dengan pesan `isi POSTGRES_USER di .env` | File `.env` di root belum dibuat. Ulangi langkah 3. |
| `port is already allocated` (5432 / 8080 / 8333) | Ada Postgres atau aplikasi lain yang memakai port itu. Matikan dulu, atau ubah port di `docker-compose.yml`. |
| Backend log: `password authentication failed` | `POSTGRES_PASSWORD` diganti setelah volume dibuat. Jalankan `docker compose down -v` lalu `up` lagi (data lokal hilang). |
| Frontend: `Failed to fetch` / login tidak jalan | Backend belum menyala. Cek `docker compose ps` dan `docker compose logs backend`. |
| Halaman `/internal/...` 404 | Memang begitu. Pakai `/staff-console/...`. |
| `npm install` gagal / error syntax | Versi Node terlalu lama. Pakai Node 20.9+. Cek dengan `node -v`. |
| Dokumen tidak bisa dibuka | Layanan `objectstore` mati. Jalankan `docker compose up -d objectstore`. |

---

## Pemeriksaan sebelum commit

```bash
cd backend && go build ./... && go vet ./... && go test ./...
cd frontend && npx tsc --noEmit && npm run lint
cd frontend && npm run check:rules     # aturan bisnis & regresi yang pernah terjadi
cd frontend && npm run check:i18n      # kalimat yang belum diterjemahkan ke Inggris
```

---

## Struktur folder

```
.
├── docker-compose.yml           # db, objectstore, backend
├── docker-compose.override.yml  # Mailpit (otomatis aktif saat dev)
├── .env.example                 # variabel docker compose
├── backend/                     # API Go — rincian di bawah
└── frontend/                    # Next.js — rincian di bawah
```

### Backend (`backend/`)

`main.go` hanya merangkai: muat config, siapkan database, lalu jalankan
server. Seluruh logika ada di `internal/`.

| Folder | Isinya buat apa |
| --- | --- |
| `main.go` | Titik masuk: baca config, koneksi + migrasi database, pasang scheduler, jalankan HTTP server. |
| `Dockerfile`, `docker-entrypoint.sh` | Resep image Docker (target `dev` untuk lokal, bawaan untuk produksi). |
| `.env.example` | Template konfigurasi lengkap beserta penjelasan tiap variabel. |
| `.env.development` | Default aman untuk dev, ikut di-commit. |
| `.env.production.example` | Template untuk produksi. |
| `uploads/` | Folder dokumen bila memakai penyimpanan disk (bukan S3). |

**`internal/`: logika aplikasi**

| Package | Isinya buat apa |
| --- | --- |
| `config/` | Satu-satunya tempat environment variable dibaca (`config.Get()`); `dotenv.go` membaca file `.env`. |
| `database/` | Koneksi Postgres, **migrasi skema** (`migrate.go`, otomatis jalan saat start), seed referensi PPh & ketentuan khusus (`*_seed.json`). |
| `model/` | Tipe data murni (vendor, review, permintaan ubah, user), tanpa query. |
| `workflow/` | Aturan alur verifikasi: status registrasi, role → bagian (procurement = identitas, tax = pajak, treasury = bank), dan blok field yang harus diubah bersamaan. |
| `router/` | Daftar **seluruh rute HTTP** di satu tempat, plus middleware umum (CORS, CSRF, security header). |
| `httpx/` | Helper respons JSON supaya format error seragam. |
| `auth/` | Login staf & supplier, cookie sesi, token, pembatas percobaan login, aktivasi akun, lupa/ganti password, pembuatan akun staf bawaan. |
| `admin/` | Endpoint khusus superadmin: kelola pengguna staf, referensi pajak (PPh & ketentuan khusus). |
| `vendor/` | Inti registrasi supplier, dirinci di tabel berikutnya. |
| `review/` | Verifikasi per field oleh tim internal: memecah registrasi jadi daftar field (`fields.go`), simpan keputusan + riwayat + kunci (`store.go`), selesaikan bagian & tentukan status akhir (`handler.go`). |
| `importer/` | Impor massal supplier dari Excel: unduh templat, periksa berkas, simpan baris valid, unduh baris bermasalah. |
| `export/` | Ekspor supplier yang disetujui ke Excel 5 sheet (Vendor Master, Vendor Tax, Contact Person, Bank Account, Vendor Documents), dengan filter tanggal. |
| `options/` | Isi dropdown (jenis usaha, bank, wilayah, dll.) yang bisa diedit superadmin; `seed/` berisi data awalnya. |
| `mailer/` | Pengiriman email (SMTP, Brevo, atau Gmail API), antrean kirim ulang (`outbox.go`), dan **seluruh templat isi email** (`templates.go`). |
| `emailqueue/` | Endpoint untuk melihat antrean email yang gagal/tertunda di dashboard staf. |
| `digest/` | Penjadwal ringkasan harian ke tim internal (Senin–Jumat pukul 09:00, Senin merangkum Jumat–Minggu). |
| `validity/` | Penjadwal pengingat masa berlaku data vendor (H-30, H-7, saat lewat). |
| `storage/` | Penyimpanan berkas: disk lokal atau S3 (SeaweedFS/MinIO/R2), termasuk signed URL. |
| `scanner/` | Pemindai virus ClamAV untuk unggahan (saat ini **dimatikan**, `CLAMAV_ENABLED=false`). |
| `audit/` | Audit log setiap aksi penting (siapa, kapan, apa) beserta pembersihan otomatis sesuai masa simpan. |

**`internal/vendor/`: rincian file**

| File | Isinya |
| --- | --- |
| `handler.go`, `store.go` | Buat registrasi, daftar registrasi untuk dashboard staf, query baca. |
| `registration.go` | Portal supplier: lihat, kirim, kirim ulang setelah diperbaiki. |
| `rules.go` | Aturan isian tiap field (format, wajib, pilihan), dipakai form registrasi maupun form perbaikan. |
| `document.go`, `requireddocs.go`, `docneeds.go` | Unggah/ganti dokumen dan daftar dokumen wajib menurut isian vendor. |
| `fix.go`, `unlock.go`, `resubmit.go` | Perbaikan field yang ditolak, membuka kolom untuk supplier, mengatur ulang verifikasi saat kirim ulang. |
| `editrequest.go` | Permintaan ubah data dari supplier setelah disetujui (diputuskan Procurement). |
| `correction.go`, `correction_document.go`, `correction_request.go` | Edit data oleh tim internal (sesuai bagian timnya) beserta persetujuan Head Department. |
| `staffedit_undo.go` | Mengembalikan data ke isi sebelum edit bila edit tim internal ditolak saat verifikasi ulang. |
| `internalcreate.go`, `staffdoc.go` | Registrasi supplier manual oleh Procurement dan unggah dokumen oleh staf. |
| `relationship.go`, `validity.go` | Hubungan bisnis (Prospective / Spend Authorized) dan masa berlaku kerja sama. |
| `addrow.go`, `changelog.go` | Tambah kontak/rekening/objek pajak dan riwayat perubahan data. |

**`cmd/`: program bantu (bukan bagian server)**

| Folder | Isinya buat apa |
| --- | --- |
| `cmd/gmail-token/` | Mengambil `GMAIL_REFRESH_TOKEN` untuk pengiriman email lewat Gmail API (`go run ./cmd/gmail-token`). |
| `cmd/inject-uat/` | Memasukkan data vendor UAT dari berkas templat impor langsung ke database (`-isi-ulang` untuk mengisi ulang gambar dokumen). |

**`scripts/`: alat bantu**

| File | Isinya buat apa |
| --- | --- |
| `release.sh` | Build image backend produksi lalu push ke Docker Hub (`fadhilnur/jne-backend`). |
| `check.py` | Pemeriksa statis ringan kode Go, berisi aturan dari kesalahan yang pernah terjadi. |
| `contoh_impor.py` | Membuat berkas contoh impor (vendor benar & salah) di atas templat unduhan. |
| `periksa_contoh.py` | Memeriksa berkas contoh impor tanpa menjalankan backend. |

### Frontend (`frontend/`)

| Folder | Isinya buat apa |
| --- | --- |
| `app/page.tsx`, `HomeContent.tsx` | Halaman depan / login & daftar supplier. |
| `app/supplier/` | Portal supplier: formulir registrasi bertahap (`registrations/new`), detail, perbaikan, dan permintaan ubah data. |
| `app/internal/` | Konsol staf (diakses lewat `/staff-console`): dashboard antrean, halaman verifikasi (`registrations/[id]`), impor, ekspor, pengaturan superadmin (`admin`). |
| `app/privasi/` | Halaman kebijakan privasi. |
| `components/` | Komponen bersama: pratinjau dokumen, editor field, editor objek pajak, riwayat perubahan, dll. |
| `lib/` | Tipe data (`types.ts`), panggilan API & sesi, daftar dokumen, aturan kolom, terjemahan (`i18n.tsx`, `locales/`). |
| `middleware.ts` | Menerjemahkan `/staff-console/...` ke `app/internal/...` dan menutup `/internal` langsung (404). |
| `next.config.ts` | Rewrite `/api/*` ke backend (`BACKEND_URL`). |
| `scripts/` | `check-rules.mjs` (pemeriksa aturan bisnis) dan `check-i18n.mjs` (pemeriksa terjemahan). |
