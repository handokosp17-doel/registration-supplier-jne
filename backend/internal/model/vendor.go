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
	// KodeBoq = CONTOH Kode Bukti Potong Pajak / Kode Pajak BOQ untuk objek
	// pajak ini, dari Masterfile PPh. Hanya ditampilkan sebagai contoh di
	// samping isian; kode sebenarnya diketik supplier (TaxMapping.KodeBoq).
	KodeBoq string `json:"kode_boq"`
	// Active=false: tidak lagi ditawarkan ke supplier baru, tetapi registrasi
	// lama yang menunjuk baris ini tetap terbaca lengkap.
	Active bool `json:"active"`
}

// VendorAddress = satu alamat TAMBAHAN supplier — kantor lain atas nama
// perusahaan yang sama, mis. alamat penagihan yang berbeda dari alamat kirim
// PO (Data Model 2026-12: alamat Multiple + Peruntukan Alamat).
//
// Alamat Utama sengaja TIDAK disimpan di sini: ia tetap kolom-kolom tabel
// vendors (address_type, address, country, ...), sehingga email, ringkasan,
// sheet Vendor Master, dan seluruh jalur perbaikan yang sudah ada tidak
// berubah. Tabel ini hanya memuat kartu #2 dan seterusnya.
type VendorAddress struct {
	ID             int    `json:"id"`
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
	// Department dan JobTitle: kode dari dropdown department / job_title.
	// Kosong untuk kontak lama atau yang tidak mengisinya.
	Department string `json:"department"`
	JobTitle   string `json:"job_title"`
}

// SpecialProvision = Sertifikat Khusus yang bisa menempel pada objek pajak apa
// pun dan menggantikan tarifnya.
type SpecialProvision struct {
	ID               int      `json:"id"`
	Code             string   `json:"code"`
	Label            string   `json:"label"`
	Rate             *float64 `json:"rate"`
	PphCategory      string   `json:"pph_category"`
	RequiredDoc      string   `json:"required_doc"`
	RequiresValidity bool     `json:"requires_validity"`
	// AppliesTo kosong = semua supplier; "Individual" = hanya perorangan.
	AppliesTo string `json:"applies_to"`
	SortOrder int    `json:"sort_order"`
	Active    bool   `json:"active"`
	// KodeBoq = kode bukti potong yang berlaku bila sertifikat ini dipakai.
	// Kosong = ikut kode objek pajaknya (mis. SKB); "-" = tidak ada bukti potong.
	KodeBoq string `json:"kode_boq"`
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
	// RequiresValidity: dokumen yang dituntut RequiredDoc wajib bermasa berlaku.
	RequiresValidity bool   `json:"requires_validity"`
	KodeBoq          string `json:"kode_boq"`
	IsDefault        bool   `json:"is_default"`
	// Note = keterangan bebas supplier, wajib bila objek pajaknya "Lain-lain".
	// Kosong untuk objek pajak yang namanya sudah menjelaskan dirinya sendiri.
	Note string `json:"note"`

	// Tarif & Kategori PPh khusus untuk objek pajak vendor INI saja, diisi tim
	// internal. nil / "" berarti ikut tabel referensi (Rate & PphCategory di
	// atas). Rate & PphCategory tetap berisi nilai tabel supaya layar bisa
	// menunjukkan "1,5% — tabel 2%".
	RateOverride        *float64 `json:"rate_override"`
	PphCategoryOverride string   `json:"pph_category_override"`

	// Sertifikat Khusus yang dipilih supplier untuk objek pajak ini, bila ada.
	// Tarifnya menggantikan Rate di atas — itulah gunanya Sertifikat Khusus.
	ProvisionID       *int     `json:"special_provision_id"`
	ProvisionLabel    string   `json:"special_provision_label"`
	ProvisionRate     *float64 `json:"special_provision_rate"`
	ProvisionDoc      string   `json:"special_provision_doc"`
	ProvisionValidity bool     `json:"special_provision_requires_validity"`
}

// EffectiveRate mengembalikan tarif yang benar-benar berlaku.
//
// Sertifikat Khusus ada justru untuk mengubah tarif, jadi tarif objek pajaknya
// tidak boleh dipakai begitu saja di mana pun. Fungsi ini satu-satunya jawaban
// atas "berapa tarifnya" supaya panel verifikasi, export, dan ringkasan tidak
// bisa berbeda.
//
// Urutannya: tarif khusus vendor → Sertifikat Khusus → tabel referensi. Tarif
// khusus paling atas karena ia keputusan paling spesifik — ditetapkan tim
// internal untuk objek pajak vendor ini saja, sesudah Sertifikat Khususnya pun
// sudah terlihat.
func (m TaxMapping) EffectiveRate() *float64 {
	if m.RateOverride != nil {
		return m.RateOverride
	}
	if m.ProvisionID != nil {
		return m.ProvisionRate
	}
	return m.Rate
}

// EffectivePphCategory = kategori PPh yang benar-benar berlaku: khusus bila
// ada, kalau tidak ikut tabel.
func (m TaxMapping) EffectivePphCategory() string {
	if m.PphCategoryOverride != "" {
		return m.PphCategoryOverride
	}
	return m.PphCategory
}

// HasCustomTax menjawab apakah objek pajak ini menyimpang dari tabel — dipakai
// panel verifikasi untuk menandainya, supaya tim pajak melihatnya.
func (m TaxMapping) HasCustomTax() bool {
	return m.RateOverride != nil || m.PphCategoryOverride != ""
}

// BankAccount = satu rekening bank milik vendor.
//
// Vendor boleh punya berapa pun rekening, tanpa batas atas. Rekening pertama
// adalah rekening utama: ia yang disalin ke kolom bank_* di tabel vendors dan
// yang ikut ke sheet Vendor Master, sama seperti kontak pertama.
type BankAccount struct {
	ID          int    `json:"id"`
	BankGroup   string `json:"bank_group"`
	Code3       string `json:"bank_code3"` // singkatan bank, sumber 3 huruf Nama Bank
	BankName    string `json:"bank_name"`  // "@@@_#####", disusun otomatis
	AccountName string `json:"bank_account_name"`
	AccountNo   string `json:"bank_account_number"`
	Currency    string `json:"bank_currency"`
	Country     string `json:"bank_country"`
	// SwiftCode = kode SWIFT/BIC bank, 8 atau 11 karakter (mis. CENAIDJA).
	SwiftCode  string `json:"bank_swift_code"`
	BankBranch string `json:"bank_branch"`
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
	// BankAccountID terisi untuk buku rekening / rekening koran: dokumen itu
	// membuktikan satu rekening tertentu, bukan vendornya secara umum.
	BankAccountID *int   `json:"bank_account_id"`
	BankLabel     string `json:"bank_label"` // denormalisasi untuk tampilan

	// Aturan tanggal dokumen ini menurut data vendornya SEKARANG (objek pajak
	// bisa mewajibkan masa berlaku), dihitung saat dimuat — bukan disimpan.
	// Layar ganti berkas memakainya supaya kolom tanggal yang wajib tampil
	// dan bertanda wajib, bukan baru ketahuan saat server menolak.
	ValidFromRequired bool `json:"valid_from_required,omitempty"`
	ValidToRequired   bool `json:"valid_to_required,omitempty"`
	// AnchorKey = key data yang dibuktikan dokumen ini (vendor.npwp_address,
	// vendor.pkp_status, mapping.<id>, bank.<id>), "" bila berdiri sendiri.
	// Halaman perbaikan supplier menaruh dokumennya tepat di bawah data itu.
	AnchorKey string `json:"anchor_key,omitempty"`
}

// Vendor = satu registrasi supplier beserta seluruh data turunannya.
type Vendor struct {
	ID                int    `json:"id"`
	RegistrationNo    string `json:"registration_no"`
	VendorName        string `json:"vendor_name"`
	RecordType        string `json:"record_type"`
	VendorTaxCategory string `json:"vendor_tax_category"`
	AddressType       string `json:"address_type"`
	// AddressPurpose = Peruntukan Alamat Utama (Main Office, Billing Office,
	// ...). Opsional. Alamat tambahan membawa peruntukannya sendiri.
	AddressPurpose string `json:"address_purpose"`
	Address        string `json:"address"`
	// Country: kode ISO 3166-1 alpha-2. Menentukan apakah kolom wilayah di
	// bawah dipilih dari daftar (Indonesia) atau diketik bebas (negara lain).
	Country        string `json:"country"`
	Province       string `json:"province"`
	City           string `json:"city"`
	District       string `json:"district"`
	Village        string `json:"village"`
	PostalCode     string `json:"postal_code"`
	ContactName    string `json:"contact_name"`
	ContactType    string `json:"contact_type"`
	Email          string `json:"email"`
	Phone          string `json:"phone"`
	Mobile         string `json:"mobile"`
	Fax            string `json:"fax"`
	PrimaryContact string `json:"primary_contact"`
	// BusinessCategory = kategori bidang usaha utama (daftar business_category).
	BusinessCategory string `json:"business_category"`
	// WebURL = situs web resmi perusahaan; kosong bila tidak ada.
	WebURL      string `json:"web_url"`
	NpwpName    string `json:"npwp_name"`
	NpwpAddress string `json:"npwp_address"`
	// Npwp16: NPWP 16 digit wajib pajaknya. Untuk vendor luar negeri kolom ini
	// menampung Tax Identification Number (TIN) negaranya — nomor yang sama
	// fungsinya, hanya penerbitnya berbeda.
	Npwp16 string `json:"npwp_16"`
	// NpwpNitku: NITKU 22 digit, nomor identitas tempat kegiatan usaha. Kosong
	// bila supplier tidak punya cabang/unit terdaftar, dan selalu kosong untuk
	// vendor luar negeri.
	NpwpNitku         string `json:"npwp_nitku"`
	PkpStatus         string `json:"pkp_status"`
	PaymentMethod     string `json:"payment_method"`
	BankName          string `json:"bank_name"`
	BankAccountName   string `json:"bank_account_name"`
	BankAccountNumber string `json:"bank_account_number"`
	BankCurrency      string `json:"bank_currency"`
	// BankCountry: negara tempat rekeningnya dibuka, kode ISO 3166-1 alpha-2.
	// Tidak selalu sama dengan negara supplier.
	BankCountry string `json:"bank_country"`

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
	// FirstSubmittedAt = pengajuan PERTAMA; tidak ikut berubah saat kirim
	// ulang, berbeda dari SubmittedAt yang selalu pengajuan terakhir.
	FirstSubmittedAt *string `json:"first_submitted_at"`
	ReviewedAt       *string `json:"reviewed_at"`
	// FirstApprovedAt = PERTAMA KALI disetujui penuh; dasar Aging Supplier.
	// Tidak ikut kosong saat registrasi kembali diverifikasi.
	FirstApprovedAt *string `json:"first_approved_at"`

	// Masa berlaku data, ditetapkan Procurement setelah registrasi disetujui.
	//
	// Nil berarti BELUM ditetapkan, bukan berlaku selamanya. Dashboard perlu
	// membedakan keduanya: yang belum ditetapkan adalah pekerjaan yang belum
	// selesai, sedangkan yang sudah ditetapkan adalah data yang sedang berjalan.
	// Vendor yang masuk lewat impor massal master data, bukan pendaftaran
	// supplier. Statusnya "approved" tanpa satu pun tim pernah memeriksanya —
	// dan itu harus terbaca, bukan disamarkan.
	ImportedBy string  `json:"imported_by"`
	ImportedAt *string `json:"imported_at"`

	ValidUntil    *string `json:"valid_until"`
	ValiditySetBy string  `json:"validity_set_by"`
	ValiditySetAt *string `json:"validity_set_at"`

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

	// InternalEditPending = true bila registrasi ini punya usulan edit dari tim
	// internal yang masih menunggu Head Department. Dipisah dari
	// EditRequestStatus (yang dari supplier) supaya dashboard bisa menyaring
	// keduanya sendiri-sendiri. Hanya diisi di endpoint staf.
	InternalEditPending bool `json:"internal_edit_pending,omitempty"`

	// MissingDocsCount = jumlah dokumen wajib yang belum diunggah untuk vendor
	// hasil input internal yang masih berstatus submitted. Selama > 0,
	// Procurement belum selesai dan Tax/Treasury belum dapat memverifikasi.
	// Hanya diisi di endpoint staf.
	MissingDocsCount int `json:"missing_docs_count,omitempty"`

	CreatedAt string    `json:"created_at"`
	Contacts  []Contact `json:"contacts"`
	// Addresses = alamat TAMBAHAN (kartu #2 dst.). Alamat Utama tetap di kolom
	// vendor di atas; lihat VendorAddress.
	Addresses    []VendorAddress  `json:"addresses"`
	Mappings     []TaxMapping     `json:"mappings"`
	BankAccounts []BankAccount    `json:"bank_accounts"`
	Documents    []VendorDocument `json:"documents"`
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
