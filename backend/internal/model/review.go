package model

// ================= Input dari form registrasi =================

type ContactInput struct {
	Name        string `json:"name"`
	ContactType string `json:"contact_type"` // Finance / Sales / Legal / Operational / Director
	Email       string `json:"email"`
	Phone       string `json:"phone"`
	Phone2      string `json:"phone2"`
}

type TaxMappingInput struct {
	PphReferenceID int    `json:"pph_reference_id" binding:"required"`
	KodeBoq        string `json:"kode_boq"`
	IsDefault      bool   `json:"is_default"`
}

type VendorInput struct {
	VendorName        string `json:"vendor_name" binding:"required"`
	RecordType        string `json:"record_type" binding:"required"` // Corporate / Individual
	VendorTaxCategory string `json:"vendor_tax_category"`            // dihitung otomatis bila kosong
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
	BankGroup         string `json:"bank_group"`
	BankName          string `json:"bank_name"`
	BankAccountName   string `json:"bank_account_name"`
	BankAccountNumber string `json:"bank_account_number"`
	BankCurrency      string `json:"bank_currency"`

	Contacts []ContactInput    `json:"contacts"`
	Mappings []TaxMappingInput `json:"mappings" binding:"required"`
}

// VendorUpdateInput = field yang bisa diedit staf JNE dari dashboard
// (data registrasi + kolom master ERP).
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

// VendorFixInput = perbaikan data oleh supplier setelah ada field yang ditolak.
// Key map memakai format FieldRef.Key, mis. "vendor.address", "contact.7.phone",
// "mapping.3.kode_boq".
type VendorFixInput struct {
	Fields map[string]string `json:"fields"`
}

// ================= Review per field =================

// FieldDetail = satu pasangan label–nilai untuk field yang isinya majemuk,
// mis. contact person atau objek pajak. Dipakai agar tampilannya bisa dibaca
// baris per baris, bukan sebagai satu kalimat panjang.
type FieldDetail struct {
	Label string `json:"label"`
	Value string `json:"value"`
}

// Tingkat peringatan otomatis pada sebuah field.
const (
	WarningDanger = "danger"  // sudah bermasalah, mis. dokumen kedaluwarsa
	WarningSoon   = "warning" // perlu diperhatikan, mis. hampir kedaluwarsa
)

// FieldRef = satu unit data registrasi yang ditampilkan ke reviewer.
//
//	Scope        menentukan role mana yang berhak memutuskannya (identity/tax/bank)
//	Value        ringkasan satu baris — dipakai di email dan daftar ringkas
//	Details      rincian label–nilai untuk ditampilkan di halaman verifikasi
//	FileName     stored_name dokumen, dipakai frontend untuk pratinjau berkas
//	Warning      peringatan otomatis yang dihitung server (mis. masa berlaku habis)
//	System       true = nilainya dihitung sistem, bukan diisi supplier
//
// Field bertanda System tetap ditampilkan sebagai informasi, tetapi TIDAK bisa
// dan tidak perlu diputuskan reviewer — tidak ada yang perlu diverifikasi dari
// nilai yang dihasilkan sistem sendiri.
type FieldRef struct {
	Key          string        `json:"key"`
	Group        string        `json:"group"`
	Scope        string        `json:"scope"`
	Label        string        `json:"label"`
	Value        string        `json:"value"`
	Details      []FieldDetail `json:"details,omitempty"`
	FileName     string        `json:"file_name,omitempty"`
	WarningLevel string        `json:"warning_level,omitempty"`
	Warning      string        `json:"warning,omitempty"`
	System       bool          `json:"system,omitempty"`
	SystemNote   string        `json:"system_note,omitempty"`
}

// Decidable menjawab apakah field ini perlu keputusan reviewer.
func (f FieldRef) Decidable() bool { return !f.System }

// DecidableFields menyaring field yang perlu diputuskan reviewer.
func DecidableFields(fields []FieldRef) []FieldRef {
	out := make([]FieldRef, 0, len(fields))
	for _, f := range fields {
		if f.Decidable() {
			out = append(out, f)
		}
	}
	return out
}

// ReviewSignoff = penanda satu role sudah menyelesaikan bagiannya.
type ReviewSignoff struct {
	Role         string `json:"role"`
	RoleLabel    string `json:"role_label"`
	Reviewer     string `json:"reviewer"`
	HasRejection bool   `json:"has_rejection"`
	SignedAt     string `json:"signed_at"`
}

// RoleProgress merangkum status satu role untuk ditampilkan di panel review.
type RoleProgress struct {
	Role       string   `json:"role"`
	RoleLabel  string   `json:"role_label"`
	Scopes     []string `json:"scopes"`
	ScopeLabel string   `json:"scope_label"`
	Total      int      `json:"total"`    // jumlah field yang jadi tanggung jawabnya
	Decided    int      `json:"decided"`  // yang sudah diputuskan
	Rejected   int      `json:"rejected"` // yang ditolak
	Done       bool     `json:"done"`     // sudah mengunci keputusan
	Reviewer   string   `json:"reviewer"`
	SignedAt   string   `json:"signed_at"`
}

// FieldReview = keputusan satu stage terhadap satu field.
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

// RejectedField dipakai untuk menyusun isi email penolakan ke supplier.
type RejectedField struct {
	Group string `json:"group"`
	Label string `json:"label"`
	Note  string `json:"note"`
}
