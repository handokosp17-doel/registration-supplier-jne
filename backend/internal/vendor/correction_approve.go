package vendor

// Persetujuan edit tim internal = verifikasi atas data yang diedit.
//
// Dulu alurnya dua langkah: Head Department menyetujui usulan edit, lalu data
// yang diedit kehilangan keputusannya dan registrasi kembali ke antrean supaya
// tim pemilik datanya memverifikasi ulang. Yang memverifikasi ulang itu tim
// yang sama dengan pengusulnya — PIC yang mengedit harus mencentang editannya
// sendiri setelah atasannya menyetujuinya. Langkah kedua itu tidak menambah
// pemeriksaan apa pun; ia hanya menunda.
//
// Sekarang satu langkah:
//
//	PIC mengedit  →  usulan menunggu Head Department timnya
//	Head Setujui  →  data diterapkan, field yang diedit tercatat DISETUJUI atas
//	                 nama Head, registrasi tetap pada statusnya (yang sudah
//	                 disetujui tetap disetujui)
//	Head Tolak    →  data tetap, pengusul dikabari alasannya
//
// Dua orang tetap terlibat — yang mengedit dan yang menyetujui — dan keduanya
// tercatat: pengedit di riwayat perubahan, penyetuju di riwayat keputusan
// field. Edit superadmin juga langsung final, karena dialah penyetujunya.

import (
	"fmt"
	"log"

	"backend/internal/database"
	"backend/internal/model"
	"backend/internal/workflow"
)

// approveEditedFields mencatat field yang baru diedit sebagai disetujui atas
// nama penyetujunya, di tim pemilik datanya.
//
// Dijalankan SETELAH editnya di-commit: field baru (mis. dokumen yang baru
// dibuat) baru punya key dan scope setelah datanya tersimpan. Bila langkah ini
// gagal, pemanggil tetap menjalankan reopenForCorrection — field yang tidak
// mendapat keputusan masuk antrean verifikasi biasa, bukan lolos tanpa
// pemeriksa.
func approveEditedFields(vendorID int, keys []string, approver string) error {
	if len(keys) == 0 {
		return nil
	}
	v, err := LoadByID(vendorID)
	if err != nil || v == nil {
		return fmt.Errorf("baca ulang vendor %d: %v", vendorID, err)
	}
	scopeOf := map[string]string{}
	for _, f := range model.DecidableFields(listFields(v)) {
		scopeOf[f.Key] = f.Scope
	}

	note := "Disetujui lewat persetujuan edit internal."

	tx, err := database.DB.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	seen := map[string]bool{}
	for _, key := range keys {
		if key == "" || seen[key] {
			continue
		}
		seen[key] = true
		scope, ok := scopeOf[key]
		if !ok {
			continue
		}
		owner := workflow.OwnerOfScope(scope)
		stage := workflow.RoleIndex(owner)
		if owner == "" || stage < 0 {
			continue
		}
		if _, err := tx.Exec(`INSERT INTO vendor_field_reviews
			(vendor_id, stage, role, field_key, status, note, reviewer, columns, updated_at)
			VALUES ($1,$2,$3,$4,$5,$6,$7,'', now())
			ON CONFLICT (vendor_id, stage, field_key) DO UPDATE
				SET status = EXCLUDED.status, note = EXCLUDED.note, role = EXCLUDED.role,
				    reviewer = EXCLUDED.reviewer, columns = '', locked = FALSE, updated_at = now()`,
			vendorID, stage, owner, key, workflow.DecisionApproved, note, approver); err != nil {
			return err
		}
		if _, err := tx.Exec(`INSERT INTO vendor_field_review_history
			(vendor_id, role, field_key, status, note, columns, reviewer)
			VALUES ($1,$2,$3,$4,$5,'',$6)`,
			vendorID, owner, key, workflow.DecisionApproved, note, approver); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// settleApprovedEdit menuntaskan edit yang sudah disetujui: field yang diedit
// disetujui atas nama penyetujunya, lalu sisa pekerjaan verifikasi (bila ada)
// dihitung ulang. Pada keadaan normal tidak ada tim yang harus bekerja lagi.
func settleApprovedEdit(vendorID int, keys []string, approver string) ([]string, *model.Vendor, error) {
	if err := approveEditedFields(vendorID, keys, approver); err != nil {
		log.Printf("edit internal vendor=%d: gagal mencatat persetujuan field, masuk antrean verifikasi: %v",
			vendorID, err)
	}
	fresh, err := LoadByID(vendorID)
	if err != nil || fresh == nil {
		return nil, nil, fmt.Errorf("baca ulang vendor %d: %v", vendorID, err)
	}
	rolesToRedo, err := reopenForCorrection(fresh)
	if err != nil {
		return nil, nil, err
	}
	return rolesToRedo, fresh, nil
}
