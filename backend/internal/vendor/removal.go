package vendor

// Penghapusan registrasi oleh tim internal — dua tahap, berurutan.
//
//	Tahap 1  Nonaktifkan. Barisnya tetap ada dan tetap bisa dibaca, tetapi
//	         hilang dari daftar kerja, tidak ikut export, dan tidak bisa
//	         dipakai lagi oleh pengadaan. Bisa dibatalkan.
//	Tahap 2  Hapus permanen. Barisnya, seluruh anaknya, dan berkas fisik
//	         dokumennya hilang. Tidak bisa dibatalkan.
//
// Dua tahap, bukan satu, karena keduanya menjawab pertanyaan yang berbeda.
// "Vendor ini sudah tidak dipakai lagi" adalah keputusan bisnis yang sering
// dibuat dan sesekali keliru; "data ini tidak boleh ada di sistem" adalah
// keputusan yang jarang dibuat dan tidak punya jalan kembali. Menyatukannya
// dalam satu tombol membuat yang pertama membawa akibat yang kedua.
//
// Karena itu tahap dua menolak registrasi yang belum dinonaktifkan. Yang
// hendak menghapus harus lewat tahap satu lebih dulu, dan di antara keduanya
// ada satu layar penuh yang menyebut apa yang akan hilang.

import (
	"log"
	"os"
	"path/filepath"

	"github.com/gin-gonic/gin"

	"backend/internal/auth"
	"backend/internal/config"
	"backend/internal/database"
	"backend/internal/httpx"
	"backend/internal/model"
)

// CanRemove menjawab siapa yang boleh menonaktifkan & menghapus registrasi.
// Sama dengan yang boleh mengoreksi datanya: Procurement dan penyelia.
func CanRemove(role string) bool { return CanCorrect(role) }

type deactivateInput struct {
	Reason string `json:"reason"`
}

// Deactivate — PUT /api/vendors/:id/deactivate
func Deactivate(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	if !CanRemove(auth.Role(c)) {
		httpx.Forbidden(c, "Hanya tim Procurement yang boleh menonaktifkan registrasi.")
		return
	}

	v, err := LoadByID(id)
	if err != nil || v == nil {
		httpx.NotFound(c, "Registrasi tidak ditemukan")
		return
	}
	if v.DeactivatedAt != "" {
		httpx.Conflict(c, "Registrasi ini sudah nonaktif.")
		return
	}

	var in deactivateInput
	_ = c.ShouldBindJSON(&in)

	staf := auth.Username(c)
	if _, err := database.DB.Exec(`
		UPDATE vendors
		   SET deactivated_at = now(), deactivated_by = $1, deactivation_reason = $2
		 WHERE id = $3`, staf, in.Reason, id); err != nil {
		httpx.Internal(c, "vendor.Deactivate", err)
		return
	}

	LogEvent(database.DB, id, v.Revision, "Registrasi dinonaktifkan", in.Reason, staf)
	httpx.OK(c, gin.H{"ok": true})
}

// Reactivate — PUT /api/vendors/:id/reactivate
//
// Ada karena tahap satu memang dimaksudkan bisa dibatalkan. Tanpa jalan
// kembali, "nonaktifkan" akan terasa sama beratnya dengan menghapus, dan yang
// ragu akan memilih tidak melakukan apa-apa — meninggalkan vendor mati di
// daftar kerja semua orang.
func Reactivate(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	if !CanRemove(auth.Role(c)) {
		httpx.Forbidden(c, "Hanya tim Procurement yang boleh mengaktifkan kembali registrasi.")
		return
	}

	v, err := LoadByID(id)
	if err != nil || v == nil {
		httpx.NotFound(c, "Registrasi tidak ditemukan")
		return
	}
	if v.DeactivatedAt == "" {
		httpx.Conflict(c, "Registrasi ini sedang aktif.")
		return
	}

	staf := auth.Username(c)
	if _, err := database.DB.Exec(`
		UPDATE vendors
		   SET deactivated_at = NULL, deactivated_by = '', deactivation_reason = ''
		 WHERE id = $1`, id); err != nil {
		httpx.Internal(c, "vendor.Reactivate", err)
		return
	}

	LogEvent(database.DB, id, v.Revision, "Registrasi diaktifkan kembali", "", staf)
	httpx.OK(c, gin.H{"ok": true})
}

// Destroy — DELETE /api/vendors/:id
//
// Tahap dua. Menolak apa pun yang belum melewati tahap satu.
func Destroy(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	if !CanRemove(auth.Role(c)) {
		httpx.Forbidden(c, "Hanya tim Procurement yang boleh menghapus registrasi.")
		return
	}

	v, err := LoadByID(id)
	if err != nil || v == nil {
		httpx.NotFound(c, "Registrasi tidak ditemukan")
		return
	}
	if v.DeactivatedAt == "" {
		httpx.Conflict(c,
			"Registrasi ini masih aktif. Nonaktifkan lebih dulu, lalu hapus bila memang "+
				"datanya tidak boleh ada lagi di sistem.")
		return
	}

	// Nama berkas dikumpulkan SEBELUM barisnya dihapus. Setelah baris
	// vendor_documents ikut terhapus oleh CASCADE, tidak ada lagi yang tahu
	// berkas mana di direktori unggahan yang milik registrasi ini — dan yang
	// tertinggal di sana adalah KTP serta rekening orang yang datanya baru saja
	// dinyatakan tidak boleh ada.
	berkas, err := storedNamesOf(id)
	if err != nil {
		httpx.Internal(c, "vendor.Destroy/berkas", err)
		return
	}

	// Anak-anaknya ikut lewat ON DELETE CASCADE (kontak, rekening, objek pajak,
	// dokumen, verifikasi, permintaan ubah, riwayat).
	if _, err := database.DB.Exec(`DELETE FROM vendors WHERE id = $1`, id); err != nil {
		httpx.Internal(c, "vendor.Destroy", err)
		return
	}

	// Berkasnya dihapus setelah barisnya, dan kegagalannya tidak membatalkan
	// apa pun: yang sudah hilang dari database tidak bisa dikembalikan, dan
	// menjawab "gagal" atas penghapusan yang sebenarnya sudah terjadi hanya
	// membuat orang menekannya lagi.
	dir := config.Get().Server.UploadDir
	for _, nama := range berkas {
		if err := os.Remove(filepath.Join(dir, nama)); err != nil && !os.IsNotExist(err) {
			log.Printf("vendor %d dihapus, berkas %q tertinggal: %v", id, nama, err)
		}
	}

	log.Printf("registrasi %d (%s) dihapus permanen oleh %s, %d berkas ikut dihapus",
		id, v.RegistrationNo, auth.Username(c), len(berkas))
	httpx.OK(c, gin.H{"ok": true, "files_removed": len(berkas)})
}

// storedNamesOf mendaftar nama berkas fisik milik satu registrasi.
func storedNamesOf(vendorID int) ([]string, error) {
	rows, err := database.DB.Query(
		`SELECT stored_name FROM vendor_documents WHERE vendor_id = $1 AND stored_name <> ''`, vendorID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []string{}
	for rows.Next() {
		var s string
		if err := rows.Scan(&s); err != nil {
			return nil, err
		}
		// Nama berkas datang dari database, tetapi yang dibentuk dari situ
		// adalah path yang akan dihapus. Satu "../" yang pernah lolos ke kolom
		// ini akan menghapus berkas di luar direktori unggahan.
		if filepath.Base(s) != s {
			log.Printf("vendor %d: nama berkas mencurigakan diabaikan: %q", vendorID, s)
			continue
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

// deactivated menjawab permintaan supplier atas registrasi yang sudah
// dinonaktifkan, dan mengembalikan true bila jawabannya sudah dikirim.
//
// Dipasang di jalur yang MENGUBAH — kirim, simpan perbaikan, ajukan ubah data —
// bukan di jalur baca. Supplier tetap boleh melihat datanya sendiri: yang
// dihentikan adalah pekerjaan yang tidak akan sampai ke mana-mana, karena tidak
// ada tim yang akan memverifikasi registrasi yang sudah dinyatakan tidak
// dipakai lagi.
func deactivated(c *gin.Context, v *model.Vendor) bool {
	if v.DeactivatedAt == "" {
		return false
	}
	httpx.Conflict(c, "Registrasi ini sudah dinonaktifkan tim JNE. "+
		"Hubungi tim Procurement bila Anda merasa ini keliru.")
	return true
}
