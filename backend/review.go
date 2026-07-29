package main

// Alur persetujuan registrasi supplier.
//
// Konsep:
//   - Registrasi punya status: draft → submitted → (approved | rejected).
//   - Persetujuan dilakukan bertahap ("stage") oleh beberapa role secara beriringan.
//     Urutan role diatur lewat env REVIEW_STAGES, mis. "procurement,tax,finance".
//     Default sekarang hanya satu stage ("admin") sesuai permintaan: 1 role dulu,
//     tapi kode & tabelnya sudah siap untuk 3 role tanpa perlu migrasi ulang.
//   - Setiap stage memberi keputusan approve/reject PER FIELD (bukan per registrasi).
//     Field di sini mencakup semua data yang diisi vendor: kolom form, contact person,
//     objek pajak, dan dokumen upload.
//   - Kalau ada satu saja field yang direject di stage mana pun, registrasi langsung
//     berstatus "rejected", email dikirim ke supplier, dan supplier diminta
//     memperbaiki field tersebut lalu submit ulang.
//   - Kalau semua field disetujui, registrasi lanjut ke stage berikutnya. Setelah
//     stage terakhir menyetujui, status jadi "approved" dan email dikirim.

import (
	"fmt"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
)

const (
	kindAdmin  = "admin"
	kindVendor = "vendor"
	roleAdmin  = "admin"

	statusDraft     = "draft"
	statusSubmitted = "submitted"
	statusApproved  = "approved"
	statusRejected  = "rejected"

	reviewApproved = "approved"
	reviewRejected = "rejected"
)

// reviewStages = urutan role yang harus menyetujui, diisi saat startup.
var reviewStages = []string{roleAdmin}

func initReviewStages() {
	raw := os.Getenv("REVIEW_STAGES")
	if strings.TrimSpace(raw) == "" {
		reviewStages = []string{roleAdmin}
		log.Printf("REVIEW_STAGES tidak diset, memakai 1 stage: %v", reviewStages)
		return
	}
	stages := []string{}
	for _, s := range strings.Split(raw, ",") {
		if s = strings.ToLower(strings.TrimSpace(s)); s != "" {
			stages = append(stages, s)
		}
	}
	if len(stages) == 0 {
		stages = []string{roleAdmin}
	}
	if len(stages) > 3 {
		stages = stages[:3]
	}
	reviewStages = stages
	log.Printf("Review stages aktif (%d): %v", len(reviewStages), reviewStages)
}

func stageOfRole(role string) int {
	for i, r := range reviewStages {
		if r == role {
			return i
		}
	}
	return -1
}

// canReviewStage: role "admin" adalah superuser yang boleh mengisi stage mana pun
// (berguna selama masih 1 role). Role lain hanya boleh stage miliknya.
func canReviewStage(role string, stage int) bool {
	if role == roleAdmin {
		return true
	}
	return stageOfRole(role) == stage
}

func stageLabel(stage int) string {
	if stage >= 0 && stage < len(reviewStages) {
		return reviewStages[stage]
	}
	return fmt.Sprintf("stage-%d", stage)
}

// ================= Daftar field yang bisa direview =================

// reviewableFields membangun daftar unit review dari data registrasi.
// Key-nya stabil dan dipakai sebagai primary key review:
//
//	vendor.<kolom>   — field form registrasi
//	contact.<id>     — satu contact person
//	mapping.<id>     — satu baris objek pajak
//	document.<id>    — satu dokumen upload
//
// Hanya field yang benar-benar diisi vendor yang masuk daftar
// ("semua field yang diisi"), supaya reviewer tidak perlu mencentang field kosong.
func reviewableFields(v *Vendor) []FieldRef {
	out := []FieldRef{}
	add := func(group, key, label, value string) {
		if strings.TrimSpace(value) == "" {
			return
		}
		out = append(out, FieldRef{Key: "vendor." + key, Group: group, Label: label, Value: value})
	}

	const gSupplier = "Data Supplier"
	add(gSupplier, "vendor_name", "Nama Supplier", v.VendorName)
	add(gSupplier, "record_type", "Record Type", v.RecordType)
	add(gSupplier, "address_type", "Jenis Alamat", v.AddressType)
	add(gSupplier, "address", "Alamat", v.Address)
	add(gSupplier, "province", "Provinsi", v.Province)
	add(gSupplier, "city", "Kota/Kabupaten", v.City)
	add(gSupplier, "postal_code", "Kode Pos", v.PostalCode)
	add(gSupplier, "email", "Email Supplier", v.Email)
	add(gSupplier, "fax", "Fax", v.Fax)

	const gTax = "Pajak"
	add(gTax, "npwp_name", "Nama NPWP", v.NpwpName)
	add(gTax, "npwp_nitku", "NPWP / NITKU", v.NpwpNitku)
	add(gTax, "npwp_address", "Alamat NPWP", v.NpwpAddress)
	add(gTax, "pkp_status", "Status PKP", v.PkpStatus)
	add(gTax, "vendor_tax_category", "Vendor Tax Category", v.VendorTaxCategory)

	const gBank = "Pembayaran & Bank"
	add(gBank, "payment_method", "Metode Pembayaran", v.PaymentMethod)
	add(gBank, "bank_group", "Bank Grup", v.BankGroup)
	add(gBank, "bank_name", "Nama Bank", v.BankName)
	add(gBank, "bank_account_name", "Nama Pemilik Rekening", v.BankAccountName)
	add(gBank, "bank_account_number", "Nomor Rekening", v.BankAccountNumber)
	add(gBank, "bank_currency", "Mata Uang", v.BankCurrency)

	for i, ct := range v.Contacts {
		label := fmt.Sprintf("Kontak #%d", i+1)
		if i == 0 {
			label += " (utama)"
		}
		parts := []string{ct.Name, ct.ContactType, ct.Phone}
		if ct.Phone2 != "" {
			parts = append(parts, ct.Phone2)
		}
		if ct.Email != "" {
			parts = append(parts, ct.Email)
		}
		out = append(out, FieldRef{
			Key:   fmt.Sprintf("contact.%d", ct.ID),
			Group: "Contact Person",
			Label: label,
			Value: strings.Join(filterEmpty(parts), " · "),
		})
	}

	for i, m := range v.Mappings {
		label := fmt.Sprintf("Objek Pajak #%d", i+1)
		if m.KodeBoq != "" {
			label += " · BOQ " + m.KodeBoq
		}
		parts := filterEmpty([]string{m.TaxCategory, m.ObjectCategory, m.ObjectType, m.Qualification, fmtRate(m.Rate, m.RateNote)})
		out = append(out, FieldRef{
			Key:   fmt.Sprintf("mapping.%d", m.ID),
			Group: "Objek Pajak",
			Label: label,
			Value: strings.Join(parts, " · "),
		})
	}

	for _, d := range v.Documents {
		parts := []string{d.FileName}
		if d.DocNumber != "" {
			parts = append(parts, "No. "+d.DocNumber)
		}
		if d.KodeBoq != "" {
			parts = append(parts, "BOQ "+d.KodeBoq)
		}
		if d.ValidTo != nil && *d.ValidTo != "" {
			parts = append(parts, "berlaku s/d "+*d.ValidTo)
		}
		out = append(out, FieldRef{
			Key:      fmt.Sprintf("document.%d", d.ID),
			Group:    "Dokumen",
			Label:    d.DocType,
			Value:    strings.Join(filterEmpty(parts), " · "),
			FileName: d.StoredName,
		})
	}

	return out
}

func filterEmpty(in []string) []string {
	out := make([]string, 0, len(in))
	for _, s := range in {
		if strings.TrimSpace(s) != "" && s != "-" {
			out = append(out, s)
		}
	}
	return out
}

// ================= Query review =================

func loadReviews(vendorID int) ([]FieldReview, error) {
	rows, err := db.Query(`SELECT stage, role, field_key, status, note, reviewer,
		to_char(updated_at, 'YYYY-MM-DD HH24:MI')
		FROM vendor_field_reviews WHERE vendor_id = $1 ORDER BY stage, id`, vendorID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []FieldReview{}
	for rows.Next() {
		var r FieldReview
		if err := rows.Scan(&r.Stage, &r.Role, &r.FieldKey, &r.Status, &r.Note, &r.Reviewer, &r.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, nil
}

func loadVendorByID(id int) (*Vendor, error) {
	vendors, err := loadVendorsWithMappings()
	if err != nil {
		return nil, err
	}
	for i := range vendors {
		if vendors[i].ID == id {
			return &vendors[i], nil
		}
	}
	return nil, nil
}

// ================= Handler reviewer =================

// GET /api/vendors/:id/review — daftar field yang harus dicek + keputusan yang sudah ada.
func getVendorReview(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Vendor ID tidak valid"})
		return
	}
	v, err := loadVendorByID(id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	if v == nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Vendor tidak ditemukan"})
		return
	}
	reviews, err := loadReviews(id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	role := c.GetString("auth_role")
	c.JSON(http.StatusOK, gin.H{
		"vendor":       v,
		"fields":       reviewableFields(v),
		"reviews":      reviews,
		"stages":       reviewStages,
		"stage":        v.ReviewStage,
		"stage_label":  stageLabel(v.ReviewStage),
		"my_role":      role,
		"can_review":   v.Status == statusSubmitted && canReviewStage(role, v.ReviewStage),
		"status":       v.Status,
	})
}

// POST /api/vendors/:id/review
// Body: { "action": "save" | "submit", "decisions": [{field_key, status, note}] }
//
//	save   — simpan keputusan sementara (boleh sebagian), status registrasi tidak berubah
//	submit — kunci keputusan stage ini; semua field wajib sudah diputuskan
func postVendorReview(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Vendor ID tidak valid"})
		return
	}
	var in ReviewSubmitInput
	if err := c.ShouldBindJSON(&in); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Data tidak valid: " + err.Error()})
		return
	}

	v, err := loadVendorByID(id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	if v == nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Vendor tidak ditemukan"})
		return
	}
	if v.Status != statusSubmitted {
		c.JSON(http.StatusConflict, gin.H{"error": "Registrasi ini tidak sedang menunggu review (status: " + v.Status + ")"})
		return
	}

	role := c.GetString("auth_role")
	reviewer := c.GetString("auth_user")
	stage := v.ReviewStage
	if !canReviewStage(role, stage) {
		c.JSON(http.StatusForbidden, gin.H{
			"error": fmt.Sprintf("Giliran review saat ini ada di role %q, bukan %q", stageLabel(stage), role),
		})
		return
	}

	// Hanya field yang memang ada di registrasi ini yang boleh diputuskan.
	valid := map[string]bool{}
	for _, f := range reviewableFields(v) {
		valid[f.Key] = true
	}

	tx, err := db.Begin()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	defer tx.Rollback()

	for _, d := range in.Decisions {
		if !valid[d.FieldKey] {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Field tidak dikenal: " + d.FieldKey})
			return
		}
		if d.Status != reviewApproved && d.Status != reviewRejected {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Status harus 'approved' atau 'rejected'"})
			return
		}
		if d.Status == reviewRejected && strings.TrimSpace(d.Note) == "" {
			c.JSON(http.StatusBadRequest, gin.H{
				"error": "Alasan wajib diisi untuk field yang direject: " + d.FieldKey,
			})
			return
		}
		if _, err := tx.Exec(`INSERT INTO vendor_field_reviews
			(vendor_id, stage, role, field_key, status, note, reviewer, updated_at)
			VALUES ($1,$2,$3,$4,$5,$6,$7, now())
			ON CONFLICT (vendor_id, stage, field_key) DO UPDATE
				SET status = EXCLUDED.status, note = EXCLUDED.note,
				    role = EXCLUDED.role, reviewer = EXCLUDED.reviewer, updated_at = now()`,
			id, stage, stageLabel(stage), d.FieldKey, d.Status, strings.TrimSpace(d.Note), reviewer); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
			return
		}
	}

	if in.Action != "submit" {
		if err := tx.Commit(); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
			return
		}
		c.JSON(http.StatusOK, gin.H{"ok": true, "saved": len(in.Decisions), "status": v.Status})
		return
	}

	// ===== Submit: semua field wajib sudah diputuskan di stage ini =====
	decided := map[string]string{}
	notes := map[string]string{}
	drows, err := tx.Query(`SELECT field_key, status, note FROM vendor_field_reviews
		WHERE vendor_id = $1 AND stage = $2`, id, stage)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	for drows.Next() {
		var k, s, n string
		if err := drows.Scan(&k, &s, &n); err != nil {
			drows.Close()
			c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
			return
		}
		decided[k] = s
		notes[k] = n
	}
	drows.Close()

	fields := reviewableFields(v)
	missing := []string{}
	rejected := []RejectedField{}
	for _, f := range fields {
		st, ok := decided[f.Key]
		if !ok {
			missing = append(missing, f.Label)
			continue
		}
		if st == reviewRejected {
			rejected = append(rejected, RejectedField{Group: f.Group, Label: f.Label, Note: notes[f.Key]})
		}
	}
	if len(missing) > 0 {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   fmt.Sprintf("Masih ada %d field yang belum diputuskan", len(missing)),
			"missing": missing,
		})
		return
	}

	newStatus := v.Status
	newStage := stage
	switch {
	case len(rejected) > 0:
		newStatus = statusRejected
	case stage+1 >= len(reviewStages):
		newStatus = statusApproved
		newStage = len(reviewStages) // semua stage selesai
	default:
		newStage = stage + 1
	}

	if _, err := tx.Exec(`UPDATE vendors SET status = $1, review_stage = $2, reviewed_at = now() WHERE id = $3`,
		newStatus, newStage, id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	if err := tx.Commit(); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	log.Printf("review submitted: vendor=%d stage=%d by=%s → status=%s stage=%d",
		id, stage, reviewer, newStatus, newStage)

	// Email hanya dikirim saat keputusan final (approved / rejected),
	// bukan saat pindah antar-stage.
	if newStatus == statusApproved || newStatus == statusRejected {
		go notifyVendorDecision(v, newStatus, rejected)
	}

	c.JSON(http.StatusOK, gin.H{
		"ok":       true,
		"status":   newStatus,
		"stage":    newStage,
		"rejected": rejected,
		"final":    newStatus == statusApproved || newStatus == statusRejected,
	})
}
