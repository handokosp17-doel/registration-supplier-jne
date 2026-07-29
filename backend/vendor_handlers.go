package main

// Endpoint sisi supplier (butuh token hasil login Google).
//
// Alur:
//  1. Supplier login → GET /api/vendor/registrations (dashboard, daftar registrasi + status)
//  2. Isi form         → POST /api/vendors (status "draft") → upload dokumen
//     → POST /api/vendor/registrations/:id/submit (status "submitted", masuk antrean review)
//  3. Kalau direject  → GET  /api/vendor/registrations/:id (lihat field mana yang direject + catatannya)
//     → PUT  /api/vendor/registrations/:id (perbaiki field tsb)
//     → POST /api/vendor/registrations/:id/submit (kirim ulang)

import (
	"fmt"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
)

// vendorOwns memeriksa bahwa registrasi ini milik akun yang sedang login.
// Mengembalikan false dan sudah menulis respons error bila tidak.
func vendorOwns(c *gin.Context, vendorID int) bool {
	uid := c.GetInt("auth_uid")
	if uid == 0 {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized"})
		return false
	}
	var owner *int
	if err := db.QueryRow(`SELECT owner_user_id FROM vendors WHERE id = $1`, vendorID).Scan(&owner); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Registrasi tidak ditemukan"})
		return false
	}
	if owner == nil || *owner != uid {
		c.JSON(http.StatusForbidden, gin.H{"error": "Registrasi ini bukan milik akun Anda"})
		return false
	}
	return true
}

// loadOwnedVendor memuat registrasi lengkap milik user yang login.
func loadOwnedVendor(c *gin.Context, vendorID int) *Vendor {
	if !vendorOwns(c, vendorID) {
		return nil
	}
	v, err := loadVendorByID(vendorID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return nil
	}
	if v == nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Registrasi tidak ditemukan"})
		return nil
	}
	return v
}

// GET /api/vendor/registrations — daftar registrasi milik supplier yang login.
func listVendorRegistrations(c *gin.Context) {
	uid := c.GetInt("auth_uid")
	all, err := loadVendorsWithMappings()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	mine := []Vendor{}
	for i := range all {
		if all[i].OwnerUserID != nil && *all[i].OwnerUserID == uid {
			mine = append(mine, all[i])
		}
	}

	// Hitung jumlah field yang direject supaya dashboard bisa menampilkan badge.
	type item struct {
		Vendor
		RejectedCount int `json:"rejected_count"`
	}
	out := make([]item, 0, len(mine))
	for i := range mine {
		n := 0
		if mine[i].Status == statusRejected {
			_ = db.QueryRow(`SELECT COUNT(*) FROM vendor_field_reviews
				WHERE vendor_id = $1 AND status = 'rejected'`, mine[i].ID).Scan(&n)
		}
		out = append(out, item{Vendor: mine[i], RejectedCount: n})
	}
	c.JSON(http.StatusOK, out)
}

// GET /api/vendor/registrations/:id — detail registrasi + status tiap field.
func getVendorRegistration(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "ID tidak valid"})
		return
	}
	v := loadOwnedVendor(c, id)
	if v == nil {
		return
	}
	reviews, err := loadReviews(id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	// Supplier hanya perlu tahu keputusan terakhir per field, bukan riwayat tiap stage.
	latest := map[string]FieldReview{}
	for _, r := range reviews {
		if cur, ok := latest[r.FieldKey]; !ok || r.Stage >= cur.Stage {
			latest[r.FieldKey] = r
		}
	}
	flat := make([]FieldReview, 0, len(latest))
	for _, r := range latest {
		// Nama reviewer internal tidak perlu diketahui supplier.
		r.Reviewer = ""
		flat = append(flat, r)
	}

	c.JSON(http.StatusOK, gin.H{
		"vendor":       v,
		"fields":       reviewableFields(v),
		"reviews":      flat,
		"editable":     v.Status == statusDraft || v.Status == statusRejected,
		"total_stages": len(reviewStages),
	})
}

// POST /api/vendor/registrations/:id/submit — kirim/kirim ulang registrasi untuk direview.
func submitVendorRegistration(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "ID tidak valid"})
		return
	}
	v := loadOwnedVendor(c, id)
	if v == nil {
		return
	}
	if v.Status == statusSubmitted {
		c.JSON(http.StatusConflict, gin.H{"error": "Registrasi ini sedang dalam proses review"})
		return
	}
	if v.Status == statusApproved {
		c.JSON(http.StatusConflict, gin.H{"error": "Registrasi ini sudah disetujui"})
		return
	}
	if len(v.Mappings) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Minimal satu objek pajak wajib diisi"})
		return
	}

	// Kirim ulang setelah perbaikan: keputusan lama dihapus agar semua stage
	// memeriksa dari awal dengan data terbaru.
	if v.Status == statusRejected {
		if _, err := db.Exec(`DELETE FROM vendor_field_reviews WHERE vendor_id = $1`, id); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
			return
		}
	}

	if _, err := db.Exec(`UPDATE vendors SET status = $1, review_stage = 0, submitted_at = now(), reviewed_at = NULL
		WHERE id = $2`, statusSubmitted, id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	v.Status = statusSubmitted
	go notifyVendorSubmitted(v)

	c.JSON(http.StatusOK, gin.H{"ok": true, "status": statusSubmitted})
}

// Kolom vendors yang boleh diubah sendiri oleh supplier.
// Kolom master ERP (vendor_code, payment_terms, dst.) sengaja TIDAK ada di sini.
var vendorEditableColumns = map[string]bool{
	"vendor_name": true, "record_type": true, "address_type": true, "address": true,
	"province": true, "city": true, "postal_code": true, "email": true, "fax": true,
	"npwp_name": true, "npwp_address": true, "npwp_nitku": true, "pkp_status": true,
	"payment_method": true, "bank_group": true, "bank_name": true,
	"bank_account_name": true, "bank_account_number": true, "bank_currency": true,
}

var contactEditableColumns = map[string]bool{
	"name": true, "contact_type": true, "email": true, "phone": true, "phone2": true,
}

// PUT /api/vendor/registrations/:id
// Body: { "fields": { "vendor.address": "...", "contact.7.phone": "...", "mapping.3.kode_boq": "..." } }
//
// Hanya boleh saat status draft atau rejected.
func updateVendorRegistration(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "ID tidak valid"})
		return
	}
	var in VendorFixInput
	if err := c.ShouldBindJSON(&in); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Data tidak valid: " + err.Error()})
		return
	}
	v := loadOwnedVendor(c, id)
	if v == nil {
		return
	}
	if v.Status != statusDraft && v.Status != statusRejected {
		c.JSON(http.StatusConflict, gin.H{"error": "Registrasi hanya bisa diubah saat berstatus draft atau perlu perbaikan"})
		return
	}

	tx, err := db.Begin()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	defer tx.Rollback()

	updated := 0
	for key, val := range in.Fields {
		parts := strings.Split(key, ".")
		switch {
		case len(parts) == 2 && parts[0] == "vendor":
			col := parts[1]
			if !vendorEditableColumns[col] {
				c.JSON(http.StatusBadRequest, gin.H{"error": "Field tidak bisa diubah: " + key})
				return
			}
			// Nama kolom berasal dari whitelist di atas, jadi aman untuk di-interpolasi.
			if _, err := tx.Exec(fmt.Sprintf(`UPDATE vendors SET %s = $1 WHERE id = $2`, col), val, id); err != nil {
				c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
				return
			}
			updated++

		case len(parts) == 3 && parts[0] == "contact":
			cid, cerr := strconv.Atoi(parts[1])
			col := parts[2]
			if cerr != nil || !contactEditableColumns[col] {
				c.JSON(http.StatusBadRequest, gin.H{"error": "Field kontak tidak valid: " + key})
				return
			}
			res, err := tx.Exec(fmt.Sprintf(`UPDATE vendor_contacts SET %s = $1 WHERE id = $2 AND vendor_id = $3`, col),
				val, cid, id)
			if err != nil {
				c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
				return
			}
			if n, _ := res.RowsAffected(); n == 0 {
				c.JSON(http.StatusBadRequest, gin.H{"error": "Kontak tidak ditemukan: " + key})
				return
			}
			updated++

		case len(parts) == 3 && parts[0] == "mapping" && parts[2] == "kode_boq":
			mid, merr := strconv.Atoi(parts[1])
			if merr != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": "Objek pajak tidak valid: " + key})
				return
			}
			if _, err := tx.Exec(`UPDATE vendor_tax_mappings SET kode_boq = $1 WHERE id = $2 AND vendor_id = $3`,
				val, mid, id); err != nil {
				c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
				return
			}
			updated++

		default:
			c.JSON(http.StatusBadRequest, gin.H{"error": "Field tidak dikenal: " + key})
			return
		}
	}

	// Jaga konsistensi kolom legacy kontak utama dengan vendor_contacts.
	if _, err := tx.Exec(`UPDATE vendors v SET
			contact_name = c.name, contact_type = c.contact_type,
			phone = c.phone, mobile = c.phone2, primary_contact = c.phone
		FROM vendor_contacts c
		WHERE c.vendor_id = v.id AND v.id = $1
		  AND c.id = (SELECT id FROM vendor_contacts WHERE vendor_id = $1 ORDER BY sort_order, id LIMIT 1)`,
		id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	if err := tx.Commit(); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true, "updated": updated})
}

// DELETE /api/vendor/registrations/:id — hapus registrasi yang masih draft.
func deleteVendorRegistration(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "ID tidak valid"})
		return
	}
	v := loadOwnedVendor(c, id)
	if v == nil {
		return
	}
	if v.Status != statusDraft {
		c.JSON(http.StatusConflict, gin.H{"error": "Hanya registrasi berstatus draft yang bisa dihapus"})
		return
	}
	if _, err := db.Exec(`DELETE FROM vendors WHERE id = $1`, id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// GET /api/vendor/files/:name — supplier membuka dokumennya sendiri.
// Berbeda dari /api/files (khusus staf), di sini kepemilikan dicek dulu.
func getVendorFile(c *gin.Context) {
	uid := c.GetInt("auth_uid")
	name := filepath.Base(c.Param("name"))

	var cnt int
	if err := db.QueryRow(`SELECT COUNT(*) FROM vendor_documents d
		JOIN vendors v ON v.id = d.vendor_id
		WHERE d.stored_name = $1 AND v.owner_user_id = $2`, name, uid).Scan(&cnt); err != nil || cnt == 0 {
		c.JSON(http.StatusForbidden, gin.H{"error": "Dokumen tidak ditemukan atau bukan milik Anda"})
		return
	}
	c.File(filepath.Join(uploadDir, name))
}
