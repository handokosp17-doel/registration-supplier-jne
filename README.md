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
[Menambah field](#menambah-field-baru-panduan-vibe-coding) ·
[Fitur & alur data](#fitur--alur-data) ·
[Struktur folder](#struktur-folder)

---

## Install di laptop baru

Panduan ini ditulis untuk orang yang **belum pernah ngoding**. Ikuti urut dari
atas ke bawah, jangan lompat. Setiap langkah ditutup dengan bagian
**✅ Berhasil kalau…** — kalau hasilnya tidak sama, berhenti dulu dan cek
[Masalah yang sering muncul](#masalah-yang-sering-muncul).

**Yang dibutuhkan:**

- Laptop Mac atau Windows 10/11, RAM minimal 8 GB, ruang kosong minimal 10 GB.
- Internet lancar (pertama kali akan mengunduh sekitar 2–3 GB).
- Waktu sekitar **45–90 menit** untuk pertama kali. Berikutnya cukup 1 menit.
- Hak admin di laptop (untuk memasang aplikasi).

### Kamus kecil

| Istilah | Artinya |
| --- | --- |
| **Terminal** | Jendela tempat mengetik perintah. Di Mac namanya **Terminal**, di Windows **PowerShell**. Keduanya sudah ada di laptop — tidak perlu dipasang. |
| **Perintah** | Satu baris teks di dalam kotak abu-abu seperti `git --version`. Salin, tempel ke terminal, lalu tekan **Enter**. |
| **Folder proyek** | Folder `registration-supplier-jne` hasil langkah 2. Hampir semua perintah dijalankan dari sini. |
| **Docker** | Aplikasi yang menjalankan database, penyimpanan dokumen, email palsu, dan backend tanpa perlu memasangnya satu per satu. |
| **Backend / Frontend** | Backend = "mesin" di belakang layar (port 8080). Frontend = tampilan web yang dibuka di browser (port 3000). |
| `localhost` | Artinya "laptop ini sendiri". `http://localhost:3000` hanya bisa dibuka dari laptop yang menjalankannya. |

**Cara menjalankan perintah di terminal:**

1. Salin perintahnya (hanya teksnya, tanpa tulisan setelah tanda `#` — itu
   catatan, boleh ikut tersalin, tidak berpengaruh).
2. Tempel ke terminal: Mac `Cmd + V`; Windows PowerShell `Ctrl + V` atau
   klik kanan.
3. Tekan **Enter**, lalu **tunggu** sampai baris ketik muncul lagi (di Mac
   biasanya diakhiri `%`, di PowerShell diawali `PS C:\...>`). Selama belum
   muncul, perintahnya masih berjalan — jangan diketik apa-apa dulu.
4. Jalankan **satu baris per Enter**. Boleh juga menempel beberapa baris
   sekaligus, tetapi kalau ada yang gagal, perintah sesudahnya tetap berjalan
   dan pesan galatnya mudah terlewat.
5. Teks yang diawali `→` di panduan ini adalah contoh hasil yang muncul, **bukan**
   untuk diketik.

Semua perintah di panduan ini **sama persis untuk Mac dan Windows**. Yang
berbeda hanya cara memasang aplikasi (langkah 1) — di sana ditulis per sistem.

### Gambaran: apa saja yang akan jalan

| Komponen | Jalan di | Alamat / port |
| --- | --- | --- |
| PostgreSQL, database (`db`) | Docker | 5432 |
| SeaweedFS, penyimpanan dokumen (`objectstore`) | Docker | 8333 |
| Mailpit, kotak masuk email palsu (`mailpit`) | Docker | http://localhost:8025 |
| Backend Go (`backend`) | Docker | http://localhost:8080 |
| Frontend Next.js | langsung di laptop (`npm run dev`) | http://localhost:3000 |

Semua jalan di Docker **kecuali frontend**. Kelima port di atas harus tidak
dipakai aplikasi lain.

### Langkah 0 — Buka terminal

**Mac:** tekan `Cmd + Spasi`, ketik `Terminal`, tekan Enter.

**Windows:** klik tombol Start, ketik `PowerShell`, klik **Windows
PowerShell**. Di Windows 11 boleh juga aplikasi **Terminal** — isinya
PowerShell juga. Tidak perlu "Run as administrator".

> Jangan pakai **Command Prompt** (`cmd`): sebagian perintah di panduan ini
> (`cp`, `ls`, `~`) tidak dikenalnya.

### Langkah 1 — Pasang aplikasi yang dibutuhkan

Pasang keempatnya. Setelah semuanya terpasang, **tutup terminal lalu buka
lagi**, supaya terminal mengenali aplikasi yang baru dipasang.

**1a. Git** — untuk mengambil kode.
- Mac: di terminal ketik `git --version`. Kalau muncul jendela "install
  command line developer tools", klik **Install** dan tunggu selesai.
- Windows: unduh dari https://git-scm.com/download/win, jalankan, klik
  **Next** terus sampai **Finish**. Pilihan bawaannya sudah benar — termasuk
  "Git from the command line and also from 3rd-party software", yang membuat
  perintah `git` bisa dipakai dari PowerShell. Aplikasi "Git Bash" yang ikut
  terpasang tidak perlu dibuka.

**1b. Docker Desktop** — https://www.docker.com/products/docker-desktop/
- Mac: pilih **Apple Silicon** (Mac M1/M2/M3/M4) atau **Intel** — cek di menu
  Apple → **About This Mac**, baris "Chip". Buka file `.dmg`, seret ikon
  Docker ke folder Applications.
- Windows: jalankan installer, centang **Use WSL 2** bila ditanya, lalu
  restart laptop bila diminta. Kalau muncul pesan WSL perlu diperbarui, buka
  PowerShell sebagai administrator dan jalankan `wsl --update`.
- Buka aplikasi Docker Desktop. Boleh lewati login (**Skip**). Tunggu sampai
  tulisan di pojok kiri bawah menjadi **Engine running** (hijau).
- Docker Desktop **harus menyala** setiap kali aplikasi ini dipakai.

**1c. Node.js** — https://nodejs.org/ → unduh versi **LTS** (tombol yang
kiri/hijau). Jalankan installer, klik **Next/Continue** terus sampai selesai.
Versi minimal 20.9. Di Windows, bila installer menawarkan "Tools for Native
Modules", **tidak usah dicentang**.

**Khusus Windows — izinkan PowerShell menjalankan `npm`.** Bawaannya Windows
memblokir skrip, dan `npm` akan ditolak dengan pesan *running scripts is
disabled on this system*. Cukup sekali seumur laptop: buka PowerShell, jalankan

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

lalu ketik `Y` dan Enter bila ditanya. Ini hanya berlaku untuk akun Windows
Anda dan hanya mengizinkan skrip yang ada di laptop sendiri.

**1d. Visual Studio Code** (editor teks untuk mengubah file konfigurasi) —
https://code.visualstudio.com/ → unduh, pasang.

**Cek semuanya** — buka terminal baru, jalankan satu per satu:

```bash
git --version            # → git version 2.x.x
docker --version         # → Docker version 2x.x.x
docker compose version   # → Docker Compose version v2.x.x
node -v                  # → v22.x.x (harus v20.9 atau lebih baru)
npm -v                   # → 10.x.x
```

**✅ Berhasil kalau** kelima perintah menampilkan nomor versi. Kalau muncul
`command not found` / `is not recognized`, aplikasinya belum terpasang atau
terminalnya belum dibuka ulang.

### Langkah 2 — Ambil kode

Masuk ke folder Documents, lalu unduh kodenya:

```bash
cd ~/Documents
git clone https://github.com/FadhilNurA/registration-supplier-jne.git
cd registration-supplier-jne
```

Kalau repo-nya privat, Git akan meminta login GitHub — ikuti jendela yang
muncul. Tanpa akses ke repo, minta pemiliknya menambahkan akun GitHub Anda.

**✅ Berhasil kalau** perintah `ls` menampilkan antara lain `backend`,
`frontend`, `docker-compose.yml`, dan `README.md`.

> Setiap kali membuka terminal baru untuk proyek ini, masuk dulu ke foldernya:
> `cd ~/Documents/registration-supplier-jne`

### Langkah 3 — Siapkan file konfigurasi

Aplikasi membaca pengaturannya dari tiga file. Contohnya sudah ada; tinggal
disalin. Jalankan dari folder proyek:

```bash
cp .env.example .env
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
```

Perintah ini tidak menampilkan apa-apa bila berhasil — itu normal.

| File | Gunanya | Perlu diubah? |
| --- | --- | --- |
| `.env` (di folder proyek) | Password database & storage untuk Docker. | **Ya, 2 baris** (di bawah). |
| `backend/.env` | Pengaturan backend: password akun staf, email, dll. | Tidak, untuk pemakaian lokal. |
| `frontend/.env.local` | Alamat backend untuk frontend. | Tidak. |

**Ubah 2 password di `.env`:**

1. Buka folder proyek di VS Code:
   ```bash
   code .
   ```
   Kalau `code` tidak dikenal: buka VS Code → **File → Open Folder…** → pilih
   folder `Documents/registration-supplier-jne`.
2. Di panel kiri VS Code, klik file **`.env`** (paling atas, bukan
   `.env.example`). File berawalan titik memang tersembunyi di Finder/Explorer
   — itulah sebabnya dibuka lewat VS Code.
3. Ganti teks setelah tanda `=` pada dua baris ini dengan password buatan
   sendiri:
   ```
   POSTGRES_PASSWORD=ganti-dengan-password-kuat
   S3_SECRET_KEY=ganti-dengan-secret-kuat
   ```
   Contoh: `POSTGRES_PASSWORD=RahasiaLokal2026`.
   - Pakai **huruf dan angka saja** — tanpa spasi, tanpa `@ # / : % "`.
   - Tidak perlu diingat; password ini hanya dipakai Docker di laptop Anda.
4. Simpan: `Cmd + S` (Mac) atau `Ctrl + S` (Windows).

> ⚠️ `POSTGRES_PASSWORD` hanya berlaku saat database **pertama kali** dibuat
> (langkah 4). Kalau diganti sesudahnya, backend gagal masuk ke database. Cara
> membereskannya ada di [Masalah yang sering muncul](#masalah-yang-sering-muncul).

**✅ Berhasil kalau** di VS Code ada file `.env`, `backend/.env`, dan
`frontend/.env.local`, dan dua baris di atas sudah berisi password Anda.

### Langkah 4 — Jalankan backend, database, storage, dan email

Pastikan Docker Desktop menyala (**Engine running**). Dari folder proyek:

```bash
docker compose up --build -d
```

Pertama kali, ini butuh **5–20 menit**: Docker mengunduh bahan-bahannya lalu
merakit backend. Layar akan dipenuhi tulisan yang bergerak — itu normal.
Tunggu sampai baris ketik muncul lagi, dengan beberapa baris akhir bertuliskan
`Started` atau `Healthy`.

Cek hasilnya:

```bash
docker compose ps
```

**✅ Berhasil kalau** ada 4 baris — `my_postgres_db`, `object_storage`,
`mailpit`, `gin_backend` — dan kolom STATUS-nya `Up` / `running` / `healthy`.

Lalu buka **http://localhost:8080/api/ping** di browser.

**✅ Berhasil kalau** muncul tulisan yang memuat
`Backend JNE Vendor Registration berjalan`.

Kalau belum muncul, tunggu 30 detik lalu muat ulang. Masih belum? Lihat log
backend:

```bash
docker compose logs backend --tail 50
```

Yang sehat diakhiri `database: migrasi selesai` dan `Listening and serving
HTTP on :8080`. Saat menyala pertama kali, backend otomatis membuat semua
tabel, mengisi data referensi (objek pajak, dropdown, wilayah), dan membuat
akun staf bawaan. **Tidak ada langkah database manual.**

### Langkah 5 — Jalankan frontend

Buka **jendela terminal baru** (Mac `Cmd + N` di Terminal; Windows buka
PowerShell sekali lagi dari tombol Start). Terminal ini akan terus terpakai
selama frontend menyala.

```bash
cd ~/Documents/registration-supplier-jne/frontend
npm install
npm run dev
```

- `npm install` mengunduh pustaka frontend, 1–5 menit. Cukup sekali (ulangi
  hanya bila disuruh, mis. setelah `git pull`). Tulisan `warn` / `deprecated`
  boleh diabaikan; yang jadi masalah hanya `ERR!`.
- `npm run dev` menyalakan frontend.

**✅ Berhasil kalau** muncul `Ready` dan `Local: http://localhost:3000`.

**Jangan tutup terminal ini** — menutupnya berarti mematikan frontend.

### Langkah 6 — Buka & coba aplikasinya

| Halaman | Alamat |
| --- | --- |
| Portal supplier (daftar / masuk) | http://localhost:3000 |
| Login staf internal JNE | http://localhost:3000/staff-console/login |
| Kotak masuk email lokal (Mailpit) | http://localhost:8025 |

Membuka halaman pertama kali agak lambat (5–20 detik) karena frontend sedang
menyiapkannya. Berikutnya cepat.

**Akun staf bawaan** (dibuat otomatis):

| Username | Peran |
| --- | --- |
| `jne_admin` | superadmin: pengaturan, pengguna, persetujuan edit (Head Department), bisa mewakili semua tim |
| `jne_procurement` | verifikator Supplier Identity |
| `jne_tax` | verifikator perpajakan |
| `jne_treasury` | verifikator rekening bank |

**Password-nya:** buka `backend/.env` di VS Code, cari baris
`ADMIN_PASSWORD=` — teks setelah `=` itulah password-nya. Baris
`REVIEWER_PASSWORD=` untuk tiga akun verifikator; kalau kosong, password-nya
sama dengan `ADMIN_PASSWORD`.

> Alamat login staf sengaja **bukan** `/internal/login` (alamat itu 404).
> Segmennya diatur `STAFF_PATH`, di frontend dan di backend, dan keduanya harus
> sama. Bawaannya `staff-console`. Frontend membacanya saat berjalan, jadi
> nilainya tidak ikut ke JavaScript browser. Nama lama `NEXT_PUBLIC_STAFF_PATH`
> di frontend masih diterima.

**Coba alur supplier:**

1. Buka http://localhost:3000, klik **Daftar**. Email apa saja boleh — tidak
   ada email yang benar-benar terkirim.
2. Buka Mailpit di http://localhost:8025. **Kode aktivasi 6 digit** ada di
   email yang baru masuk.
3. Masukkan kodenya, masuk, isi formulir registrasi, unggah dokumen (PDF/JPG
   apa saja boleh untuk uji coba), lalu kirim.

**Coba alur staf:**

1. Buka http://localhost:3000/staff-console/login, masuk sebagai salah satu
   akun di atas.
2. Supplier yang baru dikirim muncul di dashboard. Setiap tim (Procurement,
   Tax, Treasury) memverifikasi bagiannya masing-masing.

**✅ Instalasi selesai** kalau Anda bisa mendaftar sebagai supplier, menerima
kodenya di Mailpit, dan melihat registrasinya dari akun staf.

**Data contoh untuk mencoba semua filter dashboard** (opsional, hanya lokal).
Setelah ada minimal satu registrasi, jalankan dari folder proyek:

```bash
docker compose cp backend/scripts/dummy-data.sql db:/tmp/dummy-data.sql
docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -f /tmp/dummy-data.sql'
```

Hasilnya 12 supplier bernama `[DUMMY] ...`: menunggu verifikasi, sudah
diverifikasi satu tim, ditolak (menunggu supplier), disetujui dengan masa
berlaku berbeda-beda (belum diatur / masih lama / hampir habis / kedaluwarsa),
permintaan ubah dari supplier, dan edit internal yang menunggu Head. Aman
dijalankan ulang. Untuk menghapus semuanya, buka `psql` (lihat
[Koneksi database](#koneksi-database-postgresql)) lalu jalankan
`DELETE FROM vendors WHERE vendor_name LIKE '[DUMMY]%';`

### Langkah 7 — Mematikan & menyalakan lagi

**Selesai kerja:**
1. Di terminal frontend, tekan `Ctrl + C` (Mac juga `Ctrl`, bukan `Cmd`).
2. Di folder proyek: `docker compose stop`
3. Docker Desktop boleh ditutup.

**Mulai kerja lagi:**
1. Buka Docker Desktop, tunggu **Engine running**.
2. Terminal 1:
   ```bash
   cd ~/Documents/registration-supplier-jne
   docker compose start
   ```
3. Terminal 2:
   ```bash
   cd ~/Documents/registration-supplier-jne/frontend
   npm run dev
   ```

**Mengambil versi kode terbaru:**

```bash
cd ~/Documents/registration-supplier-jne
git pull
docker compose up --build -d     # rakit ulang backend dengan kode baru
cd frontend
npm install                      # pustaka frontend baru, bila ada
npm run dev
```

| Perintah | Fungsi | Data hilang? |
| --- | --- | --- |
| `docker compose stop` | matikan semua layanan Docker | tidak |
| `docker compose start` | nyalakan lagi | tidak |
| `docker compose down` | hapus container | tidak, data tetap tersimpan |
| `docker compose down -v` | hapus container **dan semua data** | **ya — seluruh database & dokumen lokal** |

Data yang Anda isi saat uji coba (supplier, dokumen) tetap tersimpan setelah
laptop dimatikan, selama tidak menjalankan `down -v`.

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
| `STAFF_PATH` | **wajib** | Segmen URL konsol staf. Harus sama dengan `STAFF_PATH` di frontend. |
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
| `FILE_ENCRYPTION_KEY` | **wajib** | Kunci 32 byte (`openssl rand -base64 32`) untuk menyandikan dokumen dengan AES-256-GCM sebelum disimpan. Kosong = dokumen tersimpan tanpa sandi. Berkas lama disandikan otomatis saat backend menyala. **Kunci hilang = semua dokumen hilang**: simpan salinannya di luar server. Setelah diisi, signed URL tidak dipakai lagi (berkas selalu lewat backend), dan image backend lama tidak bisa membuka dokumennya. |
| `FILE_ENCRYPTION_OLD_KEYS` | — | Kunci sebelumnya (dipisah koma) saat rotasi. Hanya untuk membuka; berkasnya disandikan ulang dengan kunci aktif. |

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
| `STAFF_ACTIVATION_TTL_HOURS` | — | Masa berlaku tautan aktivasi staf, dalam jam. Di tautan itu pemiliknya membuat password sendiri (tidak ada lagi password default). |
| `STAFF_PASSWORD_RESET_TTL_HOURS` | — | Masa berlaku tautan reset password staf yang dikirim superadmin, dalam jam (bawaan 24). |
| `REVIEW_STAGES` | — | Tim verifikator, maksimal 3, misalnya `procurement,tax,treasury`. Isi `admin` bila satu orang memegang semua bagian. |

**Akun supplier**

| Variabel | Produksi | Fungsi |
| --- | --- | --- |
| `REQUIRE_EMAIL_VERIFICATION` | `true` | Wajib memasukkan kode aktivasi sebelum bisa masuk. |
| `EMAIL_VERIFICATION_TTL_MINUTES` | — | Umur kode aktivasi, dalam **menit**. Bawaan 10. (`EMAIL_VERIFICATION_TTL_HOURS` yang lama sudah tidak dibaca.) |
| `VERIFICATION_RESEND_COOLDOWN_MINUTES` | — | Jeda minimum antar kirim ulang kode. |
| `PASSWORD_RESET_TTL_HOURS` | — | Umur tautan reset password. |
| `PASSWORD_RESET_COOLDOWN_MINUTES` | — | Jeda minimum antar email "Lupa password" untuk satu akun. Bawaan 2 menit. |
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
| `STAFF_PATH` | Segmen URL konsol staf, dibaca server saat berjalan (bukan saat build). Harus sama dengan `STAFF_PATH` di backend. Nama lama `NEXT_PUBLIC_STAFF_PATH` masih diterima. |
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
- Tabel objek pajak (`pph_reference`) mengikuti **baris** sheet **Master & Mapping Tax** di `Source dokumen Data & Data Model.xlsx` (objek, kualifikasi, urutan). **Tarif dan Kategori PPh-nya mengikuti peraturan**, bukan kolom tarif sheet yang tersalin ke bawah: konstruksi PP 9/2022 (1,75% / 2,65% / 4% / 3,5% / 6%, sama untuk Badan dan Orang Pribadi), PPh 21 tarif progresif Pasal 17 × 50% bruto, sewa harta selain tanah/bangunan PPh 23 2%. Rinciannya di komentar `backend/internal/database/pph_sync.go`. Database yang sudah berjalan disamakan sekali saja oleh `pph_sync.go` (dicatat di tabel `data_fixes`); baris yang tidak ada di sheet dinonaktifkan, bukan dihapus, supaya registrasi lama tetap terbaca. Sesudah itu perubahan dilakukan lewat layar Data Pajak.
- Dokumen SBU ("Sertifikat Badan Usaha / Kompetensi Kerja") hanya dituntut bila objek pajak yang dipilih punya dokumen wajib berisi kata "Sertifikat" — saat ini semua kualifikasi konstruksi "Memiliki …", untuk Badan maupun Orang Pribadi (`DocTypesFromRequiredDoc` di `backend/internal/vendor/rules.go`).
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

Berlaku sama di Mac dan PowerShell. Berkasnya dibuat di dalam container lalu
disalin keluar, supaya tidak bergantung pada `>` / `<` — PowerShell tidak
mengenal `<`, dan `>`-nya mengubah encoding berkas sehingga tidak bisa
di-restore.

```bash
# backup → berkas backup.sql di folder proyek
docker compose exec db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /tmp/backup.sql'
docker compose cp db:/tmp/backup.sql backup.sql

# restore dari backup.sql (sebaiknya database kosong, mis. setelah down -v lalu up)
docker compose cp backup.sql db:/tmp/backup.sql
docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /tmp/backup.sql'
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
| `command not found` / `is not recognized as an internal or external command` | Aplikasinya belum terpasang, atau terminal belum dibuka ulang sesudah memasangnya. Tutup terminal, buka lagi, ulangi. Masih sama → pasang ulang (langkah 1). |
| Windows: perintah `cp` / `ls` tidak dikenal | Anda memakai Command Prompt. Pakai **PowerShell** (langkah 0). |
| Windows: `npm` ditolak, *running scripts is disabled on this system* | Jalankan sekali `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`, jawab `Y` (langkah 1c). |
| Windows: `The token '&&' is not a valid statement separator` | PowerShell versi lama tidak mengenal `&&`. Jalankan perintahnya satu per satu (pisahkan di tanda `&&`). |
| `fatal: repository not found` / diminta login saat `git clone` | Repo-nya privat. Login GitHub di jendela yang muncul, dan pastikan akun Anda sudah diberi akses oleh pemilik repo. |
| `No such file or directory` saat `cd` | Anda tidak sedang di folder yang benar. Jalankan `cd ~/Documents/registration-supplier-jne` dulu. |
| `docker compose up` berhenti dengan pesan `isi POSTGRES_USER di .env` | File `.env` di folder proyek belum dibuat. Ulangi langkah 3. |
| `Cannot connect to the Docker daemon` / `docker daemon is not running` | Docker Desktop belum menyala. Buka aplikasinya, tunggu **Engine running**, lalu ulangi perintahnya. |
| Windows: Docker Desktop menampilkan error **WSL** | Buka PowerShell sebagai administrator (klik kanan → Run as administrator), jalankan `wsl --update`, restart laptop. |
| `docker compose up --build` diam lama sekali (lebih dari 20 menit) | Biasanya internet lambat atau terputus. Tekan `Ctrl + C`, pastikan internet lancar, jalankan lagi perintah yang sama — bagian yang sudah terunduh tidak diulang. |
| `port is already allocated` (5432 / 8080 / 8333 / 8025) | Ada aplikasi lain yang memakai port itu — paling sering Postgres yang pernah dipasang sendiri. Matikan aplikasi itu dulu, atau ubah port di `docker-compose.yml`. |
| `gin_backend` tidak ada / statusnya `Exited` di `docker compose ps` | Lihat sebabnya: `docker compose logs backend --tail 50`, lalu cocokkan pesannya dengan baris lain di tabel ini. |
| Backend log: `password authentication failed` | `POSTGRES_PASSWORD` di `.env` diganti setelah database dibuat. Kalau belum ada data penting: `docker compose down -v` lalu `docker compose up --build -d` (**semua data lokal hilang**). Kalau datanya mau disimpan, lihat "Mengganti password database lokal" di [Koneksi database](#koneksi-database-postgresql). |
| `npm install` berisi `ERR!` | Biasanya versi Node terlalu lama (`node -v` harus v20.9+) atau internet terputus. Perbarui Node (langkah 1c), lalu ulangi. |
| `npm run dev`: `Port 3000 is in use` | Frontend sudah menyala di terminal lain, atau aplikasi lain memakai port 3000. Tutup terminal frontend yang lama (`Ctrl + C`), lalu ulangi. |
| Lupa password akun staf | Buka `backend/.env`, lihat baris `ADMIN_PASSWORD` (dan `REVIEWER_PASSWORD`). |
| Kode aktivasi tidak datang | Email tidak pernah dikirim sungguhan di lokal. Buka Mailpit: http://localhost:8025. |
| Frontend: `Failed to fetch` / login tidak jalan | Backend belum menyala. Cek `docker compose ps` dan `docker compose logs backend`. |
| Halaman `/internal/...` 404 | Memang begitu. Pakai `/staff-console/...`. |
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

Dari folder proyek, satu baris per Enter (berlaku di Mac maupun PowerShell):

```bash
cd backend
go build ./...
go vet ./...
go test ./...
cd ../frontend
npx tsc --noEmit
npm run lint
npm run check:rules     # aturan bisnis & regresi yang pernah terjadi
npm run check:i18n      # kalimat yang belum diterjemahkan ke Inggris
cd ..
```

---

## Menambah field baru (panduan vibe coding)

Bagian ini untuk yang menulis kode lewat AI (Claude Code, Cursor, Copilot,
dll.). Anda tidak perlu menulis kodenya sendiri, tetapi perlu tahu **di mana**
satu field tinggal, supaya bisa memberi perintah yang lengkap ke AI dan
memeriksa hasilnya.

### Alur kerja yang aman

1. **Buat branch** — jangan langsung di `main`, karena `main` bisa ikut
   ter-deploy ke production:
   ```bash
   git switch main
   git pull
   git switch -c feat/nama-fitur
   ```
2. **Minta AI mengerjakannya** pakai templat perintah di bawah.
3. **Jalankan di laptop** (langkah 4–5 instalasi). Bila backend sudah jalan di
   Docker, rakit ulang dengan `docker compose up --build -d`. Frontend
   (`npm run dev`) menyesuaikan sendiri.
4. **Coba sebagai supplier dan staf** (lihat "Cara memeriksa" di bawah).
5. **Tunjukkan ke orang** — share screen dari laptop sendiri. Data yang
   dipakai hanya data uji di laptop Anda; production tidak tersentuh.
6. **Simpan**: `git add -A`, `git commit -m "feat: ..."`, `git push -u origin feat/nama-fitur`.
7. **Rilis** setelah disetujui: gabungkan ke `main` (Pull Request di GitHub),
   lalu rilis backend dengan `backend/scripts/release.sh <tag>` dan tekan
   **Redeploy** di Railway. Kolom database baru dibuat otomatis saat backend
   menyala — tidak ada langkah database manual.

### Di mana satu field tinggal

Contoh nyata: field **NITKU** (`vendor.npwp_nitku`) melewati semua lapisan ini.
Cari `npwp_nitku` di file-file berikut untuk melihat polanya.

| # | Lapisan | File | Isinya |
| --- | --- | --- | --- |
| 1 | Kolom database | `backend/internal/database/migrate.go` | `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS ... TEXT NOT NULL DEFAULT ''` |
| 2 | Bentuk data | `backend/internal/model/vendor.go` (dan `model/review.go`) | Satu baris struct, mis. `NpwpNitku string \`json:"npwp_nitku"\`` |
| 3 | Membaca dari database | `backend/internal/vendor/store.go` | Ikut di `SELECT` dan di `Scan` — urutannya harus sama |
| 4 | Menyimpan registrasi baru | `backend/internal/vendor/handler.go` (supplier & input staf), `importer/handler.go` (impor) | Ikut di `INSERT` |
| 5 | Aturan isian | `backend/internal/vendor/rules.go` | Wajib/tidak, panjang, hanya angka, pesan galat |
| 6 | Boleh diubah setelah dikirim | `backend/internal/vendor/fix.go` | Daftar kolom yang boleh diperbaiki / diubah lewat permintaan ubah dan edit internal |
| 7 | Daftar verifikasi & tim pemeriksa | `backend/internal/review/fields.go`, `workflow/blocks.go` | Masuk bagian mana (`ScopeIdentity` = Procurement, `ScopeTax` = Tax, rekening = Treasury) |
| 8 | Ekspor Excel Oracle | `backend/internal/export/excel.go` | Nama kolom di file ekspor |
| 9 | Impor massal | `backend/internal/importer/template.go`, `importer/validate.go` | Kolom di templat impor dan pemeriksaannya |
| 10 | Formulir supplier | `frontend/app/supplier/registrations/new/page.tsx` | Nilai awal, kotak isian, validasi, ringkasan sebelum kirim |
| 11 | Tipe data frontend | `frontend/lib/types.ts` | Satu baris di `Vendor` |
| 12 | Terjemahan Inggris | `frontend/lib/locales/en.ts` | Label dan pesan baru |

Tidak semua field perlu semua lapisan. Field yang tidak diekspor ke Oracle
melewati #8; field yang tidak ada di templat impor melewati #9. Tetapi #1–#7,
#10–#12 hampir selalu perlu.

### Templat perintah untuk AI

Salin, isi bagian `<...>`, lalu tempel ke AI:

```
Tambahkan field baru di registrasi supplier.

- Nama di layar: <mis. "Nomor SIUP">
- Nama kolom: <mis. siup_number>
- Jenis isian: <teks bebas / hanya angka N digit / pilihan: A, B, C / tanggal>
- Wajib? <ya / tidak / hanya bila ...>
- Untuk supplier: <semua / hanya Corporate / hanya Indonesia>
- Tampil di langkah formulir: <mis. Identitas Perusahaan, sesudah NIB>
- Diverifikasi tim: <Procurement / Tax / Treasury>
- Ikut ekspor Oracle? <ya, nama kolom "..." / tidak>
- Ikut templat impor? <ya / tidak>

Ikuti pola field npwp_nitku di semua lapisan yang tertulis di README bagian
"Di mana satu field tinggal". Kolom database ditambah dengan ADD COLUMN IF NOT
EXISTS dan DEFAULT, jangan mengubah atau menghapus kolom lama. Tambahkan
terjemahan Inggrisnya. Setelah selesai jalankan pemeriksaan di README bagian
"Pemeriksaan sebelum commit" dan laporkan hasilnya.
```

### Cara memeriksa hasilnya

| Cek | Caranya |
| --- | --- |
| Muncul di formulir | Daftar supplier baru (http://localhost:3000), isi sampai langkah tempat field itu. |
| Aturan wajibnya jalan | Kosongkan field, coba lanjut — harus ditolak dengan pesan yang jelas. |
| Tersimpan | Kirim registrasi, buka lagi halaman registrasinya — nilainya masih ada. |
| Muncul di verifikasi | Masuk sebagai staf tim yang dituju, buka registrasinya — field ada di bagian yang benar dan bisa disetujui/ditolak. |
| Bisa diperbaiki | Tolak field itu sebagai staf, masuk lagi sebagai supplier — field bisa diubah lalu dikirim ulang. |
| Ekspor / impor (bila ikut) | Unduh ekspor Excel; unduh templat impor dan pastikan kolomnya ada. |
| Pemeriksaan otomatis | Jalankan perintah di [Pemeriksaan sebelum commit](#pemeriksaan-sebelum-commit). |

### Hal yang jangan dilakukan

- **Jangan mengganti nama atau menghapus kolom database yang sudah ada.** Data
  supplier di production ada di sana. Kalau perlu nama baru, tambah kolom baru.
- **Jangan menulis password, API key, atau isi `.env` ke dalam kode** atau ke
  perintah AI.
- **Jangan push langsung ke `main`** sebelum fiturnya ditunjukkan dan
  disetujui.

---

## Fitur & alur data

Bagian ini memetakan setiap fitur (PBI) ke file yang dilewati datanya, dari
layar sampai tabel database. Urutan kolom di setiap tabel mengikuti arah
datanya: **layar → API → backend → tabel**.

- Semua path frontend relatif ke `frontend/`.
- Semua path backend relatif ke `backend/internal/`.
- Halaman staf di `app/internal/...` dibuka lewat `/staff-console/...` (lihat `proxy.ts`).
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
| Aktivasi lewat tautan email: pemilik membuat password sendiri | `app/internal/activate/page.tsx` | `GET /api/auth/staff/activation-info`, `POST /api/auth/staff/activate` | `auth/staff_account.go` | `admin_users` |
| Staf lupa password: superadmin mengirim tautan reset (halaman yang sama) | `app/internal/admin/page.tsx` → `app/internal/activate/page.tsx` | `POST /api/admin/users/:id/password-link` | `admin/users.go` (`SendPasswordLink`) → `mailer/templates.go` (`StaffPasswordResetEmail`) | `admin_users`, `email_outbox` |
| Masuk | `app/internal/login/page.tsx`, `lib/adminAuth.ts` | `POST /api/auth/login` | `auth/staff_handler.go`, `auth/throttle.go`, `auth/cookie.go` (cookie `jne_staff`) | `admin_users` |
| Buka `/login` saat masih masuk → langsung ke dashboard | `app/internal/login/page.tsx`, `lib/useAuthGuard.ts` | `GET /api/auth/me` | `auth/staff_handler.go` | `admin_users` |
| Ganti password sendiri (dan wajib ganti untuk akun lama berpassword default) | `app/internal/change-password/page.tsx` | `POST /api/auth/password` | `auth/staff_account.go` (`StaffPasswordGate`) | `admin_users` |
| Sesi dicabut saat logout, dan saat password, username, role, atau status aktif berubah | otomatis (diarahkan ke login) | setiap rute staf | `auth/staff_account.go` (`staffSessionValid`), `admin/users.go` | `admin_users.sessions_valid_after` |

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
| `export/` | Ekspor supplier yang disetujui ke Excel 6 sheet (Vendor Master, Address, Contact Person, Vendor Tax, Bank Account, Dokumen), mengikuti template export Procurement 2026-12-17, dengan filter tanggal. |
| `options/` | Isi dropdown (jenis usaha, bank, wilayah, dll.) yang bisa diedit superadmin; `seed/` berisi data awalnya. |
| `mailer/` | Pengiriman email (SMTP, Brevo, atau Gmail API), antrean kirim ulang (`outbox.go`), dan **seluruh templat isi email** (`templates.go`). |
| `emailqueue/` | Endpoint untuk melihat antrean email yang gagal/tertunda di dashboard staf. |
| `digest/` | Penjadwal ringkasan harian ke tim internal (Senin–Jumat pukul 09:00, Senin merangkum Jumat–Minggu). |
| `validity/` | Penjadwal pengingat masa berlaku data vendor (H-30, H-7, saat lewat). |
| `storage/` | Penyimpanan berkas: disk lokal atau S3 (SeaweedFS/MinIO/R2), termasuk signed URL. `crypt.go` menyandikan isi berkas (AES-256-GCM, `FILE_ENCRYPTION_KEY`) sebelum sampai ke disk/bucket. |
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
| `proxy.ts` | Menerjemahkan `/staff-console/...` ke `app/internal/...` dan menutup `/internal` langsung (404). |
| `next.config.ts` | Rewrite `/api/*` ke backend (`BACKEND_URL`). |
| `scripts/` | `check-rules.mjs` (pemeriksa aturan bisnis) dan `check-i18n.mjs` (pemeriksa terjemahan). |
