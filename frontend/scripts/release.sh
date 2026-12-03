#!/usr/bin/env bash
# Membangun image frontend untuk VPS lalu mendorongnya ke Docker Hub.
#
#   NEXT_PUBLIC_STAFF_PATH=<alamat-konsol> scripts/release.sh v1
#
# Pasangan dari backend/scripts/release.sh — alasan arsitektur dan tag yang
# sama berlaku di sini. Vercel tidak memakai image ini.
#
# Alamat konsol staf DITANAM ke image (Next.js menanam NEXT_PUBLIC_ saat
# build), jadi repositori Docker Hub-nya sebaiknya PRIVATE. Nilainya tetap
# terbaca di JavaScript browser — ini penyamaran, bukan pengaman.
#
# Dijalankan dari folder frontend/ (berkas ini memaksa posisinya sendiri).
set -euo pipefail

cd "$(dirname "$0")/.."

DOCKER_USER="${DOCKER_USER:-fadhilnur}"
IMAGE_NAME="${IMAGE_NAME:-jne-frontend}"
PLATFORM="${PLATFORM:-linux/amd64}"

if [ -z "${NEXT_PUBLIC_STAFF_PATH:-}" ]; then
	cat >&2 <<-PESAN
	NEXT_PUBLIC_STAFF_PATH belum diisi. Samakan dengan STAFF_PATH di backend:

	  NEXT_PUBLIC_STAFF_PATH=<alamat-konsol> scripts/release.sh v1
	PESAN
	exit 1
fi

VERSION="${1:-}"
if [ -z "$VERSION" ]; then
	VERSION="$(git rev-parse --short HEAD 2>/dev/null || echo manual)"
	if [ -n "$(git status --porcelain 2>/dev/null)" ]; then
		VERSION="${VERSION}-dirty"
		echo "release: PERINGATAN — ada perubahan yang belum di-commit, tag diberi akhiran -dirty" >&2
	fi
fi

IMAGE="docker.io/${DOCKER_USER}/${IMAGE_NAME}"

echo "release: membangun ${IMAGE}:${VERSION} untuk ${PLATFORM}"

docker buildx build \
	--platform "$PLATFORM" \
	--build-arg "NEXT_PUBLIC_STAFF_PATH=${NEXT_PUBLIC_STAFF_PATH}" \
	--tag "${IMAGE}:${VERSION}" \
	--tag "${IMAGE}:latest" \
	--push \
	.

cat <<-SELESAI

	release: selesai.

	  ${IMAGE}:${VERSION}
	  ${IMAGE}:latest

	Di VPS: ubah FRONTEND_TAG=${VERSION} di /opt/jne/.env, lalu
	  docker compose pull frontend && docker compose up -d
SELESAI
