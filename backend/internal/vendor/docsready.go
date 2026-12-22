package vendor

// Kabar "dokumen sudah lengkap" untuk vendor hasil input internal (UAT
// 2026-11-26, poin a).
//
// Vendor yang diinput tim internal — manual maupun impor massal — lahir tanpa
// berkas: dokumennya diunggah belakangan lewat kartu Dokumen Vendor. Selama
// dokumen wajibnya belum lengkap, tim lain belum bisa memeriksa apa pun, jadi
// vendor itu tidak ikut ringkasan harian. Begitu unggahan terakhir masuk, PIC
// setiap tim selain Procurement dikabari sekali.

import (
	"log"
	"strings"

	"backend/internal/auth"
	"backend/internal/database"
	"backend/internal/mailer"
	"backend/internal/model"
	"backend/internal/workflow"
)

// MissingRequiredDocs = dokumen wajib (bukan opsional) yang belum berberkas.
// Pencocokannya sama dengan pairSlots di kartu Dokumen Vendor
// (StaffDocumentsCard.tsx): dokumen rekening dicocokkan menurut rekeningnya,
// dan baris lama yang belum terikat rekening boleh mengisi slot rekening mana
// pun.
func MissingRequiredDocs(v *model.Vendor) []DocSlot {
	used := map[int]bool{}
	take := func(pred func(d model.VendorDocument) bool) *model.VendorDocument {
		var first *model.VendorDocument
		for i := range v.Documents {
			d := &v.Documents[i]
			if used[d.ID] || !pred(*d) {
				continue
			}
			if d.StoredName != "" {
				used[d.ID] = true
				return d
			}
			if first == nil {
				first = d
			}
		}
		if first != nil {
			used[first.ID] = true
		}
		return first
	}
	same := func(a, b string) bool { return strings.EqualFold(strings.TrimSpace(a), strings.TrimSpace(b)) }

	missing := []DocSlot{}
	for _, s := range RequiredDocSlots(v) {
		var d *model.VendorDocument
		if s.BankAccountID == nil {
			d = take(func(x model.VendorDocument) bool { return same(x.DocType, s.DocType) })
		} else {
			d = take(func(x model.VendorDocument) bool {
				return same(x.DocType, s.DocType) && x.BankAccountID != nil && *x.BankAccountID == *s.BankAccountID
			})
			if d == nil {
				d = take(func(x model.VendorDocument) bool { return same(x.DocType, s.DocType) && x.BankAccountID == nil })
			}
		}
		if !s.Optional && (d == nil || d.StoredName == "") {
			missing = append(missing, s)
		}
	}
	return missing
}

// docsComplete menjawab apakah vendor ini sudah lengkap dokumen wajibnya.
// Gagal membaca = dianggap lengkap, supaya unggahan berikutnya tidak memicu
// kabar yang keliru.
func docsComplete(vendorID int) bool {
	v, err := LoadByID(vendorID)
	if err != nil || v == nil {
		return true
	}
	return len(MissingRequiredDocs(v)) == 0
}

// NotifyDocsReady mengabari PIC tim selain Procurement bahwa vendor input
// internal sudah lengkap dokumennya. Dipanggil setelah unggahan yang membuat
// dokumennya BERUBAH dari belum lengkap menjadi lengkap. Hanya sekali per
// vendor (docs_ready_notified_at), dan hanya untuk tim yang belum
// menyelesaikan bagiannya.
func NotifyDocsReady(vendorID int) {
	v, err := LoadByID(vendorID)
	if err != nil || v == nil || !IsInternalCreated(v) || v.Status != workflow.StatusSubmitted {
		return
	}
	if len(MissingRequiredDocs(v)) > 0 {
		return
	}
	// Begitu dokumen wajib terakhir diunggah Procurement, bagian Procurement
	// baru disetujui otomatis (kecuali saat verifikasi ulang permintaan ubah
	// data) sehingga Tax & Treasury dapat mulai memverifikasi.
	if !InEditReverify(v) {
		AutoApproveInternal(v)
	}
	res, err := database.DB.Exec(`UPDATE vendors SET docs_ready_notified_at = now()
		WHERE id = $1 AND docs_ready_notified_at IS NULL`, vendorID)
	if err != nil {
		log.Printf("dokumen lengkap: vendor=%d penanda gagal disimpan: %v", vendorID, err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return
	}

	emails, err := auth.PICEmailsByDepartment()
	if err != nil {
		log.Printf("dokumen lengkap: vendor=%d gagal membaca alamat PIC: %v", vendorID, err)
		return
	}
	for _, role := range workflow.Roles() {
		if role == RoleProcurement || roleSignedOff(vendorID, role) {
			continue
		}
		for _, to := range emails[role] {
			mailer.InternalVendorReadyForReview(to, v, workflow.RoleLabel(role))
		}
	}
	log.Printf("dokumen lengkap: vendor=%d input internal siap diverifikasi, PIC tim lain dikabari", vendorID)
}

func roleSignedOff(vendorID int, role string) bool {
	var ada bool
	_ = database.DB.QueryRow(`SELECT EXISTS (SELECT 1 FROM vendor_review_signoffs
		WHERE vendor_id = $1 AND role = $2)`, vendorID, role).Scan(&ada)
	return ada
}
