package vendor

// Dokumen wajib satu vendor, dihitung dari isian datanya.
//
// Dulu daftar dokumen vendor hasil impor ditentukan sheet Vendor Documents di
// berkas impor: satu baris per dokumen, lengkap dengan nomor dan masa
// berlakunya. Yang muncul di kartu Dokumen hanya yang kebetulan ditulis di
// sheet itu — vendor yang sheetnya hanya memuat NPWP dan KTP lahir tanpa NIB,
// SPPKP, maupun buku rekening, padahal kolom lain di berkas yang sama sudah
// menyatakan ia badan usaha PKP dengan dua rekening.
//
// Sekarang daftarnya dihitung dari datanya sendiri, dengan aturan yang sama
// dengan formulir registrasi: negara, Record Type, Subjek Pajak, dan PKP Status
// (MandatoryDocTypes), dokumen objek pajak dan Sertifikat Khususnya
// (DocTypesFromRequiredDoc), serta buku rekening untuk SETIAP rekening (surat
// pernyataan bank ikut ditawarkan sebagai slot opsional). Nomor dan masa berlakunya diisi saat berkasnya
// diunggah — di situ dokumennya memang sedang dipegang orang.
//
// Karena dihitung, bukan disimpan, vendor yang PKP Status atau rekeningnya
// berubah belakangan ikut menuntut dokumen yang benar tanpa langkah tambahan,
// dan vendor yang diimpor dengan cara lama pun langsung terbaca lengkap.

import (
	"fmt"
	"strings"

	"backend/internal/model"
)

// DocSlot = satu dokumen yang wajib dimiliki vendor.
type DocSlot struct {
	DocType string `json:"doc_type"`
	// BankAccountID terisi untuk dokumen milik satu rekening (buku rekening,
	// surat pernyataan bank yang opsional).
	BankAccountID *int   `json:"bank_account_id"`
	BankLabel     string `json:"bank_label"`
	// ValidToRequired: dokumen objek pajak yang bermasa berlaku (mis. SKET)
	// tidak sah tanpa tanggal berakhirnya — sama dengan formulir.
	ValidToRequired bool `json:"valid_to_required"`
	// ValidFromRequired: dokumen yang juga wajib menyebut tanggal mulai
	// berlakunya (lihat ValidFromRequired).
	ValidFromRequired bool `json:"valid_from_required"`
	// Optional: slotnya ditawarkan (kartu Dokumen staf menampilkannya supaya
	// bisa diunggah), tetapi kekosongannya tidak dihitung sebagai kekurangan
	// dan tidak dituntut oleh perubahan data (DocNeedsForChange).
	Optional bool `json:"optional,omitempty"`
}

// RequiredDocSlots menyusun dokumen wajib vendor, urut tampil: identitas,
// objek pajak, lalu rekening.
func RequiredDocSlots(v *model.Vendor) []DocSlot {
	out := []DocSlot{}
	tambah := func(s DocSlot) {
		for i, x := range out {
			if strings.EqualFold(x.DocType, s.DocType) && sameAccount(x.BankAccountID, s.BankAccountID) {
				out[i].ValidToRequired = out[i].ValidToRequired || s.ValidToRequired
				return
			}
		}
		out = append(out, s)
	}

	for _, jenis := range MandatoryDocTypes(v.Country, v.RecordType, v.VendorTaxCategory, v.PkpStatus) {
		tambah(DocSlot{DocType: jenis})
	}
	for _, m := range v.Mappings {
		for _, jenis := range DocTypesFromRequiredDoc(m.RequiredDoc) {
			tambah(DocSlot{DocType: jenis, ValidToRequired: m.RequiresValidity})
		}
		for _, jenis := range DocTypesFromRequiredDoc(m.ProvisionDoc) {
			tambah(DocSlot{DocType: jenis, ValidToRequired: m.ProvisionValidity})
		}
	}
	for i := range out {
		if ValidFromRequired(out[i].DocType) {
			out[i].ValidFromRequired = true
			out[i].ValidToRequired = true
		}
	}
	for i := range v.BankAccounts {
		b := v.BankAccounts[i]
		label := strings.TrimSpace(b.BankGroup + " · " + b.AccountNo)
		for _, jenis := range BankDocTypes {
			tambah(DocSlot{DocType: jenis, BankAccountID: &b.ID, BankLabel: label})
		}
		for _, jenis := range BankOptionalDocTypes {
			tambah(DocSlot{DocType: jenis, BankAccountID: &b.ID, BankLabel: label, Optional: true})
		}
	}
	return out
}

// IssuedDateOnly menjawab apakah dokumen berjenis ini hanya punya tanggal
// terbit (disimpan di valid_from), bukan masa berlaku. Cerminan
// DOCS_ISSUED_DATE_ONLY di formulir registrasi, ditambah Surat PKS / Surat
// Penawaran Harga yang punya kartunya sendiri di formulir (per objek pajak).
func IssuedDateOnly(docType string) bool {
	switch strings.TrimSpace(docType) {
	case DocNIB, "Akta Pendirian", DocNonPKP, DocSPPKP, "Surat PKS", "Surat Penawaran Harga":
		return true
	}
	return false
}

// IssuedDateRequired menjawab apakah Tanggal Terbit (valid_from) dokumen
// berjenis ini wajib diisi setiap kali berkasnya diunggah: NIB, Surat PKS,
// dan Surat Penawaran Harga. Cerminan issuedDateRequired di
// frontend/lib/documentTypes.ts.
func IssuedDateRequired(docType string) bool {
	switch strings.TrimSpace(docType) {
	case DocNIB, "Surat PKS", "Surat Penawaran Harga":
		return true
	}
	return false
}

// DocSKB = Surat Keterangan Bebas pemotongan PPh 23.
const DocSKB = "SKB PPh 23 (Legalisir KPP)"

// ValidFromRequired menjawab apakah dokumen berjenis ini wajib menyebut
// tanggal mulai DAN tanggal berakhir berlakunya.
//
// SKB membebaskan pemotongan hanya untuk pembayaran di dalam masa berlakunya.
// Tanpa tanggal mulai, Tim Tax tidak bisa memastikan pembayaran yang sudah
// lewat ikut bebas atau tidak — jadi untuk SKB keduanya wajib, bukan hanya
// tanggal berakhir seperti dokumen bermasa berlaku lain.
func ValidFromRequired(docType string) bool {
	return strings.EqualFold(strings.TrimSpace(docType), DocSKB)
}

// CheckValidity menolak masa berlaku yang tidak lengkap untuk dokumen yang
// mewajibkannya. Tanggalnya teks YYYY-MM-DD apa adanya dari form (formatnya
// diperiksa parseDate). Kosong = sah.
func CheckValidity(docType, validFrom, validTo string) string {
	validFrom, validTo = strings.TrimSpace(validFrom), strings.TrimSpace(validTo)
	if IssuedDateRequired(docType) && validFrom == "" {
		return fmt.Sprintf("Tanggal Terbit wajib diisi untuk %s", docType)
	}
	if !ValidFromRequired(docType) {
		return ""
	}
	if validFrom == "" || validTo == "" {
		return fmt.Sprintf("Berlaku Dari dan Berlaku Sampai wajib diisi untuk %s", docType)
	}
	if validTo < validFrom {
		return "Berlaku Sampai tidak boleh sebelum Berlaku Dari"
	}
	return ""
}

// ValidToRequired menjawab apakah dokumen berjenis ini wajib punya tanggal
// berakhir untuk vendor ini.
func ValidToRequired(v *model.Vendor, docType string) bool {
	if ValidFromRequired(docType) {
		return true
	}
	for _, s := range RequiredDocSlots(v) {
		if s.ValidToRequired && strings.EqualFold(s.DocType, strings.TrimSpace(docType)) {
			return true
		}
	}
	return false
}

func sameAccount(a, b *int) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}
