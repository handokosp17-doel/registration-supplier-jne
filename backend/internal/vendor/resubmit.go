package vendor

// Aturan pengulangan verifikasi saat supplier mengirim ulang registrasinya.
//
// Prinsipnya: reviewer hanya perlu memeriksa apa yang memang berubah.
// Persetujuan yang sudah diberikan tetap sah, kecuali datanya ikut diubah.
//
// Yang dihapus saat kirim ulang:
//   1. Keputusan berstatus "rejected" — inilah yang supplier perbaiki, jadi
//      wajib dicek ulang.
//   2. Keputusan pada field yang datanya diubah supplier — persetujuan lama
//      sudah tidak mewakili isi terbarunya. (Dihapus lebih awal, saat
//      perubahannya disimpan — lihat invalidateFieldReview.)
//
// Yang dipertahankan: persetujuan pada field yang tidak disentuh.
//
// Sign-off sebuah role dicabut hanya kalau setelah pembersihan di atas masih ada
// field bagiannya yang belum berkeputusan. Jadi role yang bagiannya sudah bersih
// tidak perlu bekerja dua kali.

import (
	"database/sql"
	"fmt"
	"log"
	"strings"

	"backend/internal/database"
	"backend/internal/model"
	"backend/internal/workflow"
)

// reviewKeyOf menerjemahkan key perbaikan menjadi key field yang direview.
//
//	vendor.address        → vendor.address      (sama)
//	contact.7.phone       → contact.7
//	mapping.3.kode_boq    → mapping.3
//
// String kosong berarti key tidak mengacu ke field review mana pun.
func reviewKeyOf(fixKey string) string {
	parts := strings.Split(fixKey, ".")
	switch {
	case len(parts) == 2 && parts[0] == "vendor":
		return fixKey
	case len(parts) == 3 && IsRowKind(parts[0]):
		return parts[0] + "." + parts[1]
	default:
		return ""
	}
}

// invalidateFieldReview membatalkan keputusan pada satu field karena datanya
// baru diubah. Tanpa ini, field yang sudah disetujui bisa diam-diam diganti
// isinya dan tetap dianggap lolos verifikasi.
func invalidateFieldReview(tx *sql.Tx, vendorID int, reviewKey string) error {
	if reviewKey == "" {
		return nil
	}
	_, err := tx.Exec(
		`DELETE FROM vendor_field_reviews WHERE vendor_id = $1 AND field_key = $2`,
		vendorID, reviewKey)
	return err
}

// invalidateDocumentReview dipakai saat dokumen diganti berkasnya.
// Dokumen pengganti mendapat id baru, jadi keputusan atas dokumen lama harus
// dibuang — kalau tidak, barisnya menggantung tanpa field pemilik.
func invalidateDocumentReview(vendorID, documentID int) error {
	_, err := database.DB.Exec(
		`DELETE FROM vendor_field_reviews WHERE vendor_id = $1 AND field_key = $2`,
		vendorID, fmt.Sprintf("document.%d", documentID))
	return err
}

// reviewReset = hasil resetReview.
type reviewReset struct {
	kept int      // sign-off yang masih bertahan
	redo []string // role yang harus memeriksa lagi
	// rejectedBy = key field yang tadinya ditolak → username yang menolaknya.
	// Dicatat sebelum penolakannya dibuang, supaya perbaikannya bisa
	// dikabarkan ke PIC yang menolak (UAT 2026-11-26).
	rejectedBy map[string]string
}

// resetReview membersihkan keputusan yang sudah tidak berlaku, lalu mencabut
// sign-off role yang masih punya pekerjaan.
//
// autoInternal: registrasi hasil input internal, bagian Procurement disetujui
// otomatis. false untuk permintaan ubah data — Procurement tetap
// memverifikasi datanya sebagai langkah 2 (UAT 2026-11-26).
func resetReview(v *model.Vendor, autoInternal bool) (out reviewReset, err error) {
	// Registrasi hasil input internal: bagian Procurement tidak perlu dicek
	// ulang Procurement. Dijalankan SEBELUM penolakan dibuang, supaya
	// penolakan yang dibuat Procurement sendiri tetap kembali ke Procurement.
	if autoInternal {
		AutoApproveInternal(v)
	}

	out.rejectedBy, err = rejectedReviewers(v.ID)
	if err != nil {
		return out, err
	}

	// 1. Buang keputusan penolakan — inilah yang diperbaiki supplier.
	res, err := database.DB.Exec(
		`DELETE FROM vendor_field_reviews WHERE vendor_id = $1 AND status = $2`,
		v.ID, workflow.DecisionRejected)
	if err != nil {
		return out, err
	}
	cleared, _ := res.RowsAffected()

	// 1b. Berkas yang dinyatakan supplier "sudah sesuai" tanpa diunggah ulang
	//     diperiksa ULANG, bukan dibawa terkunci: verifikator harus tetap bisa
	//     menolaknya bila tidak setuju (uji 2026-12-22). Persetujuan lamanya
	//     dibuang, sama seperti berkas yang diganti.
	for key := range DocConfirmations(v.ID) {
		if _, err = database.DB.Exec(
			`DELETE FROM vendor_field_reviews WHERE vendor_id = $1 AND field_key = $2`,
			v.ID, key); err != nil {
			return out, err
		}
	}

	// Persetujuan yang tersisa adalah atas data yang tidak disentuh: terkunci.
	if err = lockCarriedApprovals(v.ID); err != nil {
		return out, err
	}

	// 2. Kumpulkan field yang masih punya keputusan.
	decided, err := decidedFieldKeys(v.ID)
	if err != nil {
		return out, err
	}

	// 3. Cabut sign-off role yang bagiannya belum tuntas.
	//    Field baru (mis. dokumen pengganti) otomatis terhitung di sini karena
	//    belum ada keputusannya.
	fields := listFields(v)
	for _, role := range workflow.Roles() {
		if roleFullyDecided(fields, workflow.ScopesOf(role), decided) {
			continue
		}
		out.redo = append(out.redo, role)
		if _, err = database.DB.Exec(
			`DELETE FROM vendor_review_signoffs WHERE vendor_id = $1 AND role = $2`,
			v.ID, role); err != nil {
			return out, err
		}
	}

	if err = database.DB.QueryRow(
		`SELECT COUNT(*) FROM vendor_review_signoffs WHERE vendor_id = $1`,
		v.ID).Scan(&out.kept); err != nil {
		return out, err
	}

	// Log ini penting saat menelusuri keluhan "kenapa harus dicek ulang semua":
	// kalau yang berjalan binary lama, baris ini tidak akan pernah muncul.
	log.Printf("kirim ulang vendor=%d: %d keputusan ditolak dibuang, %d bagian tetap disetujui, perlu dicek ulang: %v",
		v.ID, cleared, out.kept, out.redo)

	return out, nil
}

// rejectedReviewers = key field yang berstatus ditolak → username penolaknya.
func rejectedReviewers(vendorID int) (map[string]string, error) {
	rows, err := database.DB.Query(
		`SELECT field_key, reviewer FROM vendor_field_reviews WHERE vendor_id = $1 AND status = $2`,
		vendorID, workflow.DecisionRejected)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]string{}
	for rows.Next() {
		var key, who string
		if err := rows.Scan(&key, &who); err != nil {
			return nil, err
		}
		if who = strings.TrimSpace(who); who != "" {
			out[key] = who
		}
	}
	return out, rows.Err()
}

// lockCarriedApprovals mengunci persetujuan yang dibawa ke putaran verifikasi
// berikutnya.
//
// Dipanggil setelah keputusan yang tidak berlaku lagi dibuang (penolakan, dan
// field yang datanya berubah — lihat invalidateFieldReview). Yang tersisa
// berstatus disetujui adalah data yang tidak disentuh sejak disetujui; tim
// tidak memeriksanya ulang dan keputusannya tidak bisa diubah. Field yang
// berubah tidak punya baris lagi, jadi keputusan barunya lahir tanpa kunci.
func lockCarriedApprovals(vendorID int) error {
	_, err := database.DB.Exec(`UPDATE vendor_field_reviews SET locked = TRUE
		WHERE vendor_id = $1 AND status = $2 AND NOT locked`,
		vendorID, workflow.DecisionApproved)
	return err
}

// decidedFieldKeys mengembalikan key field yang sudah punya keputusan.
func decidedFieldKeys(vendorID int) (map[string]bool, error) {
	rows, err := database.DB.Query(
		`SELECT field_key FROM vendor_field_reviews WHERE vendor_id = $1`, vendorID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := map[string]bool{}
	for rows.Next() {
		var key string
		if err := rows.Scan(&key); err != nil {
			return nil, err
		}
		out[key] = true
	}
	return out, rows.Err()
}

// roleFullyDecided menjawab apakah seluruh field pada scope milik sebuah role
// sudah berkeputusan.
//
// Field otomatis (System) dilewati: nilainya dihitung sistem sehingga tidak
// pernah punya keputusan. Kalau ikut dihitung, tidak ada role yang akan pernah
// dianggap selesai — dan semua sign-off akan tercabut di setiap kirim ulang.
func roleFullyDecided(fields []model.FieldRef, scopes []string, decided map[string]bool) bool {
	inScope := make(map[string]bool, len(scopes))
	for _, s := range scopes {
		inScope[s] = true
	}
	for _, f := range model.DecidableFields(fields) {
		if inScope[f.Scope] && !decided[f.Key] {
			return false
		}
	}
	return true
}
