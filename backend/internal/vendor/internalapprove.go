package vendor

// Procurement tidak memverifikasi data yang ia setujui sendiri.
//
// Dua keadaan:
//
//  1. Supplier yang diinput tim internal (Input Supplier satuan maupun impor
//     massal). Yang mengetik datanya Procurement — tanggung jawab Internal
//     Creation memang milik Procurement — jadi bagian Procurement dianggap
//     selesai sejak lahir. Yang memverifikasi tinggal Tax dan Treasury.
//
//  2. Permintaan ubah data dari supplier. Procurement yang memutuskan
//     permintaannya; untuk data milik Procurement, keputusan itu sudah
//     verifikasinya — satu langkah. Data milik tim lain (rekening, NPWP)
//     tetap diperiksa tim pemiliknya.
//
// Caranya sama untuk keduanya: field bagian Procurement yang belum punya
// keputusan diisi "disetujui" atas nama Procurement, dan sign-off Procurement
// dicatat bila belum ada. Keputusan yang sudah ada TIDAK ditimpa — penolakan
// yang dibuat Procurement sendiri tetap berlaku.

import (
	"log"

	"backend/internal/database"
	"backend/internal/model"
	"backend/internal/workflow"
)

const (
	noteAutoInternal = "Otomatis: supplier diinput tim internal (Procurement), tidak perlu diverifikasi ulang Procurement."
)

// IsInternalCreated menjawab apakah registrasi ini diinput tim internal.
func IsInternalCreated(v *model.Vendor) bool { return v != nil && v.ImportedBy != "" }

// procurementAutoActive: fitur ini hanya berarti bila Procurement memang salah
// satu dari beberapa tim verifikator. Dengan satu verifikator, dialah yang
// memeriksa semuanya dan tidak ada yang boleh dilewati.
func procurementAutoActive() bool {
	return workflow.RoleCount() > 1 && workflow.RoleIndex(RoleProcurement) >= 0
}

// AutoApproveInternal = AutoApproveProcurement untuk registrasi hasil input
// internal; tidak berbuat apa-apa untuk registrasi lain atau bila masih ada
// dokumen wajib yang belum diunggah.
func AutoApproveInternal(v *model.Vendor) {
	if !IsInternalCreated(v) {
		return
	}
	if len(MissingRequiredDocs(v)) > 0 {
		return
	}
	if _, err := AutoApproveProcurement(v, v.ImportedBy, noteAutoInternal); err != nil {
		log.Printf("verifikasi otomatis Procurement vendor=%d: %v", v.ID, err)
		return
	}
	if err := refreshProgress(v.ID); err != nil {
		log.Printf("verifikasi otomatis Procurement vendor=%d/progress: %v", v.ID, err)
	}
}

// AutoApproveProcurement mengisi keputusan "disetujui" untuk field bagian
// Procurement yang belum diputuskan, lalu mencatat sign-off Procurement bila
// belum ada. Mengembalikan jumlah field yang diisi.
func AutoApproveProcurement(v *model.Vendor, reviewer, note string) (int, error) {
	if v == nil || !procurementAutoActive() {
		return 0, nil
	}
	if reviewer == "" {
		reviewer = RoleProcurement
	}
	stage := workflow.RoleIndex(RoleProcurement)
	inScope := map[string]bool{}
	for _, s := range workflow.ScopesOf(RoleProcurement) {
		inScope[s] = true
	}

	decided, err := decidedFieldKeys(v.ID)
	if err != nil {
		return 0, err
	}

	tx, err := database.DB.Begin()
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()

	n := 0
	for _, f := range model.DecidableFields(listFields(v)) {
		if !inScope[f.Scope] || decided[f.Key] {
			continue
		}
		res, err := tx.Exec(`INSERT INTO vendor_field_reviews
			(vendor_id, stage, role, field_key, status, note, reviewer, columns, updated_at)
			VALUES ($1,$2,$3,$4,$5,$6,$7,'', now())
			ON CONFLICT (vendor_id, stage, field_key) DO NOTHING`,
			v.ID, stage, RoleProcurement, f.Key, workflow.DecisionApproved, note, reviewer)
		if err != nil {
			return 0, err
		}
		if k, _ := res.RowsAffected(); k == 0 {
			continue
		}
		if _, err := tx.Exec(`INSERT INTO vendor_field_review_history
			(vendor_id, role, field_key, status, note, columns, reviewer)
			VALUES ($1,$2,$3,$4,$5,'',$6)`,
			v.ID, RoleProcurement, f.Key, workflow.DecisionApproved, note, reviewer); err != nil {
			return 0, err
		}
		n++
	}

	// Sign-off yang sudah ada dibiarkan: siapa dan kapan Procurement
	// menyelesaikannya, serta penanda penolakannya, tetap seperti semula.
	if _, err := tx.Exec(`INSERT INTO vendor_review_signoffs
		(vendor_id, role, reviewer, has_rejection, signed_at)
		VALUES ($1,$2,$3,FALSE, now())
		ON CONFLICT (vendor_id, role) DO NOTHING`,
		v.ID, RoleProcurement, reviewer); err != nil {
		return 0, err
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return n, nil
}

// BackfillInternalProcurement menerapkan aturan ini pada registrasi hasil
// input internal yang sudah telanjur menunggu verifikasi Procurement sebelum
// aturannya ada. Aman dijalankan setiap startup: yang sudah beres dilewati.
//
// Mengembalikan id registrasinya. Sebagian mungkin kini sudah diselesaikan
// semua tim; pemanggil (main) menuntaskannya lewat review.CompleteIfAllSigned.
func BackfillInternalProcurement() []int {
	if !procurementAutoActive() {
		return nil
	}
	rows, err := database.DB.Query(`
		SELECT v.id FROM vendors v
		WHERE v.imported_by <> '' AND v.status = $1
		  AND NOT EXISTS (SELECT 1 FROM vendor_review_signoffs s
		                  WHERE s.vendor_id = v.id AND s.role = $2)`,
		workflow.StatusSubmitted, RoleProcurement)
	if err != nil {
		log.Printf("backfill Procurement otomatis: %v", err)
		return nil
	}
	ids := []int{}
	for rows.Next() {
		var id int
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()

	for _, id := range ids {
		v, err := LoadByID(id)
		if err != nil || v == nil {
			continue
		}
		AutoApproveInternal(v)
	}
	if len(ids) > 0 {
		log.Printf("backfill: %d registrasi input internal tidak lagi menunggu Procurement", len(ids))
	}
	return ids
}

// RevokeIncompleteInternalProcurement mencabut persetujuan otomatis Procurement
// pada registrasi input internal yang telanjur ditandai selesai sebelum aturan
// kelengkapan dokumen wajib berlaku. Hanya baris otomatis (noteAutoInternal)
// tanpa penolakan maupun keputusan manual yang dicabut; riwayat tetap disimpan.
func RevokeIncompleteInternalProcurement() {
	if !procurementAutoActive() {
		return
	}
	rows, err := database.DB.Query(`
		SELECT v.id FROM vendors v
		WHERE v.imported_by <> '' AND v.status = $1
		  AND EXISTS (SELECT 1 FROM vendor_review_signoffs s
		              WHERE s.vendor_id = v.id AND s.role = $2 AND NOT s.has_rejection)
		  AND NOT EXISTS (SELECT 1 FROM vendor_field_reviews r
		                  WHERE r.vendor_id = v.id AND r.role = $2 AND r.note <> $3)`,
		workflow.StatusSubmitted, RoleProcurement, noteAutoInternal)
	if err != nil {
		log.Printf("cabut auto-approve Procurement dokumen kurang: %v", err)
		return
	}
	ids := []int{}
	for rows.Next() {
		var id int
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()

	revoked := 0
	for _, id := range ids {
		v, err := LoadByID(id)
		if err != nil || v == nil || len(MissingRequiredDocs(v)) == 0 {
			continue
		}
		tx, err := database.DB.Begin()
		if err != nil {
			log.Printf("cabut auto-approve vendor=%d/begin: %v", id, err)
			continue
		}
		if _, err := tx.Exec(`DELETE FROM vendor_field_reviews
			WHERE vendor_id = $1 AND role = $2 AND note = $3`,
			id, RoleProcurement, noteAutoInternal); err != nil {
			_ = tx.Rollback()
			log.Printf("cabut auto-approve vendor=%d/reviews: %v", id, err)
			continue
		}
		if _, err := tx.Exec(`DELETE FROM vendor_review_signoffs
			WHERE vendor_id = $1 AND role = $2 AND NOT has_rejection`,
			id, RoleProcurement); err != nil {
			_ = tx.Rollback()
			log.Printf("cabut auto-approve vendor=%d/signoff: %v", id, err)
			continue
		}
		if _, err := tx.Exec(`UPDATE vendors SET review_stage =
			(SELECT COUNT(*) FROM vendor_review_signoffs WHERE vendor_id = $1)
			WHERE id = $1`, id); err != nil {
			_ = tx.Rollback()
			log.Printf("cabut auto-approve vendor=%d/progress: %v", id, err)
			continue
		}
		if err := tx.Commit(); err != nil {
			log.Printf("cabut auto-approve vendor=%d/commit: %v", id, err)
			continue
		}
		revoked++
	}
	if revoked > 0 {
		log.Printf("dokumen belum lengkap: %d registrasi input internal dicabut auto-approve Procurement-nya", revoked)
	}
}

// refreshProgress menyamakan review_stage (jumlah tim yang selesai) dengan
// sign-off yang tersimpan.
func refreshProgress(vendorID int) error {
	_, err := database.DB.Exec(`UPDATE vendors SET review_stage =
		(SELECT COUNT(*) FROM vendor_review_signoffs WHERE vendor_id = $1)
		WHERE id = $1`, vendorID)
	return err
}
