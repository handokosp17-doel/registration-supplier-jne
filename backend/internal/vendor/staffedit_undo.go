package vendor

// Edit tim internal yang ditolak saat verifikasi ulang.
//
// Edit tim internal atas registrasi yang sudah disetujui langsung mengubah
// datanya, lalu registrasinya kembali ke antrean supaya ketiga tim memeriksa
// data yang disentuh (lihat correction.go). Dulu penolakan di verifikasi ulang
// itu diperlakukan seperti penolakan biasa: status jadi "Menunggu Perbaikan"
// dan SUPPLIER disuruh memperbaiki data yang bukan tulisannya — padahal yang
// ditolak adalah edit tim internal sendiri.
//
// Sekarang penolakan atas hasil edit tim internal berarti editnya batal:
//
//	edit tim internal diterapkan  →  isi sebelumnya disimpan di sini
//	         ↓
//	verifikasi ulang selesai
//	   ditolak  →  data dikembalikan ke isi sebelum edit, keputusannya kembali
//	               "disetujui" (isi itu memang sudah disetujui ketiga tim),
//	               pengedit dan supplier dikabari
//	   disetujui → salinannya dibuang
//
// Hanya untuk registrasi yang SUDAH DISETUJUI saat diedit. Registrasi yang
// masih berstatus ditolak sedang dikerjakan supplier, dan isi sebelum editnya
// belum pernah disetujui siapa pun — tidak ada "setelan awal" untuk dituju.

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"sort"
	"strconv"
	"strings"

	"backend/internal/database"
	"backend/internal/mailer"
	"backend/internal/model"
	"backend/internal/storage"
	"backend/internal/workflow"
)

// undoColumns = kolom yang disimpan dan dikembalikan per jenis baris.
//
// Seluruh baris, bukan kolom yang diedit saja: keputusan verifikasinya per
// baris, dan penulis kolomnya ikut mengubah kolom lain — mengganti objek pajak
// melepas Sertifikat Khusus dan tarif khususnya, mengganti nomor rekening
// menyusun ulang Nama Bank. Mengembalikan kolom yang diedit saja akan
// meninggalkan akibat-akibat itu.
var undoColumns = map[string][]string{
	"contact":  {"first_name", "last_name", "name", "contact_type", "phone", "phone2"},
	"bank":     {"bank_group", "bank_code3", "bank_account_name", "bank_account_number", "bank_currency", "bank_country", "bank_name"},
	"mapping":  {"pph_reference_id", "special_provision_id", "kode_boq", "note", "rate_override", "pph_category_override"},
	"document": {"file_name", "stored_name", "uploaded_at", "doc_number", "valid_from", "valid_to"},
}

var undoTables = map[string]string{
	"vendor":   "vendors",
	"contact":  "vendor_contacts",
	"bank":     "vendor_bank_accounts",
	"mapping":  "vendor_tax_mappings",
	"document": "vendor_documents",
}

type undoTarget struct {
	table string
	cols  []string
	where string // memakai alias t
	args  []any
}

func undoTargetOf(vendorID int, reviewKey string) (undoTarget, error) {
	parts := strings.Split(reviewKey, ".")
	if len(parts) != 2 {
		return undoTarget{}, fmt.Errorf("data tidak dikenal: %s", reviewKey)
	}
	if parts[0] == "vendor" {
		if !vendorEditableColumns[parts[1]] {
			return undoTarget{}, fmt.Errorf("kolom tidak dikenal: %s", reviewKey)
		}
		return undoTarget{"vendors", []string{parts[1]}, "t.id = %d", []any{vendorID}}, nil
	}
	cols, ok := undoColumns[parts[0]]
	rowID, err := strconv.Atoi(parts[1])
	if !ok || err != nil {
		return undoTarget{}, fmt.Errorf("data tidak dikenal: %s", reviewKey)
	}
	return undoTarget{undoTables[parts[0]], cols, "t.id = %d AND t.vendor_id = %d", []any{rowID, vendorID}}, nil
}

// rememberStaffEdit menyimpan isi baris sebelum diedit. Dipanggil di dalam
// transaksi edit, SEBELUM kolomnya ditulis. Baris yang sudah tersimpan tidak
// ditimpa: edit kedua pada baris yang sama dalam satu koreksi tidak boleh
// mengganti "sebelum" dengan hasil edit pertama.
func rememberStaffEdit(tx *sql.Tx, vendorID int, reviewKey, editor string) error {
	t, err := undoTargetOf(vendorID, reviewKey)
	if err != nil {
		// Key yang tidak dikenal ditolak writeField sesudah ini, dengan pesan
		// yang layak dibaca pengedit.
		return nil
	}
	// Nama tabel, kolom, dan angka id berasal dari daftar di atas dan dari
	// strconv — aman dirakit langsung.
	var snap string
	q := fmt.Sprintf(`SELECT row_to_json(x)::text FROM (SELECT %s FROM %s t WHERE %s) x`,
		strings.Join(t.cols, ", "), t.table, fmt.Sprintf(t.where, t.args...))
	if err := tx.QueryRow(q).Scan(&snap); err != nil {
		return fmt.Errorf("simpan isi sebelum edit %s: %w", reviewKey, err)
	}
	_, err = tx.Exec(`INSERT INTO vendor_staff_edit_undo (vendor_id, review_key, snapshot, editor)
		VALUES ($1, $2, $3::jsonb, $4) ON CONFLICT (vendor_id, review_key) DO NOTHING`,
		vendorID, reviewKey, snap, editor)
	return err
}

// recordStaffEditChanges menempelkan "sebelum → sesudah" ke baris simpanannya.
func recordStaffEditChanges(tx *sql.Tx, vendorID int, changes []model.EditRequestField) error {
	byKey := map[string][]model.EditRequestField{}
	for _, f := range changes {
		k := reviewKeyOfRequest(f.FieldKey)
		byKey[k] = append(byKey[k], f)
	}
	for k, fs := range byKey {
		raw, _ := json.Marshal(fs)
		if _, err := tx.Exec(`UPDATE vendor_staff_edit_undo SET changes = $1::jsonb
			WHERE vendor_id = $2 AND review_key = $3`, string(raw), vendorID, k); err != nil {
			return err
		}
	}
	return nil
}

// UndoneStaffEdit = satu edit tim internal yang dibatalkan verifikasi.
type UndoneStaffEdit struct {
	ReviewKey string
	Editor    string
	Note      string
	Changes   []model.EditRequestField
}

// SettleStaffEdits menuntaskan simpanan edit tim internal saat verifikasi
// ulang sebuah registrasi selesai. rejected = data yang ditolak → alasannya.
//
// Edit yang ditolak dikembalikan ke isi sebelumnya, dan keputusannya diubah
// menjadi disetujui — isi itulah yang sudah disetujui ketiga tim sebelum
// diedit. Pemanggil membaca ulang keputusan sesudahnya untuk menentukan status
// akhir. Seluruh simpanan registrasi ini lalu dihapus.
//
// Mengembalikan berkas yang harus dibuang dari storage SETELAH commit: berkas
// pengganti untuk dokumen yang editnya batal, berkas lama untuk yang lolos.
func SettleStaffEdits(tx *sql.Tx, vendorID, revision int, rejected map[string]string) ([]UndoneStaffEdit, []string, error) {
	rows, err := tx.Query(`SELECT review_key, snapshot::text, changes::text, editor
		FROM vendor_staff_edit_undo WHERE vendor_id = $1 ORDER BY id`, vendorID)
	if err != nil {
		return nil, nil, err
	}
	type simpanan struct{ key, snap, changes, editor string }
	var semua []simpanan
	for rows.Next() {
		var s simpanan
		if err := rows.Scan(&s.key, &s.snap, &s.changes, &s.editor); err != nil {
			rows.Close()
			return nil, nil, err
		}
		semua = append(semua, s)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, nil, err
	}

	var undone []UndoneStaffEdit
	var buang []string
	for _, s := range semua {
		var lama struct {
			StoredName string `json:"stored_name"`
		}
		_ = json.Unmarshal([]byte(s.snap), &lama)

		note, ditolak := rejected[s.key]
		if !ditolak {
			// Editnya lolos: berkas lama yang ditahan untuk jaga-jaga dibuang.
			if strings.HasPrefix(s.key, "document.") && lama.StoredName != "" {
				buang = append(buang, lama.StoredName)
			}
			continue
		}

		t, err := undoTargetOf(vendorID, s.key)
		if err != nil {
			return nil, nil, err
		}
		if strings.HasPrefix(s.key, "document.") {
			var sekarang string
			_ = tx.QueryRow(fmt.Sprintf(`SELECT stored_name FROM vendor_documents t WHERE %s`,
				fmt.Sprintf(t.where, t.args...))).Scan(&sekarang)
			if sekarang != "" && sekarang != lama.StoredName {
				buang = append(buang, sekarang)
			}
		}
		sets := make([]string, len(t.cols))
		for i, c := range t.cols {
			sets[i] = fmt.Sprintf("%s = r.%s", c, c)
		}
		if _, err := tx.Exec(fmt.Sprintf(
			`UPDATE %s AS t SET %s FROM json_populate_record(NULL::%s, $1::json) r WHERE %s`,
			t.table, strings.Join(sets, ", "), t.table, fmt.Sprintf(t.where, t.args...)), s.snap); err != nil {
			return nil, nil, fmt.Errorf("kembalikan %s: %w", s.key, err)
		}

		catatan := "Edit tim internal ditolak, data dikembalikan ke isi sebelum edit."
		if strings.TrimSpace(note) != "" {
			catatan += " Alasan: " + strings.TrimSpace(note)
		}
		if _, err := tx.Exec(`UPDATE vendor_field_reviews
			SET status = $1, columns = '', note = $2, updated_at = now()
			WHERE vendor_id = $3 AND field_key = $4`,
			workflow.DecisionApproved, catatan, vendorID, s.key); err != nil {
			return nil, nil, err
		}
		if _, err := tx.Exec(`INSERT INTO vendor_field_review_history
			(vendor_id, role, field_key, status, note, columns, reviewer)
			SELECT vendor_id, role, field_key, status, note, columns, $3
			FROM vendor_field_reviews WHERE vendor_id = $1 AND field_key = $2`,
			vendorID, s.key, "Sistem (edit dibatalkan)"); err != nil {
			return nil, nil, err
		}

		u := UndoneStaffEdit{ReviewKey: s.key, Editor: s.editor, Note: note}
		_ = json.Unmarshal([]byte(s.changes), &u.Changes)
		for _, f := range u.Changes {
			LogFieldChange(tx, vendorID, revision, f.FieldKey, f.Label, f.NewValue, f.OldValue,
				"Edit ditolak verifikator ("+ActorStaff+")")
		}
		undone = append(undone, u)
	}

	if len(undone) > 0 {
		if err := syncPrimaryContactFromContacts(tx, vendorID); err != nil {
			return nil, nil, err
		}
		if err := syncPrimaryBankFromAccounts(tx, vendorID); err != nil {
			return nil, nil, err
		}
	}
	if _, err := tx.Exec(`DELETE FROM vendor_staff_edit_undo WHERE vendor_id = $1`, vendorID); err != nil {
		return nil, nil, err
	}
	return undone, buang, nil
}

// StaffEditKeys = data yang sedang diverifikasi ulang karena edit tim
// internal, untuk penanda di panel verifikasi.
func StaffEditKeys(vendorID int) map[string]string {
	out := map[string]string{}
	rows, err := database.DB.Query(
		`SELECT review_key, editor FROM vendor_staff_edit_undo WHERE vendor_id = $1`, vendorID)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var k, editor string
		if rows.Scan(&k, &editor) == nil {
			out[k] = editor
		}
	}
	return out
}

// AfterStaffEditsSettled dijalankan setelah commit: membuang berkas yang tidak
// terpakai, mencatat riwayat, dan mengabari pengedit serta supplier bahwa
// editnya dibatalkan.
func AfterStaffEditsSettled(v *model.Vendor, undone []UndoneStaffEdit, files []string, reviewer string) {
	for _, f := range files {
		storage.Remove(f)
	}
	if len(undone) == 0 {
		return
	}

	labels := []string{}
	balik := []model.EditRequestField{}
	perEditor := map[string][]UndoneStaffEdit{}
	for _, u := range undone {
		perEditor[u.Editor] = append(perEditor[u.Editor], u)
		for _, f := range u.Changes {
			labels = append(labels, f.Label)
			balik = append(balik, model.EditRequestField{
				FieldKey: f.FieldKey, Label: f.Label, OldValue: f.NewValue, NewValue: f.OldValue, Requested: true,
			})
		}
	}
	sort.Strings(labels)
	LogEvent(database.DB, v.ID, v.Revision, "Edit tim internal ditolak verifikator",
		strings.Join(labels, ", ")+" — dikembalikan ke isi sebelum edit.", reviewer)

	for editor, us := range perEditor {
		var to string
		if err := database.DB.QueryRow(`SELECT email FROM admin_users WHERE username = $1`, editor).
			Scan(&to); err != nil || to == "" {
			continue
		}
		var fields []model.EditRequestField
		alasan := []string{}
		for _, u := range us {
			fields = append(fields, u.Changes...)
			if n := strings.TrimSpace(u.Note); n != "" {
				alasan = append(alasan, n)
			}
		}
		mailer.StaffEditRejectedInReview(to, v, fields, strings.Join(alasan, "\n"), reviewer)
	}
	if len(balik) > 0 {
		mailer.DataCorrectedByStaff(NotifyEmail(v), v, balik)
	}
}
