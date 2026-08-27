package model

// Struktur data registrasi supplier. Package ini hanya berisi tipe data —
// tidak ada query maupun handler, supaya bisa dipakai semua package lain.

// PphReference = baris tabel referensi tarif PPh (master, hasil seed).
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

// Contact = contact person yang tersimpan (mapping per vendor).
//
// Name adalah gabungan FirstName dan LastName, disimpan ikut supaya pembaca
// lama — export ke ERP, isi email, ringkasan satu baris — tidak perlu merakit
// sendiri. Ia hanya ditulis lewat ContactFullName di package vendor; tidak ada
// jalur lain yang boleh mengisinya, supaya tidak pernah berbeda dari isian
// depan/belakangnya.
type Contact struct {
	ID          int    `json:"id"`
	FirstName   string `json:"first_name"`
	LastName    string `json:"last_name"`
	Name        string `json:"name"`
	ContactType string `json:"contact_type"`
	Email       string `json:"email"`
	Phone       string `json:"phone"`
	Phone2      string `json:"phone2"`
}

// TaxMapping = satu objek pajak milik vendor, sudah digabung dengan data referensinya.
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

// VendorDocument = satu dokumen yang diupload.
// ValidFrom/ValidTo adalah rentang berlaku dokumen tersebut — validitas melekat
// pada dokumennya, bukan pada objek pajak yang mereferensikannya.
// MappingID terisi bila dokumen terikat ke satu objek pajak/BOQ (Surat PKS /
// Surat Penawaran Harga); KodeBoq adalah denormalisasi untuk tampilan.
type VendorDocument struct {
	ID         int     `json:"id"`
	DocType    string  `json:"doc_type"`
	DocNumber  string  `json:"doc_number"`
	FileName   string  `json:"file_name"`
	StoredName string  `json:"stored_name"`
	ValidFrom  *string `json:"valid_from"`
	ValidTo    *string `json:"valid_to"`
	UploadedAt string  `json:"uploaded_at"`
	MappingID  *int    `json:"mapping_id"`
	KodeBoq    string  `json:"kode_boq"`
}

// Vendor = satu registrasi supplier beserta seluruh data turunannya.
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
	District          string `json:"district"`
	Village           string `json:"village"`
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

	// Kolom master-only: tidak ada di form registrasi, diisi manual di master data
	// (mis. oleh Procurement/Tax/Treasury saat staging ke ERP).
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

	// Alur persetujuan (lihat package workflow).
	Status      string  `json:"status"`
	ReviewStage int     `json:"review_stage"` // jumlah bagian yang sudah dikunci
	Revision    int     `json:"revision"`     // 0 = kiriman pertama, 1 = perbaikan ke-1, dst.
	OwnerUserID *int    `json:"owner_user_id"`
	OwnerEmail  string  `json:"owner_email"`
	SubmittedAt *string `json:"submitted_at"`
	ReviewedAt  *string `json:"reviewed_at"`

	// Teams hanya diisi untuk endpoint staf (lihat vendor.AttachTeamStatus).
	// Sengaja tidak pernah dikirim ke supplier — nama reviewer internal bukan
	// urusan mereka.
	Teams []TeamStatus `json:"teams,omitempty"`

	// EditRequestStatus terisi "pending" bila registrasi ini punya permintaan
	// ubah data yang belum diputuskan.
	//
	// Statusnya sendiri tetap "approved" — datanya memang masih berlaku. Yang
	// menggantung adalah usulan perubahannya, dan itu keadaan yang berbeda:
	// dashboard perlu membedakannya supaya permintaan yang menunggu tidak
	// tersamar di antara ratusan registrasi yang sudah selesai.
	EditRequestStatus string `json:"edit_request_status,omitempty"`

	CreatedAt string           `json:"created_at"`
	Contacts  []Contact        `json:"contacts"`
	Mappings  []TaxMapping     `json:"mappings"`
	Documents []VendorDocument `json:"documents"`
}

// TeamStatus merangkum posisi satu tim verifikator terhadap satu registrasi,
// untuk ditampilkan di kolom Status pada daftar dashboard.
type TeamStatus struct {
	Role      string `json:"role"`
	RoleLabel string `json:"role_label"`
	Done      bool   `json:"done"`
	// Reviewer terisi bila Done — username yang menyelesaikan bagian ini.
	Reviewer     string `json:"reviewer,omitempty"`
	SignedAt     string `json:"signed_at,omitempty"`
	HasRejection bool   `json:"has_rejection"`
}
