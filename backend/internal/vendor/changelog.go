package vendor

// Riwayat perubahan satu registrasi.
//
// Tanpa ini, satu-satunya jejak perubahan data adalah nilai terakhirnya. Kalau
// nomor rekening berubah tiga bulan setelah disetujui, tidak ada yang bisa
// menjawab "berubah dari berapa, kapan, dan atas dasar apa" — padahal justru
// itu yang ditanyakan saat terjadi salah transfer.
//
// Dua macam baris dicatat:
//
//	field — nilai berubah, lengkap dengan isi lama dan barunya
//	event — tonggak alur: dikirim, dikembalikan, permintaan ubah diputuskan
//
// Perubahan yang tidak mengubah apa pun tidak dicatat. Supplier yang menekan
// "sudah sesuai" hanya menandai bahwa ia sudah memeriksa; kalau itu ikut masuk,
// riwayatnya penuh baris yang tidak menceritakan apa-apa.

import (
	"database/sql"
	"fmt"
	"log"

	"github.com/gin-gonic/gin"

	"backend/internal/auth"
	"backend/internal/database"
	"backend/internal/httpx"
	"backend/internal/model"
)

// Pelaku perubahan. Nama staf dicatat apa adanya; supplier sengaja tidak
// disebut namanya karena riwayat ini juga dibaca supplier itu sendiri.
const ActorSupplier = "Supplier"

// LogFieldChange mencatat satu nilai yang berubah.
//
// Diam saja bila nilainya sama — dan sengaja tidak mengembalikan error yang
// menggagalkan transaksi: gagal mencatat riwayat tidak boleh membuat perbaikan
// data supplier ikut batal.
func LogFieldChange(db execer, vendorID, revision int, key, label, oldValue, newValue, actor string) {
	if oldValue == newValue {
		return
	}
	if _, err := db.Exec(`
		INSERT INTO vendor_change_log
			(vendor_id, revision, kind, field_key, label, old_value, new_value, actor)
		VALUES ($1, $2, 'field', $3, $4, $5, $6, $7)`,
		vendorID, revision, key, label, oldValue, newValue, actor); err != nil {
		log.Printf("riwayat: gagal mencatat perubahan %s pada vendor=%d: %v", key, vendorID, err)
	}
}

// LogEvent mencatat satu tonggak alur.
func LogEvent(db execer, vendorID, revision int, label, note, actor string) {
	if _, err := db.Exec(`
		INSERT INTO vendor_change_log (vendor_id, revision, kind, label, note, actor)
		VALUES ($1, $2, 'event', $3, $4, $5)`,
		vendorID, revision, label, note, actor); err != nil {
		log.Printf("riwayat: gagal mencatat peristiwa %q pada vendor=%d: %v", label, vendorID, err)
	}
}

// LoadChangeLog membaca riwayat satu registrasi, terbaru lebih dulu.
func LoadChangeLog(vendorID int) ([]model.ChangeLogEntry, error) {
	rows, err := database.DB.Query(`
		SELECT id, revision, kind, field_key, label, old_value, new_value, note, actor,
		       to_char(created_at, 'YYYY-MM-DD HH24:MI')
		FROM vendor_change_log
		WHERE vendor_id = $1
		ORDER BY id DESC`, vendorID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.ChangeLogEntry{}
	for rows.Next() {
		var e model.ChangeLogEntry
		if err := rows.Scan(&e.ID, &e.Revision, &e.Kind, &e.FieldKey, &e.Label,
			&e.OldValue, &e.NewValue, &e.Note, &e.Actor, &e.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

// currentFieldValue membaca nilai sebuah kolom sebelum diubah, untuk dicatat
// sebagai "isi sebelumnya".
//
// Nama tabel dan kolomnya berasal dari whitelist di fix.go, jadi aman
// diinterpolasi; nilai pembandingnya tetap lewat parameter.
func currentFieldValue(tx *sql.Tx, table, column, idColumn string, id, vendorID int) string {
	var out string
	query := fmt.Sprintf(`SELECT COALESCE(%s::text, '') FROM %s WHERE %s = $1`, column, table, idColumn)
	args := []any{id}
	if table != "vendors" {
		query += ` AND vendor_id = $2`
		args = append(args, vendorID)
	}
	if err := tx.QueryRow(query, args...).Scan(&out); err != nil {
		return ""
	}
	return out
}

// ================= Endpoint =================

// GET /api/vendor/registrations/:id/history — riwayat untuk supplier pemiliknya.
func GetMyHistory(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	if !RequireOwnership(c, id) {
		return
	}
	writeHistory(c, id)
}

// GET /api/vendor/history — riwayat SELURUH registrasi milik supplier.
//
// Portal supplier menampilkannya sebagai satu daftar di bawah "Registrasi
// Saya", jadi jejaknya terbaca tanpa harus membuka registrasi satu per satu.
// Nomor registrasi ikut dikirim karena satu akun boleh punya lebih dari satu.
func GetMyCombinedHistory(c *gin.Context) {
	rows, err := database.DB.Query(`
		SELECT l.id, l.revision, l.kind, l.field_key, l.label,
		       l.old_value, l.new_value, l.note, l.actor,
		       to_char(l.created_at, 'YYYY-MM-DD HH24:MI'), v.registration_no
		FROM vendor_change_log l
		JOIN vendors v ON v.id = l.vendor_id
		WHERE v.owner_user_id = $1
		ORDER BY l.id DESC`, auth.VendorID(c))
	if err != nil {
		httpx.Internal(c, "vendor.GetMyCombinedHistory", err)
		return
	}
	defer rows.Close()

	out := []model.ChangeLogEntry{}
	for rows.Next() {
		var e model.ChangeLogEntry
		if err := rows.Scan(&e.ID, &e.Revision, &e.Kind, &e.FieldKey, &e.Label,
			&e.OldValue, &e.NewValue, &e.Note, &e.Actor, &e.CreatedAt, &e.RegistrationNo); err != nil {
			httpx.Internal(c, "vendor.GetMyCombinedHistory/scan", err)
			return
		}
		out = append(out, e)
	}
	if err := rows.Err(); err != nil {
		httpx.Internal(c, "vendor.GetMyCombinedHistory/rows", err)
		return
	}
	httpx.OK(c, MaskInternalActors(out))
}

// GET /api/vendors/:id/history — riwayat untuk staf JNE.
func GetHistory(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	writeHistory(c, id)
}

func writeHistory(c *gin.Context, vendorID int) {
	entries, err := LoadChangeLog(vendorID)
	if err != nil {
		httpx.Internal(c, "vendor.history", err)
		return
	}
	httpx.OK(c, MaskInternalActors(entries))
}

// ActorInternal menggantikan nama petugas pada riwayat yang dibaca supplier.
const ActorInternal = "Tim JNE"

// MaskInternalActors menyamarkan nama petugas internal di riwayat.
//
// Supplier berhak tahu APA yang berubah pada datanya dan KAPAN — itu datanya
// sendiri. Yang tidak perlu ia tahu adalah SIAPA di dalam JNE yang memutuskan:
// nama itu tidak menambah apa pun yang bisa ia tindaklanjuti, dan sekali
// tertulis di layar luar ia menjadi alamat keluhan pribadi bagi orang yang
// kebetulan mengerjakan gilirannya hari itu.
//
// Yang tidak disamarkan hanya tindakan supplier sendiri. Melihat "Supplier"
// pada barisnya sendiri adalah cara ia membedakan mana yang ia ubah dan mana
// yang diubah JNE — perbedaan yang justru paling ia butuhkan.
//
// Penyamaran dilakukan saat DIBACA, bukan saat ditulis: riwayat internal tetap
// memuat nama sesungguhnya, dan itu yang membuat pertanyaan "siapa yang
// mengubah ini" masih bisa dijawab di dalam.
func MaskInternalActors(entries []model.ChangeLogEntry) []model.ChangeLogEntry {
	out := make([]model.ChangeLogEntry, len(entries))
	for i, e := range entries {
		if e.Actor != "" && e.Actor != ActorSupplier {
			e.Actor = ActorInternal
		}
		out[i] = e
	}
	return out
}
