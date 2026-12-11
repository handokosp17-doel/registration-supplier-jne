#!/usr/bin/env bash
# Membangun image frontend untuk VPS lalu mendorongnya ke Docker Hub.
#
#   scripts/release.sh v1
#
# Pasangan dari backend/scripts/release.sh — alasan arsitektur dan tag yang
# sama berlaku di sini. Vercel tidak memakai image ini.
#
# Image tidak membawa alamat konsol staf (STAFF_PATH dibaca saat berjalan),
# jadi repositori Docker Hub-nya boleh public.
#
# Dijalankan dari folder frontend/ (berkas ini memaksa posisinya sendiri).
set -euo pipefail

cd "$(dirname "$0")/.."

DOCKER_USER="${DOCKER_USER:-fadhilnur}"
IMAGE_NAME="${IMAGE_NAME:-jne-frontend}"
PLATFORM="${PLATFORM:-linux/amd64}"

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
