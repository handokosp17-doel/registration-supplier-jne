#!/bin/sh
# Memperbarui aplikasi di VPS ke tag image tertentu. Dipanggil oleh GitHub
# Actions lewat SSH, dan boleh juga dijalankan manual:
#
#   SSH_ORIGINAL_COMMAND="deploy git-1a2b3c4d5e6f git-1a2b3c4d5e6f" /opt/jne/deploy.sh
#
# Kunci SSH milik CI di /root/.ssh/authorized_keys dibatasi ke skrip ini:
#
#   restrict,command="/opt/jne/deploy.sh" ssh-ed25519 AAAA… github-actions
#
# Jadi walaupun kunci itu bocor, pemegangnya hanya bisa menjalankan deploy
# dengan tag yang lolos pemeriksaan di bawah — tidak bisa membuka shell.
#
# Bila backend atau frontend tidak sehat dalam batas waktu, tag dikembalikan
# ke versi sebelumnya secara otomatis dan skrip keluar dengan galat (job CI
# ikut merah).
set -eu
set -f # perintah dari SSH diperlakukan sebagai teks, bukan pola berkas

DIR=${DEPLOY_DIR:-/opt/jne}
ENV_FILE="$DIR/.env"
LOG="$DIR/deploy.log"
WAIT_SECONDS=${DEPLOY_WAIT_SECONDS:-180}

cd "$DIR"

# ---------- Baca & periksa perintah ----------
# shellcheck disable=SC2086
set -- ${SSH_ORIGINAL_COMMAND:-}
if [ "$#" -ne 3 ] || [ "$1" != "deploy" ]; then
	echo "pemakaian: deploy <backend_tag> <frontend_tag>" >&2
	exit 2
fi
NEW_BACKEND=$2
NEW_FRONTEND=$3
for t in "$NEW_BACKEND" "$NEW_FRONTEND"; do
	case "$t" in
	'' | *[!A-Za-z0-9._-]* | -* | .*)
		echo "tag tidak sah: $t" >&2
		exit 2
		;;
	esac
	if [ "${#t}" -gt 128 ]; then
		echo "tag terlalu panjang: $t" >&2
		exit 2
	fi
done

# Satu deploy dalam satu waktu.
exec 9>"$DIR/.deploy.lock"
flock -w 600 9 || {
	echo "deploy lain masih berjalan" >&2
	exit 1
}

log() { echo "$(date '+%F %T') $*" | tee -a "$LOG"; }

current() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -n1; }

# Ditulis ulang lewat `cat >` (bukan sed -i) supaya izin 600 berkas .env tetap.
set_tags() {
	sed \
		-e "s/^BACKEND_TAG=.*/BACKEND_TAG=$1/" \
		-e "s/^FRONTEND_TAG=.*/FRONTEND_TAG=$2/" \
		"$ENV_FILE" >"$ENV_FILE.tmp"
	cat "$ENV_FILE.tmp" >"$ENV_FILE"
	rm -f "$ENV_FILE.tmp"
}

health() {
	id=$(docker compose ps -q "$1")
	[ -n "$id" ] || {
		echo missing
		return
	}
	docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id"
}

wait_healthy() {
	waited=0
	while [ "$waited" -lt "$WAIT_SECONDS" ]; do
		b=$(health backend)
		f=$(health frontend)
		if [ "$b" = healthy ] && [ "$f" = healthy ]; then
			return 0
		fi
		sleep 5
		waited=$((waited + 5))
	done
	log "tidak sehat setelah ${WAIT_SECONDS} detik: backend=$b frontend=$f"
	return 1
}

OLD_BACKEND=$(current BACKEND_TAG)
OLD_FRONTEND=$(current FRONTEND_TAG)

log "deploy: backend $OLD_BACKEND -> $NEW_BACKEND, frontend $OLD_FRONTEND -> $NEW_FRONTEND"

set_tags "$NEW_BACKEND" "$NEW_FRONTEND"
if ! docker compose pull backend frontend; then
	log "gagal mengunduh image — tag dikembalikan"
	set_tags "$OLD_BACKEND" "$OLD_FRONTEND"
	exit 1
fi
docker compose up -d --remove-orphans

if wait_healthy; then
	log "deploy berhasil: backend=$NEW_BACKEND frontend=$NEW_FRONTEND"
	docker image prune -f >/dev/null 2>&1 || true
	exit 0
fi

docker compose logs --tail 40 backend frontend || true
log "ROLLBACK ke backend=$OLD_BACKEND frontend=$OLD_FRONTEND"
set_tags "$OLD_BACKEND" "$OLD_FRONTEND"
docker compose up -d
wait_healthy || log "versi lama pun belum sehat — periksa manual"
exit 1
