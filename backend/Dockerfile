# ---------- Build ----------
FROM golang:1.25-alpine AS builder
WORKDIR /app

# Dependency di-cache terpisah supaya perubahan kode tidak memicu unduh ulang.
COPY go.mod go.sum ./
RUN go mod download

COPY . .
# Binary statis tanpa cgo agar bisa berjalan di image alpine yang ramping.
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/server .

# ---------- Runtime ----------
FROM alpine:latest
# Sertifikat root dibutuhkan untuk memanggil API Google dan SMTP lewat TLS.
RUN apk add --no-cache ca-certificates tzdata
WORKDIR /root/

COPY --from=builder /out/server ./server

# Default pengembangan ikut disertakan supaya perilaku di dalam container sama
# dengan `go run .` di host — tanpa ini, REVIEW_STAGES tidak terbaca dan hanya
# akun admin yang dibuat.
#
# Aman di-commit: berkas ini tidak berisi kredensial asli. Berkas .env dan
# .env.production justru dikecualikan lewat .dockerignore, karena nilainya
# diberikan lewat environment oleh docker compose.
COPY --from=builder /app/.env.development ./.env.development

EXPOSE 8080
CMD ["./server"]
