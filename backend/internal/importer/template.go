package importer

// Templat berkas impor massal — .xlsx yang bisa diunduh lalu diisi.
//
// Sampai sekarang jawaban atas "kolomnya diisi apa?" adalah "ekspor dulu satu
// vendor, lihat hasilnya". Itu bekerja hanya kalau sudah ada vendor yang bisa
// diekspor, dan tetap tidak menjawab yang sebenarnya ditanyakan: kolom mana
// yang wajib, berapa angka NITKU, apa saja pilihan Tipe Kontak.
//
// Sheet "Petunjuk" menjawabnya, dan jawabannya DIRAKIT dari tabel aturan yang
// sama dengan yang menolak isian (vendor/rules.go) lewat peta kolom yang sama
// dengan yang dipakai memeriksa berkas (validate.go). Petunjuk yang diketik
// tangan akan menyesatkan pada hari pertama salah satu aturannya berubah —
// dan yang membacanya tidak akan pernah tahu bahwa ia sudah basi.

import (
	"bytes"
	"fmt"
	"strings"

	"github.com/xuri/excelize/v2"

	"backend/internal/vendor"
)

// WajibKondisional menandai kolom yang wajib hanya pada keadaan tertentu —
// keadaannya disebut di kolom Keterangan pada baris yang sama.
const WajibKondisional = "kondisional"

// SheetPetunjuk berisi keterangan tiap kolom. Namanya tidak dikenali pembaca
// berkas, jadi ia diabaikan saat berkasnya diunggah kembali — templat yang
// sudah diisi bisa langsung dipakai tanpa menghapus sheet ini lebih dulu.
const SheetPetunjuk = "Petunjuk"

// kolomTemplat menyusun judul kolom tiap sheet, beserta contoh isian sebaris.
//
// Judulnya SAMA dengan yang ditulis Export (export/excel.go). Keduanya harus
// tetap sama: berkas hasil Export memang dimaksudkan bisa disunting lalu
// diunggah kembali, dan templat yang berbeda judul akan memecah keduanya jadi
// dua bentuk yang harus dirawat sejajar.
//
// Contohnya boleh lebih dari satu baris per sheet: vendor contoh di bawah
// adalah badan usaha PKP, jadi sheet dokumennya memuat keempat dokumen
// identitas yang wajib untuknya ditambah dua dokumen rekeningnya — satu baris
// per dokumen.
var kolomTemplat = []struct {
	sheet  string
	header []string
	contoh [][]string
}{
	{
		sheet: SheetVendor,
		header: []string{
			KolomKunci, "Vendor ID", "Vendor Name", "Vendor Group",
			"Record Type", "Business Relationship", "Vendor Tax Category", "Sales Tax Group",
			"NPWP Name", "NPWP 16 / TIN", "NITKU", "NPWP Address", "PKP Status",
			"Address Type", "Address", "Country", "Province", "City", "District", "Village", "Postal Code",
			"Contact Name", "Contact Type", "Email", "Phone", "Fax",
			"Business Unit / Operating Unit",
			"Payment Method", "Payment Terms", "Pay Group",
			"Bank Name", "Bank Group", "Bank Description", "Bank Code",
			"Bank Account Name", "Bank Account Number", "Bank Currency", "Bank Country",
			"Status", "Submitted At", "Registered At",
		},
		contoh: [][]string{{
			"1", "", "PT Contoh Sejahtera", "",
			"Corporate", "", "Badan", "",
			"PT Contoh Sejahtera", "0912345678901234", "0912345678901234000000",
			"Jl. Contoh No. 1, Jakarta Timur", "PKP",
			"Head Office", "Jl. Contoh No. 1", "ID", "DKI Jakarta", "Kota Jakarta Timur",
			"Cakung", "Pulo Gadung", "13920",
			"Rina", "Finance", "finance@contoh.co.id", "081234567890", "",
			"", "Bank Transfer", "", "",
			"", "", "", "",
			"", "", "", "",
			"", "", "",
		}},
	},
	{
		sheet: SheetTax,
		header: []string{
			KolomKunci, "Vendor Name", "Vendor Tax Category",
			"Tax Object Category", "PPh Object Type", KolomKualifikasi,
			"PPh Rate", "PPh Category", "Keterangan", "Kode Pajak BOQ", "Special Provision",
		},
		contoh: [][]string{{
			"1", "PT Contoh Sejahtera", "Badan",
			"Jasa", "Jasa Teknik", "",
			"", "", "", "BOQ-JT-01", "",
		}},
	},
	{
		sheet: SheetContact,
		header: []string{
			KolomKunci, "Vendor Name", "No", "Contact Name", "First Name", "Last Name",
			"Contact Type", "Email", "Phone", "Phone 2", "Fax",
		},
		contoh: [][]string{{
			"1", "PT Contoh Sejahtera", "1", "Rina Wijaya", "Rina", "Wijaya",
			"Finance", "finance@contoh.co.id", "081234567890", "", "",
		}},
	},
	{
		sheet: SheetBank,
		header: []string{
			KolomKunci, "Vendor Name", "No", "Primary",
			"Bank Group", "Bank Name", "Bank Account Name", "Bank Account Number",
			"Bank Currency", "Bank Country",
			"Passbook Document", "Uploaded At", "Document Link",
		},
		contoh: [][]string{{
			"1", "PT Contoh Sejahtera", "1", "Ya",
			"Bank Central Asia (BCA)", "", "PT Contoh Sejahtera", "1234554321",
			"IDR", "ID",
			"", "", "",
		}},
	},
	{
		sheet: SheetDocument,
		header: []string{
			KolomKunci, "Vendor Name", "Document Type", "Document Number", "File Name",
			"Kode Pajak BOQ", "Bank Account", "Valid From / Issued", "Valid To", "Uploaded At", "File Link",
		},
		contoh: [][]string{{
			"1", "PT Contoh Sejahtera", "NPWP", "0912345678901234", "",
			"", "", "2019-03-11", "", "", "",
		}, {
			"1", "PT Contoh Sejahtera", "KTP", "3174012345678901", "",
			"", "", "", "", "", "",
		}, {
			"1", "PT Contoh Sejahtera", "NIB", "1234567890123", "",
			"", "", "2021-07-02", "", "", "",
		}, {
			"1", "PT Contoh Sejahtera", "Surat Pengukuhan PKP (SPPKP)", "S-123/PKP/WPJ.20/2020", "",
			"", "", "2020-05-15", "", "", "",
		}, {
			"1", "PT Contoh Sejahtera", vendor.DocPassbook, "", "",
			"", "1234554321", "", "", "", "",
		}, {
			"1", "PT Contoh Sejahtera", vendor.DocBankStatement, "", "",
			"", "1234554321", "", "", "", "",
		}},
	},
}

// BuildTemplate menyusun berkas templatnya.
func BuildTemplate() ([]byte, error) {
	wb := excelize.NewFile()
	defer wb.Close()

	if err := tulisPetunjuk(wb); err != nil {
		return nil, err
	}
	for _, s := range kolomTemplat {
		if err := tulisSheet(wb, s.sheet, s.header, s.contoh); err != nil {
			return nil, err
		}
	}

	// excelize memulai berkas baru dengan satu sheet bernama "Sheet1"; ia
	// dihapus setelah sheet sungguhannya ada, karena berkas tanpa sheet sama
	// sekali tidak sah.
	wb.DeleteSheet("Sheet1")
	if idx, err := wb.GetSheetIndex(SheetPetunjuk); err == nil {
		// Petunjuknya yang terbuka lebih dulu saat berkasnya dibuka.
		wb.SetActiveSheet(idx)
	}

	var buf bytes.Buffer
	if err := wb.Write(&buf); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// tulisPetunjuk menyusun tabel keterangan kolom dari aturan yang berlaku.
func tulisPetunjuk(wb *excelize.File) error {
	rows := [][]string{
		{"Row Key", "", "", "", "Kolom penghubung antar sheet. Isi 1, 2, 3 — dan pakai angka yang " +
			"sama di sheet lain untuk vendor yang sama. BUKAN nomor registrasi: nomornya dibuat sistem."},
	}

	// Peta kolom → aturan, dibaca dari daftar yang sama dengan validator.
	for _, k := range kolomVendor {
		rows = append(rows, barisPetunjuk(SheetVendor, k.judul, k.rule))
	}
	rows = append(rows, barisPetunjuk(SheetVendor, "NITKU", "vendor.npwp_nitku"))
	rows = append(rows, []string{SheetVendor, "Vendor Tax Category", "wajib", "",
		"Badan · Orang Pribadi · " + vendor.SpecialTaxCategory +
			". Harus cocok dengan Record Type: Corporate → Badan, Individual → Orang Pribadi. " +
			vendor.SpecialTaxCategory + " boleh untuk keduanya."})
	rows = append(rows, []string{SheetVendor, "Business Relationship", "opsional", "",
		"Pilihan: " + strings.Join(vendor.RelationshipValues(), " · ") +
			". Biasanya dikosongkan — ditetapkan Procurement setelah registrasi disetujui."})
	rows = append(rows, []string{SheetVendor, "Vendor ID", "opsional", "",
		"Kode vendor di ERP. Kalau diisi, tidak boleh sama dengan vendor lain."})

	for _, k := range kolomKontak {
		rows = append(rows, barisPetunjuk(SheetContact, k.judul, k.rule))
	}
	for _, k := range kolomBank {
		rows = append(rows, barisPetunjuk(SheetBank, k.judul, k.rule))
	}

	rows = append(rows,
		[]string{SheetTax, "Tax Object Category / PPh Object Type", "wajib", "",
			"Harus ada di tabel objek pajak. Salin persis dari halaman Data Pajak."},
		[]string{SheetTax, KolomKualifikasi, WajibKondisional, "",
			"Wajib bila satu objek punya beberapa kualifikasi dengan tarif berbeda " +
				"(mis. Pekerjaan Kontruksi: 1,75% / 2,65% / 4%)."},
		[]string{SheetTax, "Keterangan", WajibKondisional, "",
			"Wajib bila objek pajaknya bersifat \"Lain-lain\" — tuliskan biaya apa yang dimaksud."},
		[]string{SheetTax, "PPh Rate", "opsional", "persen, mis. 1,5%",
			"Kosongkan untuk memakai tarif tabel objek pajaknya. Isi dalam persen (0–100) " +
				"hanya bila vendor ini punya tarif khusus; nilai yang sama dengan tabel dianggap ikut tabel. " +
				"Tarif khusus ditandai dan wajib dicek ulang Tim Tax."},
		[]string{SheetTax, "PPh Category", "opsional", "",
			"Kosongkan untuk memakai kategori tabel. Bila diisi berbeda, harus kategori yang " +
				"sudah ada di Data Pajak, dan ikut dicek ulang Tim Tax."},
		[]string{SheetDocument, "Document Type", "wajib", "",
			"Setiap baris harus menyebut jenisnya, mis. NPWP, KTP, NIB, Akta. Tulis persis seperti di formulir."},
		[]string{SheetDocument, "Dokumen wajib per vendor", WajibKondisional, "",
			"Setiap vendor Indonesia WAJIB punya baris " + vendor.DocNPWP + " dan " + vendor.DocKTP + ". " +
				"Badan usaha ditambah " + vendor.DocNIB + ". " +
				"Badan usaha non-PKP ditambah " + vendor.DocNonPKP + ". " +
				"Yang berstatus PKP ditambah " + vendor.DocSPPKP + ". " +
				"Vendor luar negeri tidak dituntut dokumen Indonesia. " +
				"SETIAP rekening bank (vendor mana pun) wajib punya baris " + vendor.DocPassbook +
				" dan " + vendor.DocBankStatement + ". " +
				"Objek pajak yang mensyaratkan dokumen (mis. SBU, SKET, SKB) juga wajib punya barisnya, " +
				"sama seperti formulir input manual."},
		[]string{SheetDocument, "Bank Account", WajibKondisional, "",
			"Untuk " + vendor.DocPassbook + " dan " + vendor.DocBankStatement + ": nomor rekening yang " +
				"dimaksud. Boleh kosong bila vendornya hanya punya satu rekening."},
		[]string{SheetDocument, "Document Number", "opsional", "",
			"NIK harus 16 angka, NIB 13 angka. Jenis lain bebas."},
		[]string{SheetDocument, "Valid From / Issued · Valid To", "opsional", "YYYY-MM-DD",
			"Kosongkan bila dokumennya tidak punya masa berlaku."},
		[]string{SheetDocument, "File Name / File Link", "diabaikan", "",
			"Berkasnya tidak bisa ikut di dalam sel. Unggah lewat kartu Dokumen setelah vendornya masuk."},
	)

	return tulisSheet(wb, SheetPetunjuk,
		[]string{"Sheet", "Kolom", "Wajib?", "Format", "Keterangan"}, rows)
}

// barisPetunjuk menerjemahkan satu aturan menjadi satu baris keterangan.
func barisPetunjuk(sheet, judul, ruleKey string) []string {
	r, ok := vendor.RuleByKey(ruleKey)
	if !ok {
		// Tidak mungkin terjadi selama peta kolomnya benar — dan kalau toh
		// terjadi, lebih baik terbaca di templat daripada diam-diam kosong.
		return []string{sheet, judul, "?", "", "aturan " + ruleKey + " tidak ditemukan"}
	}

	wajib := "opsional"
	if r.Required {
		wajib = "wajib"
	}

	format := []string{}
	switch {
	case r.MinLen > 0 && r.MinLen == r.MaxLen:
		format = append(format, fmt.Sprintf("tepat %d karakter", r.MaxLen))
	case r.MinLen > 0:
		format = append(format, fmt.Sprintf("%d–%d karakter", r.MinLen, r.MaxLen))
	case r.MaxLen > 0:
		format = append(format, fmt.Sprintf("maksimal %d karakter", r.MaxLen))
	}
	if r.Input == vendor.InputDigits {
		format = append(format, "angka saja")
	}

	keterangan := r.Hint
	if choices := r.Choices(); len(choices) > 0 {
		pilihan := "Pilihan: " + strings.Join(choices, " · ")
		if keterangan == "" {
			keterangan = pilihan
		} else {
			keterangan = pilihan + ". " + keterangan
		}
	}
	if r.Source != "" && keterangan == "" {
		keterangan = "Tulis persis seperti yang tampil di formulir registrasi."
	}

	return []string{sheet, judul, wajib, strings.Join(format, ", "), keterangan}
}
