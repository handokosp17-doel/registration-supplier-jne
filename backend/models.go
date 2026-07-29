package main

type PphReference struct {
	ID               int      `json:"id"`
	TaxCategory      string   `json:"tax_category"`
	ObjectCategory   string   `json:"object_category"`
	ObjectType       string   `json:"object_type"`
	Qualification    string   `json:"qualification"`
	Rate             *float64 `json:"rate"`
	RateNote         string   `json:"rate_note"`
	PphCategory      string   `json:"pph_category"`
	RequiredDoc      string   `json:"required_doc"`
	RequiresValidity bool     `json:"requires_validity"`
}

type TaxMappingInput struct {
	PphReferenceID int    `json:"pph_reference_id" binding:"required"`
	KodeBoq        string `json:"kode_boq"`
	IsDefault      bool   `json:"is_default"`
}

// ContactInput = satu contact person yang dikirim dari form registrasi.
type ContactInput struct {
	Name        string `json:"name"`
	ContactType string `json:"contact_type"` // Finance / Sales / Legal / Operational / Director
	Email       string `json:"email"`
	Phone       string `json:"phone"`
	Phone2      string `json:"phone2"` // No. HP 2 (opsional)
}

// Contact = contact person yang tersimpan (mapping per vendor).
type Contact struct {
	ID          int    `json:"id"`
	Name        string `json:"name"`
	ContactType string `json:"contact_type"`
	Email       string `json:"email"`
	Phone       string `json:"phone"`
	Phone2      string `json:"phone2"`
}

type VendorInput struct {
	VendorName        string `json:"vendor_name" binding:"required"`
	RecordType        string `json:"record_type" binding:"required"` // Corporate / Individual
	VendorTaxCategory string `json:"vendor_tax_category"`            // opsional: dihitung otomatis dari tax mapping jika kosong
	AddressType       string `json:"address_type"`
	Address           string `json:"address"`
	Province          string `json:"province"`
	City              string `json:"city"`
	PostalCode        string `json:"postal_code"`
	ContactName       string `json:"contact_name"`
	ContactType       string `json:"contact_type"`
	Email             string `json:"email"`
	Phone             string `json:"phone"`
	Mobile            string `json:"mobile"`
	Fax               string `json:"fax"`
	PrimaryContact    string `json:"primary_contact"`
	NpwpName          string `json:"npwp_name"`
	NpwpAddress       string `json:"npwp_address"`
	NpwpNitku         string `json:"npwp_nitku"`
	PkpStatus         string `json:"pkp_status"`
	PaymentMethod     string `json:"payment_method"`
	BankGroup         string `json:"bank_group"` // bank terpilih (Bank Grup)
	BankName          string `json:"bank_name"`  // "Nama Bank" otomatis, mis. BCA_54321
	BankAccountName   string `json:"bank_account_name"`
	BankAccountNumber string `json:"bank_account_number"`
	BankCurrency      string `json:"bank_currency"`

	Contacts []ContactInput    `json:"contacts"` // 1-3 contact person
	Mappings []TaxMappingInput `json:"mappings" binding:"required"`
}

// VendorUpdateInput = field yang bisa diedit dari dashboard (data registrasi + kolom master ERP).
type VendorUpdateInput struct {
	VendorName        string `json:"vendor_name"`
	RecordType        string `json:"record_type"`
	AddressType       string `json:"address_type"`
	Address           string `json:"address"`
	Province          string `json:"province"`
	City              string `json:"city"`
	PostalCode        string `json:"postal_code"`
	ContactName       string `json:"contact_name"`
	ContactType       string `json:"contact_type"`
	Email             string `json:"email"`
	Phone             string `json:"phone"`
	Mobile            string `json:"mobile"`
	Fax               string `json:"fax"`
	PrimaryContact    string `json:"primary_contact"`
	NpwpName          string `json:"npwp_name"`
	NpwpAddress       string `json:"npwp_address"`
	NpwpNitku         string `json:"npwp_nitku"`
	PkpStatus         string `json:"pkp_status"`
	PaymentMethod     string `json:"payment_method"`
	BankName          string `json:"bank_name"`
	BankAccountName   string `json:"bank_account_name"`
	BankAccountNumber string `json:"bank_account_number"`
	BankCurrency      string `json:"bank_currency"`
	// Master-only (ERP)
	VendorCode           string `json:"vendor_code"`
	VendorGroup          string `json:"vendor_group"`
	BusinessRelationship string `json:"business_relationship"`
	BusinessUnit         string `json:"business_unit"`
	SalesTaxGroup        string `json:"sales_tax_group"`
	PaymentTerms         string `json:"payment_terms"`
	PayGroup             string `json:"pay_group"`
	BankGroup            string `json:"bank_group"`
	BankDescription      string `json:"bank_description"`
	BankCode             string `json:"bank_code"`
}

type TaxMapping struct {
	ID             int      `json:"id"`
	PphReferenceID int      `json:"pph_reference_id"`
	TaxCategory    string   `json:"tax_category"`
	ObjectCategory string   `json:"object_category"`
	ObjectType     string   `json:"object_type"`
	Qualification  string   `json:"qualification"`
	Rate           *float64 `json:"rate"`
	RateNote       string   `json:"rate_note"`
	PphCategory    string   `json:"pph_category"`
	RequiredDoc    string   `json:"required_doc"`
	KodeBoq        string   `json:"kode_boq"`
	IsDefault      bool     `json:"is_default"`
}

// VendorDocument merepresentasikan satu dokumen yang diupload untuk vendor.
// ValidFrom/ValidTo adalah rentang berlaku dokumen tsb (mis. NIB Valid From - NIB Valid To),
// dipindahkan ke sini dari level tax mapping karena validitas memang melekat pada dokumennya,
// bukan pada pajak yang mereferensikannya.
type VendorDocument struct {
	ID         int     `json:"id"`
	DocType    string  `json:"doc_type"`
	DocNumber  string  `json:"doc_number"`
	FileName   string  `json:"file_name"`
	StoredName string  `json:"stored_name"`
	ValidFrom  *string `json:"valid_from"`
	ValidTo    *string `json:"valid_to"`
	UploadedAt string  `json:"uploaded_at"`
	// MappingID terisi bila dokumen terikat ke satu objek pajak/BOQ
	// (Surat PKS / Surat Penawaran Harga). KodeBoq = denormalisasi untuk tampilan.
	MappingID *int   `json:"mapping_id"`
	KodeBoq   string `json:"kode_boq"`
}

type Vendor struct {
	ID                int    `json:"id"`
	RegistrationNo    string `json:"registration_no"`
	VendorName        string `json:"vendor_name"`
	RecordType        string `json:"record_type"`
	VendorTaxCategory string `json:"vendor_tax_category"`
	AddressType       string `json:"address_type"`
	Address           string `json:"address"`
	Province          string `json:"province"`
	City              string `json:"city"`
	PostalCode        string `json:"postal_code"`
	ContactName       string `json:"contact_name"`
	ContactType       string `json:"contact_type"`
	Email             string `json:"email"`
	Phone             string `json:"phone"`
	Mobile            string `json:"mobile"`
	Fax               string `json:"fax"`
	PrimaryContact    string `json:"primary_contact"`
	NpwpName          string `json:"npwp_name"`
	NpwpAddress       string `json:"npwp_address"`
	NpwpNitku         string `json:"npwp_nitku"`
	PkpStatus         string `json:"pkp_status"`
	PaymentMethod     string `json:"payment_method"`
	BankName          string `json:"bank_name"`
	BankAccountName   string `json:"bank_account_name"`
	BankAccountNumber string `json:"bank_account_number"`
	BankCurrency      string `json:"bank_currency"`

	// Master-only fields: tidak ada di form registrasi vendor, diisi manual di master data
	// (mis. oleh Procurement/Tax/Finance saat staging ke ERP).
	VendorCode           string `json:"vendor_code"`
	VendorGroup          string `json:"vendor_group"`
	BusinessRelationship string `json:"business_relationship"`
	BusinessUnit         string `json:"business_unit"`
	SalesTaxGroup        string `json:"sales_tax_group"`
	PaymentTerms         string `json:"payment_terms"`
	PayGroup             string `json:"pay_group"`
	BankGroup            string `json:"bank_group"`
	BankDescription      string `json:"bank_description"`
	BankCode             string `json:"bank_code"`

	// Alur persetujuan
	Status       string  `json:"status"`        // draft | submitted | approved | rejected
	ReviewStage  int     `json:"review_stage"`  // indeks stage yang sedang menunggu keputusan
	OwnerUserID  *int    `json:"owner_user_id"` // vendor_users.id pemilik registrasi
	OwnerEmail   string  `json:"owner_email"`
	SubmittedAt  *string `json:"submitted_at"`
	ReviewedAt   *string `json:"reviewed_at"`

	CreatedAt string           `json:"created_at"`
	Contacts  []Contact        `json:"contacts"`
	Mappings  []TaxMapping     `json:"mappings"`
	Documents []VendorDocument `json:"documents"`
}

// ================= Akun supplier (login Google) =================

type VendorUser struct {
	ID        int    `json:"id"`
	Email     string `json:"email"`
	Name      string `json:"name"`
	Picture   string `json:"picture"`
	CreatedAt string `json:"created_at"`
}

// ================= Review per field =================

// FieldRef = satu unit yang bisa di-approve/reject oleh reviewer.
// FileName terisi hanya untuk dokumen (dipakai frontend untuk link preview).
type FieldRef struct {
	Key      string `json:"key"`
	Group    string `json:"group"`
	Label    string `json:"label"`
	Value    string `json:"value"`
	FileName string `json:"file_name,omitempty"`
}

type FieldReview struct {
	Stage     int    `json:"stage"`
	Role      string `json:"role"`
	FieldKey  string `json:"field_key"`
	Status    string `json:"status"` // approved | rejected
	Note      string `json:"note"`
	Reviewer  string `json:"reviewer"`
	UpdatedAt string `json:"updated_at"`
}

type ReviewDecisionInput struct {
	FieldKey string `json:"field_key" binding:"required"`
	Status   string `json:"status" binding:"required"`
	Note     string `json:"note"`
}

type ReviewSubmitInput struct {
	Action    string                `json:"action"` // save | submit
	Decisions []ReviewDecisionInput `json:"decisions"`
}

// VendorFixInput = perbaikan data oleh supplier setelah ada field yang direject.
// Key map memakai format yang sama dengan FieldRef.Key, mis. "vendor.address",
// "contact.7.phone", "mapping.3.kode_boq".
type VendorFixInput struct {
	Fields map[string]string `json:"fields"`
}

// RejectedField dipakai untuk isi email penolakan ke supplier.
type RejectedField struct {
	Group string `json:"group"`
	Label string `json:"label"`
	Note  string `json:"note"`
}
