package vendor

// Seluruh query baca untuk registrasi supplier.
//
// Data satu registrasi tersebar di lima tabel (vendors, vendor_contacts,
// vendor_tax_mappings, vendor_bank_accounts, vendor_documents). Daripada N+1 query per vendor,
// masing-masing tabel dibaca sekali lalu digabungkan di memori.

import (
	"database/sql"
	"errors"
	"strings"

	"backend/internal/database"
	"backend/internal/model"
	"backend/internal/workflow"
)

const selectVendors = `
SELECT v.id, v.registration_no, v.vendor_name, v.record_type, v.vendor_tax_category,
       v.address_type, v.address_purpose, v.address, v.country, v.province, v.city, v.district, v.village, v.postal_code,
       v.contact_name, v.contact_type, v.email, v.phone, v.mobile, v.fax, v.primary_contact,
       v.business_category, v.web_url,
       v.npwp_name, v.npwp_address, v.npwp_16, v.npwp_nitku, v.pkp_status,
       v.payment_method, v.bank_name, v.bank_account_name, v.bank_account_number, v.bank_currency, v.bank_country,
       v.vendor_code, v.vendor_group, v.business_relationship, v.business_unit, v.sales_tax_group,
       v.payment_terms, v.pay_group, v.bank_group, v.bank_description, v.bank_code,
       v.status, v.review_stage, v.revision, v.owner_user_id, COALESCE(u.email, ''),
       to_char(v.submitted_at, 'YYYY-MM-DD HH24:MI'),
       to_char(v.first_submitted_at, 'YYYY-MM-DD HH24:MI'),
       to_char(v.reviewed_at,  'YYYY-MM-DD HH24:MI'),
       to_char(v.created_at,   'YYYY-MM-DD HH24:MI'),
       to_char(v.valid_until,     'YYYY-MM-DD'),
       v.validity_set_by,
       to_char(v.validity_set_at, 'YYYY-MM-DD HH24:MI'),
       v.imported_by,
       to_char(v.imported_at, 'YYYY-MM-DD HH24:MI'),
       to_char(v.first_approved_at, 'YYYY-MM-DD HH24:MI')
FROM vendors v
LEFT JOIN vendor_users u ON u.id = v.owner_user_id`

const selectMappings = `
SELECT m.vendor_id, m.id, m.pph_reference_id, r.tax_category, r.object_category,
       r.object_type, r.qualification, r.rate, r.rate_note, r.pph_category, r.required_doc,
       r.requires_validity, m.kode_boq, m.is_default, m.note, m.rate_override, m.pph_category_override,
       m.special_provision_id, COALESCE(sp.label, ''), sp.rate,
       COALESCE(sp.required_doc, ''), COALESCE(sp.requires_validity, FALSE)
FROM vendor_tax_mappings m
JOIN pph_reference r ON r.id = m.pph_reference_id
LEFT JOIN special_provisions sp ON sp.id = m.special_provision_id
ORDER BY m.vendor_id, m.id`

// SpecialProvisions mengembalikan seluruh Sertifikat Khusus, urut tampil.
// SpecialProvisions membaca daftar Sertifikat Khusus.
//
// onlyActive=true dipakai jalur supplier: yang dinonaktifkan tidak lagi
// ditawarkan. Layar superadmin memanggilnya dengan false karena ia justru perlu
// melihat yang nonaktif — itu satu-satunya tempat ia bisa menyalakannya lagi.
func SpecialProvisions(onlyActive bool) ([]model.SpecialProvision, error) {
	rows, err := database.DB.Query(`
		SELECT id, code, label, rate, pph_category, required_doc, requires_validity,
		       applies_to, sort_order, active, kode_boq
		FROM special_provisions
		WHERE ($1 = FALSE OR active)
		ORDER BY sort_order, id`, onlyActive)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.SpecialProvision{}
	for rows.Next() {
		var p model.SpecialProvision
		if err := rows.Scan(&p.ID, &p.Code, &p.Label, &p.Rate, &p.PphCategory,
			&p.RequiredDoc, &p.RequiresValidity, &p.AppliesTo, &p.SortOrder, &p.Active, &p.KodeBoq); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// PphReferences membaca tabel objek pajak. Aturan onlyActive-nya sama dengan
// SpecialProvisions di atas.
func PphReferences(onlyActive bool) ([]model.PphReference, error) {
	rows, err := database.DB.Query(`
		SELECT id, tax_category, object_category, object_type, qualification,
		       rate, rate_note, pph_category, required_doc, requires_validity, active,
		       kode_boq
		FROM pph_reference
		WHERE ($1 = FALSE OR active)
		ORDER BY id`, onlyActive)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.PphReference{}
	for rows.Next() {
		var r model.PphReference
		if err := rows.Scan(&r.ID, &r.TaxCategory, &r.ObjectCategory, &r.ObjectType, &r.Qualification,
			&r.Rate, &r.RateNote, &r.PphCategory, &r.RequiredDoc, &r.RequiresValidity, &r.Active,
			&r.KodeBoq); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// ContactFullName merakit nama lengkap dari nama depan dan belakang.
//
// Satu-satunya tempat kolom `name` dibentuk. Kolom itu disimpan ikut supaya
// export ke ERP, isi email, dan ringkasan satu baris tidak perlu merakitnya
// sendiri — tetapi karena ia turunan, ia tidak boleh ditulis dari mana pun
// selain sini. Nama belakang boleh kosong; hasilnya tidak menyisakan spasi.
func ContactFullName(first, last string) string {
	return strings.TrimSpace(strings.TrimSpace(first) + " " + strings.TrimSpace(last))
}

const selectContacts = `
SELECT vendor_id, id, first_name, last_name, name, contact_type, department, job_title, email, phone, phone2
FROM vendor_contacts
ORDER BY vendor_id, sort_order, id`

const selectAddresses = `
SELECT vendor_id, id, address_type, address_purpose, country, province, city, district, village,
       postal_code, address
FROM vendor_addresses
ORDER BY vendor_id, sort_order, id`

const selectBankAccounts = `
SELECT vendor_id, id, bank_group, bank_code3, bank_name, bank_account_name, bank_account_number,
       bank_currency, bank_country, bank_swift_code, bank_branch
FROM vendor_bank_accounts
ORDER BY vendor_id, sort_order, id`

// BankDisplayName merakit kolom "Nama Bank": 3 huruf singkatan bank, garis
// bawah, lalu 5 digit terakhir nomor rekening — mis. BCA_54321.
//
// Satu-satunya tempat kolom itu dibentuk, sama seperti ContactFullName. Ia
// turunan dari singkatan dan nomor rekening, jadi setiap perubahan pada
// keduanya harus melewati sini; kalau tidak, Nama Bank yang sudah tersimpan
// akan menunjuk rekening yang sudah bukan itu lagi.
//
// Singkatannya disimpan, tidak diturunkan dari nama bank: "Bank BJB (Jabar
// Banten)" bersingkatan BJB dan bukan JAB.
func BankDisplayName(code3, accountNumber string) string {
	var code, digits strings.Builder
	for _, r := range strings.ToUpper(code3) {
		if code.Len() == 3 {
			break
		}
		if (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') {
			code.WriteRune(r)
		}
	}
	for _, r := range accountNumber {
		if r >= '0' && r <= '9' {
			digits.WriteRune(r)
		}
	}
	d := digits.String()
	if code.Len() == 0 || d == "" {
		return ""
	}
	if len(d) > 5 {
		d = d[len(d)-5:]
	}
	return code.String() + "_" + d
}

// Label rekening dirakit di SQL supaya dokumen tahu rekening mana yang
// dibuktikannya tanpa perlu query kedua: "BCA · 1234567890".
const selectDocuments = `
SELECT d.vendor_id, d.id, d.doc_type, d.doc_number, d.file_name, d.stored_name,
       to_char(d.valid_from, 'YYYY-MM-DD'), to_char(d.valid_to, 'YYYY-MM-DD'),
       to_char(d.uploaded_at, 'YYYY-MM-DD HH24:MI'),
       d.mapping_id, COALESCE(m.kode_boq, ''),
       d.bank_account_id,
       COALESCE(NULLIF(btrim(b.bank_group || ' · ' || b.bank_account_number), '·'), '')
FROM vendor_documents d
LEFT JOIN vendor_tax_mappings m ON m.id = d.mapping_id
LEFT JOIN vendor_bank_accounts b ON b.id = d.bank_account_id
ORDER BY d.vendor_id, d.id`

// LoadAll mengembalikan seluruh registrasi, terbaru lebih dulu, lengkap dengan
// kontak, objek pajak, dan dokumennya.
func LoadAll() ([]model.Vendor, error) {
	rows, err := database.DB.Query(selectVendors + ` ORDER BY v.id DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	vendors, err := scanVendors(rows)
	if err != nil {
		return nil, err
	}
	if len(vendors) == 0 {
		return vendors, nil
	}

	index := make(map[int]*model.Vendor, len(vendors))
	for i := range vendors {
		index[vendors[i].ID] = &vendors[i]
	}

	if err := attachMappings(index); err != nil {
		return nil, err
	}
	if err := attachContacts(index); err != nil {
		return nil, err
	}
	if err := attachAddresses(index); err != nil {
		return nil, err
	}
	if err := attachBankAccounts(index); err != nil {
		return nil, err
	}
	if err := attachDocuments(index); err != nil {
		return nil, err
	}
	return vendors, nil
}

// LoadByID mengembalikan satu registrasi lengkap, atau (nil, nil) bila tidak ada.
func LoadByID(id int) (*model.Vendor, error) {
	row := database.DB.QueryRow(selectVendors+` WHERE v.id = $1`, id)

	v, err := scanVendor(row.Scan)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	index := map[int]*model.Vendor{v.ID: &v}
	if err := attachMappings(index); err != nil {
		return nil, err
	}
	if err := attachContacts(index); err != nil {
		return nil, err
	}
	if err := attachAddresses(index); err != nil {
		return nil, err
	}
	if err := attachBankAccounts(index); err != nil {
		return nil, err
	}
	if err := attachDocuments(index); err != nil {
		return nil, err
	}
	annotateDocDates(&v)
	return &v, nil
}

// LoadOwnedBy mengembalikan registrasi milik satu akun supplier.
func LoadOwnedBy(userID int) ([]model.Vendor, error) {
	all, err := LoadAll()
	if err != nil {
		return nil, err
	}
	mine := []model.Vendor{}
	for _, v := range all {
		if v.OwnerUserID != nil && *v.OwnerUserID == userID {
			mine = append(mine, v)
		}
	}
	return mine, nil
}

// AttachEditRequestStatus menandai registrasi yang punya permintaan ubah data
// yang belum diputuskan.
//
// Satu query untuk seluruh daftar, bukan satu per registrasi: dashboard staf
// memuat semua registrasi sekaligus, dan menanyakannya baris demi baris berarti
// ratusan perjalanan ke database untuk satu kolom lencana.
//
// Hanya yang berstatus pending yang ditandai. Permintaan yang sudah disetujui
// langsung diterapkan dan registrasinya kembali ke antrean verifikasi, jadi
// menandainya terus-menerus justru menyesatkan.
func AttachEditRequestStatus(vendors []model.Vendor) error {
	if len(vendors) == 0 {
		return nil
	}

	rows, err := database.DB.Query(`
		SELECT DISTINCT vendor_id FROM vendor_edit_requests WHERE status = $1`,
		model.EditRequestPending)
	if err != nil {
		return err
	}
	defer rows.Close()

	pending := map[int]bool{}
	for rows.Next() {
		var id int
		if err := rows.Scan(&id); err != nil {
			return err
		}
		pending[id] = true
	}
	if err := rows.Err(); err != nil {
		return err
	}

	// Usulan edit tim internal yang menunggu Head Department.
	internal := map[int]bool{}
	irows, err := database.DB.Query(`
		SELECT DISTINCT vendor_id FROM vendor_correction_requests WHERE status = $1`,
		CorrectionPending)
	if err != nil {
		return err
	}
	defer irows.Close()
	for irows.Next() {
		var id int
		if err := irows.Scan(&id); err != nil {
			return err
		}
		internal[id] = true
	}
	if err := irows.Err(); err != nil {
		return err
	}

	for i := range vendors {
		if pending[vendors[i].ID] {
			vendors[i].EditRequestStatus = model.EditRequestPending
		}
		vendors[i].InternalEditPending = internal[vendors[i].ID]
	}
	return nil
}

// AttachTeamStatus melengkapi tiap registrasi dengan posisi tiap tim
// verifikator: sudah selesai atau belum, dan siapa yang menyelesaikannya.
//
// Dipanggil HANYA dari endpoint staf. Portal supplier memakai Vendor yang sama,
// dan nama reviewer internal tidak boleh ikut terkirim ke sana.
func AttachTeamStatus(vendors []model.Vendor) error {
	if len(vendors) == 0 {
		return nil
	}

	rows, err := database.DB.Query(`
		SELECT vendor_id, role, reviewer, has_rejection,
		       to_char(signed_at, 'YYYY-MM-DD HH24:MI')
		FROM vendor_review_signoffs`)
	if err != nil {
		return err
	}
	defer rows.Close()

	type signoff struct {
		reviewer     string
		signedAt     string
		hasRejection bool
	}
	byVendor := map[int]map[string]signoff{}

	for rows.Next() {
		var vendorID int
		var role string
		var s signoff
		if err := rows.Scan(&vendorID, &role, &s.reviewer, &s.hasRejection, &s.signedAt); err != nil {
			return err
		}
		if byVendor[vendorID] == nil {
			byVendor[vendorID] = map[string]signoff{}
		}
		byVendor[vendorID][role] = s
	}
	if err := rows.Err(); err != nil {
		return err
	}

	roles := workflow.Roles()
	for i := range vendors {
		teams := make([]model.TeamStatus, 0, len(roles))
		for _, role := range roles {
			t := model.TeamStatus{Role: role, RoleLabel: workflow.RoleLabel(role)}
			if s, ok := byVendor[vendors[i].ID][role]; ok {
				t.Done = true
				t.Reviewer = s.reviewer
				t.SignedAt = s.signedAt
				t.HasRejection = s.hasRejection
			}
			teams = append(teams, t)
		}
		vendors[i].Teams = teams
	}
	return nil
}

// AttachMissingDocsCount menghitung dokumen wajib yang belum berberkas untuk
// vendor hasil input internal yang masih menunggu verifikasi. Dipanggil HANYA
// dari endpoint staf.
func AttachMissingDocsCount(vendors []model.Vendor) {
	for i := range vendors {
		if IsInternalCreated(&vendors[i]) && vendors[i].Status == workflow.StatusSubmitted {
			vendors[i].MissingDocsCount = len(MissingRequiredDocs(&vendors[i]))
		}
	}
}

// OwnerOf mengembalikan pemilik registrasi (nil bila data lama tanpa pemilik).
func OwnerOf(vendorID int) (*int, error) {
	var owner *int
	err := database.DB.QueryRow(`SELECT owner_user_id FROM vendors WHERE id = $1`, vendorID).Scan(&owner)
	return owner, err
}

// StatusOf mengembalikan status registrasi tanpa memuat seluruh datanya.
func StatusOf(vendorID int) (string, error) {
	var status string
	err := database.DB.QueryRow(`SELECT status FROM vendors WHERE id = $1`, vendorID).Scan(&status)
	return status, err
}

// ================= Scan =================

// rowScanner menyamakan bentuk rows.Scan dan row.Scan.
//
// Namanya bukan lagi "scanner": package ini mengimpor backend/internal/scanner,
// dan nama tingkat-package bertabrakan dengan nama import di seluruh package —
// bukan hanya di berkas tempat importnya ditulis.
type rowScanner func(dest ...any) error

func scanVendor(scan rowScanner) (model.Vendor, error) {
	var v model.Vendor
	err := scan(
		&v.ID, &v.RegistrationNo, &v.VendorName, &v.RecordType, &v.VendorTaxCategory,
		&v.AddressType, &v.AddressPurpose, &v.Address, &v.Country, &v.Province, &v.City, &v.District, &v.Village, &v.PostalCode,
		&v.ContactName, &v.ContactType, &v.Email, &v.Phone, &v.Mobile, &v.Fax, &v.PrimaryContact,
		&v.BusinessCategory, &v.WebURL,
		&v.NpwpName, &v.NpwpAddress, &v.Npwp16, &v.NpwpNitku, &v.PkpStatus,
		&v.PaymentMethod, &v.BankName, &v.BankAccountName, &v.BankAccountNumber, &v.BankCurrency, &v.BankCountry,
		&v.VendorCode, &v.VendorGroup, &v.BusinessRelationship, &v.BusinessUnit, &v.SalesTaxGroup,
		&v.PaymentTerms, &v.PayGroup, &v.BankGroup, &v.BankDescription, &v.BankCode,
		&v.Status, &v.ReviewStage, &v.Revision, &v.OwnerUserID, &v.OwnerEmail,
		&v.SubmittedAt, &v.FirstSubmittedAt, &v.ReviewedAt, &v.CreatedAt,
		&v.ValidUntil, &v.ValiditySetBy, &v.ValiditySetAt,
		&v.ImportedBy, &v.ImportedAt,
		&v.FirstApprovedAt,
	)
	// Slice diinisialisasi agar JSON-nya berupa [] dan bukan null.
	v.Contacts = []model.Contact{}
	v.Addresses = []model.VendorAddress{}
	v.Mappings = []model.TaxMapping{}
	v.BankAccounts = []model.BankAccount{}
	v.Documents = []model.VendorDocument{}
	return v, err
}

func scanVendors(rows *sql.Rows) ([]model.Vendor, error) {
	vendors := []model.Vendor{}
	for rows.Next() {
		v, err := scanVendor(rows.Scan)
		if err != nil {
			return nil, err
		}
		vendors = append(vendors, v)
	}
	return vendors, rows.Err()
}

func attachMappings(index map[int]*model.Vendor) error {
	rows, err := database.DB.Query(selectMappings)
	if err != nil {
		return err
	}
	defer rows.Close()

	for rows.Next() {
		var vendorID int
		var m model.TaxMapping
		if err := rows.Scan(&vendorID, &m.ID, &m.PphReferenceID, &m.TaxCategory, &m.ObjectCategory,
			&m.ObjectType, &m.Qualification, &m.Rate, &m.RateNote, &m.PphCategory, &m.RequiredDoc,
			&m.RequiresValidity, &m.KodeBoq, &m.IsDefault, &m.Note, &m.RateOverride, &m.PphCategoryOverride,
			&m.ProvisionID, &m.ProvisionLabel, &m.ProvisionRate,
			&m.ProvisionDoc, &m.ProvisionValidity); err != nil {
			return err
		}
		if v, ok := index[vendorID]; ok {
			v.Mappings = append(v.Mappings, m)
		}
	}
	return rows.Err()
}

func attachContacts(index map[int]*model.Vendor) error {
	rows, err := database.DB.Query(selectContacts)
	if err != nil {
		return err
	}
	defer rows.Close()

	for rows.Next() {
		var vendorID int
		var ct model.Contact
		if err := rows.Scan(&vendorID, &ct.ID, &ct.FirstName, &ct.LastName, &ct.Name, &ct.ContactType,
			&ct.Department, &ct.JobTitle, &ct.Email, &ct.Phone, &ct.Phone2); err != nil {
			return err
		}
		if v, ok := index[vendorID]; ok {
			v.Contacts = append(v.Contacts, ct)
		}
	}
	return rows.Err()
}

func attachAddresses(index map[int]*model.Vendor) error {
	rows, err := database.DB.Query(selectAddresses)
	if err != nil {
		return err
	}
	defer rows.Close()

	for rows.Next() {
		var vendorID int
		var a model.VendorAddress
		if err := rows.Scan(&vendorID, &a.ID, &a.AddressType, &a.AddressPurpose, &a.Country, &a.Province,
			&a.City, &a.District, &a.Village, &a.PostalCode, &a.Address); err != nil {
			return err
		}
		if v, ok := index[vendorID]; ok {
			v.Addresses = append(v.Addresses, a)
		}
	}
	return rows.Err()
}

func attachBankAccounts(index map[int]*model.Vendor) error {
	rows, err := database.DB.Query(selectBankAccounts)
	if err != nil {
		return err
	}
	defer rows.Close()

	for rows.Next() {
		var vendorID int
		var b model.BankAccount
		if err := rows.Scan(&vendorID, &b.ID, &b.BankGroup, &b.Code3, &b.BankName, &b.AccountName,
			&b.AccountNo, &b.Currency, &b.Country, &b.SwiftCode, &b.BankBranch); err != nil {
			return err
		}
		if v, ok := index[vendorID]; ok {
			v.BankAccounts = append(v.BankAccounts, b)
		}
	}
	return rows.Err()
}

func attachDocuments(index map[int]*model.Vendor) error {
	rows, err := database.DB.Query(selectDocuments)
	if err != nil {
		return err
	}
	defer rows.Close()

	for rows.Next() {
		var vendorID int
		var d model.VendorDocument
		if err := rows.Scan(&vendorID, &d.ID, &d.DocType, &d.DocNumber, &d.FileName, &d.StoredName,
			&d.ValidFrom, &d.ValidTo, &d.UploadedAt, &d.MappingID, &d.KodeBoq,
			&d.BankAccountID, &d.BankLabel); err != nil {
			return err
		}
		if v, ok := index[vendorID]; ok {
			v.Documents = append(v.Documents, d)
		}
	}
	return rows.Err()
}
