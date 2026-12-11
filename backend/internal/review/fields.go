package review

// Daftar unit yang bisa di-approve/reject reviewer.
//
// Satu registrasi dipecah menjadi field-field bernama, dengan key yang stabil:
//
//	vendor.<kolom>  — kolom form registrasi
//	contact.<id>    — satu contact person
//	mapping.<id>    — satu objek pajak
//	document.<id>   — satu dokumen yang diunggah
//
// Setiap field membawa tiga hal:
//
//	Value   — ringkasan satu baris, dipakai di email penolakan
//	Details — rincian label–nilai, dipakai halaman verifikasi agar mudah dibaca
//	Warning — peringatan otomatis, mis. dokumen yang masa berlakunya habis
//
// Scope menentukan role mana yang berhak memutuskannya (lihat package workflow).
// Hanya field yang benar-benar diisi supplier yang masuk daftar, supaya reviewer
// tidak perlu mencentang data kosong.

import (
	"fmt"
	"math"
	"strings"
	"time"

	"backend/internal/model"
	"backend/internal/vendor"
	"backend/internal/workflow"
)

// Nama kelompok, dipakai sebagai judul bagian di panel review dan di email.
const (
	groupSupplier = "Data Supplier"
	groupContact  = "Contact Person"
	groupDocument = "Dokumen"
	groupTax      = "Pajak"
	groupMapping  = "Objek Pajak"
	groupBank     = "Pembayaran & Bank"
)

// Fields membangun daftar field yang bisa direview dari satu registrasi.
//
// Field kosong dilewati: reviewer tidak perlu memutuskan data yang tidak ada.
func Fields(v *model.Vendor) []model.FieldRef {
	return build(v, false)
}

// FieldsForSupplier sama, tetapi ikut menyertakan kolom OPSIONAL yang masih
// kosong, ditandai Empty.
//
// Alasannya: kolom yang dilewati saat mendaftar — Fax, NITKU, No. HP 2 — tidak
// pernah muncul lagi di portal supplier, sehingga tidak ada jalan untuk
// melengkapinya belakangan. Yang hilang bukan tampilannya melainkan
// kemampuannya: data yang sah dan diminta tim internal jadi tidak bisa
// ditambahkan sama sekali.
//
// Hanya sisi supplier yang menerimanya. Panel verifikasi tetap bersih, karena
// "belum diisi" bukan sesuatu yang bisa disetujui atau ditolak.
func FieldsForSupplier(v *model.Vendor) []model.FieldRef {
	return build(v, true)
}

func build(v *model.Vendor, withEmpty bool) []model.FieldRef {
	b := &fieldBuilder{out: make([]model.FieldRef, 0, 32), keepEmpty: withEmpty}
	buildInto(b, v)
	return b.out
}

func buildInto(b *fieldBuilder, v *model.Vendor) {
	b.section(groupSupplier, workflow.ScopeIdentity)
	b.add("vendor_name", "Nama Supplier", v.VendorName)
	b.add("record_type", "Tipe Supplier", v.RecordType)
	b.add("address_type", "Jenis Alamat", v.AddressType)
	b.addOptional("address_purpose", "Peruntukan Alamat", v.AddressPurpose)
	b.add("address", "Alamat Lengkap", v.Address)
	b.add("country", "Negara", v.Country)
	b.add("province", "Provinsi", v.Province)
	b.add("city", "Kota/Kabupaten", v.City)
	b.add("district", "Kecamatan", v.District)
	b.add("village", "Kelurahan/Desa", v.Village)
	b.add("postal_code", "Kode Pos", v.PostalCode)
	// Alamat tambahan: satu kartu per alamat, diputuskan sekali — seperti
	// rekening. Nomornya melanjutkan Alamat Utama (#1) di atas.
	for i, a := range v.Addresses {
		b.push(addressField(a, i))
	}
	b.add("email", "Email Perusahaan", v.Email)
	b.addOptional("fax", "Fax", v.Fax)

	b.add("business_category", "Kategori Bisnis", v.BusinessCategory)
	b.addOptional("web_url", "Web", v.WebURL)

	b.section(groupContact, workflow.ScopeIdentity)
	for i, ct := range v.Contacts {
		b.push(contactField(ct, i))
	}

	b.section(groupTax, workflow.ScopeTax)
	b.add("npwp_name", npwpNameLabel(v), v.NpwpName)
	b.add("npwp_16", npwpNumberLabel(v), v.Npwp16)
	b.add("npwp_nitku", "NITKU", v.NpwpNitku)
	b.add("npwp_address", npwpAddressLabel(v), v.NpwpAddress)
	b.add("pkp_status", "Status PKP", v.PkpStatus)
	// Vendor Tax Category sengaja TIDAK didaftarkan.
	//
	// Ia kolom turunan: dirangkum ulang dari objek pajak yang dipilih supplier
	// setiap kali objeknya berubah. Menampilkannya di daftar field berarti
	// menaruh sesuatu yang tidak bisa diputuskan verifikator dan tidak bisa
	// diubah supplier di antara hal-hal yang keduanya bisa — dan setiap baris
	// yang tidak menuntut tindakan membuat baris yang menuntutnya lebih sulit
	// dilihat. Nilainya tetap ada di kolom vendors dan tetap ikut ke export.

	b.section(groupMapping, workflow.ScopeTax)
	for i, m := range v.Mappings {
		b.push(mappingField(m, i, v.Documents))
	}

	// Pembayaran tunai tidak punya rekening, jadi daftarnya kosong dan yang
	// tersisa untuk Treasury hanyalah metode pembayarannya — dan itu memang yang
	// perlu mereka benarkan: bahwa supplier ini betul dibayar tunai.
	//
	// Metode pembayaran sengaja tetap field biasa yang harus diputuskan, bukan
	// field sistem. Ia dipilih supplier, bukan dihitung; dan bagian yang kosong
	// sama sekali akan menghilangkan jejak siapa yang pernah memeriksanya.
	b.section(groupBank, workflow.ScopeBank)
	b.add("payment_method", "Metode Pembayaran", v.PaymentMethod)
	for i, acc := range v.BankAccounts {
		b.push(bankAccountField(acc, i))
	}

	// Dokumen dikelompokkan menurut bidangnya, bukan ditumpuk jadi satu:
	// dokumen perpajakan diperiksa Tax, buku rekening diperiksa Treasury,
	// sisanya (identitas & legalitas usaha) diperiksa Procurement.
	for _, scope := range workflow.AllScopes {
		docs := documentsInScope(v.Documents, scope)
		if len(docs) == 0 {
			continue
		}
		b.section(documentGroupLabel(scope), scope)
		for _, d := range docs {
			b.push(documentField(d))
		}
	}
}

// ================= Penyusun tiap jenis field =================

func contactField(ct model.Contact, index int) model.FieldRef {
	label := fmt.Sprintf("Kontak #%d", index+1)
	if index == 0 {
		label += " (utama)"
	}

	details := detailList{}
	details.add("Nama Depan", ct.FirstName)
	details.add("Nama Belakang", ct.LastName)
	details.add("Tipe Kontak", ct.ContactType)
	details.add("Departemen", ct.Department)
	details.add("Jabatan", ct.JobTitle)
	// Nomor kontak tampil tersamar (0812•••••789) sampai tombol lihat ditekan.
	details.addMasked("Nomor Kontak 1", ct.Phone)
	details.addMasked("Nomor Kontak 2", ct.Phone2)
	// Email CP: email kerja PIC ini sendiri, terpisah dari Email Perusahaan.
	// Registrasi sebelum kolom ini ada tidak memilikinya; baris kosong tidak
	// ditampilkan (detailList.add melewatkannya).
	details.add("Email CP", ct.Email)

	return model.FieldRef{
		Key:     fmt.Sprintf("contact.%d", ct.ID),
		Label:   label,
		Value:   join(ct.Name, ct.ContactType, ct.Email, ct.Phone, ct.Phone2),
		Details: details,
	}
}

// addressField menyusun satu alamat tambahan menjadi satu field.
//
// index dihitung dari alamat tambahan pertama (0), tetapi labelnya mulai #2:
// Alamat Utama selalu #1, sama seperti kartunya di formulir.
func addressField(a model.VendorAddress, index int) model.FieldRef {
	details := detailList{}
	details.add("Jenis Alamat", a.AddressType)
	details.add("Peruntukan Alamat", a.AddressPurpose)
	details.add("Negara", a.Country)
	details.add("Provinsi", a.Province)
	details.add("Kota/Kabupaten", a.City)
	details.add("Kecamatan", a.District)
	details.add("Kelurahan/Desa", a.Village)
	details.add("Kode Pos", a.PostalCode)
	details.add("Alamat Lengkap", a.Address)

	return model.FieldRef{
		Key:     fmt.Sprintf("address.%d", a.ID),
		Label:   fmt.Sprintf("Alamat #%d", index+2),
		Value:   join(a.AddressType, a.AddressPurpose, a.Address, a.City, a.PostalCode),
		Details: details,
	}
}

// bankAccountField menyusun satu rekening menjadi satu field yang diputuskan
// sekali oleh Treasury.
//
// Satu kartu per rekening, bukan enam field terpisah per rekening: yang
// diperiksa Treasury adalah rekeningnya sebagai satu kesatuan — nama pemilik
// yang cocok dengan nomor yang cocok dengan banknya. Memecahnya berarti
// meminta enam keputusan untuk satu pertanyaan, dikali jumlah rekening.
// Nama kolom NPWP/TIN datang dari model, bukan dirumuskan ulang di sini.
//
// Kolomnya satu, artinya dua: NPWP untuk supplier Indonesia, TIN untuk yang di
// luar. Verifikator perlu tahu yang mana yang sedang dilihatnya — "NPWP 16
// Digit" berisi nomor Singapura hanya akan terbaca sebagai data salah. Form
// perbaikan supplier memerlukan jawaban yang sama persis, dan ia hidup di
// package vendor yang tidak bisa mengimpor package ini.
func npwpNameLabel(v *model.Vendor) string { return model.NpwpNameLabel(v.Country) }

func npwpAddressLabel(v *model.Vendor) string { return model.NpwpAddressLabel(v.Country) }

func npwpNumberLabel(v *model.Vendor) string { return model.NpwpNumberLabel(v.Country) }

func bankAccountField(acc model.BankAccount, index int) model.FieldRef {
	label := fmt.Sprintf("Rekening #%d", index+1)
	if index == 0 {
		label += " (utama)"
	}

	details := detailList{}
	details.add("Bank Grup", acc.BankGroup)
	details.add("Nama Pemilik Rekening", acc.AccountName)
	details.add("Nomor Rekening Bank", acc.AccountNo)
	details.add("Mata Uang", acc.Currency)
	details.add("Negara Bank", acc.Country)
	details.add("Swift Code", acc.SwiftCode)
	details.add("Cabang Bank", acc.BankBranch)
	details.add("Nama Bank", acc.BankName)

	return model.FieldRef{
		Key:     fmt.Sprintf("bank.%d", acc.ID),
		Label:   label,
		Value:   join(acc.BankGroup, acc.AccountNo, acc.AccountName, acc.Currency),
		Details: details,
	}
}

func mappingField(m model.TaxMapping, index int, docs []model.VendorDocument) model.FieldRef {
	label := fmt.Sprintf("Objek Pajak #%d", index+1)
	if m.KodeBoq != "" {
		label += " · BOQ " + m.KodeBoq
	}

	details := detailList{}
	details.add("Subjek Pajak Supplier", m.TaxCategory)
	details.add("Jenis Transaksi Pajak", m.ObjectCategory)
	details.add("Objek Pajak Supplier", m.ObjectType)
	details.add("Kualifikasi / Kondisi", m.Qualification)
	details.add("Tarif PPh", tarifTampil(m))
	details.add("Kategori PPh", kategoriTampil(m))
	details.add("Keterangan Objek Pajak", m.Note)
	details.add("Kode Bukti Potong Pajak / Kode Pajak BOQ", m.KodeBoq)
	details.add("Sertifikat Khusus", sertifikatTampil(m, docs))
	details.add("Dokumen Wajib", requiredDocOf(m))

	return model.FieldRef{
		Key:   fmt.Sprintf("mapping.%d", m.ID),
		Label: label,
		Value: join(m.TaxCategory, m.ObjectCategory, m.ObjectType, m.Qualification,
			tarifTampil(m)),
		Details: details,
	}
}

// tarifTampil menulis tarif yang berlaku, dan bila ia tarif khusus, tarif
// tabelnya ikut disebut: "1,5% (khusus · tabel 2%)".
//
// Tarif khusus yang tampil sendirian terlihat persis seperti tarif biasa, dan
// verifikator pajak tidak punya cara tahu bahwa angka itu menyimpang dari
// tabel — padahal justru itu yang harus ia nilai.
func tarifTampil(m model.TaxMapping) string {
	berlaku := FormatRate(m.EffectiveRate(), m.RateNote)
	if m.RateOverride == nil {
		return berlaku
	}
	return berlaku + " (khusus · tabel " + FormatRate(m.Rate, m.RateNote) + ")"
}

// certificateDocTypes = dokumen sertifikat pajak yang bisa dilampirkan
// supplier: SKET PP 23/55, SKB PPh 23, dan surat pernyataan software license.
var certificateDocTypes = map[string]bool{
	"SKET Legalisir KPP":                true,
	"SKB PPh 23 (Legalisir KPP)":        true,
	"Surat Pernyataan Software License": true,
}

// sertifikatTampil menulis Sertifikat Khusus objek pajak ini beserta dokumen
// sertifikat yang dilampirkan supplier: "SKET Legalisir KPP · KET-00435/... ·
// s.d. 2027-12-31".
//
// Sertifikat yang dilampirkan tidak mengubah tarif — tarifnya tetap tarif
// tabel (permintaan tim Tax, 2026-11-10). Tetapi verifikator pajak harus
// melihatnya di objek pajak yang ia periksa, bukan hanya di daftar dokumen
// jauh di bawah, supaya ia tahu supplier ini memegang sertifikat.
func sertifikatTampil(m model.TaxMapping, docs []model.VendorDocument) string {
	var bagian []string
	if m.ProvisionLabel != "" {
		bagian = append(bagian, m.ProvisionLabel)
	}
	for _, d := range docs {
		if !certificateDocTypes[d.DocType] {
			continue
		}
		s := d.DocType
		if n := strings.TrimSpace(d.DocNumber); n != "" {
			s += " · " + n
		}
		if to := derefDate(d.ValidTo); to != "" {
			s += " · s.d. " + to
		}
		bagian = append(bagian, s)
	}
	return strings.Join(bagian, "; ")
}

// kategoriTampil sama untuk kategori PPh.
func kategoriTampil(m model.TaxMapping) string {
	if m.PphCategoryOverride == "" {
		return m.PphCategory
	}
	return m.PphCategoryOverride + " (khusus · tabel " + orStrip(m.PphCategory) + ")"
}

func orStrip(s string) string {
	if s == "" {
		return "-"
	}
	return s
}

// requiredDocOf menggabungkan dokumen wajib objek pajaknya dengan dokumen
// Sertifikat Khususnya — keduanya sama-sama harus ada bila keduanya berlaku.
func requiredDocOf(m model.TaxMapping) string {
	switch {
	case m.RequiredDoc == "":
		return m.ProvisionDoc
	case m.ProvisionDoc == "":
		return m.RequiredDoc
	default:
		return m.RequiredDoc + ", " + m.ProvisionDoc
	}
}

func documentField(d model.VendorDocument) model.FieldRef {
	details := detailList{}
	details.add("Nama Berkas", d.FileName)
	details.add("Nomor Surat", d.DocNumber)
	details.add("Kode Bukti Potong Pajak / Kode Pajak BOQ", d.KodeBoq)
	details.add("Rekening", d.BankLabel)
	// Dokumen tanpa masa berlaku (NIB, Akta, SPPKP, Non PKP) menyimpan tanggal
	// terbitnya di valid_from — "Berlaku Dari" di sana menyesatkan.
	if vendor.IssuedDateOnly(d.DocType) && d.ValidTo == nil {
		details.add("Tanggal Terbit", derefDate(d.ValidFrom))
	} else {
		details.add("Berlaku Dari", derefDate(d.ValidFrom))
		details.add("Berlaku Sampai", derefDate(d.ValidTo))
	}
	details.add("Diunggah", d.UploadedAt)

	level, text := documentWarning(d)
	// Berkas yang belum ada mengalahkan peringatan masa berlaku: yang pertama
	// harus dijawab lebih dulu, dan dua peringatan pada satu baris hanya
	// membuat keduanya dibaca setengah.
	if strings.TrimSpace(d.StoredName) == "" {
		level = model.WarningSoon
		text = "Nomor dan masa berlakunya masuk lewat impor, berkasnya belum diunggah — " +
			"minta tim internal melengkapinya lewat kartu Dokumen."
	}

	// Buku rekening milik rekening kedua dan seterusnya diberi keterangan
	// rekeningnya. Tanpa itu, panel Treasury menampilkan beberapa baris
	// "Buku Rekening / Rekening Koran" yang tidak bisa dibedakan satu sama lain.
	label := d.DocType
	if d.BankLabel != "" {
		label += " — " + d.BankLabel
	}

	// Pemilik dokumen: rekening untuk buku rekening, objek pajak untuk Surat
	// PKS. Kosong berarti dokumen milik vendornya secara umum (NPWP, KTP).
	owner := ""
	switch {
	case d.BankAccountID != nil:
		owner = fmt.Sprintf("bank.%d", *d.BankAccountID)
	case d.MappingID != nil:
		owner = fmt.Sprintf("mapping.%d", *d.MappingID)
	}

	return model.FieldRef{
		Key:          fmt.Sprintf("document.%d", d.ID),
		OwnerKey:     owner,
		Label:        label,
		Value:        describeDocument(d),
		Details:      details,
		FileName:     d.StoredName,
		WarningLevel: level,
		Warning:      text,
	}
}

// ================= Peringatan masa berlaku =================

// expiryWarningWindow = seberapa dini dokumen yang akan kedaluwarsa ditandai.
const expiryWarningWindow = 30 * 24 * time.Hour

// documentWarning memeriksa masa berlaku dokumen dan mengembalikan peringatan
// yang siap ditampilkan. Dokumen tanpa "berlaku sampai" tidak diperiksa —
// banyak dokumen (NPWP, Akta) memang tidak punya masa berlaku.
func documentWarning(d model.VendorDocument) (level, text string) {
	if d.ValidTo == nil || *d.ValidTo == "" {
		return "", ""
	}
	validTo, err := time.Parse("2006-01-02", *d.ValidTo)
	if err != nil {
		return "", ""
	}

	// Dibandingkan per hari, bukan per jam, supaya dokumen yang berlaku
	// "sampai hari ini" tidak keliru dianggap sudah habis.
	today := time.Now().Truncate(24 * time.Hour)
	remaining := validTo.Sub(today)

	switch {
	case remaining < 0:
		days := int(-remaining.Hours() / 24)
		return model.WarningDanger, fmt.Sprintf(
			"Masa berlaku sudah habis %s (%d hari lalu) — minta dokumen terbaru.",
			*d.ValidTo, days)

	case remaining <= expiryWarningWindow:
		days := int(remaining.Hours() / 24)
		if days == 0 {
			return model.WarningSoon, fmt.Sprintf("Masa berlaku habis hari ini (%s).", *d.ValidTo)
		}
		return model.WarningSoon, fmt.Sprintf(
			"Masa berlaku tinggal %d hari (%s).", days, *d.ValidTo)

	default:
		return "", ""
	}
}

// ================= Pembagian dokumen =================

// taxDocumentTypes adalah dokumen yang menjadi urusan Tax.
var taxDocumentTypes = map[string]bool{
	"NPWP":                              true,
	"Surat Keterangan Non PKP":          true,
	"SKET Legalisir KPP":                true,
	"SKB PPh 23 (Legalisir KPP)":        true,
	"Bukti Setor PPh 0,5%":              true,
	"Surat Pernyataan Software License": true,
	// Dokumen vendor luar negeri. Keduanya menentukan tarif potong: tanpa DGT
	// dan SKD/COR yang sah, PPh Pasal 26 dipotong penuh 20%.
	"Form DGT": true,
	"Surat Keterangan Domisili (SKD) / Certificate of Residence (COR)": true,
}

// bankDocumentTypes adalah dokumen yang menjadi urusan Treasury.
var bankDocumentTypes = map[string]bool{
	"Surat Pernyataan Rekening dari Bank (Bermaterai)": true,
	"Buku Rekening / Rekening Koran":                   true,
}

// Aturan nomor dokumen (vendor.DocNumberRequired) bergantung pada pemilik
// dokumennya, tetapi paket vendor tidak boleh mengimpor review.
func init() { vendor.DocScopeOf = ScopeOfDocument }

// ScopeOfDocument menentukan bidang sebuah dokumen dari jenisnya: pemindahan
// superadmin (field ownership) bila ada, selain itu pembagian bawaan.
func ScopeOfDocument(docType string) string {
	return workflow.OwnerScope(DocumentOwnershipKey(docType), DefaultScopeOfDocument(docType))
}

// DocumentOwnershipKey = key field ownership untuk satu jenis dokumen.
func DocumentOwnershipKey(docType string) string { return "doc:" + docType }

// DefaultScopeOfDocument = pembagian bawaan sebuah jenis dokumen.
// Pencocokan kata kunci dipakai sebagai jaring pengaman untuk jenis dokumen baru
// yang belum terdaftar di peta di atas.
func DefaultScopeOfDocument(docType string) string {
	switch {
	case taxDocumentTypes[docType]:
		return workflow.ScopeTax
	case bankDocumentTypes[docType]:
		return workflow.ScopeBank
	}

	lower := strings.ToLower(docType)
	switch {
	case strings.Contains(lower, "rekening"), strings.Contains(lower, "bank"):
		return workflow.ScopeBank
	case strings.Contains(lower, "npwp"), strings.Contains(lower, "pph"),
		strings.Contains(lower, "pkp"), strings.Contains(lower, "pajak"),
		strings.Contains(lower, "skb"), strings.Contains(lower, "suket"),
		strings.Contains(lower, "kpp"):
		return workflow.ScopeTax
	default:
		// KTP, NIB, Akta Pendirian, SBU, Surat PKS, Penawaran Harga, dll.
		return workflow.ScopeIdentity
	}
}

func documentsInScope(docs []model.VendorDocument, scope string) []model.VendorDocument {
	out := make([]model.VendorDocument, 0, len(docs))
	for _, d := range docs {
		if ScopeOfDocument(d.DocType) == scope {
			out = append(out, d)
		}
	}
	return out
}

func documentGroupLabel(scope string) string {
	switch scope {
	case workflow.ScopeTax:
		return groupDocument + " Perpajakan"
	case workflow.ScopeBank:
		return groupDocument + " Bank"
	default:
		return groupDocument + " Identitas & Legalitas"
	}
}

// describeDocument merangkum satu dokumen dalam satu baris.
func describeDocument(d model.VendorDocument) string {
	// Dokumen yang datang dari impor membawa nomor dan masa berlakunya, tetapi
	// belum membawa berkasnya. Tanpa kalimat ini barisnya terbaca seperti
	// dokumen biasa yang kebetulan tidak bisa dibuka.
	nama := d.FileName
	if strings.TrimSpace(d.StoredName) == "" {
		nama = "Berkas belum diunggah"
	}
	parts := []string{nama}
	if d.DocNumber != "" {
		parts = append(parts, "No. "+d.DocNumber)
	}
	if d.KodeBoq != "" {
		parts = append(parts, "BOQ "+d.KodeBoq)
	}
	if d.ValidTo != nil && *d.ValidTo != "" {
		parts = append(parts, "berlaku s/d "+*d.ValidTo)
	}
	return join(parts...)
}

// ================= Helper =================

// FormatRate menampilkan tarif PPh sebagai persen, atau catatannya bila tarif kosong.
func FormatRate(rate *float64, note string) string {
	if rate != nil {
		// Dibulatkan ke 4 desimal agar tidak muncul galat floating point
		// (mis. 0.0175*100 = 1.7500000000000002 → 1.75).
		percent := math.Round(*rate*100*10000) / 10000
		return fmt.Sprintf("%g%%", percent)
	}
	if note != "" {
		return note
	}
	return "-"
}

// join menggabungkan bagian yang tidak kosong dengan pemisah titik tengah.
func join(parts ...string) string {
	kept := make([]string, 0, len(parts))
	for _, p := range parts {
		if p = strings.TrimSpace(p); p != "" && p != "-" {
			kept = append(kept, p)
		}
	}
	return strings.Join(kept, " · ")
}

func derefDate(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// detailList menampung rincian label–nilai; nilai kosong otomatis dilewati.
type detailList []model.FieldDetail

func (d *detailList) add(label, value string) {
	if value = strings.TrimSpace(value); value == "" || value == "-" {
		return
	}
	*d = append(*d, model.FieldDetail{Label: label, Value: value})
}

// addMasked = add untuk nilai yang ditampilkan tersamar di layar (nomor
// kontak). Nilainya tetap dikirim utuh; yang menyamarkan tampilannya.
func (d *detailList) addMasked(label, value string) {
	if value = strings.TrimSpace(value); value == "" || value == "-" {
		return
	}
	*d = append(*d, model.FieldDetail{Label: label, Value: value, Masked: true})
}

// fieldBuilder menghemat pengulangan saat menyusun daftar field.
// section() menetapkan kelompok dan scope untuk field-field berikutnya.
type fieldBuilder struct {
	out   []model.FieldRef
	group string
	scope string
	// keepEmpty: ikut menyertakan kolom opsional yang masih kosong. Hanya
	// dinyalakan untuk daftar milik supplier.
	keepEmpty bool
	// defaults: abaikan field ownership, pakai pembagian bawaan. Hanya untuk
	// katalog layar field ownership, yang perlu tahu bawaannya.
	defaults bool
}

func (b *fieldBuilder) section(group, scope string) {
	b.group = group
	b.scope = scope
}

// add menambahkan kolom tabel vendors; field kosong dilewati.
func (b *fieldBuilder) add(column, label, value string) {
	b.push(model.FieldRef{Key: "vendor." + column, Label: label, Value: value})
}

// addOptional menambahkan kolom yang boleh kosong DAN tetap ditawarkan saat
// kosong — tapi hanya kepada supplier (lihat FieldsForSupplier).
func (b *fieldBuilder) addOptional(column, label, value string) {
	f := model.FieldRef{Key: "vendor." + column, Label: label, Value: value}
	if strings.TrimSpace(value) == "" {
		if !b.keepEmpty {
			return
		}
		f.Empty = true
	}
	b.push(f)
}

// addSystem menambahkan kolom yang nilainya dihitung sistem, bukan diisi
// supplier. Ditampilkan sebagai informasi tetapi tidak diminta keputusan —
// note menjelaskan dari mana nilainya berasal.
func (b *fieldBuilder) addSystem(column, label, value, note string) {
	b.push(model.FieldRef{
		Key:        "vendor." + column,
		Label:      label,
		Value:      value,
		System:     true,
		SystemNote: note,
	})
}

// push melengkapi field dengan kelompok & scope yang sedang aktif, lalu menyimpannya.
//
// Scope section adalah pembagian bawaan; superadmin bisa memindahkan satu item
// ke tim lain (workflow.OwnerScope). Dokumen sudah dikelompokkan menurut
// pemiliknya sebelum sampai di sini (ScopeOfDocument).
func (b *fieldBuilder) push(f model.FieldRef) {
	// Field kosong dilewati, kecuali yang sengaja ditandai Empty oleh
	// addOptional — itu satu-satunya jalan masuk bagi kolom tanpa isi.
	if strings.TrimSpace(f.Value) == "" && !f.Empty {
		return
	}
	f.Group = b.group
	f.Scope = b.scope
	if item := OwnershipKeyOf(f.Key); item != "" && !b.defaults {
		f.Scope = workflow.OwnerScope(item, b.scope)
	}
	b.out = append(b.out, f)
}

// OwnershipKeyOf menerjemahkan key field review ke key field ownership:
//
//	vendor.email  → vendor.email
//	contact.7     → contact
//	mapping.3     → mapping
//	bank.2        → bank
//
// Dokumen tidak ditangani di sini — pemiliknya ditentukan jenisnya, bukan id-nya.
func OwnershipKeyOf(key string) string {
	parts := strings.SplitN(key, ".", 2)
	if len(parts) != 2 {
		return ""
	}
	switch parts[0] {
	case "vendor":
		return key
	case "contact", "mapping", "bank", "address":
		return parts[0]
	default:
		return ""
	}
}

// OwnershipItem = satu baris di layar field ownership.
type OwnershipItem struct {
	Key          string `json:"key"`
	Label        string `json:"label"`
	Group        string `json:"group"`
	DefaultScope string `json:"default_scope"`
}

// OwnershipCatalog = seluruh item non-dokumen beserta pemilik bawaannya,
// dirakit dari daftar field yang sama dengan panel verifikasi supaya keduanya
// tidak pernah berbeda. Jenis dokumen ditambahkan pemanggilnya.
func OwnershipCatalog() []OwnershipItem {
	isi := "x"
	v := &model.Vendor{
		VendorName: isi, RecordType: isi, AddressType: isi, Address: isi, Country: "ID",
		Province: isi, City: isi, District: isi, Village: isi, PostalCode: isi, Email: isi, Fax: isi,
		NpwpName: isi, Npwp16: isi, NpwpNitku: isi, NpwpAddress: isi, PkpStatus: isi, PaymentMethod: isi,
		Contacts:     []model.Contact{{Name: isi}},
		Addresses:    []model.VendorAddress{{Address: isi}},
		Mappings:     []model.TaxMapping{{TaxCategory: isi}},
		BankAccounts: []model.BankAccount{{AccountNo: isi}},
	}
	b := &fieldBuilder{keepEmpty: true, defaults: true}
	buildInto(b, v)

	label := map[string]string{"contact": "Contact Person", "mapping": "Objek Pajak", "bank": "Rekening Bank",
		"address": "Alamat Tambahan"}
	out := []OwnershipItem{}
	for _, f := range b.out {
		item := OwnershipKeyOf(f.Key)
		if item == "" {
			continue
		}
		l := f.Label
		if x, ok := label[item]; ok {
			l = x
		}
		out = append(out, OwnershipItem{Key: item, Label: l, Group: f.Group, DefaultScope: f.Scope})
	}
	return out
}
