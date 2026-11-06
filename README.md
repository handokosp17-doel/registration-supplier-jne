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

**Daftar isi:**
[Install](#install-di-laptop-baru) ·
[Konfigurasi env](#konfigurasi-environment-variable) ·
[Koneksi database](#koneksi-database-postgresql) ·
[Masalah umum](#masalah-yang-sering-muncul) ·
[Fitur & alur data](#fitur--alur-data) ·
[Struktur folder](#struktur-folder)

---

## Install di laptop baru

### Gambaran: apa saja yang akan jalan

| Komponen | Jalan di | Port di laptop |
| --- | --- | --- |
| PostgreSQL (`db`) | Docker | 5432 |
| SeaweedFS, penyimpanan dokumen (`objectstore`) | Docker | 8333 |
| Mailpit, penangkap email (`mailpit`) | Docker | 1025 (SMTP), 8025 (web) |
| Backend Go (`backend`) | Docker | 8080 |
| Frontend Next.js | langsung di laptop (`npm run dev`) | 3000 |

Semuanya jalan di Docker **kecuali frontend**. Port di atas harus kosong.
Kalau laptop sudah punya Postgres lain di port 5432, matikan dulu.

### 1. Yang perlu dipasang dulu

| Aplikasi | Versi | Untuk |
| --- | --- | --- |
| [Git](https://git-scm.com/downloads) | bebas | mengambil kode |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | terbaru | database, storage, email, backend |
| [Node.js](https://nodejs.org/) | **20.9 atau lebih baru** (disarankan 22/24 LTS) | frontend |
| [Go](https://go.dev/dl/) | 1.25 | *opsional*, hanya bila backend dijalankan tanpa Docker |

Buka Docker Desktop dan tunggu sampai ikon paus di menu bar atau taskbar
berhenti berputar. Setelah itu cek semuanya dari terminal:

```bash
git --version
docker --version
docker compose version
node -v          # harus v20.9 atau lebih baru
```

### 2. Ambil kode

```bash
git clone https://github.com/FadhilNurA/registration-supplier-jne.git
cd registration-supplier-jne
```

Semua perintah berikutnya dijalankan dari folder ini (root repo), kecuali
disebut lain.

### 3. Siapkan file konfigurasi

Ada tiga file yang perlu disalin dari contohnya. File hasil salinan sudah
di-`.gitignore`, jadi tidak ikut ter-commit.

```bash
cp .env.example .env                          # variabel Docker Compose (database & storage)
cp backend/.env.example backend/.env          # konfigurasi backend
cp frontend/.env.example frontend/.env.local  # konfigurasi frontend
```

> Windows (Command Prompt): ganti `cp` dengan `copy`, dan `/` dengan `\`.

| File | Gunanya |
| --- | --- |
| `.env` (root) | Dibaca Docker Compose untuk membuat database & storage. **Wajib ada.** Tanpanya `docker compose up` langsung berhenti. |
| `backend/.env` | Konfigurasi backend: password akun staf, SMTP, dsb. Untuk lokal tidak perlu diubah. |
| `frontend/.env.local` | Memberi tahu frontend alamat backend (`BACKEND_URL=http://localhost:8080`). Untuk lokal tidak perlu diubah. |

Lalu buka `.env` (yang di root) dan ganti dua nilai placeholder ini dengan
password buatan sendiri:

```
POSTGRES_PASSWORD=...   # password database
S3_SECRET_KEY=...       # kunci storage dokumen
```

Nilai lainnya (`POSTGRES_USER`, `POSTGRES_DB`, `S3_ACCESS_KEY`, …) boleh
dibiarkan untuk pemakaian lokal. Arti setiap variabel ada di bagian
[Konfigurasi (environment variable)](#konfigurasi-environment-variable).

> `POSTGRES_PASSWORD` hanya dipakai saat database **pertama kali** dibuat.
> Kalau diganti setelahnya, database tetap memakai password lama dan backend
> gagal konek. Jalankan `docker compose down -v`, yang **menghapus semua data
> lokal**, lalu ulangi langkah 4.

### 4. Jalankan backend + database + storage + email

Dari folder root repo:

```bash
docker compose up --build -d
```

Yang terjadi:

1. Docker mengunduh image Postgres, SeaweedFS, dan Mailpit.
2. Backend Go di-build. Pertama kali butuh beberapa menit.
3. `docker-compose.override.yml` **otomatis ikut terbaca**. File ini
   menambahkan Mailpit dan mengarahkan semua email backend ke sana, jadi
   tidak ada email yang terkirim ke alamat asli.
4. Backend menunggu database sehat dan storage siap, baru kemudian menyala.

Cek hasilnya:

```bash
docker compose ps              # db, objectstore, mailpit, backend harus "running"
docker compose logs -f backend # tunggu sampai muncul "database: migrasi selesai"
```

Tekan `Ctrl + C` untuk keluar dari tampilan log. Container tetap jalan.

Saat start, backend otomatis:
- membuat semua tabel (migrasi),
- mengisi data referensi (objek pajak PPh, dropdown, wilayah),
- membuat akun staf bawaan (lihat langkah 6).

Pastikan backend menjawab. Buka http://localhost:8080/api/ping di browser,
atau:

```bash
curl http://localhost:8080/api/ping
# → {... "message":"Backend JNE Vendor Registration berjalan" ...}
```

### 5. Jalankan frontend

Buka **terminal baru**, karena terminal ini akan terus terpakai selama
frontend jalan:

```bash
cd frontend
npm install     # cukup sekali, ulangi bila package.json berubah
npm run dev
```

Tunggu sampai muncul `Ready` dan `Local: http://localhost:3000`. Jangan tutup
terminalnya, karena frontend ikut mati kalau terminal ditutup.

Panggilan `/api/*` dari browser diteruskan otomatis ke backend di
`localhost:8080` (lihat `BACKEND_URL` di `frontend/.env.local`), jadi tidak
ada masalah CORS di lokal.

### 6. Buka & coba aplikasinya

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

> Alamat login staf sengaja **bukan** `/internal/login` (alamat itu 404).
> Segmennya diatur `NEXT_PUBLIC_STAFF_PATH` (frontend) dan `STAFF_PATH`
> (backend), dan keduanya harus sama. Bawaannya `staff-console`.

**Uji alur supplier:**

1. Buka http://localhost:3000, lalu klik **Daftar**. Email apa saja boleh
   dipakai karena tidak benar-benar terkirim.
2. Buka Mailpit di http://localhost:8025. Email berisi **kode aktivasi 6 digit**
   ada di sana.
3. Masukkan kodenya, masuk, isi formulir registrasi, unggah dokumen, lalu
   submit.

**Uji alur staf:**

1. Buka http://localhost:3000/staff-console/login dan masuk sebagai salah satu
   akun di atas.
2. Supplier yang baru submit muncul di dashboard verifikasi. Setiap tim
   (Procurement, Tax, Treasury) memverifikasi bagiannya masing-masing.

Kalau ada langkah yang gagal, cek [Masalah yang sering muncul](#masalah-yang-sering-muncul).

### 7. Mematikan & menyalakan lagi

| Perintah | Fungsi | Data hilang? |
| --- | --- | --- |
| `docker compose stop` | matikan semua layanan Docker | tidak |
| `docker compose start` | nyalakan lagi | tidak |
| `docker compose down` | hapus container | tidak, data tetap di volume |
| `docker compose down -v` | hapus container **dan volume** | **ya, semua database & dokumen lokal** |

Frontend dimatikan dengan `Ctrl + C` di terminalnya, lalu dinyalakan lagi
dengan `npm run dev`.

**Rutinitas sehari-hari:**

```bash
# mulai kerja
docker compose start
cd frontend && npm run dev

# selesai kerja
#   Ctrl + C di terminal frontend, lalu:
docker compose stop

# setelah git pull
docker compose up --build -d     # build ulang backend
cd frontend && npm install       # bila package.json berubah
```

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

## Konfigurasi (environment variable)

Ada tiga tempat konfigurasi. Masing-masing punya file contoh yang ikut
di-commit. Salinannya **tidak** ikut di-commit karena sudah di-`.gitignore`.

| File | Dibaca oleh | Contohnya |
| --- | --- | --- |
| `.env` (root) | Docker Compose: membuat database & storage, lalu meneruskan nilainya ke backend | `.env.example` |
| `backend/.env` | Backend Go | `backend/.env.example` (lokal), `backend/.env.production.example` (produksi) |
| `frontend/.env.local` | Next.js | `frontend/.env.example` |

**Urutan baca backend** (yang lebih awal menang): environment asli dari sistem,
Docker, atau Railway → `backend/.env` → `backend/.env.<APP_ENV>` →
`backend/.env.local`. File `backend/.env.development` berisi default aman
untuk dev dan sengaja ikut di-commit. Kodenya ada di
`backend/internal/config/` (`config.go`, `dotenv.go`).

> **Penting saat memakai Docker:** `docker-compose.yml` menimpa
> `DATABASE_URL`, `UPLOAD_DIR`, `TZ`, `STORAGE_DRIVER`, dan semua `S3_*`.
> `docker-compose.override.yml` menimpa `SMTP_*` supaya email masuk ke
> Mailpit. Mengubah variabel-variabel itu di `backend/.env` **tidak
> berpengaruh** selama backend jalan di Docker. Ubah nilainya di `.env` root.

### `.env` (root, untuk Docker Compose)

| Variabel | Wajib | Fungsi |
| --- | --- | --- |
| `POSTGRES_USER` | ya | Username database yang dibuat container `db`. |
| `POSTGRES_PASSWORD` | ya | Password database. Hanya berlaku saat volume **pertama kali** dibuat (lihat [Koneksi database](#koneksi-database-postgresql)). |
| `POSTGRES_DB` | ya | Nama database. |
| `S3_ACCESS_KEY`, `S3_SECRET_KEY` | ya | Kunci SeaweedFS. Dipakai container `objectstore` sekaligus backend. |
| `S3_PUBLIC_ENDPOINT` | tidak | Alamat storage yang dibuka browser untuk signed URL. Bawaannya `http://localhost:8333`. |
| `S3_BUCKET` | tidak | Nama bucket. Bawaannya `jne-vendor-documents`. |
| `TZ` | tidak | Zona waktu container backend. Bawaannya `Asia/Jakarta`, dan ini menentukan jam kirim ringkasan harian. |

### `backend/.env`

Semua variabel di bawah punya nilai bawaan. Kolom **Produksi** menandai yang
wajib diubah atau dicek sebelum go-live. Penjelasan panjang per variabel ada
sebagai komentar di `backend/.env.example`.

**Server & alamat**

| Variabel | Produksi | Fungsi |
| --- | --- | --- |
| `APP_ENV` | `production` | `development` atau `production`. Di produksi, backend mengeluarkan peringatan untuk setelan yang masih bawaan. |
| `PORT` | — | Port HTTP, bawaannya `8080`. Kosongkan di Railway, karena Railway mengisinya sendiri. |
| `FRONTEND_URL` | **wajib** | Alamat frontend untuk tautan di email. Kalau email aktif tapi nilainya masih `localhost`, backend **berhenti saat start**. Mailpit dikecualikan. |
| `STAFF_PATH` | **wajib** | Segmen URL konsol staf. Harus sama dengan `NEXT_PUBLIC_STAFF_PATH` di frontend. |
| `ALLOWED_ORIGIN` | **wajib** | Origin frontend yang boleh memanggil API, dipisah koma, tanpa `/` di ujung. Jangan `*` di produksi. |

**Penyimpanan dokumen**

| Variabel | Produksi | Fungsi |
| --- | --- | --- |
| `STORAGE_DRIVER` | `s3` | `disk` (folder `UPLOAD_DIR`) atau `s3`. Kalau kosong: `s3` bila `S3_ENDPOINT` terisi, selain itu `disk`. Disk container Railway **hilang saat redeploy**, jadi produksi wajib pakai `s3`. |
| `UPLOAD_DIR` | — | Folder dokumen untuk driver `disk`. Juga sumber pemindahan otomatis berkas lama ke S3. |
| `S3_ENDPOINT` | wajib bila s3 | Alamat S3 yang dipakai backend. |
| `S3_PUBLIC_ENDPOINT` | — | Alamat S3 yang dibuka browser. Kalau kosong, berkas diproksi lewat backend. |
| `S3_REGION`, `S3_BUCKET` | — | Region dan nama bucket. Bucket dibuat otomatis bila belum ada. |
| `S3_ACCESS_KEY`, `S3_SECRET_KEY` | wajib bila s3 | Kredensial S3. |
| `S3_URL_TTL_MINUTES` | — | Umur signed URL, 1–60 menit (bawaan 5). |
| `S3_URL_STYLE` | — | `path` (SeaweedFS/MinIO) atau `virtual` (Railway Buckets). |

**Database**

| Variabel | Produksi | Fungsi |
| --- | --- | --- |
| `DATABASE_URL` | **wajib** | Alamat PostgreSQL. Formatnya dijelaskan di [Koneksi database](#koneksi-database-postgresql). |
| `DB_TIMEZONE` | — | Zona waktu sesi database, bawaannya `Asia/Jakarta`. Ditambahkan otomatis ke `DATABASE_URL` supaya jam yang tampil tidak dalam UTC. |

**Sesi & akun staf**

| Variabel | Produksi | Fungsi |
| --- | --- | --- |
| `AUTH_SECRET` | **wajib** | Kunci penanda tangan token sesi. Buat dengan `openssl rand -hex 32`. Kalau kosong, kunci dibuat acak setiap restart dan semua orang ter-logout. |
| `SESSION_TTL_HOURS` | — | Lama sesi supplier, dalam jam. |
| `STAFF_SESSION_TTL_HOURS` | — | Lama sesi staf, dalam jam (lebih pendek dari sesi supplier). |
| `COOKIE_SAMESITE` | cek | `lax` bila frontend dan backend satu situs, `none` bila beda situs (Vercel ↔ Railway). `none` wajib disertai `ALLOWED_ORIGIN` yang bukan `*`, kalau tidak backend berhenti saat start. |
| `COOKIE_DOMAIN` | — | Domain cookie, misalnya `.vendor.jne.co.id`. Kosong = hanya host backend. |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | **ganti** | Akun superadmin bawaan. Backend memperingatkan bila password masih nilai contoh. |
| `REVIEWER_PASSWORD` | **ganti** | Password awal akun `jne_<role>`. Kalau kosong, nilainya sama dengan `ADMIN_PASSWORD`. |
| `STAFF_DEFAULT_PASSWORD` | **ganti** | Password awal akun yang dibuat superadmin. Wajib diganti pemiliknya saat login pertama. |
| `STAFF_ACTIVATION_TTL_HOURS` | — | Masa berlaku tautan aktivasi staf, dalam jam. |
| `REVIEW_STAGES` | — | Tim verifikator, maksimal 3, misalnya `procurement,tax,treasury`. Isi `admin` bila satu orang memegang semua bagian. |

**Akun supplier**

| Variabel | Produksi | Fungsi |
| --- | --- | --- |
| `REQUIRE_EMAIL_VERIFICATION` | `true` | Wajib memasukkan kode aktivasi sebelum bisa masuk. |
| `EMAIL_VERIFICATION_TTL_MINUTES` | — | Umur kode aktivasi, dalam **menit**. (`EMAIL_VERIFICATION_TTL_HOURS` yang lama sudah tidak dibaca.) |
| `VERIFICATION_RESEND_COOLDOWN_MINUTES` | — | Jeda minimum antar kirim ulang kode. |
| `PASSWORD_RESET_TTL_HOURS` | — | Umur tautan reset password. |
| `MIN_PASSWORD_LENGTH` | — | Panjang password minimum. |
| `ALLOWED_EMAIL_DOMAINS` | — | Batasi domain email pendaftar, dipisah koma. Kosong = semua domain boleh. |

**Email tim internal & penjadwal**

| Variabel | Fungsi |
| --- | --- |
| `STAFF_EMAILS` | Tujuan email per tim, format `role:email`, dipisah koma. Disinkronkan ke database setiap backend start. |
| `DAILY_DIGEST_ENABLED`, `DAILY_DIGEST_HOUR`, `DAILY_DIGEST_MINUTE` | Ringkasan harian (Senin–Jumat). |
| `VALIDITY_REMINDER_ENABLED`, `VALIDITY_REMINDER_HOUR`, `VALIDITY_REMINDER_MINUTE` | Pengingat masa berlaku data vendor (H-30, H-7, lewat). |

**Pengiriman email.** Hanya satu jalur yang dipakai. Urutan prioritasnya:
Gmail API → Brevo → SMTP → tanpa pengirim (isi email hanya dicetak ke log).

**Email sungguhan hanya terkirim di produksi** (`APP_ENV=production`, misalnya
Railway). Di lokal (`APP_ENV=development`), Gmail API, Brevo, dan SMTP ke
server luar **diabaikan** walaupun kredensialnya terisi di `backend/.env`.
Email masuk ke Mailpit kalau backend jalan di Docker, atau hanya dicetak ke
log kalau backend jalan tanpa Docker. Saat start, log backend menyebut jalur
mana yang dipakai. Kalau perlu mencoba Gmail sungguhan dari laptop (misalnya
setelah mengambil refresh token baru), set `EMAIL_SEND_REAL_IN_DEV=true`.
Email lalu terkirim ke alamat asli penerimanya, jadi pakai alamat uji.

| Jalur | Variabel | Catatan |
| --- | --- | --- |
| Gmail API (HTTPS) | `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, `GMAIL_SENDER` | Aktif bila keempatnya terisi. Refresh token didapat dengan `go run ./cmd/gmail-token` (dari folder `backend`). |
| Brevo (HTTPS) | `BREVO_API_KEY`, `BREVO_SENDER` | Pilihan untuk Railway paket Free/Hobby, karena paket itu memblokir port SMTP. |
| SMTP | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_FROM_NAME` | Lokal otomatis ke Mailpit (`mailpit:1025`). Di luar produksi, hanya host lokal (`mailpit`, `localhost`) yang dipakai. |
| Pengaman | `EMAIL_SEND_REAL_IN_DEV` | Bawaannya `false`. `true` = izinkan email sungguhan walaupun `APP_ENV` bukan `production`. Jangan diisi di Railway. |

**Lain-lain**

| Variabel | Fungsi |
| --- | --- |
| `CLAMAV_ENABLED`, `CLAMAV_ADDR`, `CLAMAV_TIMEOUT_SECONDS` | Pemindai virus. Saat ini **mati** (`false`). Cara menyalakannya ada di komentar `docker-compose.yml`. |
| `AUDIT_RETENTION_YEARS` | Lama audit log disimpan (1–50 tahun) sebelum dihapus otomatis. |

### `frontend/.env.local`

| Variabel | Fungsi |
| --- | --- |
| `BACKEND_URL` | Dipakai saat frontend dan backend **satu asal** (lokal): `/api/*` diteruskan oleh rewrite di `next.config.ts`. Lokal: `http://localhost:8080`. |
| `NEXT_PUBLIC_API_URL` | Dipakai saat frontend dan backend **beda asal** (Vercel ↔ Railway): browser memanggil backend langsung. Kosongkan untuk lokal. Wajib diisi di Vercel karena Vercel membatasi body 4,5 MB, sedangkan unggahan dokumen sampai 10 MB. |
| `NEXT_PUBLIC_STAFF_PATH` | Segmen URL konsol staf. Harus sama dengan `STAFF_PATH` di backend. |
| `NEXT_PUBLIC_APP_NAME` | Nama aplikasi di antarmuka (opsional). |

Variabel berawalan `NEXT_PUBLIC_` ikut terkirim ke browser. Jangan pernah
taruh rahasia di sana.

### Peta penempatan produksi

| Bagian | Platform | Variabel yang diisi di dashboard platform |
| --- | --- | --- |
| Frontend | Vercel | `NEXT_PUBLIC_API_URL` (alamat Railway), `NEXT_PUBLIC_STAFF_PATH` |
| Backend | Railway (image `fadhilnur/jne-backend`, dibuat dengan `backend/scripts/release.sh <tag>`) | Semua isi `backend/.env.production.example`. Minimal: `APP_ENV`, `FRONTEND_URL`, `STAFF_PATH`, `ALLOWED_ORIGIN`, `DATABASE_URL`, `AUTH_SECRET`, `COOKIE_SAMESITE`, password akun, `S3_*`, dan satu jalur email |
| Database | Supabase (PostgreSQL) | — (alamatnya masuk ke `DATABASE_URL` backend) |
| Dokumen | S3-compatible (Railway Buckets / SeaweedFS / R2) | — (masuk ke `S3_*` backend) |

Railway tidak otomatis menarik ulang image dengan tag yang sama. Setelah
`release.sh` mendorong tag yang sama, tekan **Redeploy** di Railway.

---

## Koneksi database (PostgreSQL)

Backend memakai `DATABASE_URL` dengan format standar:

```
postgres://<user>:<password>@<host>:<port>/<nama-db>?sslmode=<disable|require>
```

- Karakter khusus di password **wajib di-URL-encode**. Contohnya `@` → `%40`, `#` → `%23`, `/` → `%2F`, dan `:` → `%3A`. Tanpa itu, alamatnya terbaca salah.
- Saat start, backend mencoba tersambung hingga 30 kali (jeda 2 detik). Begitu tersambung, semua tabel dibuat atau dimigrasi otomatis (`backend/internal/database/migrate.go`), lalu data referensi diisi (`seed.go`, `pph_seed.json`, `provision_seed.json`). **Tidak ada langkah migrasi manual.**
- Koneksinya diatur di `backend/internal/database/database.go`: driver `lib/pq`, maksimal 25 koneksi.

### Lokal lewat Docker (bawaan)

Container `db` (`my_postgres_db`) membuka port **hanya** di `127.0.0.1:5432`.
User, password, dan nama database diambil dari `.env` root.

| Dari mana | Host | Port | SSL |
| --- | --- | --- | --- |
| Backend di dalam Docker | `db` (diisi otomatis oleh `docker-compose.yml`) | 5432 | `disable` |
| Laptop (psql / backend tanpa Docker / aplikasi GUI) | `localhost` atau `127.0.0.1` | 5432 | `disable` |

Membuka konsol `psql` tanpa perlu mengetik password (dari folder root repo):

```bash
docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

Beberapa perintah yang sering dipakai di dalam `psql`:

```sql
\dt                                   -- daftar tabel
\d vendors                            -- struktur satu tabel
SELECT id, vendor_name, status FROM vendors ORDER BY id DESC LIMIT 10;
\q                                    -- keluar
```

**Aplikasi GUI** (DBeaver, TablePlus, pgAdmin, DataGrip): pilih PostgreSQL,
host `127.0.0.1`, port `5432`, lalu isi user, password, dan database sesuai
`.env` root. SSL dimatikan.

**Backup & restore lokal:**

```bash
# backup ke file
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > backup.sql

# restore ke database (sebaiknya database kosong, mis. setelah down -v lalu up)
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < backup.sql
```

**Mengganti password database lokal.** `POSTGRES_PASSWORD` hanya dipakai saat
volume pertama kali dibuat. Ada dua cara menggantinya:
1. Tanpa kehilangan data: masuk `psql` seperti di atas, jalankan
   `ALTER USER <user> PASSWORD '<baru>';`, lalu samakan nilainya di `.env`.
2. Mulai dari nol: `docker compose down -v` (seluruh data lokal hilang), lalu
   `docker compose up --build -d`.

### Lokal tanpa Docker

Pasang PostgreSQL 15 di laptop, buat databasenya (`createdb mydatabase`),
lalu isi `backend/.env`:

```
DATABASE_URL=postgres://<user>:<password>@localhost:5432/mydatabase?sslmode=disable
```

### Produksi (Supabase)

1. Buka Supabase Dashboard, pilih project, lalu tekan **Connect**. Salin
   alamat **Session pooler** (port `5432`). Bentuknya:
   ```
   postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require
   ```
2. Jangan lupa URL-encode password-nya, lalu tempel sebagai `DATABASE_URL`
   di Railway.
3. Pakai **pooler**, bukan host langsung `db.<project-ref>.supabase.co`. Host
   langsung hanya bisa diakses lewat IPv6 (kecuali membeli add-on IPv4), dan
   Railway atau jaringan kantor sering tidak mendukungnya.
4. `sslmode=require` wajib.

> **Hati-hati dengan password yang salah.** Supabase memblokir IP yang
> berulang kali gagal login. Backend mencoba hingga 30 kali saat start, jadi
> satu kesalahan ketik bisa langsung membuat IP-nya diblokir. Gejalanya,
> koneksi diputus (`connection reset by peer`) walaupun password sudah
> dibetulkan. Cara membukanya: Dashboard → Project Settings → Database →
> **Network Bans**, lalu hapus IP-nya. Cek password sebelum redeploy.

Untuk memeriksa data produksi dari laptop, pakai alamat pooler yang sama di
psql atau aplikasi GUI (SSL: require). Perintah `cmd/inject-uat` juga membaca
alamat ini dari environment `DATABASE_URL`.

---

## Masalah yang sering muncul

| Gejala | Penyebab & solusi |
| --- | --- |
| `docker compose up` berhenti dengan pesan `isi POSTGRES_USER di .env` | File `.env` di root belum dibuat. Ulangi langkah 3. |
| `Cannot connect to the Docker daemon` | Docker Desktop belum dinyalakan. Buka aplikasinya, tunggu ikon paus berhenti berputar, lalu ulangi perintahnya. |
| `port is already allocated` (5432 / 8080 / 8333 / 8025) | Ada Postgres atau aplikasi lain yang memakai port itu. Matikan dulu, atau ubah port di `docker-compose.yml`. |
| Backend log: `password authentication failed` | `POSTGRES_PASSWORD` diganti setelah volume dibuat. Jalankan `docker compose down -v` lalu `up` lagi (data lokal hilang). |
| Frontend: `Failed to fetch` / login tidak jalan | Backend belum menyala. Cek `docker compose ps` dan `docker compose logs backend`. |
| Halaman `/internal/...` 404 | Memang begitu. Pakai `/staff-console/...`. |
| `npm install` gagal / error syntax | Versi Node terlalu lama. Pakai Node 20.9+. Cek dengan `node -v`. |
| Dokumen tidak bisa dibuka | Layanan `objectstore` mati. Jalankan `docker compose up -d objectstore`. |
| Backend log: `database: menunggu koneksi (n/30)` terus-menerus | Database belum menyala atau `DATABASE_URL` salah host/port. Di Docker, host-nya `db`. Tanpa Docker, host-nya `localhost`. |
| Koneksi ke Supabase: `connection reset by peer` | IP diblokir karena password salah berulang kali. Hapus IP-nya di Supabase → Database → **Network Bans** (lihat [Koneksi database](#koneksi-database-postgresql)). Bisa juga jaringan kantor yang memblokir port 5432; coba lewat jaringan lain. |
| `DATABASE_URL` tidak terbaca / password dianggap salah padahal benar | Ada karakter khusus di password yang belum di-URL-encode (misalnya `@` → `%40`). |
| Backend berhenti: `FRONTEND_URL masih "http://localhost:3000"` | Jalur email aktif tapi `FRONTEND_URL` belum diisi alamat frontend sebenarnya. Isi `FRONTEND_URL`. |
| Backend berhenti: `COOKIE_SAMESITE=none wajib disertai ALLOWED_ORIGIN` | Isi `ALLOWED_ORIGIN` dengan origin frontend (bukan `*`). |
| Dokumen hilang setelah redeploy Railway | `STORAGE_DRIVER` masih `disk`. Pakai `s3` (lihat tabel penyimpanan dokumen). |
| Semua orang ter-logout setiap backend restart | `AUTH_SECRET` kosong. Isi dengan `openssl rand -hex 32`. |

---

## Pemeriksaan sebelum commit

```bash
cd backend && go build ./... && go vet ./... && go test ./...
cd frontend && npx tsc --noEmit && npm run lint
cd frontend && npm run check:rules     # aturan bisnis & regresi yang pernah terjadi
cd frontend && npm run check:i18n      # kalimat yang belum diterjemahkan ke Inggris
```

---

## Fitur & alur data

Bagian ini memetakan setiap fitur (PBI) ke file yang dilewati datanya, dari
layar sampai tabel database. Urutan kolom di setiap tabel mengikuti arah
datanya: **layar → API → backend → tabel**.

- Semua path frontend relatif ke `frontend/`.
- Semua path backend relatif ke `backend/internal/`.
- Halaman staf di `app/internal/...` dibuka lewat `/staff-console/...` (lihat `middleware.ts`).
- Setiap permintaan yang mengubah data juga tercatat otomatis di `audit_log` (`audit/audit.go`), jadi tabel itu tidak ditulis ulang di setiap baris.

### Status registrasi

```mermaid
stateDiagram-v2
    [*] --> draft: supplier membuat registrasi
    draft --> submitted: supplier kirim
    [*] --> submitted: input manual / impor tim internal
    submitted --> approved: semua tim menyetujui bagiannya
    submitted --> rejected: ada field ditolak tim mana pun
    rejected --> submitted: supplier memperbaiki lalu kirim ulang
    approved --> submitted: permintaan ubah disetujui / edit internal diterapkan
```

Nilai status ada di `workflow/workflow.go`. Kolomnya adalah `vendors.status`.

### 1. Akun supplier: daftar, aktivasi, masuk, lupa password

| Langkah | Frontend | API | Backend | Tabel |
| --- | --- | --- | --- | --- |
| Daftar akun | `app/supplier/register/page.tsx`, `lib/vendorAuth.ts` | `POST /api/auth/vendor/register` | `auth/vendor_handler.go`, `auth/store.go` | `vendor_users` |
| Kode aktivasi 6 digit | `app/supplier/activate/page.tsx` | `POST /api/auth/vendor/verify`, `/resend` | `auth/vendor_handler.go` → `mailer/templates.go` (`VerifyEmail`) | `vendor_users`, `email_outbox` |
| Masuk | `app/supplier/login/page.tsx` | `POST /api/auth/vendor/login` | `auth/vendor_handler.go`, `auth/throttle.go`, `auth/cookie.go`, `auth/token.go` | `vendor_users` |
| Lupa / reset password | `app/supplier/forgot-password/`, `app/supplier/reset-password/` | `POST /api/auth/vendor/forgot`, `GET /reset-info`, `POST /reset` | `auth/vendor_handler.go` | `vendor_users`, `email_outbox` |
| Ganti password (wajib untuk akun buatan tim internal) | `app/supplier/change-password/page.tsx` | `POST /api/vendor/password` | `auth/account.go`, `auth/middleware.go` (`VendorPasswordGate`) | `vendor_users` |

### 2. Akun & sesi staf internal

| Langkah | Frontend | API | Backend | Tabel |
| --- | --- | --- | --- | --- |
| Superadmin membuat akun staf | `app/internal/admin/page.tsx` | `POST /api/admin/users` | `admin/users.go` → `mailer/templates.go` (`StaffActivationEmail`) | `admin_users`, `email_outbox` |
| Aktivasi lewat tautan email | `app/internal/activate/page.tsx` | `POST /api/auth/staff/activate` | `auth/staff_account.go` | `admin_users` |
| Masuk | `app/internal/login/page.tsx`, `lib/adminAuth.ts` | `POST /api/auth/login` | `auth/staff_handler.go`, `auth/throttle.go`, `auth/cookie.go` (cookie `jne_staff`) | `admin_users` |
| Buka `/login` saat masih masuk → langsung ke dashboard | `app/internal/login/page.tsx`, `lib/useAuthGuard.ts` | `GET /api/auth/me` | `auth/staff_handler.go` | `admin_users` |
| Wajib ganti password default | `app/internal/change-password/page.tsx` | `POST /api/auth/password` | `auth/staff_account.go` (`StaffPasswordGate`) | `admin_users` |
| Sesi dicabut saat password, username, role, atau status aktif berubah | otomatis (diarahkan ke login) | setiap rute staf | `auth/staff_account.go` (`staffSessionValid`), `admin/users.go` | `admin_users.sessions_valid_after` |

### 3. Registrasi supplier (formulir bertahap)

| Langkah | Frontend | API | Backend | Tabel |
| --- | --- | --- | --- | --- |
| Isi formulir + draft di browser | `app/supplier/registrations/new/page.tsx` (`RegistrationForm`), `lib/formDraft.ts`, `components/FieldEditor.tsx`, `components/TaxObjectEditor.tsx` | `GET /api/reference/field-rules`, `/pph`, `/special-provisions`, `/options/:list` | `vendor/rules.go`, `vendor/handler.go`, `options/handler.go` | `pph_reference`, `special_provisions`, `dropdown_options` |
| Simpan registrasi | sama | `POST /api/vendors` | `vendor/handler.go` (`Create`), `vendor/store.go` | `vendors`, `vendor_contacts`, `vendor_tax_mappings`, `vendor_bank_accounts` |
| Unggah dokumen + nomor & masa berlaku | sama, `components/FilePicker.tsx` | `POST /api/vendors/:id/documents` | `vendor/document.go`, `vendor/requireddocs.go`, `storage/`, `scanner/` | `vendor_documents` + storage (S3/disk) |
| Kirim untuk diverifikasi | sama | `POST /api/vendor/registrations/:id/submit` | `vendor/registration.go` (`SubmitMine`) → `mailer/templates.go` (`RegistrationSubmitted`) | `vendors.status`, `vendor_change_log`, `email_outbox` |
| Daftar & detail registrasi milik sendiri | `app/supplier/page.tsx`, `app/supplier/registrations/[id]/page.tsx`, `app/supplier/RegistrationTimeline.tsx` | `GET /api/vendor/registrations`, `/:id` | `vendor/registration.go` | `vendors` + tabel anaknya |
| Buka berkas dokumen | `components/DocumentPreview.tsx`, `lib/documents.ts` | `GET /api/vendor/files/:name` (supplier), `GET /api/files/:name` (staf) | `vendor/document.go` (`ServeOwnedFile`), `storage/` | `vendor_documents` |

### 4. Dokumen wajib, nomor & masa berlaku

Dokumen wajib **dihitung** dari isian vendor, tidak disimpan. Contohnya:
negara, Tipe Supplier, PKP Status, objek pajak, Sertifikat Khusus, dan
jumlah rekening.

| Bagian | Frontend | Backend |
| --- | --- | --- |
| Daftar dokumen wajib vendor | `lib/documentTypes.ts`, `lib/optionalDocs.ts` | `vendor/requireddocs.go` (`RequiredDocSlots`), `vendor/rules.go` (`MandatoryDocTypes`) |
| Dokumen yang **lahir** dari sebuah perubahan (Non-PKP → PKP butuh SPPKP, ganti rekening butuh buku rekening baru, ganti NPWP butuh kartu NPWP baru) | `components/StaffFieldFix.tsx`, `app/supplier/registrations/[id]/page.tsx` | `vendor/docneeds.go` (`DocNeedsForChange`) |
| Nomor & masa berlaku yang ikut setiap unggahan | `components/DocMetaFields.tsx` | `vendor/docmeta.go` (memanggil `ValidateDocNumber`, `CheckValidity`, `ValidToRequired` dari `vendor/rules.go` & `vendor/requireddocs.go`) |
| Pratinjau dokumen wajib sebelum mengajukan | sama | `POST /api/vendor/registrations/:id/edit-requests/doc-needs` (supplier), `POST /api/vendors/:id/correction/doc-needs` (staf) |

Data ini mendarat di `vendor_documents`, di kolom `doc_number`, `valid_from`, dan `valid_to`.

### 5. Verifikasi paralel per field (Procurement, Tax, Treasury)

| Langkah | Frontend | API | Backend | Tabel |
| --- | --- | --- | --- | --- |
| Antrean registrasi di dashboard | `app/internal/page.tsx`, `lib/aging.ts` | `GET /api/vendors` | `vendor/handler.go` (`List`), `vendor/store.go` | `vendors`, `vendor_review_signoffs` |
| Buka halaman verifikasi: field dipecah per tim, nilai lama ditampilkan | `app/internal/registrations/[id]/page.tsx`, `ReviewPanel.tsx`, `reviewTypes.ts` | `GET /api/vendors/:id/review` | `review/fields.go`, `review/changes.go`, `workflow/ownership.go` | `vendor_field_reviews`, `vendor_change_log`, `field_ownership` |
| Setujui / tolak field, lalu kunci bagian tim | sama | `POST /api/vendors/:id/review` | `review/handler.go`, `review/store.go`, `workflow/workflow.go` | `vendor_field_reviews`, `vendor_field_review_history`, `vendor_review_signoffs` |
| Semua tim selesai, status diputuskan, supplier diberi email | otomatis | (lanjutan rute di atas) | `review/handler.go` → `mailer/templates.go` (`RegistrationApproved` / `RegistrationRejected`) | `vendors.status`, `email_outbox` |

Pembagian field per tim ada di `review/fields.go` (bawaan) dan
`field_ownership` (pemindahan oleh superadmin). Izin per role ada di
`workflow/roles.go`.

### 6. Perbaikan oleh supplier setelah ditolak

| Langkah | Frontend | API | Backend | Tabel |
| --- | --- | --- | --- | --- |
| Field yang ditolak terbuka untuk diedit | `app/supplier/registrations/[id]/page.tsx`, `fieldKeys.ts` | `GET /api/vendor/registrations/:id` | `vendor/unlock.go`, `workflow/blocks.go` | `vendor_edit_unlocks` |
| Simpan perbaikan data | sama | `PUT /api/vendor/registrations/:id` | `vendor/registration.go` (`UpdateMine`) → `vendor/fix.go` | `vendors` + tabel anaknya, `vendor_change_log` |
| Ganti berkas dokumen yang ditolak | sama (`DocumentReplacer`) | `POST /api/vendors/:id/documents` (`replace_document_id`) | `vendor/document.go` (`replaceExistingDocument`), `vendor/docmeta.go` | `vendor_documents` |
| Kirim ulang: hanya keputusan yang ditolak atau yang datanya berubah yang diulang | sama | `POST /api/vendor/registrations/:id/submit` | `vendor/resubmit.go` | `vendor_field_reviews`, `vendor_review_signoffs`, `vendors.status` |

### 7. Permintaan ubah data dari supplier (registrasi sudah disetujui)

| Langkah | Frontend | API | Backend | Tabel |
| --- | --- | --- | --- | --- |
| Supplier memilih data + mengisi nilai baru + berkas wajib | `app/supplier/registrations/[id]/page.tsx` | `POST /api/vendor/registrations/:id/edit-requests` | `vendor/editrequest.go` (`collectProposals`, `requireNewMandatoryDocs`), `vendor/docneeds.go` | `vendor_edit_requests`, `vendor_edit_request_fields` (termasuk `doc_meta`) |
| Daftar permintaan + keputusan | `app/internal/EditRequestsPanel.tsx` (di dashboard) | `GET /api/edit-requests`, `/summary`, `POST /api/edit-requests/:id/decision` | `vendor/editrequest.go`, `vendor/addrow.go` (`insertNewDocument`) | `vendor_edit_requests`, `vendors` + anaknya, `vendor_documents` |
| Disetujui: nilai diterapkan dan registrasi masuk verifikasi ulang | otomatis | — | `vendor/editrequest.go` → `mailer/templates.go` (`EditRequestApplied`, `EditRequestReviewNeeded`) | `vendor_change_log`, `vendor_field_reviews`, `email_outbox` |

Yang memutuskan adalah pemegang izin `approve_edit_request` (bawaannya Procurement).

### 8. Edit data oleh tim internal + persetujuan

| Langkah | Frontend | API | Backend | Tabel |
| --- | --- | --- | --- | --- |
| Edit field milik tim sendiri (+ dokumen yang jadi wajib) | `components/StaffFieldFix.tsx` (dari `ReviewPanel.tsx`), `components/DocMetaFields.tsx` | `PUT /api/vendors/:id/correction` | `vendor/correction.go`, `vendor/correction_docs.go`, `vendor/permission.go` | lihat dua baris di bawah |
| Ganti satu berkas dokumen | `components/StaffFieldFix.tsx` (`StaffDocumentFix`) | `POST /api/vendors/:id/correction/document` | `vendor/correction_document.go` | sama |
| Dari PIC → jadi **usulan** | sama | sama | `vendor/correction_request.go` → `mailer/templates.go` (`CorrectionApprovalNeeded`) | `vendor_correction_requests` (+ berkas di storage) |
| Head Department / superadmin memutuskan (satu langkah, langsung final) | `app/internal/CorrectionRequestsPanel.tsx`, dashboard → Tampilan **Edit internal menunggu Head** | `GET /api/corrections`, `POST /api/corrections/:id/decision` | `vendor/correction_request.go` → `vendor/correction.go` (`applyCorrection`) → `vendor/correction_approve.go` | `vendors` + anaknya, `vendor_documents`, `vendor_change_log`, `vendor_field_reviews` |

Persetujuan Head Department langsung final. Field yang diedit tercatat
**disetujui atas nama Head** di riwayat keputusan, dan registrasi tidak kembali
ke antrean verifikasi (yang sudah disetujui tetap disetujui). Edit oleh
superadmin langsung berlaku tanpa usulan, dengan aturan yang sama.

`vendor/staffedit_undo.go` hanya menuntaskan simpanan lama dari sebelum aturan
ini berlaku, yaitu edit yang dulu masih menunggu verifikasi ulang.

### 9. Input supplier oleh tim internal (manual & impor massal)

| Langkah | Frontend | API | Backend | Tabel |
| --- | --- | --- | --- | --- |
| Input manual satu vendor | `app/internal/registrations/new/page.tsx` (memakai `RegistrationForm`) | `POST /api/internal/vendors` | `vendor/internalcreate.go` → `vendor/handler.go` (`Create`) | `vendors` + anaknya |
| Unduh templat impor | `app/internal/import/page.tsx` | `GET /api/import/template` | `importer/template.go` | — |
| Pratinjau berkas (tanpa menyimpan) | sama | `POST /api/import/preview` | `importer/parse.go`, `importer/normalize.go`, `importer/validate.go` (memakai `vendor/rules.go`) | `dropdown_options`, `pph_reference` (baca) |
| Jalankan impor | sama | `POST /api/import/commit` | `importer/handler.go` → `vendor/handler.go` (`LinkAccount`) → `auth/account.go` (`EnsureVendorAccount`: akun supplier + password acak) | `vendors` + anaknya, `vendor_users`, `email_outbox` |
| Unduh baris gagal | sama | `POST /api/import/failures` | `importer/failures.go` | — |
| Unggah dokumen vendor impor | `app/internal/registrations/[id]/StaffDocumentsCard.tsx` | `POST /api/vendors/:id/staff-documents` | `vendor/staffdoc.go`, `vendor/requireddocs.go` | `vendor_documents` |
| Data UAT lewat baris perintah | — | — | `cmd/inject-uat/` → `importer/inject.go` | sama dengan impor |

### 10. Masa berlaku data & Business Relationship

| Langkah | Frontend | API | Backend | Tabel |
| --- | --- | --- | --- | --- |
| Tetapkan masa berlaku | `app/internal/registrations/[id]/ValidityCard.tsx`, `app/internal/ValidityDialog.tsx` | `PUT /api/vendors/:id/validity` | `vendor/validity.go` | `vendors` |
| Tetapkan Prospective / Spend Authorized | `RelationshipCard.tsx`, `app/internal/RelationshipDialog.tsx` | `PUT /api/vendors/:id/relationship` | `vendor/relationship.go` | `vendors.business_relationship` |
| Pengingat H-30, H-7, lewat | otomatis (harian) | — | `validity/scheduler.go`, `validity/store.go` → `mailer/templates.go` (`ValidityExpiring`, `ValidityDigestInternal`) | `vendor_validity_notices`, `email_outbox` |

### 11. Ekspor Excel

| Langkah | Frontend | API | Backend | Tabel |
| --- | --- | --- | --- | --- |
| Pilih rentang tanggal, lihat jumlah | `app/internal/ExportPanel.tsx`, `app/internal/DateRangeFilter.tsx` | `GET /api/export/preview` | `export/filter.go` | `vendors` (yang `approved`) |
| Unduh Excel (format sama dengan templat impor) | sama | `GET /api/export` | `export/excel.go` (memakai `importer/template.go`) | `vendors`, `vendor_contacts`, `vendor_tax_mappings`, `vendor_bank_accounts`, `vendor_documents` |

### 12. Riwayat perubahan

| Langkah | Frontend | API | Backend | Tabel |
| --- | --- | --- | --- | --- |
| Riwayat satu registrasi (staf) | `components/ChangeHistory.tsx` | `GET /api/vendors/:id/history` | `vendor/changelog.go` | `vendor_change_log` |
| Riwayat supplier (satu atau semua registrasinya) | sama | `GET /api/vendor/registrations/:id/history`, `GET /api/vendor/history` | sama | sama |

### 13. Email, antrean kirim ulang, ringkasan harian

| Bagian | Frontend | API | Backend | Tabel |
| --- | --- | --- | --- | --- |
| Isi semua email | — | — | `mailer/templates.go` | — |
| Antrean + kirim ulang otomatis (1 menit … 6 jam) | — | — | `mailer/outbox.go` | `email_outbox` |
| Lihat & kirim ulang email gagal | `app/internal/EmailQueuePanel.tsx` | `GET /api/email-queue`, `POST /api/email-queue/retry` | `emailqueue/` | `email_outbox` |
| Ringkasan harian ke tim internal (Senin–Jumat 09:00) | — | — | `digest/scheduler.go`, `digest/store.go` → `mailer/templates.go` (`DailyDigest`) | `daily_digest_log` |

### 14. Pengaturan superadmin

| Bagian | Frontend | API | Backend | Tabel |
| --- | --- | --- | --- | --- |
| Pengguna staf | `app/internal/admin/page.tsx` | `/api/admin/users` (+ `/:id/activation`) | `admin/users.go`, `admin/guard.go` | `admin_users` |
| Role, tanggung jawab, field ownership | `app/internal/admin/RolesPanel.tsx` | `/api/admin/roles`, `/api/admin/field-ownership` | `roles/roles.go`, `workflow/roles.go`, `workflow/ownership.go` | `staff_roles`, `field_ownership` |
| Referensi PPh & ketentuan khusus | `app/internal/admin/TaxPanel.tsx` | `/api/admin/pph`, `/api/admin/provisions` | `admin/taxref.go` | `pph_reference`, `special_provisions` |
| Isi dropdown | `app/internal/admin/OptionsPanel.tsx` | `/api/admin/options/:list` | `options/handler.go`, `options/options.go`, `options/seed/` | `dropdown_options` |
| Audit log (lihat & export CSV) | `app/internal/admin/AuditPanel.tsx` | `GET /api/admin/audit`, `/export` | `audit/handler.go`, `audit/actions.go`, `audit/purge.go` | `audit_log` (dikunci trigger) |

### Tempat skema database

Semua tabel di atas dibuat dan dimigrasi di `database/migrate.go`, saat
backend start. Bentuk datanya di Go ada di `model/`, dan di frontend ada di
`lib/types.ts`.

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
| `docmeta.go` | Nomor & masa berlaku yang ikut setiap berkas yang diunggah, beserta pemeriksaannya. |
| `fix.go`, `unlock.go`, `resubmit.go` | Perbaikan field yang ditolak, membuka kolom untuk supplier, mengatur ulang verifikasi saat kirim ulang. |
| `editrequest.go` | Permintaan ubah data dari supplier setelah disetujui (diputuskan Procurement). |
| `correction.go`, `correction_document.go`, `correction_request.go`, `correction_docs.go` | Edit data oleh tim internal (sesuai bagian timnya) beserta persetujuan Head Department; `correction_docs.go` menangani dokumen yang jadi wajib karena editnya. |
| `permission.go` | Pemeriksaan izin staf per aksi (mengikuti role & field ownership). |
| `correction_approve.go` | Persetujuan edit internal = verifikasi: field yang diedit dicatat disetujui atas nama penyetujunya. |
| `staffedit_undo.go` | Menuntaskan simpanan "isi sebelum edit" yang lahir sebelum persetujuan Head menjadi final (tidak ada simpanan baru). |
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
