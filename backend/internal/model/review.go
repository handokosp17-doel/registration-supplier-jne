package model

// ================= Input dari form registrasi =================

type ContactInput struct {
	FirstName   string `json:"first_name"`
	LastName    string `json:"last_name"`
	ContactType string `json:"contact_type"` // Owner / Finance / Sales / Marketing / Legal / Operational / Director
	Email       string `json:"email"`
	Phone       string `json:"phone"`
	Phone2      string `json:"phone2"`
	Department  string `json:"department"` // kode dropdown atau teks bebas saat memilih Other
	JobTitle    string `json:"job_title"`  // kode dropdown atau teks bebas saat memilih Other
}

// BankAccountInput = satu rekening yang dikirim formulir registrasi.
// AddressInput = satu alamat tambahan yang dikirim form registrasi.
type AddressInput struct {
	AddressType    string `json:"address_type"`
	AddressPurpose string `json:"address_purpose"`
	Country        string `json:"country"`
	Province       string `json:"province"`
	City           string `json:"city"`
	District       string `json:"district"`
	Village        string `json:"village"`
	PostalCode     string `json:"postal_code"`
	Address        string `json:"address"`
}

type BankAccountInput struct {
	BankGroup   string `json:"bank_group"`
	Code3       string `json:"bank_code3"`
	BankName    string `json:"bank_name"`
	AccountName string `json:"bank_account_name"`
	AccountNo   string `json:"bank_account_number"`
	Currency    string `json:"bank_currency"`
	Country     string `json:"bank_country"`
	SwiftCode   string `json:"bank_swift_code"`
	BankBranch  string `json:"bank_branch"`
}

type TaxMappingInput struct {
	PphReferenceID int    `json:"pph_reference_id" binding:"required"`
	KodeBoq        string `json:"kode_boq"`
	IsDefault      bool   `json:"is_default"`
	// 0 = tidak ada Sertifikat Khusus, tarifnya normal.
	SpecialProvisionID int `json:"special_provision_id"`
	// Keterangan bebas; wajib bila objek pajaknya bernama "Lain-lain".
	Note string `json:"note"`
}

type VendorInput struct {
	VendorName        string `json:"vendor_name" binding:"required"`
	RecordType        string `json:"record_type" binding:"required"` // Corporate / Individual
	VendorTaxCategory string `json:"vendor_tax_category"`            // dihitung otomatis bila kosong
	AddressType       string `json:"address_type"`
	AddressPurpose    string `json:"address_purpose"`
	Address           string `json:"address"`
	Country           string `json:"country"`
	Province          string `json:"province"`
	City              string `json:"city"`
	District          string `json:"district"` // kecamatan
	Village           string `json:"village"`  // kelurahan/desa
	PostalCode        string `json:"postal_code"`
	ContactName       string `json:"contact_name"`
	ContactType       string `json:"contact_type"`
	Email             string `json:"email"`
	Phone             string `json:"phone"`
	Mobile            string `json:"mobile"`
	Fax               string `json:"fax"`
	PrimaryContact    string `json:"primary_contact"`
	BusinessCategory  string `json:"business_category"`
	WebURL            string `json:"web_url"`
	NpwpName          string `json:"npwp_name"`
	NpwpAddress       string `json:"npwp_address"`
	Npwp16            string `json:"npwp_16"`
	NpwpNitku         string `json:"npwp_nitku"`
	PkpStatus         string `json:"pkp_status"`
	PaymentMethod     string `json:"payment_method"`
	BankGroup         string `json:"bank_group"`
	BankName          string `json:"bank_name"`
	BankAccountName   string `json:"bank_account_name"`
	BankAccountNumber string `json:"bank_account_number"`
	BankCurrency      string `json:"bank_currency"`
	BankCountry       string `json:"bank_country"`

	Contacts []ContactInput `json:"contacts"`
	// Addresses = alamat tambahan (kartu #2 dst.); Alamat Utama ada di kolom
	// address_* di atas. Boleh kosong.
	Addresses []AddressInput `json:"addresses"`
	// Mappings boleh kosong untuk vendor luar negeri: mereka tidak memilih objek
	// pajak sama sekali. Kewajibannya ditegakkan di handler, yang tahu negara
	// suppliernya — binding "required" di sini akan menolak keduanya.
	Mappings []TaxMappingInput `json:"mappings"`
	// BankAccounts boleh kosong: pembayaran tunai tidak punya rekening, dan
	// klien lama mengirim rekeningnya lewat kolom BankGroup/BankAccountNumber
	// di atas. Keduanya ditangani di handler.
	BankAccounts []BankAccountInput `json:"bank_accounts"`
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
	// Masked: tampilkan tersamar sampai pengguna menekan tombol lihat.
	Masked bool `json:"masked,omitempty"`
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

	// Empty menandai kolom opsional yang belum diisi, dan hanya pernah terisi
	// pada daftar untuk supplier. Reviewer tidak pernah menerimanya: tidak ada
	// yang bisa disetujui dari data yang belum ada.
	Empty      bool   `json:"empty,omitempty"`
	SystemNote string `json:"system_note,omitempty"`

	// OwnerKey menunjuk data yang dibuktikan sebuah dokumen: "bank.4" untuk
	// buku rekening, "mapping.7" untuk Surat PKS.
	//
	// Tanpa ini, "dokumen pendukung blok ini" hanya bisa dicocokkan lewat nama
	// jenisnya — dan begitu satu vendor punya tiga buku rekening, ketiganya
	// bernama sama sehingga mengubah satu rekening menyeret bukti dua rekening
	// lain yang tidak disentuh.
	OwnerKey string `json:"owner_key,omitempty"`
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

	// Columns menyempitkan penolakan ke kolom tertentu di dalam satu baris
	// majemuk — mis. hanya "bank_account_number" pada sebuah rekening.
	//
	// Kosong berarti seluruh baris. Itu perilaku lama, dan tetap benar untuk
	// field bernilai tunggal yang memang tidak punya kolom.
	Columns []string `json:"columns,omitempty"`

	// Locked = persetujuan yang dibawa dari putaran verifikasi sebelumnya.
	// Datanya tidak berubah sejak disetujui, jadi keputusannya tidak dibuka
	// lagi (lihat vendor.lockCarriedApprovals).
	Locked bool `json:"locked,omitempty"`
}

// FieldReviewEvent = satu keputusan yang pernah disimpan untuk sebuah field,
// termasuk yang sudah ditimpa keputusan berikutnya.
// FieldChange = satu kolom yang isinya berubah sejak field itu terakhir
// diputuskan (lihat review/changes.go).
type FieldChange struct {
	Label     string `json:"label"`
	OldValue  string `json:"old_value"`
	NewValue  string `json:"new_value"`
	Actor     string `json:"actor"`
	ChangedAt string `json:"changed_at"`
}

type FieldReviewEvent struct {
	Role      string   `json:"role"`
	RoleLabel string   `json:"role_label"`
	Status    string   `json:"status"`
	Note      string   `json:"note,omitempty"`
	Columns   []string `json:"columns,omitempty"`
	Reviewer  string   `json:"reviewer"`
	DecidedAt string   `json:"decided_at"`
}

type ReviewDecisionInput struct {
	FieldKey string `json:"field_key" binding:"required"`
	Status   string `json:"status" binding:"required"`
	Note     string `json:"note"`
	// Kolom yang benar-benar bermasalah. Hanya dipakai saat status "rejected",
	// dan hanya untuk baris majemuk (rekening, kontak). Lihat FieldReview.Columns.
	Columns []string `json:"columns"`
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
