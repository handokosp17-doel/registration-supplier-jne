#!/bin/sh
# Menyiapkan folder unggahan, lalu menjalankan server sebagai pengguna biasa.
#
# Container ini MULAI sebagai root dan berhenti menjadi root sebelum satu baris
# kode aplikasi pun berjalan. Urutan itu tidak bisa dibalik, dan alasannya ada
# di luar kendali image ini: volume dipasang oleh platform saat container
# menyala, milik root, sesudah seluruh perintah build selesai. `chown` di dalam
# Dockerfile mengenai folder yang beberapa detik kemudian tertimpa oleh volume
# kosong milik root — jadi terlihat berhasil saat build dan gagal saat dipakai.
#
# Gejalanya kalau ini tidak ada: aplikasi menyala normal, supplier mengisi
# formulir sampai selesai, lalu setiap unggahan gagal dengan galat izin. Yang
# rusak baru terlihat di ujung alur, oleh orang di luar JNE.
set -e

: "${UPLOAD_DIR:=/data/uploads}"
: "${APP_USER:=app}"

mkdir -p "$UPLOAD_DIR"

# Hanya diambil alih bila pemiliknya memang belum benar. Volume yang sudah
# berisi ribuan berkas tidak perlu ditelusuri ulang setiap kali container
# dinyalakan — dan pada volume besar, chown -R rekursif itu terasa.
if [ "$(stat -c '%u' "$UPLOAD_DIR")" != "$(id -u "$APP_USER")" ]; then
	echo "entrypoint: menyerahkan $UPLOAD_DIR ke $APP_USER"
	chown -R "$APP_USER:$APP_USER" "$UPLOAD_DIR"
fi

# exec: server menggantikan proses ini, bukan menjadi anaknya. Dengan begitu ia
# menerima langsung sinyal berhenti dari platform (SIGTERM saat deploy ulang)
# alih-alih menunggu shell meneruskannya — yang tidak dilakukan shell.
exec su-exec "$APP_USER" "$@"
