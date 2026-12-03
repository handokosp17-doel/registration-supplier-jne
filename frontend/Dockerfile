# Image frontend untuk penempatan VPS (deploy/vps/docker-compose.yml).
# Vercel TIDAK memakai berkas ini.
#
#   NEXT_PUBLIC_STAFF_PATH=<alamat-konsol> scripts/release.sh v1
#
# Variabel NEXT_PUBLIC_ ditanam ke JavaScript saat BUILD, bukan dibaca saat
# container menyala. Mengganti alamat konsol staf = build & rilis image baru.
#
# Susunan yang diasumsikan: satu asal. Caddy meneruskan /api/* langsung ke
# backend dan selebihnya ke sini, jadi NEXT_PUBLIC_API_URL kosong dan browser
# hanya mengenal satu origin.

# Debian slim, bukan alpine: Next (SWC), Tailwind 4 (oxide) dan lightningcss
# membawa binary native; varian glibc-nya yang paling pasti tersedia.
FROM node:24-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ---------- Build ----------
FROM node:24-slim AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Wajib diisi. Tanpa nilai ini konsol staf jatuh ke alamat bawaan
# "staff-console" yang gampang ditebak.
ARG NEXT_PUBLIC_STAFF_PATH
# Kosong = satu asal (lihat atas).
ARG NEXT_PUBLIC_API_URL=""
# Tujuan rewrite /api di next.config.ts — nama layanan backend di jaringan
# Docker. Hanya terpakai bila ada /api yang tidak lewat Caddy.
ARG BACKEND_URL=http://backend:8080

ENV NEXT_PUBLIC_STAFF_PATH=${NEXT_PUBLIC_STAFF_PATH} \
	NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL} \
	BACKEND_URL=${BACKEND_URL} \
	NEXT_OUTPUT=standalone \
	NEXT_TELEMETRY_DISABLED=1

RUN if [ -z "$NEXT_PUBLIC_STAFF_PATH" ]; then \
		echo "NEXT_PUBLIC_STAFF_PATH kosong — isi lewat --build-arg (scripts/release.sh)" >&2; \
		exit 1; \
	fi
RUN npm run build

# ---------- Runtime ----------
FROM node:24-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production \
	NEXT_TELEMETRY_DISABLED=1 \
	PORT=3000 \
	HOSTNAME=0.0.0.0 \
	TZ=Asia/Jakarta

# Pengguna tanpa hak istimewa, UID sama dengan image backend.
RUN groupadd -g 10001 app && useradd -u 10001 -g app -M -s /usr/sbin/nologin app

COPY --from=builder --chown=app:app /app/public ./public
COPY --from=builder --chown=app:app /app/.next/standalone ./
COPY --from=builder --chown=app:app /app/.next/static ./.next/static

USER app
EXPOSE 3000

# Image slim tidak membawa curl/wget; node sendiri yang memeriksa.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
	CMD node -e "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
