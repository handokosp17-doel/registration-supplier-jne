# Panduan Deploy ke VPS Hostinger

Panduan memasang **seluruh aplikasi** JNE Vendor Registration (backend dan
frontend) di satu VPS Hostinger.

| Bagian | Jalan di | Terbuka ke internet? |
| --- | --- | --- |
| PostgreSQL (`db`) | Docker | Tidak |
| SeaweedFS, penyimpanan dokumen (`objectstore`) | Docker | Tidak |
| Backend Go (`backend`) | Docker (image dari Docker Hub) | Tidak, hanya lewat Caddy |
| Frontend Next.js (`frontend`) | Docker (image dari Docker Hub) | Tidak, hanya lewat Caddy |
| Caddy, pintu masuk HTTPS (`caddy`) | Docker | **Ya, port 80 & 443** |

Caddy menerima semua permintaan di **satu alamat**: `/api/*` diteruskan ke
backend, selebihnya ke frontend. Karena browser hanya mengenal satu alamat,
tidak ada CORS dan cookie login cukup `COOKIE_SAMESITE=lax`. Login di Safari
dan iPhone pun ikut jalan.

Tiga hal yang membuat susunan ini sederhana:

- **Tanpa git di server.** Kode tidak pernah dikirim ke VPS. Backend dan
  frontend dibangun di laptop menjadi image Docker (`scripts/release.sh`),
  di-push ke Docker Hub, lalu VPS cukup mengunduhnya. Yang dikirim ke VPS
  hanya file konfigurasi dari folder `deploy/vps/`.
- **Domain bisa menyusul.** Selama domain belum ada, aplikasi memakai hostname
  bawaan Hostinger (misalnya `srv2229150.hstgr.cloud`), lengkap dengan HTTPS
  dari Let's Encrypt. Pindah ke domain nanti cukup mengganti satu baris (lihat
  [Pindah ke domain sendiri](#pindah-ke-domain-sendiri)).
- **Semua menyala sendiri.** Setiap layanan otomatis hidup lagi setelah VPS
  restart.

> **Aturan kredensial.** Root password, isi `.env` dan `backend.env`, password
> database, `AUTH_SECRET`, dan API key email **tidak pernah** ditulis di dokumen
> ini, di chat, atau di commit. Simpan di password manager, lalu ketik atau
> tempel langsung di server.

**Daftar langkah:**
1. [Setup VPS di hPanel](#langkah-1--setup-vps-di-hpanel)
2. [Siapkan SSH key di laptop](#langkah-2--siapkan-ssh-key-di-laptop)
3. [Login pertama ke VPS](#langkah-3--login-pertama-ke-vps)
4. [Update sistem & firewall](#langkah-4--update-sistem--firewall)
5. [Pastikan Docker terpasang](#langkah-5--pastikan-docker-terpasang)
6. [Bangun & push image (di laptop)](#langkah-6--bangun--push-image-di-laptop)
7. [Kirim file konfigurasi ke VPS (dari laptop)](#langkah-7--kirim-file-konfigurasi-ke-vps-dari-laptop)
8. [Isi konfigurasi di VPS](#langkah-8--isi-konfigurasi-di-vps)
9. [Jalankan semuanya](#langkah-9--jalankan-semuanya)
10. [Uji aplikasinya](#langkah-10--uji-aplikasinya)
11. [Matikan login password SSH](#langkah-11--matikan-login-password-ssh)
12. [Backup](#langkah-12--backup)

Lampiran: [CI/CD otomatis](#cicd-otomatis-github-actions) ·
[Memperbarui aplikasi (manual)](#memperbarui-aplikasi) ·
[Pindah ke domain sendiri](#pindah-ke-domain-sendiri) ·
[Vercel & Railway setelah pindah](#vercel--railway-setelah-pindah) ·
[Masalah yang sering muncul](#masalah-yang-sering-muncul)

---

## Langkah 1 — Setup VPS di hPanel

1. Buka **hpanel.hostinger.com → VPS**, lalu klik **Setup** pada VPS yang
   sudah dibeli (paket KVM 2).
2. **Pilih OS**: tab **Plain OS** → **Ubuntu** → versi **Ubuntu 26.04 LTS** →
   **Pilih**.
   - Jangan pilih tab *Control panel* (cPanel, CyberPanel, dan sejenisnya).
     Itu untuk hosting website biasa, bukan aplikasi Docker.
3. **Amankan akses VPS**:
   - **Root password** (wajib): klik **Buat**, lihat dengan ikon mata, lalu
     **simpan di password manager** sebelum lanjut.
   - **SSH key** (opsional, tapi sangat disarankan): klik **Tambahkan key**,
     lalu tempel kunci publik dari [Langkah 2](#langkah-2--siapkan-ssh-key-di-laptop).
   - Klik **Selanjutnya**.
4. **Fitur tambahan**:
   - ✅ **Docker Manager**: memasang Docker otomatis.
   - ⬜ **Pemindai malware Monarx**: tidak perlu. Fitur ini dibuat untuk
     website PHP dan ikut memakan CPU/RAM. Bisa ditambah nanti dari dashboard.
   - Kalau muncul biaya tambahan, berhenti dan tanyakan pemilik akun dulu.
5. Klik **Selesaikan setup**, lalu tunggu beberapa menit sampai status VPS
   **Running** dan **Alamat IP** muncul. Catat dua hal dari dashboard VPS:
   - alamat IP, di panduan ini ditulis `<IP-VPS>`;
   - hostname, misalnya `srv2229150.hstgr.cloud`, di panduan ini ditulis
     `<HOSTNAME>`.

## Langkah 2 — Siapkan SSH key di laptop

SSH key membuat login ke server tanpa password. Ini lebih aman, karena server
publik terus-menerus dicoba dibobol lewat tebakan password.

Di Terminal (Mac/Linux) atau PowerShell (Windows):

```bash
# Cek apakah sudah punya kunci
cat ~/.ssh/id_ed25519.pub

# Kalau muncul "No such file", buat dulu:
ssh-keygen -t ed25519 -C "vps-jne"
#   - lokasi: tekan Enter (bawaan)
#   - passphrase: boleh diisi (lebih aman) atau dikosongkan
cat ~/.ssh/id_ed25519.pub
```

- Hasil `cat` adalah satu baris `ssh-ed25519 AAAA… vps-jne`. **Baris inilah**
  yang ditempel ke Hostinger (saat setup, atau lewat dashboard VPS → **SSH
  keys**).
- File **tanpa** `.pub` (`~/.ssh/id_ed25519`) adalah **kunci privat**. Jangan
  pernah ditempel, dikirim, atau di-upload ke mana pun.

## Langkah 3 — Login pertama ke VPS

```bash
ssh root@<IP-VPS>
```

- Pertama kali akan muncul pertanyaan *"Are you sure you want to continue
  connecting?"*. Ketik `yes`.
- Kalau SSH key sudah terpasang, Anda langsung masuk. Kalau belum, Anda akan
  diminta root password.
- Berhasil bila prompt berubah menjadi `root@srv…:~#`.

Langkah yang ditandai **(di laptop)** dijalankan di terminal laptop. Selebihnya
diketik **di dalam VPS**.

## Langkah 4 — Update sistem & firewall

```bash
apt update && apt upgrade -y
apt install -y ufw
```

Kalau diminta restart setelah upgrade, jalankan `reboot`, tunggu sekitar satu
menit, lalu login lagi.

Firewall: buka hanya SSH, HTTP, dan HTTPS.

```bash
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443
ufw enable          # jawab y
ufw status
```

> **Penting:** `ufw allow OpenSSH` harus dijalankan **sebelum** `ufw enable`.
> Kalau terbalik, koneksi SSH Anda terputus dan hanya bisa masuk lagi lewat
> konsol browser di hPanel.

Database, storage, backend, dan frontend tidak punya port yang terbuka ke luar
(lihat `deploy/vps/docker-compose.yml`), jadi tetap tertutup walaupun firewall
mati.

## Langkah 5 — Pastikan Docker terpasang

Kalau saat setup **Docker Manager** dicentang, Docker sudah ada. Cek:

```bash
docker --version          # → Docker version 2x.x.x
docker compose version    # → Docker Compose version v2.x.x
```

Kalau perintah tidak ditemukan, pasang dari repositori Ubuntu:

```bash
apt install -y docker.io docker-compose-v2
systemctl enable --now docker
```

Atau ikuti panduan resmi: https://docs.docker.com/engine/install/ubuntu/

## Langkah 6 — Bangun & push image (di laptop)

Butuh Docker Desktop yang menyala dan sudah login ke Docker Hub
(`docker login`).

> Image dibangun dari **isi folder saat itu**, termasuk perubahan yang belum
> di-commit. Sebaiknya commit dulu, supaya jelas kode mana yang ada di dalam
> setiap tag.

### 6a. Backend

Cek tag terakhir di https://hub.docker.com/r/fadhilnur/jne-backend/tags, lalu
pakai nomor berikutnya. Memakai ulang tag yang sudah ada menimpa image yang
mungkin sedang jalan di Railway.

```bash
cd backend
scripts/release.sh v6        # ganti v6 dengan nomor berikutnya
cd ..
```

### 6b. Frontend

Alamat konsol staf **ditanam ke image** saat build, jadi harus diberikan di
sini. Nilainya sama dengan `NEXT_PUBLIC_STAFF_PATH` di Vercel sekarang, dan
nanti sama dengan `STAFF_PATH` di `backend.env`.

```bash
cd frontend
NEXT_PUBLIC_STAFF_PATH=<alamat-konsol-staf> scripts/release.sh v1
cd ..
```

- Rilis frontend pertama memakai `v1`, lalu naik `v2`, `v3`, dan seterusnya.
- Buat repositori **`jne-frontend`** di Docker Hub sebagai **Private** sebelum
  push pertama (Docker Hub → Create repository). Isi image ini membawa alamat
  konsol staf.

Kedua skrip membangun image untuk arsitektur server (`linux/amd64`). Di laptop
Apple Silicon, build frontend bisa makan beberapa menit.

Karena repositori frontend private, VPS perlu login ke Docker Hub. Di VPS,
jalankan `docker login` dan masukkan **access token** Docker Hub (Account
Settings → Personal access tokens, izin *Read-only*), bukan password akun.

## Langkah 7 — Kirim file konfigurasi ke VPS (dari laptop)

Dari folder proyek di laptop:

```bash
ssh root@<IP-VPS> "mkdir -p /opt/jne"

scp deploy/vps/docker-compose.yml \
    deploy/vps/Caddyfile \
    root@<IP-VPS>:/opt/jne/
scp deploy/vps/.env.example              root@<IP-VPS>:/opt/jne/.env
scp backend/.env.production.example      root@<IP-VPS>:/opt/jne/backend.env
```

Yang dikirim hanya **template tanpa rahasia**. Isinya diisi langsung di VPS
pada langkah berikutnya. Jangan kirim `backend/.env` atau
`frontend/.env.local` dari laptop: keduanya konfigurasi pengembangan.

## Langkah 8 — Isi konfigurasi di VPS

```bash
cd /opt/jne
chmod 600 .env backend.env
ls -a      # → .  ..  .env  Caddyfile  backend.env  docker-compose.yml
```

### 8a. `.env` (untuk Docker Compose)

Buat dulu tiga nilai acak. Jalankan tiga kali, lalu simpan hasilnya di password
manager:

```bash
openssl rand -hex 24
```

```bash
nano .env
```

| Variabel | Nilai |
| --- | --- |
| `SITE_ADDRESS` | `<HOSTNAME>`, misalnya `srv2229150.hstgr.cloud` (tanpa `https://`) |
| `BACKEND_TAG` | Tag dari Langkah 6a, misalnya `v6` |
| `FRONTEND_TAG` | Tag dari Langkah 6b, misalnya `v1` |
| `POSTGRES_PASSWORD` | Nilai acak ke-1 |
| `S3_ACCESS_KEY` | Nilai acak ke-2 |
| `S3_SECRET_KEY` | Nilai acak ke-3 |

Baris lain biarkan seperti di template. Simpan di nano: `Ctrl+O`, `Enter`,
lalu keluar dengan `Ctrl+X`.

> `POSTGRES_PASSWORD` hanya dipakai saat database **pertama kali** dibuat.
> Mengubahnya belakangan tidak mengganti password database yang sudah ada.

### 8b. `backend.env` (konfigurasi backend)

```bash
nano backend.env
```

File ini sudah berisi penjelasan untuk setiap baris. Yang **wajib** diperiksa
atau diisi:

| Variabel | Nilai |
| --- | --- |
| `APP_ENV` | `production` |
| `PORT` | `8080` |
| `FRONTEND_URL` | `https://<HOSTNAME>` |
| `ALLOWED_ORIGIN` | `https://<HOSTNAME>` |
| `STAFF_PATH` | **Sama persis** dengan `NEXT_PUBLIC_STAFF_PATH` di Langkah 6b |
| `AUTH_SECRET` | Hasil `openssl rand -hex 32` (buat baru, jangan pakai ulang) |
| `COOKIE_SAMESITE` | `lax` |
| `COOKIE_DOMAIN` | kosongkan |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `REVIEWER_PASSWORD`, `STAFF_DEFAULT_PASSWORD` | Password **baru** yang kuat, simpan di password manager |
| `REVIEW_STAGES` | Salin dari setelan Railway yang sekarang |
| `STAFF_EMAILS` | **Tambahkan baris ini**, salin dari setelan Railway (format `role:email`, dipisah koma) |
| Email (Gmail API **atau** Brevo **atau** SMTP) | Salin dari setelan Railway. Gmail API dan Brevo lewat HTTPS, jadi pasti jalan di VPS. |

Yang **dibiarkan** (sudah diatur `docker-compose.yml`, nilai di file ini
ditimpa): `DATABASE_URL`, `UPLOAD_DIR`, `STORAGE_DRIVER`, semua `S3_*`.

Baris lain (masa sesi, jam ringkasan harian, `CLAMAV_ENABLED=false`, dan
sejenisnya) boleh mengikuti nilai di file contoh.

## Langkah 9 — Jalankan semuanya

Pastikan `<HOSTNAME>` sudah mengarah ke IP VPS. Hostname bawaan Hostinger
biasanya langsung benar, tapi cek dulu:

```bash
getent hosts <HOSTNAME>        # alamatnya harus sama dengan <IP-VPS>
```

Lalu:

```bash
cd /opt/jne
docker compose pull
docker compose up -d
docker compose ps
```

Kelima layanan (`db`, `objectstore`, `backend`, `frontend`, `caddy`) harus
**Up**. Backend dan frontend bertanda `(healthy)` setelah sekitar 20 detik.

```bash
curl -s http://127.0.0.1:8080/api/ping                        # backend menjawab
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/   # frontend → 200
docker compose logs caddy --tail 30          # cari "certificate obtained successfully"
docker compose logs backend --tail 50
```

Kalau backend berhenti atau terus restart, pesan penyebabnya ada di log.
Biasanya ada variabel wajib di `backend.env` yang belum benar.

## Langkah 10 — Uji aplikasinya

Dari browser di laptop:

1. `https://<HOSTNAME>`: halaman supplier terbuka, dengan gembok HTTPS.
2. `https://<HOSTNAME>/<STAFF_PATH>/login`: login dengan `ADMIN_USERNAME`.
3. Daftar sebagai supplier dengan email sungguhan. **Kode aktivasi harus
   masuk ke inbox**, dan tautan di email harus menuju `https://<HOSTNAME>`.
   Kalau email tidak masuk, cek `docker compose logs backend | grep -i mail`.
4. Unggah satu dokumen, lalu buka lagi dokumennya dari konsol staf. Berkas
   harus terbuka.
5. Ulangi login di **Safari / iPhone**. Harus berhasil, karena frontend dan
   backend satu alamat.
6. Restart VPS (`reboot`). Setelah sekitar satu menit, situs harus kembali
   tanpa perlu menjalankan apa pun.

> Database di VPS mulai **kosong**. Data UAT di Supabase dan dokumen di Railway
> tidak ikut pindah. Memindahkannya adalah langkah terpisah.

## Langkah 11 — Matikan login password SSH

Lakukan **hanya setelah** login dengan SSH key terbukti berhasil (Langkah 3
tanpa ditanya password).

```bash
cat > /etc/ssh/sshd_config.d/99-hanya-key.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
EOF
sshd -t && systemctl reload ssh
```

**Jangan tutup terminal yang sedang terbuka.** Buka terminal **baru** di laptop
dan coba `ssh root@<IP-VPS>`. Kalau berhasil masuk, aman. Kalau gagal, hapus
file tadi dari terminal lama (`rm /etc/ssh/sshd_config.d/99-hanya-key.conf &&
systemctl reload ssh`), lalu cari penyebabnya.

Kalau sampai terkunci, masuk lewat konsol browser di dashboard VPS hPanel.

## Langkah 12 — Backup

Data yang tidak bisa dibuat ulang ada di dua volume Docker: **database**
(`postgres_data`) dan **dokumen supplier** (`object_data`).

**Snapshot Hostinger:** dashboard VPS → **Snapshot & Backup**. Buat snapshot
sebelum setiap pembaruan besar.

**Dump database harian** (disimpan 14 hari):

```bash
mkdir -p /opt/jne-backup && chmod 700 /opt/jne-backup

cat > /etc/cron.daily/jne-db-backup <<'EOF'
#!/bin/sh
set -e
cd /opt/jne
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' \
  > /opt/jne-backup/db-$(date +%F).dump
find /opt/jne-backup -name 'db-*.dump' -mtime +14 -delete
EOF
chmod +x /etc/cron.daily/jne-db-backup

/etc/cron.daily/jne-db-backup && ls -lh /opt/jne-backup     # uji sekali
```

Backup yang hanya ada di VPS yang sama ikut hilang bila VPS-nya rusak. Unduh
salinannya secara berkala ke tempat lain, misalnya dari laptop:
`scp root@<IP-VPS>:/opt/jne-backup/db-*.dump ./`.

---

## CI/CD otomatis (GitHub Actions)

Alur cabangnya:

- **`dev`**: tempat kerja sehari-hari. Push ke `dev` **tidak memicu apa pun**.
- **`main`**: versi yang berjalan di VPS. Perubahan dari `dev` masuk lewat
  **pull request** `dev → main`. Selama PR terbuka, tesnya jalan dan hasilnya
  tampil di halaman PR. Begitu PR di-merge, rilis dan deploy berjalan sendiri:

```
merge / push ke main
  → tes backend (gofmt, go vet, go test, go build)
  → tes frontend (tsc, eslint, check:rules, check:i18n)
  → build image backend & frontend, push ke Docker Hub dengan tag git-<commit>
  → SSH ke VPS → deploy.sh: ganti tag, tarik image, nyalakan ulang
  → tunggu backend & frontend sehat; kalau tidak dalam 3 menit, kembali ke versi lama
```

Workflow-nya ada di `.github/workflows/ci-cd.yml`.

Memindahkan `dev` ke `main`:

```bash
git push origin dev
gh pr create --base main --head dev --title "Rilis <tanggal>" --fill
# tunggu tes hijau di halaman PR, lalu:
gh pr merge --merge
```

Atau lewat web GitHub: **Pull requests → New pull request**, base `main` ←
compare `dev` → **Create** → tunggu tes hijau → **Merge pull request**.

> Supaya `main` tidak bisa di-push langsung atau di-merge saat tes merah:
> **Settings → Branches → Add branch ruleset** untuk `main`. Centang **Require
> a pull request before merging** dan **Require status checks to pass**, lalu
> pilih kedua job tes (Backend dan Frontend).

VPS tetap **tanpa git**. GitHub Actions yang membangun image, sedangkan VPS
hanya menerima perintah `deploy <tag>` lewat kunci SSH khusus yang **tidak bisa
dipakai untuk membuka shell**.

> Sebelum `CD_ENABLED` diisi `true` (langkah C4), push ke `main` hanya
> menjalankan tes. Aman dipasang sebelum VPS siap.

### C1. Pasang skrip deploy di VPS (dari laptop)

```bash
scp deploy/vps/deploy.sh root@<IP-VPS>:/opt/jne/deploy.sh
ssh root@<IP-VPS> "chmod 700 /opt/jne/deploy.sh"
```

### C2. Buat kunci SSH khusus CI (di laptop)

```bash
ssh-keygen -t ed25519 -f ~/jne-ci-key -N "" -C "github-actions"
```

Ini menghasilkan dua file: `~/jne-ci-key` (privat, untuk GitHub) dan
`~/jne-ci-key.pub` (publik, untuk VPS).

Pasang kunci publiknya di VPS **dengan pembatasan**. Kata `restrict` dan
`command=` membuat kunci ini hanya bisa menjalankan `deploy.sh`:

```bash
ssh root@<IP-VPS> "mkdir -p /root/.ssh && chmod 700 /root/.ssh && echo 'restrict,command=\"/opt/jne/deploy.sh\" $(cat ~/jne-ci-key.pub)' >> /root/.ssh/authorized_keys"
```

Uji dari laptop. Hasilnya harus **pesan pemakaian**, bukan shell:

```bash
ssh -i ~/jne-ci-key root@<IP-VPS>
# → pemakaian: deploy <backend_tag> <frontend_tag>
```

Ambil sidik jari server untuk GitHub. Ini mencegah CI tertipu server palsu:

```bash
ssh-keyscan -t ed25519 <IP-VPS> > ~/jne-known-hosts
```

### C3. Token Docker Hub

Docker Hub → Account Settings → **Personal access tokens** → Generate, dengan
izin **Read & Write**. Ini token terpisah dari token *Read-only* yang dipakai
`docker login` di VPS.

### C4. Isi secret & variable di GitHub

Di repositori GitHub → **Settings → Secrets and variables → Actions**.

Tab **Secrets** → *New repository secret*:

| Nama | Isi |
| --- | --- |
| `DOCKERHUB_USERNAME` | Nama akun Docker Hub, misalnya `fadhilnur` |
| `DOCKERHUB_TOKEN` | Token dari C3 |
| `NEXT_PUBLIC_STAFF_PATH` | Alamat konsol staf, sama dengan `STAFF_PATH` di `backend.env` |
| `VPS_HOST` | `<IP-VPS>` |
| `VPS_SSH_KEY` | **Seluruh isi** file `~/jne-ci-key`, termasuk baris `-----BEGIN…` dan `-----END…` |
| `VPS_KNOWN_HOSTS` | Seluruh isi file `~/jne-known-hosts` |

Tab **Variables** → *New repository variable*:

| Nama | Isi |
| --- | --- |
| `CD_ENABLED` | `true` |

Setelah secret terisi, **hapus kunci privat dari laptop**. Salinannya sudah
aman di GitHub, dan kalau perlu kunci baru tinggal ulangi C2:

```bash
rm ~/jne-ci-key ~/jne-ci-key.pub ~/jne-known-hosts
```

### C5. (Opsional) Persetujuan sebelum deploy

**Settings → Environments → production** (otomatis dibuat setelah deploy
pertama, atau buat manual) → centang **Required reviewers** dan pilih siapa
yang boleh menyetujui. Setiap deploy lalu menunggu tombol **Approve** di tab
Actions sebelum menyentuh VPS.

### C6. Jalankan pertama kali

Tab **Actions → CI/CD → Run workflow** (branch `main`), atau push commit apa
pun ke `main`. Keempat job (Backend, Frontend, Build & push image, Deploy ke
VPS) harus hijau.

Riwayat deploy di VPS: `cat /opt/jne/deploy.log`.

### Kalau deploy gagal

- **Job tes merah:** perbaiki kodenya. Tidak ada yang dikirim ke VPS.
- **Job Deploy merah:** `deploy.sh` sudah mengembalikan versi lama sendiri.
  Lihat log job di GitHub dan `docker compose logs backend --tail 100` di VPS.
- **Mundur manual ke versi tertentu** (tag lihat di `deploy.log` atau Docker Hub):

  ```bash
  SSH_ORIGINAL_COMMAND="deploy git-<tag-lama> git-<tag-lama>" /opt/jne/deploy.sh
  ```

## Memperbarui aplikasi

Cara manual, tanpa CI/CD, atau saat GitHub Actions bermasalah.

1. **(di laptop)** Bangun image baru dengan tag berikutnya, hanya untuk bagian
   yang berubah:
   - backend: `cd backend && scripts/release.sh v7`
   - frontend: `cd frontend && NEXT_PUBLIC_STAFF_PATH=<alamat-konsol-staf> scripts/release.sh v2`
2. **(di VPS)**:

```bash
cd /opt/jne
nano .env                  # ubah BACKEND_TAG dan/atau FRONTEND_TAG
docker compose pull
docker compose up -d
docker compose ps
```

Migrasi database berjalan otomatis saat backend menyala. Cek
`docker compose logs backend --tail 50` setelah memperbarui.

**Mundur ke versi sebelumnya:** kembalikan tag di `.env` ke tag lama, lalu
`docker compose up -d`.

## Pindah ke domain sendiri

Misalnya aplikasi akan berada di `vendor.<domain-perusahaan>`:

1. Di pengelola DNS domain itu, buat record **A**: name `vendor`, value
   `<IP-VPS>`. Tunggu sampai `getent hosts vendor.<domain>` di VPS
   menunjukkan IP VPS.
2. Di VPS, ubah tiga nilai lalu jalankan ulang:
   - `.env`: `SITE_ADDRESS=vendor.<domain>`
   - `backend.env`: `FRONTEND_URL=https://vendor.<domain>` dan
     `ALLOWED_ORIGIN=https://vendor.<domain>`

   ```bash
   docker compose up -d
   ```

Caddy mengambil sertifikat untuk domain baru sendiri. Image frontend **tidak**
perlu dibangun ulang, karena alamat situs tidak ditanam ke dalamnya.

## Vercel & Railway setelah pindah

- Jangan matikan Vercel dan Railway sampai [Langkah 10](#langkah-10--uji-aplikasinya)
  lolos semua. Selama itu, keduanya tetap jalan seperti biasa.
- Setelah VPS dipakai, beri tahu pengguna alamat barunya (`https://<HOSTNAME>`
  atau domain). Alamat Vercel yang lama masih memanggil Railway, bukan VPS.
- Matikan atau hapus layanan Railway dan proyek Vercel hanya setelah data yang
  diperlukan sudah dipindah, dan dengan persetujuan pemilik akunnya.

## Masalah yang sering muncul

| Gejala | Penyebab & solusi |
| --- | --- |
| `ssh: connect to host … Connection timed out` | Firewall menutup SSH. Masuk lewat konsol browser di hPanel, lalu `ufw allow OpenSSH`. |
| `docker compose pull` gagal: `pull access denied` | Repositori Docker Hub private dan VPS belum `docker login`, atau tag di `.env` salah ketik. |
| Container gagal dengan `exec format error` | Image dibangun untuk arsitektur yang salah. Bangun ulang dengan `scripts/release.sh`, bukan `docker build` biasa. |
| Backend terus restart | Lihat `docker compose logs backend --tail 50`. Biasanya ada variabel wajib di `backend.env` yang kosong atau salah. |
| Caddy gagal mendapat sertifikat | `SITE_ADDRESS` tidak mengarah ke IP VPS, atau port 80/443 tertutup (Langkah 4). |
| Halaman konsol staf 404 | Alamat yang dibuka berbeda dengan `NEXT_PUBLIC_STAFF_PATH` saat image frontend dibangun. Bangun ulang frontend dengan nilai yang benar. |
| Tautan email staf mengarah ke halaman 404 | `STAFF_PATH` di `backend.env` berbeda dengan `NEXT_PUBLIC_STAFF_PATH` image frontend. Samakan. |
| Login berhasil tapi langsung keluar lagi | `FRONTEND_URL` / `ALLOWED_ORIGIN` tidak sama dengan alamat yang dibuka, atau situs dibuka lewat `http://` bukan `https://`. |
| Email tidak terkirim | `APP_ENV` harus `production`, dan salah satu jalur email (Gmail API / Brevo / SMTP) harus terisi lengkap. Cek log backend. |
