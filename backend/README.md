# Backend — Struktur Kode

Go + Gin + PostgreSQL. `main.go` hanya merangkai; seluruh logika ada di `internal/`.

Cara install dan **peta lengkap isi setiap folder** ada di
[README di root repo](../README.md#backend-backend). Dokumen ini hanya
membahas aturan main di dalam kode backend.

## Arah ketergantungan

Panah selalu ke bawah — tidak ada import cycle.

```
router ──▶ auth, vendor, review, export
export ──▶ vendor, review
review ──▶ vendor, mailer
vendor ──▶ auth, mailer
auth   ──▶ mailer
semua  ──▶ config, workflow, model, database, httpx
```

Satu-satunya simpul yang perlu penjelasan: package `vendor` butuh daftar field
yang bisa direview, tapi definisinya ada di package `review` yang justru
bergantung pada `vendor`. Sambungannya dipasang di `main.go` lewat
`vendor.SetFieldLister(router.ReviewFields)`, bukan lewat import.

## Menambah sesuatu

**Setelan baru** → tambahkan field di struct `config`, baca di `config.Load()`,
lalu dokumentasikan di `.env.example`.

**Endpoint baru** → tulis handler di package domainnya, daftarkan di
`internal/router/router.go`.

**Perubahan skema** → tambahkan statement idempotent di
`internal/database/migrate.go`. Migrasi berjalan otomatis saat backend start.

**Field baru yang perlu direview** → cukup tambahkan satu baris `b.add(...)` di
`internal/review/fields.go`; panel review, email penolakan, dan halaman
perbaikan supplier ikut menyesuaikan sendiri.

## Menjalankan

```bash
cp .env.example .env        # isi sesuai kebutuhan
go run .                    # atau: docker compose up --build (dari root repo)
```

Tanpa `SMTP_HOST`, email tidak dikirim tetapi seluruh isinya — termasuk tautan
verifikasi akun dan reset password — dicetak ke log. Jadi alur lengkapnya tetap
bisa dites tanpa server SMTP.
