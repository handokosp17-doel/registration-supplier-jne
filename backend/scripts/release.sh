#!/usr/bin/env bash
# Membangun image backend untuk produksi lalu mendorongnya ke Docker Hub.
#
#   scripts/release.sh v4              # tag yang ditulis sendiri + latest
#   scripts/release.sh                 # tag dari commit, mis. 1a2b3c4 + latest
#
# Penomoran di fadhilnur/jne-backend berurutan: v1, v2, v3, … (v5 per
# 21 Okt 2026). Cek tag terakhir di Docker Hub sebelum rilis — memakai ulang
# tag yang sudah ada menimpa image yang mungkin sedang jalan di Railway.
#
# Dijalankan dari folder backend/ (berkas ini memaksa posisinya sendiri).
#
# ---------------------------------------------------------------------------
# Kenapa ini sebuah skrip, bukan dua baris di catatan
#
# Tiga hal di bawah ini mudah terlupa, dan ketiganya baru terasa akibatnya
# setelah image sampai di server:
#
#   1. ARSITEKTUR. Laptop Apple Silicon membangun image arm64; Railway, Fly,
#      dan hampir semua VPS berjalan di amd64. Image yang salah arsitektur
#      TETAP terdorong ke registry tanpa peringatan, dan baru gagal saat
#      dijalankan — dengan pesan "exec format error" yang tidak menyebut
#      arsitektur sama sekali.
#
#   2. SASARAN BUILD. `--target dev` ikut memanggang .env.development, yang
#      memuat ALLOWED_ORIGIN=* dan AUTH_SECRET kosong. Bawaan Dockerfile
#      memang "prod", tetapi di sini ditulis eksplisit supaya tidak bergantung
#      pada urutan sasaran di berkas itu.
#
#   3. TAG. Mendorong hanya :latest membuat "versi mana yang sedang jalan?"
#      tidak bisa dijawab, dan rollback berarti menebak. Setiap rilis diberi
#      tag commit-nya sendiri; :latest hanya penunjuk tambahan.
set -euo pipefail

cd "$(dirname "$0")/.."

# Akun & nama repo di Docker Hub. Keduanya bisa ditimpa lewat environment bila
# nanti image-nya pindah ke akun organisasi JNE:
#   DOCKER_USER=jne IMAGE_NAME=vendor-backend scripts/release.sh v4
DOCKER_USER="${DOCKER_USER:-fadhilnur}"
IMAGE_NAME="${IMAGE_NAME:-jne-backend}"
# Arsitektur SERVER, bukan arsitektur laptop. Ubah hanya bila servernya memang
# bukan amd64.
PLATFORM="${PLATFORM:-linux/amd64}"

if [ -z "$DOCKER_USER" ]; then
	cat >&2 <<-PESAN
	Nama akun Docker Hub belum diisi.

	  DOCKER_USER=namaanda scripts/release.sh

	Atau simpan sekali di shell profile Anda:
	  echo 'export DOCKER_USER=namaanda' >> ~/.zshrc
	PESAN
	exit 1
fi

# Versi: argumen pertama, atau commit yang sedang dibuka.
VERSION="${1:-}"
if [ -z "$VERSION" ]; then
	VERSION="$(git rev-parse --short HEAD 2>/dev/null || echo manual)"
	# Rilis dari folder yang masih ada perubahan belum di-commit tidak bisa
	# ditelusuri: tag-nya menunjuk sebuah commit, isinya bukan commit itu.
	if [ -n "$(git status --porcelain 2>/dev/null)" ]; then
		VERSION="${VERSION}-dirty"
		echo "release: PERINGATAN — ada perubahan yang belum di-commit, tag diberi akhiran -dirty" >&2
	fi
fi

IMAGE="docker.io/${DOCKER_USER}/${IMAGE_NAME}"

echo "release: membangun ${IMAGE}:${VERSION} untuk ${PLATFORM}"

# buildx: satu-satunya cara membangun untuk arsitektur yang berbeda dari
# laptopnya. --push, bukan --load, karena image lintas-arsitektur tidak bisa
# dimuat ke daftar image lokal.
docker buildx build \
	--platform "$PLATFORM" \
	--target prod \
	--tag "${IMAGE}:${VERSION}" \
	--tag "${IMAGE}:latest" \
	--push \
	.

cat <<-SELESAI

	release: selesai.

	  ${IMAGE}:${VERSION}
	  ${IMAGE}:latest

	Di Railway: Settings → Source → Docker Image, isi dengan
	  ${IMAGE}:${VERSION}

	Pakai tag versinya, BUKAN :latest. Railway tidak menarik ulang image yang
	tagnya tidak berubah, jadi deploy dengan :latest kadang menjalankan isi yang
	lama tanpa ada yang menyadarinya.

	Yang masih perlu diisi di Railway (image tidak membawa satu pun di antaranya):
	  DATABASE_URL  AUTH_SECRET  FRONTEND_URL  STAFF_PATH  ALLOWED_ORIGIN
	  ADMIN_PASSWORD  dan jalur email: GMAIL_* (atau BREVO_API_KEY  BREVO_SENDER)
	Daftar lengkapnya ada di .env.production.example.
SELESAI
