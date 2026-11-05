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
| Head Department / superadmin memutuskan | `app/internal/CorrectionRequestsPanel.tsx` | `GET /api/corrections`, `POST /api/corrections/:id/decision` | `vendor/correction_request.go` → `vendor/correction.go` (`applyCorrection`) | `vendors` + anaknya, `vendor_documents`, `vendor_change_log` |
| Ditolak saat verifikasi ulang → data dikembalikan | otomatis | `POST /api/vendors/:id/review` | `vendor/staffedit_undo.go` → `mailer/templates.go` (`StaffEditRejectedInReview`) | `vendor_staff_edit_undo` |

Edit oleh superadmin langsung berlaku tanpa usulan.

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
