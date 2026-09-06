package vendor

// Field yang sedang terbuka untuk diedit supplier.
//
// Sebelumnya "boleh diedit atau tidak" disimpulkan dari status keputusan
// reviewer: field boleh diperbaiki selama keputusannya masih "rejected".
// Cara itu punya efek samping yang mengganggu — begitu supplier menekan Simpan,
// keputusan penolakannya dihapus (karena datanya memang sudah berubah), lalu
// kolom isiannya ikut hilang. Supplier yang salah pencet tidak bisa
// membetulkannya lagi tanpa menunggu satu putaran verifikasi.
//
// Sekarang daftar field yang terbuka disimpan sendiri di tabel ini. Isinya
// bertahan sampai registrasi benar-benar dikirim ulang, jadi supplier boleh
// menyimpan berkali-kali dan tetap bisa mengubah isian yang sama.
//
// Ada tiga asal pembukaan:
//
//	rejected  — ditolak reviewer, wajib diperbaiki
//	requested — diminta sendiri oleh supplier dan disetujui Procurement
//	block     — ikut terbuka karena satu blok dengan field di atas
//
// "block" tidak diproduksi lagi; ia hanya dibaca dari baris lama. Blok berlaku
// saat supplier MENGAJUKAN perubahan atas data yang sudah disetujui — di sana
// tidak ada verifikator yang sedang memeriksa, jadi konsistensi antar kolom
// harus dijaga sendiri oleh supplier. Pada perbaikan setelah penolakan
// keadaannya kebalikannya: verifikator baru saja membaca seluruh data dan
// menunjuk persis mana yang salah. Melebarkannya ke satu blok penuh membuat
// supplier meninjau ulang lima kolom yang sudah dinyatakan benar, hanya karena
// satu tetangganya salah ketik.

import (
	"database/sql"

	"backend/internal/database"
	"backend/internal/model"
	"backend/internal/workflow"
)

// Asal pembukaan sebuah field.
const (
	UnlockRejected  = "rejected"
	UnlockRequested = "requested"
	UnlockBlock     = "block"
)

// execer menyatukan *sql.DB dan *sql.Tx supaya fungsi di bawah bisa dipakai
// baik di dalam transaksi maupun di luarnya.
type execer interface {
	Exec(query string, args ...any) (sql.Result, error)
}

// Unlock membuka sejumlah field untuk diperbaiki supplier.
//
// Yang dibuka persis yang diminta — tidak lebih. Mengembalikan daftarnya
// setelah disaring, karena field yang tidak tampil pada registrasi ini dibuang.
func Unlock(db execer, vendorID int, keys []string, reason string, requestID *int) ([]string, error) {
	all := append([]string(nil), keys...)

	// Hanya field yang benar-benar tampil di registrasi ini yang dibuka.
	//
	// Blok alamat memuat kecamatan dan kelurahan, tetapi registrasi lama dibuat
	// sebelum kedua kolom itu ada sehingga isinya kosong dan tidak muncul di
	// daftar field. Kalau tetap dibuka, supplier tidak akan pernah menemukan
	// kolomnya — sementara syarat "semua yang terbuka harus ditinjau" membuat
	// registrasinya tidak bisa dikirim selamanya.
	visible, err := visibleFieldKeys(vendorID)
	if err != nil {
		return nil, err
	}
	if len(visible) > 0 {
		kept := all[:0]
		for _, k := range all {
			if visible[k] {
				kept = append(kept, k)
			}
		}
		all = kept
	}

	for _, key := range all {
		// Field yang sudah terbuka tidak diturunkan derajatnya menjadi "block":
		// alasan asli lebih informatif untuk supplier.
		if _, err := db.Exec(`
			INSERT INTO vendor_edit_unlocks (vendor_id, field_key, reason, request_id)
			VALUES ($1, $2, $3, $4)
			ON CONFLICT (vendor_id, field_key) DO UPDATE
			SET reason = CASE WHEN vendor_edit_unlocks.reason = $5
			                  THEN EXCLUDED.reason ELSE vendor_edit_unlocks.reason END,
			    request_id = COALESCE(EXCLUDED.request_id, vendor_edit_unlocks.request_id)`,
			vendorID, key, reason, requestID, UnlockBlock); err != nil {
			return nil, err
		}
	}
	return all, nil
}

// visibleFieldKeys mengembalikan key field yang tampil pada satu registrasi.
// Nil bila registrasinya tidak bisa dimuat — pemanggil memperlakukan itu sebagai
// "jangan menyaring apa pun" supaya kegagalan baca tidak diam-diam menutup field.
func visibleFieldKeys(vendorID int) (map[string]bool, error) {
	v, err := LoadByID(vendorID)
	if err != nil {
		return nil, err
	}
	if v == nil {
		return nil, nil
	}
	out := map[string]bool{}
	for _, f := range listSupplierFields(v) {
		out[f.Key] = true
	}
	return out, nil
}

// UnlockedKeys mengembalikan field yang sedang terbuka beserta asal pembukaannya.
func UnlockedKeys(vendorID int) (map[string]string, error) {
	rows, err := database.DB.Query(
		`SELECT field_key, reason FROM vendor_edit_unlocks WHERE vendor_id = $1`, vendorID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := map[string]string{}
	for rows.Next() {
		var key, reason string
		if err := rows.Scan(&key, &reason); err != nil {
			return nil, err
		}
		out[key] = reason
	}
	return out, rows.Err()
}

// TouchedKeys mengembalikan field terbuka yang sudah ditinjau supplier.
func TouchedKeys(vendorID int) (map[string]bool, error) {
	rows, err := database.DB.Query(
		`SELECT field_key, touched FROM vendor_edit_unlocks WHERE vendor_id = $1`, vendorID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := map[string]bool{}
	for rows.Next() {
		var key string
		var touched bool
		if err := rows.Scan(&key, &touched); err != nil {
			return nil, err
		}
		out[key] = touched
	}
	return out, rows.Err()
}

// MarkTouched menandai satu field sudah ditinjau supplier.
//
// Dipanggil setiap kali nilainya disimpan — termasuk bila supplier menyimpan
// nilai yang sama persis. Menyimpan nilai lama tetap dihitung sebagai
// peninjauan: yang diminta memang "periksa dan pastikan", bukan "wajib berbeda".
func MarkTouched(db execer, vendorID int, reviewKey string) error {
	if reviewKey == "" {
		return nil
	}
	_, err := db.Exec(
		`UPDATE vendor_edit_unlocks SET touched = TRUE
		 WHERE vendor_id = $1 AND field_key = $2`, vendorID, reviewKey)
	return err
}

// UnreviewedKeys mengembalikan field terbuka yang belum ditinjau sama sekali.
func UnreviewedKeys(vendorID int) ([]string, error) {
	rows, err := database.DB.Query(
		`SELECT field_key FROM vendor_edit_unlocks
		 WHERE vendor_id = $1 AND touched = FALSE ORDER BY field_key`, vendorID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []string{}
	for rows.Next() {
		var key string
		if err := rows.Scan(&key); err != nil {
			return nil, err
		}
		out = append(out, key)
	}
	return out, rows.Err()
}

// ClearUnlocks menutup kembali seluruh field. Dipanggil setelah registrasi
// dikirim — mulai saat itu datanya menjadi urusan reviewer lagi.
func ClearUnlocks(db execer, vendorID int) error {
	_, err := db.Exec(`DELETE FROM vendor_edit_unlocks WHERE vendor_id = $1`, vendorID)
	return err
}

// EditableFields menjawab pertanyaan "field mana saja yang boleh disentuh
// supplier sekarang".
//
// Draft belum pernah dilihat siapa pun, jadi seluruhnya terbuka dan tidak perlu
// baris penanda. Status lain mengikuti isi tabel.
func EditableFields(v *model.Vendor) (keys map[string]string, allOpen bool, err error) {
	if v.Status == workflow.StatusDraft {
		return nil, true, nil
	}
	keys, err = UnlockedKeys(v.ID)
	return keys, false, err
}

// CanEditField memeriksa satu field perbaikan terhadap daftar yang terbuka.
// fixKey memakai format kirim (contact.7.phone); yang dicocokkan adalah key
// review-nya (contact.7).
func CanEditField(unlocked map[string]string, allOpen bool, fixKey string) bool {
	if allOpen {
		return true
	}
	key := reviewKeyOf(fixKey)
	if key == "" {
		return false
	}
	_, ok := unlocked[key]
	return ok
}
