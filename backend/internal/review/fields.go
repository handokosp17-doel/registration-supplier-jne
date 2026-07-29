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
// Hanya field yang benar-benar diisi supplier yang masuk daftar, supaya reviewer
// tidak perlu mencentang data kosong.

import (
	"fmt"
	"math"
	"strings"

	"backend/internal/model"
)

// Nama kelompok, dipakai sebagai judul bagian di panel review dan di email.
const (
	groupSupplier = "Data Supplier"
	groupTax      = "Pajak"
	groupBank     = "Pembayaran & Bank"
	groupContact  = "Contact Person"
	groupMapping  = "Objek Pajak"
	groupDocument = "Dokumen"
)

// Fields membangun daftar field yang bisa direview dari satu registrasi.
func Fields(v *model.Vendor) []model.FieldRef {
	b := &fieldBuilder{out: make([]model.FieldRef, 0, 32)}

	b.group(groupSupplier)
	b.add("vendor_name", "Nama Supplier", v.VendorName)
	b.add("record_type", "Record Type", v.RecordType)
	b.add("address_type", "Jenis Alamat", v.AddressType)
	b.add("address", "Alamat", v.Address)
	b.add("province", "Provinsi", v.Province)
	b.add("city", "Kota/Kabupaten", v.City)
	b.add("postal_code", "Kode Pos", v.PostalCode)
	b.add("email", "Email Supplier", v.Email)
	b.add("fax", "Fax", v.Fax)

	b.group(groupTax)
	b.add("npwp_name", "Nama NPWP", v.NpwpName)
	b.add("npwp_nitku", "NPWP / NITKU", v.NpwpNitku)
	b.add("npwp_address", "Alamat NPWP", v.NpwpAddress)
	b.add("pkp_status", "Status PKP", v.PkpStatus)
	b.add("vendor_tax_category", "Vendor Tax Category", v.VendorTaxCategory)

	b.group(groupBank)
	b.add("payment_method", "Metode Pembayaran", v.PaymentMethod)
	b.add("bank_group", "Bank Grup", v.BankGroup)
	b.add("bank_name", "Nama Bank", v.BankName)
	b.add("bank_account_name", "Nama Pemilik Rekening", v.BankAccountName)
	b.add("bank_account_number", "Nomor Rekening", v.BankAccountNumber)
	b.add("bank_currency", "Mata Uang", v.BankCurrency)

	b.group(groupContact)
	for i, ct := range v.Contacts {
		label := fmt.Sprintf("Kontak #%d", i+1)
		if i == 0 {
			label += " (utama)"
		}
		b.addRaw(fmt.Sprintf("contact.%d", ct.ID), label,
			join(ct.Name, ct.ContactType, ct.Phone, ct.Phone2, ct.Email), "")
	}

	b.group(groupMapping)
	for i, m := range v.Mappings {
		label := fmt.Sprintf("Objek Pajak #%d", i+1)
		if m.KodeBoq != "" {
			label += " · BOQ " + m.KodeBoq
		}
		b.addRaw(fmt.Sprintf("mapping.%d", m.ID), label,
			join(m.TaxCategory, m.ObjectCategory, m.ObjectType, m.Qualification, FormatRate(m.Rate, m.RateNote)), "")
	}

	b.group(groupDocument)
	for _, d := range v.Documents {
		b.addRaw(fmt.Sprintf("document.%d", d.ID), d.DocType, describeDocument(d), d.StoredName)
	}

	return b.out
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

// fieldBuilder menghemat pengulangan saat menyusun daftar field.
type fieldBuilder struct {
	out     []model.FieldRef
	current string
}

func (b *fieldBuilder) group(name string) { b.current = name }

// add menambahkan kolom tabel vendors; field kosong dilewati.
func (b *fieldBuilder) add(column, label, value string) {
	b.addRaw("vendor."+column, label, value, "")
}

func (b *fieldBuilder) addRaw(key, label, value, fileName string) {
	if strings.TrimSpace(value) == "" {
		return
	}
	b.out = append(b.out, model.FieldRef{
		Key:      key,
		Group:    b.current,
		Label:    label,
		Value:    value,
		FileName: fileName,
	})
}
