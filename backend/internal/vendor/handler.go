package vendor

// Endpoint yang membuat & membaca registrasi.
//
//	Publik : referensi PPh
//	Supplier: membuat registrasi baru
//	Staf    : daftar, ubah, hapus

import (
	"fmt"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"

	"backend/internal/auth"
	"backend/internal/database"
	"backend/internal/httpx"
	"backend/internal/model"
	"backend/internal/workflow"
)

// GET /api/reference/pph — daftar datar; frontend yang membangun cascade-nya.
func GetPphReference(c *gin.Context) {
	rows, err := database.DB.Query(`SELECT id, tax_category, object_category, object_type, qualification,
		rate, rate_note, pph_category, required_doc, requires_validity
		FROM pph_reference ORDER BY id`)
	if err != nil {
		httpx.Internal(c, "vendor.GetPphReference", err)
		return
	}
	defer rows.Close()

	refs := []model.PphReference{}
	for rows.Next() {
		var r model.PphReference
		if err := rows.Scan(&r.ID, &r.TaxCategory, &r.ObjectCategory, &r.ObjectType, &r.Qualification,
			&r.Rate, &r.RateNote, &r.PphCategory, &r.RequiredDoc, &r.RequiresValidity); err != nil {
			httpx.Internal(c, "vendor.GetPphReference/scan", err)
			return
		}
		refs = append(refs, r)
	}
	httpx.OK(c, refs)
}

// POST /api/vendors — membuat registrasi baru milik supplier yang sedang login.
//
// Registrasi lahir dengan status "draft". Frontend mengunggah dokumen setelah
// ini, lalu memanggil /api/vendor/registrations/:id/submit — supaya reviewer
// tidak pernah menerima registrasi yang dokumennya belum lengkap.
func Create(c *gin.Context) {
	var in model.VendorInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid: "+err.Error())
		return
	}
	if len(in.Mappings) == 0 {
		httpx.BadRequest(c, "Minimal satu objek pajak wajib diisi")
		return
	}
	ensureSingleDefault(in.Mappings)

	tx, err := database.DB.Begin()
	if err != nil {
		httpx.Internal(c, "vendor.Create/begin", err)
		return
	}
	defer tx.Rollback()

	var ownerID any
	if uid := auth.VendorID(c); uid > 0 {
		ownerID = uid
	}

	var vendorID int
	err = tx.QueryRow(`INSERT INTO vendors
		(vendor_name, record_type, vendor_tax_category, address_type, address, province, city, postal_code,
		 contact_name, contact_type, email, phone, mobile, fax, primary_contact,
		 npwp_name, npwp_address, npwp_nitku, pkp_status,
		 payment_method, bank_name, bank_account_name, bank_account_number, bank_currency, bank_group,
		 owner_user_id, status, review_stage)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,0)
		RETURNING id`,
		in.VendorName, in.RecordType, in.VendorTaxCategory, in.AddressType, in.Address,
		in.Province, in.City, in.PostalCode, in.ContactName, in.ContactType, in.Email,
		in.Phone, in.Mobile, in.Fax, in.PrimaryContact,
		in.NpwpName, in.NpwpAddress, in.NpwpNitku, in.PkpStatus,
		in.PaymentMethod, in.BankName, in.BankAccountName, in.BankAccountNumber, in.BankCurrency, in.BankGroup,
		ownerID, workflow.StatusDraft,
	).Scan(&vendorID)
	if err != nil {
		httpx.Internal(c, "vendor.Create/insert", err)
		return
	}

	// Nomor registrasi internal — Vendor ID final tetap di-generate ERP nanti.
	registrationNo := fmt.Sprintf("REG-%s-%05d", time.Now().Format("2006"), vendorID)
	if _, err := tx.Exec(`UPDATE vendors SET registration_no = $1 WHERE id = $2`,
		registrationNo, vendorID); err != nil {
		httpx.Internal(c, "vendor.Create/regno", err)
		return
	}

	// ID mapping dikembalikan berurutan sesuai input, supaya form bisa mengunggah
	// dokumen per objek pajak (Surat PKS / Penawaran Harga per Kode BOQ).
	mappingIDs := make([]int, 0, len(in.Mappings))
	for _, m := range in.Mappings {
		var mappingID int
		if err := tx.QueryRow(`INSERT INTO vendor_tax_mappings
			(vendor_id, pph_reference_id, kode_boq, is_default)
			VALUES ($1,$2,$3,$4) RETURNING id`,
			vendorID, m.PphReferenceID, m.KodeBoq, m.IsDefault).Scan(&mappingID); err != nil {
			httpx.BadRequest(c, "Objek pajak tidak valid: "+err.Error())
			return
		}
		mappingIDs = append(mappingIDs, mappingID)
	}

	for i, ct := range in.Contacts {
		if ct.Name == "" && ct.Email == "" && ct.Phone == "" {
			continue // lewati kontak kosong
		}
		if _, err := tx.Exec(`INSERT INTO vendor_contacts
			(vendor_id, name, contact_type, email, phone, phone2, sort_order)
			VALUES ($1,$2,$3,$4,$5,$6,$7)`,
			vendorID, ct.Name, ct.ContactType, ct.Email, ct.Phone, ct.Phone2, i); err != nil {
			httpx.Internal(c, "vendor.Create/contacts", err)
			return
		}
	}

	// Vendor Tax Category diturunkan dari objek pajak yang dipilih —
	// bisa lebih dari satu, mis. "Badan, Supplier Khusus".
	if _, err := tx.Exec(`UPDATE vendors SET vendor_tax_category = (
			SELECT COALESCE(string_agg(DISTINCT r.tax_category, ', '), '')
			FROM vendor_tax_mappings m
			JOIN pph_reference r ON r.id = m.pph_reference_id
			WHERE m.vendor_id = $1)
		WHERE id = $1`, vendorID); err != nil {
		httpx.Internal(c, "vendor.Create/taxcategory", err)
		return
	}

	if err := tx.Commit(); err != nil {
		httpx.Internal(c, "vendor.Create/commit", err)
		return
	}

	httpx.Created(c, gin.H{
		"id":              vendorID,
		"registration_no": registrationNo,
		"mapping_ids":     mappingIDs,
	})
}

// ensureSingleDefault memastikan tepat satu objek pajak ditandai default.
func ensureSingleDefault(mappings []model.TaxMappingInput) {
	found := false
	for i := range mappings {
		if !mappings[i].IsDefault {
			continue
		}
		if found {
			mappings[i].IsDefault = false
			continue
		}
		found = true
	}
	if !found && len(mappings) > 0 {
		mappings[0].IsDefault = true
	}
}

// GET /api/vendors — daftar registrasi untuk staf.
//
// Query opsional:
//
//	?status=submitted  filter berdasarkan status
//	?queue=me          hanya yang bagian role saya belum dikunci
func List(c *gin.Context) {
	vendors, err := LoadAll()
	if err != nil {
		httpx.Internal(c, "vendor.List", err)
		return
	}

	status := c.Query("status")
	onlyMyQueue := c.Query("queue") == "me"
	if status == "" && !onlyMyQueue {
		httpx.OK(c, vendors)
		return
	}

	role := auth.Role(c)

	// Verifikasi berjalan paralel: sebuah registrasi masih "milik" role ini
	// selama role tersebut belum mengunci bagiannya.
	signed := map[int]bool{}
	if onlyMyQueue {
		signed, err = signedOffBy(role)
		if err != nil {
			httpx.Internal(c, "vendor.List/signoffs", err)
			return
		}
	}

	filtered := []model.Vendor{}
	for _, v := range vendors {
		if status != "" && v.Status != status {
			continue
		}
		if onlyMyQueue && (v.Status != workflow.StatusSubmitted || signed[v.ID]) {
			continue
		}
		filtered = append(filtered, v)
	}
	httpx.OK(c, filtered)
}

// signedOffBy mengembalikan id registrasi yang bagiannya sudah dikunci role ini.
func signedOffBy(role string) (map[int]bool, error) {
	rows, err := database.DB.Query(
		`SELECT vendor_id FROM vendor_review_signoffs WHERE role = $1`, role)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := map[int]bool{}
	for rows.Next() {
		var id int
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out[id] = true
	}
	return out, rows.Err()
}

// PUT /api/vendors/:id — staf mengubah data registrasi + kolom master ERP.
func Update(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}

	var in model.VendorUpdateInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid: "+err.Error())
		return
	}

	res, err := database.DB.Exec(`UPDATE vendors SET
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
		httpx.Internal(c, "vendor.Update", err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		httpx.NotFound(c, "Registrasi tidak ditemukan")
		return
	}

	syncPrimaryContactFromVendor(id, in)
	httpx.Done(c)
}

// syncPrimaryContactFromVendor menjaga kontak utama (sort_order = 0) tetap sama
// dengan kolom kontak di tabel vendors, supaya sheet Contact Person ikut ter-update.
// Kontak ke-2 dan ke-3 dikelola terpisah.
func syncPrimaryContactFromVendor(vendorID int, in model.VendorUpdateInput) {
	res, err := database.DB.Exec(`UPDATE vendor_contacts
		SET name=$1, contact_type=$2, email=$3, phone=$4
		WHERE vendor_id=$5 AND sort_order=0`,
		in.ContactName, in.ContactType, in.Email, in.Phone, vendorID)
	if err != nil {
		return
	}
	n, _ := res.RowsAffected()
	if n > 0 {
		return
	}
	if in.ContactName == "" && in.Email == "" && in.Phone == "" {
		return
	}
	_, _ = database.DB.Exec(`INSERT INTO vendor_contacts
		(vendor_id, name, contact_type, email, phone, sort_order) VALUES ($1,$2,$3,$4,$5,0)`,
		vendorID, in.ContactName, in.ContactType, in.Email, in.Phone)
}

// DELETE /api/vendors/:id — hapus registrasi.
// Objek pajak, dokumen, kontak, dan keputusan review ikut terhapus lewat cascade.
func Delete(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	res, err := database.DB.Exec(`DELETE FROM vendors WHERE id=$1`, id)
	if err != nil {
		httpx.Internal(c, "vendor.Delete", err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		httpx.NotFound(c, "Registrasi tidak ditemukan")
		return
	}
	httpx.Done(c)
}

// pathID membaca dan memvalidasi :id dari URL.
func pathID(c *gin.Context) (int, bool) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		httpx.BadRequest(c, "ID registrasi tidak valid")
		return 0, false
	}
	return id, true
}
