package main

import (
	"database/sql"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

// GET /api/reference/pph — flat list; frontend membangun cascade dari sini
func getPphReference(c *gin.Context) {
	rows, err := db.Query(`SELECT id, tax_category, object_category, object_type, qualification,
		rate, rate_note, pph_category, required_doc, requires_validity
		FROM pph_reference ORDER BY id`)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	defer rows.Close()

	refs := []PphReference{}
	for rows.Next() {
		var r PphReference
		if err := rows.Scan(&r.ID, &r.TaxCategory, &r.ObjectCategory, &r.ObjectType, &r.Qualification,
			&r.Rate, &r.RateNote, &r.PphCategory, &r.RequiredDoc, &r.RequiresValidity); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
			return
		}
		refs = append(refs, r)
	}
	c.JSON(http.StatusOK, refs)
}

func parseDate(s string) (interface{}, error) {
	if s == "" {
		return nil, nil
	}
	t, err := time.Parse("2006-01-02", s)
	if err != nil {
		return nil, err
	}
	return t, nil
}

// POST /api/vendors
func createVendor(c *gin.Context) {
	var in VendorInput
	if err := c.ShouldBindJSON(&in); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Data tidak valid: " + err.Error()})
		return
	}
	if len(in.Mappings) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Minimal satu tax mapping wajib diisi"})
		return
	}

	// pastikan tepat satu default
	hasDefault := false
	for i := range in.Mappings {
		if in.Mappings[i].IsDefault {
			if hasDefault {
				in.Mappings[i].IsDefault = false
			}
			hasDefault = true
		}
	}
	if !hasDefault {
		in.Mappings[0].IsDefault = true
	}

	tx, err := db.Begin()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	defer tx.Rollback()

	// Registrasi dibuat sebagai "draft" dulu. Frontend mengupload dokumen setelah ini,
	// baru memanggil /api/vendor/registrations/:id/submit supaya reviewer tidak
	// menerima registrasi yang dokumennya belum lengkap terupload.
	var ownerID interface{}
	if uid := c.GetInt("auth_uid"); uid > 0 {
		ownerID = uid
	}

	var vendorID int
	err = tx.QueryRow(`INSERT INTO vendors
		(vendor_name, record_type, vendor_tax_category, address_type, address, province, city, postal_code,
		 contact_name, contact_type, email, phone, mobile, fax, primary_contact,
		 npwp_name, npwp_address, npwp_nitku, pkp_status,
		 payment_method, bank_name, bank_account_name, bank_account_number, bank_currency, bank_group,
		 owner_user_id, status, review_stage)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,'draft',0)
		RETURNING id`,
		in.VendorName, in.RecordType, in.VendorTaxCategory, in.AddressType, in.Address,
		in.Province, in.City, in.PostalCode, in.ContactName, in.ContactType, in.Email, in.Phone, in.Mobile, in.Fax,
		in.PrimaryContact, in.NpwpName, in.NpwpAddress, in.NpwpNitku, in.PkpStatus,
		in.PaymentMethod, in.BankName, in.BankAccountName, in.BankAccountNumber, in.BankCurrency, in.BankGroup,
		ownerID,
	).Scan(&vendorID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	// Nomor registrasi internal — Vendor ID final tetap auto-generate di ERP nanti
	regNo := fmt.Sprintf("REG-%s-%05d", time.Now().Format("2006"), vendorID)
	if _, err := tx.Exec(`UPDATE vendors SET registration_no = $1 WHERE id = $2`, regNo, vendorID); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	// Kumpulkan ID mapping (urut sesuai input) supaya form bisa mengupload
	// dokumen per objek pajak (Surat PKS / Penawaran Harga per Kode BOQ).
	mappingIDs := make([]int, 0, len(in.Mappings))
	for _, m := range in.Mappings {
		var mid int
		if err := tx.QueryRow(`INSERT INTO vendor_tax_mappings
			(vendor_id, pph_reference_id, kode_boq, is_default)
			VALUES ($1,$2,$3,$4) RETURNING id`,
			vendorID, m.PphReferenceID, m.KodeBoq, m.IsDefault).Scan(&mid); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Tax mapping tidak valid: " + err.Error()})
			return
		}
		mappingIDs = append(mappingIDs, mid)
	}

	// Contact person (mapping): 1-3 kontak. Kontak pertama = kontak utama.
	for idx, ct := range in.Contacts {
		if ct.Name == "" && ct.Email == "" && ct.Phone == "" {
			continue // lewati kontak kosong
		}
		if _, err := tx.Exec(`INSERT INTO vendor_contacts
			(vendor_id, name, contact_type, email, phone, phone2, sort_order)
			VALUES ($1,$2,$3,$4,$5,$6,$7)`,
			vendorID, ct.Name, ct.ContactType, ct.Email, ct.Phone, ct.Phone2, idx); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
			return
		}
	}

	// Vendor Tax Category diturunkan dari mapping (bisa lebih dari satu, mis. "Badan, Supplier Khusus")
	if _, err := tx.Exec(`UPDATE vendors SET vendor_tax_category = (
			SELECT COALESCE(string_agg(DISTINCT r.tax_category, ', '), '')
			FROM vendor_tax_mappings m JOIN pph_reference r ON r.id = m.pph_reference_id
			WHERE m.vendor_id = $1)
		WHERE id = $1`, vendorID); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	if err := tx.Commit(); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusCreated, gin.H{"id": vendorID, "registration_no": regNo, "mapping_ids": mappingIDs})
}

// PUT /api/vendors/:id — update data registrasi + kolom master (ERP).
func updateVendor(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Vendor ID tidak valid"})
		return
	}
	var in VendorUpdateInput
	if err := c.ShouldBindJSON(&in); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Data tidak valid: " + err.Error()})
		return
	}
	res, err := db.Exec(`UPDATE vendors SET
		vendor_name=$1, record_type=$2, address_type=$3, address=$4, province=$5, city=$6, postal_code=$7,
		contact_name=$8, contact_type=$9, email=$10, phone=$11, mobile=$12, primary_contact=$13,
		npwp_name=$14, npwp_address=$15, npwp_nitku=$16, pkp_status=$17,
		payment_method=$18, bank_name=$19, bank_account_name=$20, bank_account_number=$21, bank_currency=$22,
		vendor_code=$23, vendor_group=$24, business_relationship=$25, business_unit=$26, sales_tax_group=$27,
		payment_terms=$28, pay_group=$29, bank_group=$30, bank_description=$31, bank_code=$32, fax=$33
		WHERE id=$34`,
		in.VendorName, in.RecordType, in.AddressType, in.Address, in.Province, in.City, in.PostalCode,
		in.ContactName, in.ContactType, in.Email, in.Phone, in.Mobile, in.PrimaryContact,
		in.NpwpName, in.NpwpAddress, in.NpwpNitku, in.PkpStatus,
		in.PaymentMethod, in.BankName, in.BankAccountName, in.BankAccountNumber, in.BankCurrency,
		in.VendorCode, in.VendorGroup, in.BusinessRelationship, in.BusinessUnit, in.SalesTaxGroup,
		in.PaymentTerms, in.PayGroup, in.BankGroup, in.BankDescription, in.BankCode, in.Fax,
		id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": "Vendor tidak ditemukan"})
		return
	}

	// Sinkronkan kontak utama (sort_order=0) dengan data yang diedit, agar mapping kontak
	// dan sheet Contact Person ikut ter-update. Kontak ke-2/3 dikelola terpisah.
	syncRes, err := db.Exec(`UPDATE vendor_contacts SET name=$1, contact_type=$2, email=$3, phone=$4
		WHERE vendor_id=$5 AND sort_order=0`,
		in.ContactName, in.ContactType, in.Email, in.Phone, id)
	if err == nil {
		if sn, _ := syncRes.RowsAffected(); sn == 0 && (in.ContactName != "" || in.Email != "" || in.Phone != "") {
			db.Exec(`INSERT INTO vendor_contacts (vendor_id, name, contact_type, email, phone, sort_order)
				VALUES ($1,$2,$3,$4,$5,0)`, id, in.ContactName, in.ContactType, in.Email, in.Phone)
		}
	}

	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// DELETE /api/vendors/:id — hapus registrasi (mapping, dokumen, kontak ikut terhapus via cascade).
func deleteVendor(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Vendor ID tidak valid"})
		return
	}
	res, err := db.Exec(`DELETE FROM vendors WHERE id=$1`, id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": "Vendor tidak ditemukan"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func scanVendors(rows *sql.Rows) ([]Vendor, error) {
	vendors := []Vendor{}
	for rows.Next() {
		var v Vendor
		if err := rows.Scan(&v.ID, &v.RegistrationNo, &v.VendorName, &v.RecordType, &v.VendorTaxCategory,
			&v.AddressType, &v.Address, &v.Province, &v.City, &v.PostalCode,
			&v.ContactName, &v.ContactType, &v.Email, &v.Phone, &v.Mobile, &v.Fax, &v.PrimaryContact,
			&v.NpwpName, &v.NpwpAddress, &v.NpwpNitku, &v.PkpStatus,
			&v.PaymentMethod, &v.BankName, &v.BankAccountName, &v.BankAccountNumber, &v.BankCurrency,
			&v.VendorCode, &v.VendorGroup, &v.BusinessRelationship, &v.BusinessUnit, &v.SalesTaxGroup,
			&v.PaymentTerms, &v.PayGroup, &v.BankGroup, &v.BankDescription, &v.BankCode,
			&v.Status, &v.ReviewStage, &v.OwnerUserID, &v.OwnerEmail, &v.SubmittedAt, &v.ReviewedAt,
			&v.CreatedAt); err != nil {
			return nil, err
		}
		v.Mappings = []TaxMapping{}
		v.Documents = []VendorDocument{}
		v.Contacts = []Contact{}
		vendors = append(vendors, v)
	}
	return vendors, nil
}

const vendorSelect = `SELECT v.id, v.registration_no, v.vendor_name, v.record_type, v.vendor_tax_category,
	v.address_type, v.address, v.province, v.city, v.postal_code,
	v.contact_name, v.contact_type, v.email, v.phone, v.mobile, v.fax, v.primary_contact,
	v.npwp_name, v.npwp_address, v.npwp_nitku, v.pkp_status,
	v.payment_method, v.bank_name, v.bank_account_name, v.bank_account_number, v.bank_currency,
	v.vendor_code, v.vendor_group, v.business_relationship, v.business_unit, v.sales_tax_group,
	v.payment_terms, v.pay_group, v.bank_group, v.bank_description, v.bank_code,
	v.status, v.review_stage, v.owner_user_id, COALESCE(u.email, ''),
	to_char(v.submitted_at, 'YYYY-MM-DD HH24:MI'), to_char(v.reviewed_at, 'YYYY-MM-DD HH24:MI'),
	to_char(v.created_at, 'YYYY-MM-DD HH24:MI')
	FROM vendors v LEFT JOIN vendor_users u ON u.id = v.owner_user_id
	ORDER BY v.id DESC`

const mappingSelect = `SELECT m.vendor_id, m.id, m.pph_reference_id, r.tax_category, r.object_category,
	r.object_type, r.qualification, r.rate, r.rate_note, r.pph_category, r.required_doc,
	m.kode_boq, m.is_default
	FROM vendor_tax_mappings m JOIN pph_reference r ON r.id = m.pph_reference_id
	ORDER BY m.vendor_id, m.id`

func loadVendorsWithMappings() ([]Vendor, error) {
	rows, err := db.Query(vendorSelect)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	vendors, err := scanVendors(rows)
	if err != nil {
		return nil, err
	}

	byID := map[int]*Vendor{}
	for i := range vendors {
		byID[vendors[i].ID] = &vendors[i]
	}

	mrows, err := db.Query(mappingSelect)
	if err != nil {
		return nil, err
	}
	defer mrows.Close()
	for mrows.Next() {
		var vendorID int
		var m TaxMapping
		if err := mrows.Scan(&vendorID, &m.ID, &m.PphReferenceID, &m.TaxCategory, &m.ObjectCategory,
			&m.ObjectType, &m.Qualification, &m.Rate, &m.RateNote, &m.PphCategory, &m.RequiredDoc,
			&m.KodeBoq, &m.IsDefault); err != nil {
			return nil, err
		}
		if v, ok := byID[vendorID]; ok {
			v.Mappings = append(v.Mappings, m)
		}
	}

	crows, err := db.Query(`SELECT vendor_id, id, name, contact_type, email, phone, phone2
		FROM vendor_contacts ORDER BY vendor_id, sort_order, id`)
	if err != nil {
		return nil, err
	}
	defer crows.Close()
	for crows.Next() {
		var vendorID int
		var ct Contact
		if err := crows.Scan(&vendorID, &ct.ID, &ct.Name, &ct.ContactType, &ct.Email, &ct.Phone, &ct.Phone2); err != nil {
			return nil, err
		}
		if v, ok := byID[vendorID]; ok {
			v.Contacts = append(v.Contacts, ct)
		}
	}

	drows, err := db.Query(`SELECT d.vendor_id, d.id, d.doc_type, d.doc_number, d.file_name, d.stored_name,
		to_char(d.valid_from, 'YYYY-MM-DD'), to_char(d.valid_to, 'YYYY-MM-DD'), to_char(d.uploaded_at, 'YYYY-MM-DD HH24:MI'),
		d.mapping_id, COALESCE(m.kode_boq, '')
		FROM vendor_documents d
		LEFT JOIN vendor_tax_mappings m ON m.id = d.mapping_id
		ORDER BY d.vendor_id, d.id`)
	if err != nil {
		return nil, err
	}
	defer drows.Close()
	for drows.Next() {
		var vendorID int
		var d VendorDocument
		if err := drows.Scan(&vendorID, &d.ID, &d.DocType, &d.DocNumber, &d.FileName, &d.StoredName,
			&d.ValidFrom, &d.ValidTo, &d.UploadedAt, &d.MappingID, &d.KodeBoq); err != nil {
			return nil, err
		}
		if v, ok := byID[vendorID]; ok {
			v.Documents = append(v.Documents, d)
		}
	}
	return vendors, nil
}

// POST /api/vendors/:id/documents — multipart: doc_type, doc_number (opsional), valid_from (opsional), valid_to (opsional), file
func uploadDocument(c *gin.Context) {
	vendorID, err := strconv.Atoi(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Vendor ID tidak valid"})
		return
	}
	// Dokumen hanya boleh diupload oleh pemilik registrasi, dan hanya selama
	// registrasi belum dikunci untuk review (draft) atau sedang perlu perbaikan (rejected).
	if !vendorOwns(c, vendorID) {
		return
	}
	var status string
	if err := db.QueryRow(`SELECT status FROM vendors WHERE id = $1`, vendorID).Scan(&status); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Registrasi tidak ditemukan"})
		return
	}
	if status != statusDraft && status != statusRejected {
		c.JSON(http.StatusConflict, gin.H{"error": "Dokumen tidak bisa diubah saat registrasi berstatus " + status})
		return
	}

	docType := c.PostForm("doc_type")
	if docType == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "doc_type wajib diisi"})
		return
	}
	docNumber := strings.TrimSpace(c.PostForm("doc_number"))
	validFrom, err := parseDate(c.PostForm("valid_from"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Format valid_from salah (YYYY-MM-DD)"})
		return
	}
	validTo, err := parseDate(c.PostForm("valid_to"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Format valid_to salah (YYYY-MM-DD)"})
		return
	}
	file, err := c.FormFile("file")
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "File tidak ditemukan"})
		return
	}
	if file.Size > 10<<20 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Ukuran file maksimal 10 MB"})
		return
	}
	switch strings.ToLower(filepath.Ext(file.Filename)) {
	case ".pdf", ".doc", ".docx", ".jpg", ".jpeg", ".png":
		// diizinkan (sinkron dengan accept= di form)
	default:
		c.JSON(http.StatusBadRequest, gin.H{"error": "Tipe file tidak diizinkan (hanya PDF/DOC/DOCX/JPG/PNG)"})
		return
	}

	// mapping_id opsional: mengikat dokumen ke satu objek pajak/BOQ milik vendor ini.
	var mappingID interface{}
	if ms := c.PostForm("mapping_id"); ms != "" {
		mid, err := strconv.Atoi(ms)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "mapping_id tidak valid"})
			return
		}
		var cnt int
		if err := db.QueryRow(`SELECT COUNT(*) FROM vendor_tax_mappings WHERE id=$1 AND vendor_id=$2`, mid, vendorID).Scan(&cnt); err != nil || cnt == 0 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "mapping_id tidak ditemukan untuk vendor ini"})
			return
		}
		mappingID = mid
	}

	safe := sanitizeFilename(file.Filename)
	storedName := fmt.Sprintf("%d_%d_%s", vendorID, time.Now().UnixNano(), safe)
	if err := c.SaveUploadedFile(file, filepath.Join(uploadDir, storedName)); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal menyimpan file: " + err.Error()})
		return
	}

	// replace_document_id: dipakai saat supplier mengganti dokumen yang direject.
	// Baris lama dihapus supaya reviewer tidak melihat dua versi dokumen yang sama.
	if rs := c.PostForm("replace_document_id"); rs != "" {
		rid, err := strconv.Atoi(rs)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "replace_document_id tidak valid"})
			return
		}
		var oldStored string
		if err := db.QueryRow(`DELETE FROM vendor_documents WHERE id = $1 AND vendor_id = $2 RETURNING stored_name`,
			rid, vendorID).Scan(&oldStored); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Dokumen yang diganti tidak ditemukan"})
			return
		}
		if oldStored != "" {
			_ = os.Remove(filepath.Join(uploadDir, oldStored))
		}
	}

	var docID int
	if err := db.QueryRow(`INSERT INTO vendor_documents (vendor_id, doc_type, doc_number, file_name, stored_name, valid_from, valid_to, mapping_id)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
		vendorID, docType, docNumber, file.Filename, storedName, validFrom, validTo, mappingID).Scan(&docID); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusCreated, gin.H{"id": docID, "stored_name": storedName})
}

var filenameSafe = regexp.MustCompile(`[^a-zA-Z0-9._-]+`)

func sanitizeFilename(name string) string {
	name = filepath.Base(name)
	name = filenameSafe.ReplaceAllString(name, "_")
	if len(name) > 100 {
		name = name[len(name)-100:]
	}
	return name
}

// GET /api/vendors — daftar registrasi untuk staf.
// Query opsional:
//
//	?status=submitted        filter status
//	?queue=me                hanya yang sedang menunggu giliran role saya
func listVendors(c *gin.Context) {
	vendors, err := loadVendorsWithMappings()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	status := c.Query("status")
	queueMine := c.Query("queue") == "me"
	role := c.GetString("auth_role")

	if status == "" && !queueMine {
		c.JSON(http.StatusOK, vendors)
		return
	}
	out := []Vendor{}
	for _, v := range vendors {
		if status != "" && v.Status != status {
			continue
		}
		if queueMine && (v.Status != statusSubmitted || !canReviewStage(role, v.ReviewStage)) {
			continue
		}
		out = append(out, v)
	}
	c.JSON(http.StatusOK, out)
}
