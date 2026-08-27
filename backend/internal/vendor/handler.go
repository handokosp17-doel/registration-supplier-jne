package vendor

// Endpoint yang membuat & membaca registrasi.
//
//	Publik  : referensi PPh
//	Supplier: membuat registrasi baru
//	Staf    : membaca daftar registrasi

import (
	"fmt"
	"strconv"
	"strings"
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
		(vendor_name, record_type, vendor_tax_category, address_type, address, province, city,
		 district, village, postal_code,
		 contact_name, contact_type, email, phone, mobile, fax, primary_contact,
		 npwp_name, npwp_address, npwp_nitku, pkp_status,
		 payment_method, bank_name, bank_account_name, bank_account_number, bank_currency, bank_group,
		 owner_user_id, status, review_stage)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,0)
		RETURNING id`,
		in.VendorName, in.RecordType, in.VendorTaxCategory, in.AddressType, in.Address,
		in.Province, in.City, in.District, in.Village, in.PostalCode,
		in.ContactName, in.ContactType, in.Email,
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
		full := ContactFullName(ct.FirstName, ct.LastName)
		if full == "" && ct.Email == "" && ct.Phone == "" {
			continue // lewati kontak kosong
		}
		if _, err := tx.Exec(`INSERT INTO vendor_contacts
			(vendor_id, first_name, last_name, name, contact_type, email, phone, phone2, sort_order)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
			vendorID, ct.FirstName, ct.LastName, full,
			ct.ContactType, ct.Email, ct.Phone, ct.Phone2, i); err != nil {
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
// Setiap baris dilengkapi posisi tiap tim verifikator (sudah/belum, dan siapa
// yang menyelesaikan), supaya dashboard bisa menampilkannya tanpa memanggil
// endpoint lain per registrasi.
//
// Query opsional:
//
//	?status=submitted   filter berdasarkan status registrasi
//	?queue=me           hanya yang bagian role saya belum selesai
//	?team=tax           hanya yang bagian tim tersebut belum selesai
func List(c *gin.Context) {
	vendors, err := LoadAll()
	if err != nil {
		httpx.Internal(c, "vendor.List", err)
		return
	}
	if err := AttachTeamStatus(vendors); err != nil {
		httpx.Internal(c, "vendor.List/teams", err)
		return
	}
	if err := AttachEditRequestStatus(vendors); err != nil {
		httpx.Internal(c, "vendor.List/editRequests", err)
		return
	}

	status := c.Query("status")

	// queue=me adalah pintasan untuk team=<role saya>.
	team := strings.ToLower(strings.TrimSpace(c.Query("team")))
	if c.Query("queue") == "me" {
		team = auth.Role(c)
	}
	if status == "" && team == "" {
		httpx.OK(c, vendors)
		return
	}

	filtered := []model.Vendor{}
	for _, v := range vendors {
		if status != "" && v.Status != status {
			continue
		}
		if team != "" && !waitingForTeam(v, team) {
			continue
		}
		filtered = append(filtered, v)
	}
	httpx.OK(c, filtered)
}

// waitingForTeam menjawab apakah registrasi ini masih menunggu tim tertentu:
// berstatus submitted dan bagian tim itu belum diselesaikan.
func waitingForTeam(v model.Vendor, role string) bool {
	if v.Status != workflow.StatusSubmitted {
		return false
	}
	for _, t := range v.Teams {
		if t.Role == role {
			return !t.Done
		}
	}
	return false
}

// Catatan: handler Update dan Delete sudah dihapus bersama endpoint-nya.
// Staf hanya membaca dan memverifikasi — data registrasi adalah pernyataan
// supplier, dan perbaikannya dilakukan supplier sendiri lewat alur penolakan
// supaya jejak verifikasinya tetap utuh.

// pathID membaca dan memvalidasi :id dari URL.
func pathID(c *gin.Context) (int, bool) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		httpx.BadRequest(c, "ID registrasi tidak valid")
		return 0, false
	}
	return id, true
}
