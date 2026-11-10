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
)

// Keterangan Petunjuk yang dipakai beberapa kolom.
const (
	ketFormulir       = "Tulis persis seperti yang tampil di formulir registrasi."
	ketMappingTax     = "Sesuaikan dengan mapping value pada dropdown yang ada di sheet " + SheetMappingTax + "."
	ketDropdownPortal = "Sesuaikan dengan value pada dropdown yang ada dalam portal"
)

// urutanPetunjuk = baris sheet Petunjuk, urut seperti templat Procurement:
// mengikuti urutan formulir registrasi (kontak sebelum Fax & Email), bukan
// urutan kolom per sheet. Kolom bantu (Nama Supplier, No) dan Supplier Group
// tidak dijelaskan di sana.
var urutanPetunjuk = func() []struct{ sheet, judul string } {
	out := []struct{ sheet, judul string }{}
	tambah := func(sheet string, judul ...string) {
		for _, j := range judul {
			out = append(out, struct{ sheet, judul string }{sheet, j})
		}
	}
	tambah(SheetVendor, KolomKunci, "Supplier ID", "Nama Supplier", "Tipe Supplier", "Jenis Alamat",
		"Negara", "Provinsi", "Kota/Kabupaten", "Kecamatan", "Kelurahan/Desa", "Kode Pos", "Alamat Lengkap")
	tambah(SheetContact, "Tipe Kontak", "Nama Depan", "Nama Belakang", "Nomor Handphone 1", "Nomor Handphone 2")
	tambah(SheetVendor, "Fax", "Email", "Nama Sesuai NPWP", "NPWP 16 Digit/TIN", "NITKU", "Alamat NPWP", "Status PKP")
	tambah(SheetTax, "Subjek Pajak Supplier", "Jenis Transaksi Pajak", "Objek Pajak Supplier",
		KolomKualifikasiTpl, "Keterangan", KolomSertifikatTpl, "Kode Bukti Potong Pajak / Kode Pajak BOQ",
		"Tarif PPh & Kategori PPh")
	tambah(SheetBank, "Negara Bank", "Metode Pembayaran", "Bank Group", "Mata Uang", "Nama Pemilik Rekening",
		"Nomor Rekening Bank", "Swift Code", "Nama Bank")
	return out
}()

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
func tulisDropdown(wb *excelize.File, g gayaTpl) error {
	if _, err := wb.NewSheet(SheetDropdown); err != nil {
		return err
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
	daftar := []kelompok{
		{"Jenis Usaha Supplier", namaPilihan("business_type")},
		{"Tipe Supplier", pilihanAturan("vendor.record_type")},
		{"Jenis Alamat", namaPilihan("address_type")},
		{"Negara", namaPilihan("country")},
		{"Provinsi", []string{lihatPortal}},
		{"Kota/Kabupaten", []string{lihatPortal}},
		{"Kecamatan", []string{lihatPortal}},
		{"Kelurahan/Desa", []string{lihatPortal}},
		{"Tipe Kontak Utama", namaPilihan("contact_type")},
		{"Status PKP", pilihanAturan("vendor.pkp_status")},
		{"Metode Pembayaran", []string{"Bank Transfer"}},
		{"Bank Country", []string{"(sama dengan daftar Negara di atas)"}},
		{"Currency / Bank Account Currency", mataUang},
		{"Bank Group", namaPilihan("bank")},
	}

	tulisSel(wb, SheetDropdown, 1, 1, []string{"No", "Field / Column", "Value Dropdown"}, g.header)
	baris, no := 2, 1
	for _, k := range daftar {
		for _, v := range k.nilai {
			tulisSel(wb, SheetDropdown, baris, 1, []string{fmt.Sprint(no), k.field, v}, g.isi)
			baris++
			no++
		}
	}
	lebarKolom(wb, SheetDropdown, 6, 34, 48)
	return wb.SetPanes(SheetDropdown, &excelize.Panes{
		Freeze: true, YSplit: 1, TopLeftCell: "A2", ActivePane: "bottomLeft",
	})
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
