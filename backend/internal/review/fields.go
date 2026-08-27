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
func Fields(v *model.Vendor) []model.FieldRef {
	b := &fieldBuilder{out: make([]model.FieldRef, 0, 32)}

	b.section(groupSupplier, workflow.ScopeIdentity)
	b.add("vendor_name", "Nama Supplier", v.VendorName)
	b.add("record_type", "Record Type", v.RecordType)
	b.add("address_type", "Jenis Alamat", v.AddressType)
	b.add("address", "Alamat", v.Address)
	b.add("province", "Provinsi", v.Province)
	b.add("city", "Kota/Kabupaten", v.City)
	b.add("district", "Kecamatan", v.District)
	b.add("village", "Kelurahan/Desa", v.Village)
	b.add("postal_code", "Kode Pos", v.PostalCode)
	b.add("email", "Email Supplier", v.Email)
	b.add("fax", "Fax", v.Fax)

	b.section(groupContact, workflow.ScopeIdentity)
	for i, ct := range v.Contacts {
		b.push(contactField(ct, i))
	}

	b.section(groupTax, workflow.ScopeTax)
	b.add("npwp_name", "Nama NPWP", v.NpwpName)
	b.add("npwp_nitku", "NPWP / NITKU", v.NpwpNitku)
	b.add("npwp_address", "Alamat NPWP", v.NpwpAddress)
	b.add("pkp_status", "Status PKP", v.PkpStatus)
	b.addSystem("vendor_tax_category", "Vendor Tax Category", v.VendorTaxCategory,
		"Dirangkum otomatis dari objek pajak yang dipilih supplier.")

	b.section(groupMapping, workflow.ScopeTax)
	for i, m := range v.Mappings {
		b.push(mappingField(m, i))
	}

	// Pembayaran tunai tidak punya rekening, jadi seluruh kolom bank kosong dan
	// b.add melewatinya dengan sendirinya. Yang tersisa untuk Treasury hanyalah
	// metode pembayarannya — dan itu memang yang perlu mereka benarkan: bahwa
	// supplier ini betul dibayar tunai.
	//
	// Metode pembayaran sengaja tetap field biasa yang harus diputuskan, bukan
	// field sistem. Ia dipilih supplier, bukan dihitung; dan bagian yang kosong
	// sama sekali akan menghilangkan jejak siapa yang pernah memeriksanya.
	b.section(groupBank, workflow.ScopeBank)
	b.add("payment_method", "Metode Pembayaran", v.PaymentMethod)
	b.add("bank_group", "Bank Grup", v.BankGroup)
	b.addSystem("bank_name", "Nama Bank", v.BankName,
		"Disusun otomatis dari Bank Grup dan 5 digit terakhir nomor rekening.")
	b.add("bank_account_name", "Nama Pemilik Rekening", v.BankAccountName)
	b.add("bank_account_number", "Nomor Rekening", v.BankAccountNumber)
	b.add("bank_currency", "Mata Uang", v.BankCurrency)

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

	return b.out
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
	details.add("No. HP 1", ct.Phone)
	details.add("No. HP 2", ct.Phone2)
	details.add("Email", ct.Email)

	return model.FieldRef{
		Key:     fmt.Sprintf("contact.%d", ct.ID),
		Label:   label,
		Value:   join(ct.Name, ct.ContactType, ct.Phone, ct.Phone2, ct.Email),
		Details: details,
	}
}

func mappingField(m model.TaxMapping, index int) model.FieldRef {
	label := fmt.Sprintf("Objek Pajak #%d", index+1)
	if m.KodeBoq != "" {
		label += " · BOQ " + m.KodeBoq
	}

	details := detailList{}
	details.add("Tax Category", m.TaxCategory)
	details.add("Kategori Objek Pajak", m.ObjectCategory)
	details.add("Jenis PPh", m.ObjectType)
	details.add("Kualifikasi / Kondisi", m.Qualification)
	details.add("Tarif", FormatRate(m.Rate, m.RateNote))
	details.add("Kategori PPh", m.PphCategory)
	details.add("Kode BOQ", m.KodeBoq)
	details.add("Dokumen Wajib", m.RequiredDoc)

	return model.FieldRef{
		Key:   fmt.Sprintf("mapping.%d", m.ID),
		Label: label,
		Value: join(m.TaxCategory, m.ObjectCategory, m.ObjectType, m.Qualification,
			FormatRate(m.Rate, m.RateNote)),
		Details: details,
	}
}

func documentField(d model.VendorDocument) model.FieldRef {
	details := detailList{}
	details.add("Nama Berkas", d.FileName)
	details.add("Nomor Dokumen", d.DocNumber)
	details.add("Kode BOQ", d.KodeBoq)
	details.add("Berlaku Dari", derefDate(d.ValidFrom))
	details.add("Berlaku Sampai", derefDate(d.ValidTo))
	details.add("Diunggah", d.UploadedAt)

	level, text := documentWarning(d)

	return model.FieldRef{
		Key:          fmt.Sprintf("document.%d", d.ID),
		Label:        d.DocType,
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
	"NPWP":                                true,
	"Surat Keterangan Non PKP":            true,
	"SUKET PP 23 / PP 55 (Legalisir KPP)": true,
	"SKB PPh 23 (Legalisir KPP)":          true,
	"Bukti Setor PPh 0,5%":                true,
	"Surat Pernyataan Software License":   true,
}

// bankDocumentTypes adalah dokumen yang menjadi urusan Treasury.
var bankDocumentTypes = map[string]bool{
	"Buku Rekening / Rekening Koran": true,
}

// ScopeOfDocument menentukan bidang sebuah dokumen dari jenisnya.
// Pencocokan kata kunci dipakai sebagai jaring pengaman untuk jenis dokumen baru
// yang belum terdaftar di peta di atas.
func ScopeOfDocument(docType string) string {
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
	parts := []string{d.FileName}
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

// fieldBuilder menghemat pengulangan saat menyusun daftar field.
// section() menetapkan kelompok dan scope untuk field-field berikutnya.
type fieldBuilder struct {
	out   []model.FieldRef
	group string
	scope string
}

func (b *fieldBuilder) section(group, scope string) {
	b.group = group
	b.scope = scope
}

// add menambahkan kolom tabel vendors; field kosong dilewati.
func (b *fieldBuilder) add(column, label, value string) {
	b.push(model.FieldRef{Key: "vendor." + column, Label: label, Value: value})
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
func (b *fieldBuilder) push(f model.FieldRef) {
	if strings.TrimSpace(f.Value) == "" {
		return
	}
	f.Group = b.group
	f.Scope = b.scope
	b.out = append(b.out, f)
}
