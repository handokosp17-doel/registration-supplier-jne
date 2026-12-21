# Image backend, dua sasaran dari satu berkas.
#
#   docker build -t jne-backend .                → sasaran "prod" (bawaan)
#   docker build --target dev -t jne-backend .   → untuk docker compose lokal
#
# Bedanya satu hal: sasaran dev ikut membawa .env.development, sasaran prod
# tidak. Itu disengaja, dan sasaran prod-lah yang menjadi bawaan supaya lupa
# menulis --target berakhir pada image yang aman, bukan sebaliknya.
#
# Kenapa dev config tidak boleh ikut ke produksi: berkas itu memuat
# ALLOWED_ORIGIN=*, DATABASE_URL yang menunjuk localhost, dan AUTH_SECRET
# kosong. Selama APP_ENV=production ia memang tidak dibaca — tetapi "selama"
# adalah kata yang menggantung pada satu variabel yang bisa lupa diisi, dan
# akibat lupanya adalah API yang terbuka untuk semua origin tanpa ada yang
# menyadarinya.

# ---------- Build ----------
FROM golang:1.25-alpine AS builder
WORKDIR /app

# Dependency di-cache terpisah supaya perubahan kode tidak memicu unduh ulang.
COPY go.mod go.sum ./
RUN go mod download

COPY . .
# Binary statis tanpa cgo agar bisa berjalan di image alpine yang ramping.
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/server .

# ---------- Dasar runtime ----------
#
# Versinya dipatok, bukan :latest. Dengan :latest, dua kali build atas commit
# yang sama bisa menghasilkan isi berbeda — dan saat sesuatu rusak setelah
# deploy, pertanyaan pertama "apa yang berubah?" jadi tidak bisa dijawab.
# Naikkan angkanya dengan sengaja, sebagai satu commit yang bisa dibalik.
FROM alpine:3.21 AS runtime

# ca-certificates : memanggil API Google dan SMTP lewat TLS
# tzdata          : TZ=Asia/Jakarta, penentu jam kirim ringkasan & pengingat
# su-exec         : menurunkan hak dari root ke app di entrypoint
RUN apk add --no-cache ca-certificates tzdata su-exec

# Pengguna tanpa hak istimewa. UID tinggi dan tetap, supaya berkas di dalam
# volume tetap dikenali pemiliknya walau image dibangun ulang.
RUN addgroup -g 10001 -S app && adduser -u 10001 -S -G app app

WORKDIR /app

# Folder unggahan berdiri sendiri di /data, bukan di sebelah binary. Itu yang
# membuat "mana yang harus di-backup" terjawab tanpa membaca konfigurasi:
# semua yang tidak bisa dibuat ulang ada di satu tempat.
ENV UPLOAD_DIR=/data/uploads
# Zona waktu WIB. Tanpa ini container di Railway berjalan di UTC: ringkasan
# harian 08:00 terkirim pukul 15:00 WIB, dan jam yang ditulis backend meleset
# 7 jam. Bisa ditimpa variabel TZ di platform.
ENV TZ=Asia/Jakarta
RUN mkdir -p /data/uploads && chown -R app:app /data

COPY --from=builder /out/server ./server
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN sed -i 's/\r$//' /usr/local/bin/docker-entrypoint.sh && chmod +x /usr/local/bin/docker-entrypoint.sh

EXPOSE 8080
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["./server"]

# ---------- Sasaran: pengembangan ----------
#
# Dipakai docker-compose.yml lewat `target: dev`. Membawa nilai bawaan
# pengembangan supaya perilaku di dalam container sama dengan `go run .` di
# host — tanpa ini REVIEW_STAGES tidak terbaca dan hanya akun admin yang dibuat.
FROM runtime AS dev
COPY --from=builder /app/.env.development ./.env.development

# ---------- Sasaran: produksi (bawaan) ----------
#
# Diletakkan TERAKHIR dengan sengaja: sasaran terakhir adalah yang dipakai
# `docker build` bila --target tidak ditulis.
FROM runtime AS prod

# APP_ENV ikut dipanggang, bukan diserahkan sepenuhnya ke platform.
#
# Nilainya tetap bisa ditimpa environment variable — tetapi bila tidak ditimpa,
# yang berlaku adalah "production", bukan "development". Satu variabel yang lupa
# diisi seharusnya menghasilkan sistem yang lebih ketat, bukan lebih longgar.
ENV APP_ENV=production

# Platform seperti Railway punya pemeriksaan kesehatannya sendiri, tetapi
# HEALTHCHECK ikut disertakan supaya `docker ps` di server mana pun bisa
# membedakan container yang menyala dari container yang benar-benar melayani.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
	CMD wget -qO- "http://127.0.0.1:${PORT:-8080}/api/ping" >/dev/null 2>&1 || exit 1
