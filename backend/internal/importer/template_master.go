package importer

// Dua sheet rujukan templat impor, mengikuti templat tim Procurement
// (template-import-supplier.xlsx, 2026-11):
//
//	Master Dropdown Value   isi dropdown portal — jenis usaha, tipe supplier,
//	                        jenis alamat, tipe kontak, bank, dst.
//	Master & Mapping Tax    seluruh objek pajak aktif beserta tarif, kategori,
//	                        dan CONTOH Kode Bukti Potong Pajak-nya, ditambah tabel
//	                        Sertifikat Khusus (special treatment)
//
// Keduanya DIRAKIT saat templat diunduh dari tabel yang sama dengan yang
// memeriksa isian (dropdown_options, pph_reference, special_provisions), bukan
// disalin dari berkas Procurement. Salinan akan basi begitu superadmin
// menambah satu bank atau mengubah satu tarif — dan pengisinya tidak akan
// tahu. Nama sheet-nya tidak dikenali pembaca berkas, jadi keduanya diabaikan
// saat templat yang sudah diisi diunggah kembali.

import (
	"fmt"
	"sort"
	"strings"

	"github.com/xuri/excelize/v2"

	"backend/internal/options"
	"backend/internal/review"
	"backend/internal/vendor"
)

const (
	SheetDropdown   = "Master Dropdown Value"
	SheetMappingTax = "Master & Mapping Tax"
)

// Judul kolom templat sheet Vendor Tax yang berbeda dari judul lamanya.
// Judul lama ("Kualifikasi/Kondisi", "Sertifikat Khusus") tetap dikenali
// pembaca (format.go).
const (
	KolomKualifikasiTpl = "Kualifikasi/Kondisi Kontruksi"
	KolomSertifikatTpl  = "Sertifikat Khusus Pajak"
	// Judul lamanya "Kode Bukti Potong Pajak / Kode Pajak BOQ" — tetap dikenali.
	KolomKodeBoqTpl = "Kode Pajak dalam BOQ"
)

// Kolom Vendor Master yang ditambahkan templat Procurement 2026-11-18. Judulnya
// sama dengan judul kanonik (hasil Export), jadi tidak perlu alias.
const (
	KolomHubungan     = "Business Relationship"
	KolomPaymentTerms = "Payment Terms"
)

// Keterangan Petunjuk yang dipakai beberapa kolom.
const (
	ketFormulir       = "Tulis persis seperti yang tampil di formulir registrasi."
	ketMappingTax     = "Sesuaikan dengan mapping value pada dropdown yang ada di sheet " + SheetMappingTax + "."
	ketDropdownPortal = "Sesuaikan dengan value pada dropdown yang ada dalam portal"
)

// urutanPetunjuk = baris sheet Petunjuk, urut seperti templat Procurement
// 2026-12-18: kolom bersama ("All Sheet"), lalu per sheet menurut urutan
// sheetnya. Kolom bantu (No) dan Supplier Group tidak dijelaskan di sana.
var urutanPetunjuk = func() []baruPetunjuk {
	out := []baruPetunjuk{}
	tambah := func(tampil, sheet string, judul ...string) {
		for _, j := range judul {
			out = append(out, baruPetunjuk{tampil, sheet, j})
		}
	}
	// Kolom yang ada di semua sheet ditulis sekali, dengan keterangan versi
	// Vendor Master (templat Procurement 2026-12-18: "All Sheet").
	tambah(SheetSemua, SheetVendor, KolomKunci, "Supplier ID", "Nama Supplier")
	tambah(SheetVendor, SheetVendor, KolomHubungan, "Tipe Supplier", "Kategori Bisnis", "Web", "Fax", "Email",
		KolomPaymentTerms, "Metode Pembayaran", "Nama Sesuai NPWP", "NPWP 16 Digit/TIN", "NITKU", "Alamat NPWP",
		"Status PKP")
	tambah(SheetAddress, SheetAddress, "Jenis Alamat", "Negara", "Provinsi", "Kota/Kabupaten", "Kecamatan",
		"Kelurahan/Desa", "Kode Pos", "Alamat Lengkap", KolomPeruntukan, KolomAlamatUtama)
	tambah(SheetContact, SheetContact, "Tipe Kontak", "Nama Depan", "Nama Belakang", KolomNomorKontak1,
		KolomNomorKontak2, KolomEmailCP, KolomKontakUtama)
	tambah(SheetTax, SheetTax, "Subjek Pajak Supplier", "Jenis Transaksi Pajak", "Objek Pajak Supplier",
		KolomKualifikasiTpl, "Keterangan", KolomSertifikatTpl, KolomKodeBoqTpl,
		"Tarif PPh & Kategori PPh")
	tambah(SheetBank, SheetBank, "Negara Bank", "Metode Pembayaran", "Bank Group", "Mata Uang",
		"Nama Pemilik Rekening", "Nomor Rekening Bank", "Swift Code", KolomCabangBank, "Nama Bank",
		KolomRekeningUtama)
	return out
}()

// baruPetunjuk = satu baris Petunjuk: nama sheet yang ditulis (tampil), dan
// sheet tempat definisi kolomnya dicari.
type baruPetunjuk struct{ tampil, sheet, judul string }

// SheetSemua = isi kolom Sheet di Petunjuk untuk kolom yang ada di semua sheet.
const SheetSemua = "All Sheet"

// kolomDi mencari definisi satu kolom templat.
func kolomDi(lembar []lembarTpl, sheet, judul string) (kolomTpl, bool) {
	for _, l := range lembar {
		if l.sheet != sheet {
			continue
		}
		for _, k := range l.kolom {
			if k.judul == judul {
				return k, true
			}
		}
	}
	return kolomTpl{}, false
}

// tulisSel menulis satu baris mulai dari kolom ke-kolom (1 = A) dengan satu gaya.
func tulisSel(wb *excelize.File, sheet string, baris, kolom int, isi []string, gaya int) {
	for i, v := range isi {
		cell, err := excelize.CoordinatesToCellName(kolom+i, baris)
		if err != nil {
			return
		}
		_ = wb.SetCellStr(sheet, cell, v)
		_ = wb.SetCellStyle(sheet, cell, cell, gaya)
	}
}

func lebarKolom(wb *excelize.File, sheet string, lebar ...float64) {
	for i, w := range lebar {
		kol, _ := excelize.ColumnNumberToName(i + 1)
		_ = wb.SetColWidth(sheet, kol, kol, w)
	}
}

// namaPilihan = nama tampil seluruh pilihan aktif satu dropdown.
func namaPilihan(list string) []string {
	opts, err := options.Active(list, "")
	if err != nil {
		return nil
	}
	out := make([]string, 0, len(opts))
	for _, o := range opts {
		out = append(out, o.Name)
	}
	return out
}

// pilihanAturan = pilihan tetap sebuah aturan isian (mis. Corporate · Individual).
func pilihanAturan(key string) []string {
	if r, ok := vendor.RuleByKey(key); ok {
		return r.Choices()
	}
	return nil
}

// tulisDropdown menyusun sheet Master Dropdown Value.
//
// Mengembalikan rentang sel tiap kelompok (mis. "Tipe Supplier" →
// 'Master Dropdown Value'!$C$9:$C$10). Rentang itulah sumber dropdown Excel di
// sheet data (pasangDropdown), jadi daftar yang dibaca pengisi dan pilihan
// yang muncul di sel selalu sama.
func tulisDropdown(wb *excelize.File, g gayaTpl) (map[string]string, error) {
	if _, err := wb.NewSheet(SheetDropdown); err != nil {
		return nil, err
	}
	lihatPortal := "(lihat dropdown di formulir registrasi — daftarnya bertingkat)"

	type kelompok struct {
		field string
		nilai []string
	}
	mataUang := []string{}
	if opts, err := options.Active("currency", ""); err == nil {
		for _, o := range opts {
			// Bentuk yang sama dengan contoh templat: "IDR - Rupiah".
			mataUang = append(mataUang, o.Code+" - "+o.Name)
		}
	}
	pajak := pilihanPajak()
	daftar := []kelompok{
		{"Jenis Usaha Supplier", namaPilihan("business_type")},
		{KolomHubungan, vendor.RelationshipValues()},
		{"Tipe Supplier", pilihanAturan("vendor.record_type")},
		{"Kategori Bisnis", namaPilihan("business_category")},
		{"Jenis Alamat", namaPilihan("address_type")},
		{"Negara", namaPilihan("country")},
		{"Provinsi", []string{lihatPortal}},
		{"Kota/Kabupaten", []string{lihatPortal}},
		{"Kecamatan", []string{lihatPortal}},
		{"Kelurahan/Desa", []string{lihatPortal}},
		{dropdownTipeKontak, namaPilihan("contact_type")},
		{"Status PKP", pilihanAturan("vendor.pkp_status")},
		{"Subjek Pajak Supplier", pajak.subjek},
		{"Jenis Transaksi Pajak", pajak.jenis},
		{"Objek Pajak Supplier", pajak.objek},
		{KolomKualifikasiTpl, pajak.kualifikasi},
		{KolomSertifikatTpl, pajak.sertifikat},
		{"Metode Pembayaran", []string{"Bank Transfer"}},
		{"Bank Country", []string{"(sama dengan daftar Negara di atas)"}},
		{dropdownMataUang, mataUang},
		{"Bank Group", namaPilihan("bank")},
		{KolomPeruntukan, namaPilihan("address_purpose")},
		{dropdownYaTidak, []string{"Ya", "Tidak"}},
	}

	tulisSel(wb, SheetDropdown, 1, 1, []string{"No", "Field / Column", "Value Dropdown"}, g.header)
	rentang := map[string]string{}
	baris, no := 2, 1
	for _, k := range daftar {
		awal := baris
		for _, v := range k.nilai {
			tulisSel(wb, SheetDropdown, baris, 1, []string{fmt.Sprint(no), k.field, v}, g.isi)
			baris++
			no++
		}
		if baris > awal {
			rentang[k.field] = fmt.Sprintf("'%s'!$C$%d:$C$%d", SheetDropdown, awal, baris-1)
		}
	}
	lebarKolom(wb, SheetDropdown, 6, 34, 48)
	return rentang, wb.SetPanes(SheetDropdown, &excelize.Panes{
		Freeze: true, YSplit: 1, TopLeftCell: "A2", ActivePane: "bottomLeft",
	})
}

// Nama kelompok Master Dropdown Value yang berbeda dari judul kolom datanya.
const (
	dropdownTipeKontak = "Tipe Kontak Utama"
	dropdownMataUang   = "Currency / Bank Account Currency"
	// dropdownYaTidak = pilihan kolom Alamat/Kontak/Rekening Utama.
	dropdownYaTidak = "Utama (Ya / Tidak)"
)

// pilihanPajakTpl = nilai unik tiap kolom pajak dari tabel referensi aktif.
type pilihanPajakTpl struct {
	subjek, jenis, objek, kualifikasi, sertifikat []string
}

func pilihanPajak() pilihanPajakTpl {
	out := pilihanPajakTpl{}
	unik := func(dst *[]string, seen map[string]bool, v string) {
		v = strings.TrimSpace(v)
		if v == "" || seen[v] {
			return
		}
		seen[v] = true
		*dst = append(*dst, v)
	}
	if refs, err := vendor.PphReferences(true); err == nil {
		s1, s2, s3, s4 := map[string]bool{}, map[string]bool{}, map[string]bool{}, map[string]bool{}
		for _, r := range refs {
			unik(&out.subjek, s1, r.TaxCategory)
			unik(&out.jenis, s2, r.ObjectCategory)
			unik(&out.objek, s3, r.ObjectType)
			unik(&out.kualifikasi, s4, r.Qualification)
		}
	}
	if provs, err := vendor.SpecialProvisions(true); err == nil {
		seen := map[string]bool{}
		for _, sp := range provs {
			unik(&out.sertifikat, seen, sp.Label)
		}
	}
	return out
}

// sumberDropdown = kolom sheet data → kelompok Master Dropdown Value yang
// menjadi pilihannya. Provinsi s.d. Kelurahan tidak diberi dropdown: daftarnya
// bertingkat dan berisi puluhan ribu baris, jadi tetap diketik.
var sumberDropdown = map[string]map[string]string{
	SheetVendor: {
		KolomHubungan:       KolomHubungan,
		"Tipe Supplier":     "Tipe Supplier",
		"Kategori Bisnis":   "Kategori Bisnis",
		"Metode Pembayaran": "Metode Pembayaran",
		"Status PKP":        "Status PKP",
		// Berkas lama (dan berkas baris-gagalnya) masih menulis alamat di sini.
		"Jenis Alamat": "Jenis Alamat",
		"Negara":       "Negara",
	},
	SheetAddress: {
		"Jenis Alamat":   "Jenis Alamat",
		"Negara":         "Negara",
		KolomPeruntukan:  KolomPeruntukan,
		KolomAlamatUtama: dropdownYaTidak,
	},
	SheetContact: {"Tipe Kontak": dropdownTipeKontak, KolomKontakUtama: dropdownYaTidak},
	SheetTax: {
		"Subjek Pajak Supplier": "Subjek Pajak Supplier",
		"Jenis Transaksi Pajak": "Jenis Transaksi Pajak",
		"Objek Pajak Supplier":  "Objek Pajak Supplier",
		KolomKualifikasiTpl:     KolomKualifikasiTpl,
		KolomSertifikatTpl:      KolomSertifikatTpl,
	},
	SheetBank: {
		"Negara Bank":       "Negara",
		"Metode Pembayaran": "Metode Pembayaran",
		"Bank Group":        "Bank Group",
		"Mata Uang":         dropdownMataUang,
		KolomRekeningUtama:  dropdownYaTidak,
	},
}

// barisDropdownAkhir = sampai baris berapa dropdown dipasang di sheet data.
const barisDropdownAkhir = 2000

// pasangDropdown memasang dropdown Excel pada kolom sheet data yang
// pilihannya tetap. Nilai di luar daftar ditolak Excel saat diketik; yang
// ditempel (paste) tidak diperiksa Excel, tetapi tetap diperiksa saat diunggah.
func pasangDropdown(wb *excelize.File, sheet string, header []string, barisMulai int, rentang map[string]string) error {
	for j, h := range header {
		kelompok, ok := sumberDropdown[sheet][h]
		if !ok {
			continue
		}
		sumber, ok := rentang[kelompok]
		if !ok {
			continue
		}
		kol, err := excelize.ColumnNumberToName(j + 1)
		if err != nil {
			return err
		}
		dv := excelize.NewDataValidation(true)
		dv.Sqref = fmt.Sprintf("%s%d:%s%d", kol, barisMulai, kol, barisDropdownAkhir)
		dv.SetSqrefDropList(sumber)
		dv.SetError(excelize.DataValidationErrorStyleStop, h,
			"Pilih dari daftar. Daftar lengkapnya ada di sheet "+SheetDropdown+".")
		if err := wb.AddDataValidation(sheet, dv); err != nil {
			return err
		}
	}
	return nil
}

// tipeSupplierUntuk = Tipe Supplier yang boleh memakai sebuah Subjek Pajak.
func tipeSupplierUntuk(subjek string) string {
	switch subjek {
	case "Badan":
		return "Corporate"
	case "Orang Pribadi":
		return "Individual"
	}
	return "Corporate & Individual"
}

// judulContohBoq = judul kolom contoh kode di kedua tabel. Disebut "Contoh"
// supaya tidak dibaca sebagai kode yang diisikan sistem: kodenya tetap diketik
// di sheet Vendor Tax.
const judulContohBoq = "Contoh Kode Bukti Potong Pajak / Kode Pajak BOQ"

// kodeBoqTampil = isi kolom contoh kode; "-" bila tidak ada contohnya.
func kodeBoqTampil(kode string) string {
	if strings.TrimSpace(kode) == "" {
		return "-"
	}
	return kode
}

// tulisMappingTax menyusun sheet Master & Mapping Tax: tabel objek pajak di
// kiri, tabel Sertifikat Khusus di kanan — susunan templat Procurement.
func tulisMappingTax(wb *excelize.File, g gayaTpl) error {
	if _, err := wb.NewSheet(SheetMappingTax); err != nil {
		return err
	}
	const judulDi = 2

	kiri := []string{"No", "Tipe Supplier", "Subjek Pajak Supplier", "Jenis Transaksi Pajak", "Objek Pajak Supplier",
		"Sertifikasi / Kualifikasi Jasa Konstruksi", "Kategori PPh", "Tarif PPh",
		judulContohBoq}
	tulisSel(wb, SheetMappingTax, judulDi, 1, kiri, g.header)
	refs, err := vendor.PphReferences(true)
	if err != nil {
		return err
	}
	// Dikelompokkan per Subjek Pajak seperti templat Procurement: Badan,
	// Orang Pribadi, lalu Supplier Khusus; di dalamnya urutan tabel.
	urutSubjek := map[string]int{"Badan": 0, "Orang Pribadi": 1, vendor.SpecialTaxCategory: 2}
	sort.SliceStable(refs, func(i, j int) bool {
		return urutSubjek[refs[i].TaxCategory] < urutSubjek[refs[j].TaxCategory]
	})
	for i, r := range refs {
		tulisSel(wb, SheetMappingTax, judulDi+1+i, 1, []string{
			fmt.Sprint(i + 1), tipeSupplierUntuk(r.TaxCategory), r.TaxCategory, r.ObjectCategory, r.ObjectType,
			r.Qualification, r.PphCategory, review.FormatRate(r.Rate, r.RateNote),
			kodeBoqTampil(r.KodeBoq),
		}, g.isi)
	}

	// Tabel kanan, dipisah satu kolom kosong. Satu baris per Subjek Pajak yang
	// boleh memakainya, seperti templat Procurement.
	mulai := len(kiri) + 2
	judulKanan, _ := excelize.CoordinatesToCellName(mulai, judulDi-1)
	_ = wb.SetCellStr(SheetMappingTax, judulKanan, "Special Treatment Supplier / Sertifikat Khusus Pajak")
	_ = wb.SetCellStyle(SheetMappingTax, judulKanan, judulKanan, g.catatan)
	kanan := []string{"No", "Subjek Pajak", "Condition / Criteria", "Required Document",
		"Special Kategori PPh", "Special Tarif PPh", judulContohBoq}
	tulisSel(wb, SheetMappingTax, judulDi, mulai, kanan, g.header)
	provs, err := vendor.SpecialProvisions(true)
	if err != nil {
		return err
	}
	no := 1
	for _, sp := range provs {
		subjek := []string{"Badan", "Orang Pribadi", vendor.SpecialTaxCategory}
		switch sp.AppliesTo {
		case "Corporate":
			subjek = []string{"Badan", vendor.SpecialTaxCategory}
		case "Individual":
			subjek = []string{"Orang Pribadi", vendor.SpecialTaxCategory}
		}
		kode := kodeBoqTampil(sp.KodeBoq)
		for _, s := range subjek {
			tulisSel(wb, SheetMappingTax, judulDi+no, mulai, []string{
				fmt.Sprint(no), s, sp.Label, sp.RequiredDoc, sp.PphCategory,
				review.FormatRate(sp.Rate, ""), kode,
			}, g.isi)
			no++
		}
	}

	lebarKolom(wb, SheetMappingTax, 5, 22, 18, 42, 48, 40, 16, 14, 22, 3, 5, 16, 52, 40, 14, 12, 22)
	return wb.SetPanes(SheetMappingTax, &excelize.Panes{
		Freeze: true, YSplit: judulDi, TopLeftCell: fmt.Sprintf("A%d", judulDi+1), ActivePane: "bottomLeft",
	})
}
