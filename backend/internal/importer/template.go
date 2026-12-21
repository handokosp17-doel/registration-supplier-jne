package importer

// Templat berkas impor massal — .xlsx yang bisa diunduh lalu diisi.
//
// Bentuknya mengikuti templat yang disusun tim Procurement: judul kolom
// berbahasa Indonesia seperti yang tampil di portal, dua baris catatan di atas
// judul, dan satu baris contoh ber-Row Key 1 yang tidak ikut diimpor (lihat
// format.go). Pembaca berkas tetap menerima berkas hasil Export.
//
// Sheet "Petunjuk" menjawab "kolomnya diisi apa?", dan jawabannya DIRAKIT dari
// tabel aturan yang sama dengan yang menolak isian (vendor/rules.go) serta
// dari dropdown yang diatur superadmin. Petunjuk yang diketik tangan akan
// menyesatkan pada hari pertama salah satu aturannya berubah — dan yang
// membacanya tidak akan pernah tahu bahwa ia sudah basi.

import (
	"bytes"
	"fmt"
	"strings"

	"github.com/xuri/excelize/v2"

	"backend/internal/options"
	"backend/internal/vendor"
)

// Isi kolom "Mandatory?" pada Petunjuk.
const (
	Wajib    = "Mandatory"
	Opsional = "Opsional"
	Abaikan  = "Abaikan"
)

// Kolom yang wajib bila keadaan tertentu (Kualifikasi, Keterangan, Sertifikat
// Khusus) ditandai Opsional dan keterangannya dimulai "Wajib jika ...",
// seperti templat Procurement 2026-11.

// SheetPetunjuk berisi keterangan tiap kolom. Namanya tidak dikenali pembaca
// berkas, jadi ia diabaikan saat berkasnya diunggah kembali — templat yang
// sudah diisi bisa langsung dipakai tanpa menghapus sheet ini lebih dulu.
const SheetPetunjuk = "Petunjuk"

// kolomTpl = satu kolom templat.
//
// rule menunjuk aturan di vendor/rules.go; wajib-tidaknya, formatnya, dan
// pilihannya dibaca dari sana. Kolom tanpa aturan (kunci, kolom bantu, kolom
// yang dihitung sistem) memakai wajib/format/ket yang ditulis di sini.
type kolomTpl struct {
	judul string
	rule  string
	wajib string
	// format/ket menimpa hasil aturan bila diisi.
	format, ket string
	contoh      string
}

// lembarTpl = satu sheet data beserta catatan di atas judulnya.
type lembarTpl struct {
	sheet   string
	catatan string
	kolom   []kolomTpl
	// contohLain = baris contoh berikutnya (mis. kontak kedua), sejajar kolom.
	contohLain [][]string
}

const catatanContoh = "- Value pada Row Key 1 hanya sampel, isi mulai dengan Row Key 2 tanpa menghapus value sampel"

// kolomKunci, kolomNamaBantu, dan kolomNo dipakai keempat sheet.
func kolomKunci() kolomTpl {
	return kolomTpl{judul: KolomKunci, wajib: Wajib, contoh: KunciContoh,
		ket: "Kolom penghubung Supplier untuk semua sheet. Isi 2, 3, 4, dan seterusnya — dan pakai angka " +
			"yang sama di sheet lain untuk vendor yang sama. Row Key 1 adalah baris contoh dan tidak diimpor. " +
			"BUKAN nomor registrasi: nomornya dibuat sistem."}
}

func kolomNamaBantu() kolomTpl {
	return kolomTpl{judul: "Nama Supplier", wajib: Opsional, contoh: "PT Contoh Sejahtera",
		ket: "Hanya untuk memudahkan membaca; tidak diimpor. Yang menghubungkan adalah Row Key."}
}

// kolomSupplierIDBantu = Supplier ID di sheet anak: bantu membaca saja, sama
// seperti Nama Supplier. Kode vendornya dibaca dari sheet Vendor Master.
func kolomSupplierIDBantu() kolomTpl {
	return kolomTpl{judul: "Supplier ID", wajib: Opsional,
		ket: "Hanya untuk memudahkan membaca; tidak diimpor. Yang menghubungkan adalah Row Key."}
}

// kolomUtama = penanda baris utama (Alamat/Kontak/Rekening Utama).
func kolomUtama(judul, apa string) kolomTpl {
	return kolomTpl{judul: judul, wajib: Opsional, format: "Ya / Tidak", contoh: "Ya",
		ket: fmt.Sprintf("Ya untuk %s utama — satu per supplier; Tidak untuk yang lain. Bila tidak ada yang Ya, "+
			"baris pertama menjadi %s utama.", apa, apa)}
}

func kolomNo(apa string) kolomTpl {
	return kolomTpl{judul: "No", wajib: Opsional, contoh: "1",
		ket: fmt.Sprintf("Urutan %s bila supplier punya lebih dari satu. Baris pertama menjadi %s utama.", apa, apa)}
}

// susunLembar menyusun keempat sheet data. Pilihan dropdown dibaca saat
// templat diunduh, jadi daftarnya selalu yang berlaku hari itu.
func susunLembar() []lembarTpl {
	return []lembarTpl{
		{
			sheet: SheetVendor,
			catatan: "- Sheet ini merupakan sheet master yang berisi 1 supplier dalam 1 baris dengan kolom " +
				"\"Row Key\" sebagai penghubung dengan informasi dalam sheet-sheet lain",
			kolom: []kolomTpl{
				kolomKunci(),
				{judul: "Supplier ID", wajib: Opsional,
					ket: "Kode vendor di ERP. Kalau diisi, tidak boleh sama dengan vendor lain."},
				{judul: "Supplier Group", wajib: Opsional,
					ket: "Kelompok vendor di ERP. Boleh dikosongkan."},
				{judul: "Nama Supplier", rule: "vendor.vendor_name", contoh: "PT Contoh Sejahtera",
					ket: "Ditulis lengkap dengan jenis usahanya tanpa titik, mis. PT Maju Jaya. Jenis usaha bisa " +
						"dicek di sheet " + SheetDropdown + "."},
				{judul: KolomHubungan, wajib: Wajib, contoh: vendor.RelationshipSpendAuthorized,
					ket: "Pilihan: " + strings.Join(vendor.RelationshipValues(), " · ") + ". " +
						vendor.RelationshipProspective + " = sudah terdaftar tetapi belum boleh ditransaksikan; " +
						vendor.RelationshipSpendAuthorized + " = boleh menerima PO dan pembayaran."},
				{judul: "Tipe Supplier", rule: "vendor.record_type", contoh: "Corporate"},
				{judul: "Kategori Bisnis", rule: "vendor.business_category", contoh: "Logistics & Transportation",
					ket: pilihanPortal("business_category")},
				{judul: "Web", rule: "vendor.web_url", contoh: "www.contoh.co.id",
					ket: "Opsional. Alamat situs web resmi perusahaan, boleh tanpa https://."},
				{judul: "Fax", rule: "vendor.fax", ket: " "},
				{judul: "Email", rule: "vendor.email", contoh: "finance@contoh.co.id", ket: "Sesuai format email."},
				{judul: KolomPaymentTerms, wajib: Opsional, contoh: vendor.DefaultPaymentTerms,
					format: "D + 3 digit jumlah hari",
					ket: "Kosongkan untuk default " + vendor.DefaultPaymentTerms + " (30 hari). Boleh ditulis jumlah " +
						"harinya saja, mis. 45 menjadi D045."},
				{judul: "Metode Pembayaran", wajib: "Default Bank Transfer", contoh: "Bank Transfer",
					ket: "Pilihan: Bank Transfer. Kosongkan untuk Bank Transfer."},
				{judul: "Nama Sesuai NPWP", rule: "vendor.npwp_name", contoh: "PT Contoh Sejahtera", ket: " "},
				{judul: "NPWP 16 Digit/TIN", rule: "vendor.npwp_16", contoh: "0912345678901234",
					format: "16 digit untuk NPWP",
					ket:    "16 digit tanpa titik. Vendor luar negeri mengisi TIN negaranya."},
				{judul: "NITKU", rule: "vendor.npwp_nitku", contoh: "0912345678901234000000", format: "22 digit",
					ket: "22 digit tanpa titik. Kosongkan untuk vendor luar negeri."},
				{judul: "Alamat NPWP", rule: "vendor.npwp_address", contoh: "Jl. Contoh No. 1, Jakarta Timur", ket: " "},
				{judul: "Status PKP", rule: "vendor.pkp_status", contoh: "PKP"},
			},
		},
		{
			sheet:   SheetAddress,
			catatan: "- Satu baris per alamat. Tandai satu alamat utama dengan \"Ya\" di kolom Alamat Utama",
			kolom: []kolomTpl{
				kolomKunci(), kolomSupplierIDBantu(), kolomNamaBantu(),
				{judul: "Jenis Alamat", rule: "vendor.address_type", contoh: "Kantor Pusat",
					ket: pilihanPortal("address_type")},
				{judul: "Negara", rule: "vendor.country", contoh: "Indonesia", ket: ketFormulir},
				{judul: "Provinsi", rule: "vendor.province", contoh: "DKI Jakarta", ket: ketFormulir},
				{judul: "Kota/Kabupaten", rule: "vendor.city", contoh: "Kota Jakarta Timur", ket: ketFormulir},
				{judul: "Kecamatan", rule: "vendor.district", contoh: "Cakung", ket: ketFormulir},
				{judul: "Kelurahan/Desa", rule: "vendor.village", contoh: "Pulo Gadung", ket: ketFormulir},
				{judul: "Kode Pos", rule: "vendor.postal_code", contoh: "13920", ket: " "},
				{judul: "Alamat Lengkap", rule: "vendor.address", contoh: "Jl. Contoh No. 1", ket: "Alamat Lengkap"},
				{judul: KolomPeruntukan, rule: "vendor.address_purpose", contoh: "Kantor Utama",
					ket: pilihanPortal("address_purpose")},
				kolomUtama(KolomAlamatUtama, "alamat"),
			},
			contohLain: [][]string{{KunciContoh, "", "PT Contoh Sejahtera", "Kantor Cabang", "Indonesia", "Jawa Barat",
				"Kota Bandung", "Sumur Bandung", "Braga", "40111", "Jl. Braga No. 10", "Kantor Penagihan", "Tidak"}},
		},
		{
			sheet:   SheetContact,
			catatan: "- Gunakan kolom \"No\" untuk penanda urutan kontak jika supplier memiliki lebih dari 1 kontak",
			kolom: []kolomTpl{
				kolomKunci(), kolomSupplierIDBantu(), kolomNamaBantu(), kolomNo("kontak"),
				{judul: "Tipe Kontak", rule: "contact.contact_type", contoh: "Invoice & Billing"},
				{judul: "Nama Depan", rule: "contact.first_name", contoh: "Joko", ket: " "},
				{judul: "Nama Belakang", rule: "contact.last_name", contoh: "Nurdin", ket: " "},
				{judul: KolomNomorKontak1, rule: "contact.phone", contoh: "082129384738", ket: " "},
				{judul: KolomNomorKontak2, rule: "contact.phone2", ket: " "},
				{judul: KolomEmailCP, rule: "contact.email", contoh: "joko@contoh.co.id",
					ket: "Email kerja kontak ini. Kosong = memakai Email Perusahaan di sheet Vendor Master."},
				kolomUtama(KolomKontakUtama, "kontak"),
			},
			contohLain: [][]string{{KunciContoh, "", "PT Contoh Sejahtera", "2", "Sales & Commercial", "Dedi", "Setyawan",
				"08352374848", "", "dedi@contoh.co.id", "Tidak"}},
		},
		{
			sheet: SheetTax,
			catatan: "- Gunakan kolom \"No\" untuk penanda urutan jenis transaksi jika supplier memiliki lebih dari " +
				"1 jenis transaksi, lalu sesuaikan mappingan jenis transaksi sesuai dengan yang ada di dalam portal",
			kolom: []kolomTpl{
				kolomKunci(), kolomSupplierIDBantu(), kolomNamaBantu(), kolomNo("objek pajak"),
				{judul: "Subjek Pajak Supplier", wajib: Wajib, contoh: "Badan", ket: ketMappingTax},
				{judul: "Jenis Transaksi Pajak", wajib: Wajib, contoh: "Jasa", ket: ketMappingTax},
				{judul: "Objek Pajak Supplier", wajib: "Mandatory jika Jenis transaksi memiliki mappingan objek pajak",
					contoh: "Jasa Konsultan", ket: ketMappingTax},
				{judul: KolomKualifikasiTpl, wajib: Opsional,
					ket: "Wajib jika objek pajak adalah Kontruksi atas Jasa dan Material (Badan Usaha & Perorangan) " +
						"dan " + strings.ToLower(ketMappingTax[:1]) + ketMappingTax[1:]},
				{judul: "Keterangan", rule: "mapping.note", wajib: Opsional,
					ket: "Wajib jika objek pajaknya bersifat \"Lain-lain\" atau tidak ada dalam value dropdown " +
						"yang ada di sheet " + SheetMappingTax + "."},
				{judul: KolomSertifikatTpl, wajib: Opsional,
					ket: "Wajib jika supplier memiliki sertifikat keringanan pajak/special treatment. Tulis persis " +
						"seperti di tabel Special Treatment pada sheet " + SheetMappingTax + "."},
				{judul: KolomKodeBoqTpl, rule: "mapping.kode_boq", contoh: "24-104-03",
					ket: "Sesuai dengan kode bukti potong yang dimiliki supplier. Contoh kode per objek pajak ada " +
						"di sheet " + SheetMappingTax + " — hanya contoh, tidak diisikan sistem. Kosongkan untuk " +
						"Pembelian Barang / Material (tidak dipotong PPh)."},
				{judul: "Tarif PPh & Kategori PPh", wajib: Abaikan,
					ket: "Dihitung sistem dari objek pajak dan Sertifikat Khususnya. Diisi atau tidak, hasilnya sama."},
			},
			contohLain: [][]string{{KunciContoh, "", "PT Contoh Sejahtera", "2", "Badan", "Jasa", "Jasa Teknik",
				"", "", "", "24-104-01", ""}},
		},
		{
			sheet:   SheetBank,
			catatan: "- Gunakan kolom \"No\" untuk penanda urutan rekening jika supplier memiliki lebih dari 1 rekening",
			kolom: []kolomTpl{
				kolomKunci(), kolomSupplierIDBantu(), kolomNamaBantu(), kolomNo("rekening"),
				{judul: "Negara Bank", rule: "bank.bank_country", contoh: "Indonesia", ket: ketDropdownPortal},
				{judul: "Metode Pembayaran", wajib: "Default Bank Transfer", contoh: "Bank Transfer",
					ket: "Pilihan: Bank Transfer. Dipakai bila kolom yang sama di sheet " + SheetVendor + " kosong."},
				{judul: "Bank Group", rule: "bank.bank_group", contoh: "Bank Central Asia (BCA)",
					ket: ketDropdownPortal + " (lihat sheet " + SheetDropdown + ")."},
				{judul: "Mata Uang", rule: "bank.bank_currency", contoh: "IDR - Rupiah", ket: ketDropdownPortal},
				{judul: "Nama Pemilik Rekening", rule: "bank.bank_account_name", contoh: "PT Contoh Sejahtera",
					ket: "Ditulis persis seperti di buku tabungan."},
				{judul: "Nomor Rekening Bank", rule: "bank.bank_account_number", contoh: "7236726338", ket: " "},
				{judul: "Swift Code", rule: "bank.bank_swift_code", contoh: "CENAIDJAXXX",
					ket: "Sesuaikan dengan kode swift code yang dimiliki oleh bank supplier (8 atau 11 huruf/angka)."},
				{judul: KolomCabangBank, rule: "bank.bank_branch", contoh: "KCU Sudirman",
					ket: "Kantor cabang tempat rekening dibuka, mis. KCU Sudirman."},
				{judul: "Nama Bank", wajib: Abaikan,
					ket: "Dibuat sistem dari singkatan bank dan 5 digit terakhir nomor rekening, mis. BCA_26338."},
				kolomUtama(KolomRekeningUtama, "rekening"),
			},
		},
	}
}

// pilihanPortal menyebut pilihan sebuah dropdown dengan nama yang tampil di
// portal. Nilai simpanannya (mis. Head Office) juga diterima, tetapi yang
// dikenal pengisi adalah yang ia lihat di layar.
func pilihanPortal(list string) string {
	opts, err := options.Active(list, "")
	if err != nil || len(opts) == 0 {
		return ""
	}
	nama := make([]string, 0, len(opts))
	for _, o := range opts {
		nama = append(nama, o.Name)
	}
	return "Pilihan: " + strings.Join(nama, " · ")
}

// BuildTemplate menyusun berkas templatnya.
func BuildTemplate() ([]byte, error) {
	wb := excelize.NewFile()
	defer wb.Close()

	g, err := buatGaya(wb)
	if err != nil {
		return nil, err
	}
	lembar := susunLembar()
	if err := tulisPetunjuk(wb, lembar, g); err != nil {
		return nil, err
	}
	rentang, err := tulisDropdown(wb, g)
	if err != nil {
		return nil, err
	}
	if err := tulisMappingTax(wb, g); err != nil {
		return nil, err
	}
	for _, l := range lembar {
		header := make([]string, len(l.kolom))
		contoh := make([]string, len(l.kolom))
		for i, k := range l.kolom {
			header[i] = k.judul
			contoh[i] = k.contoh
		}
		rows := append([][]string{contoh}, l.contohLain...)
		catatan := []string{l.catatan, catatanContoh}
		if err := tulisLembar(wb, l.sheet, catatan, header, rows, g); err != nil {
			return nil, err
		}
		// Baris contoh ikut berdropdown: ia ada di baris pertama di bawah judul.
		if err := pasangDropdown(wb, l.sheet, header, len(catatan)+2, rentang); err != nil {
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

// JudulTemplat = judul kolom satu sheet data templat, urut seperti di templat.
// Export memakainya supaya berkas hasil export dan templat impor membaca sama.
func JudulTemplat(sheet string) []string {
	for _, l := range susunLembar() {
		if l.sheet != sheet {
			continue
		}
		out := make([]string, len(l.kolom))
		for i, k := range l.kolom {
			out[i] = k.judul
		}
		return out
	}
	return nil
}

// TulisLembarBergaya menulis satu sheet dengan gaya dan ukuran templat —
// catatan di atas, judul abu-abu berbingkai, isi berformat Teks. Dipakai
// export. Kolom yang tidak ada di templat diberi lebar lebarLain.
//
// Mengembalikan nomor baris judul; baris data mulai tepat di bawahnya.
func TulisLembarBergaya(wb *excelize.File, nama string, catatan, header []string, rows [][]string, lebarLain float64) (int, error) {
	g, err := buatGaya(wb)
	if err != nil {
		return 0, err
	}
	if err := tulisLembar(wb, nama, catatan, header, rows, g); err != nil {
		return 0, err
	}
	t := tata[nama]
	for j, h := range header {
		if _, ok := t.lebar[h]; ok || t.lebarBawaan > 0 {
			continue
		}
		kol, _ := excelize.ColumnNumberToName(j + 1)
		_ = wb.SetColWidth(nama, kol, kol, lebarLain)
	}
	judulDi := len(catatan) + 1
	_ = wb.SetPanes(nama, &excelize.Panes{
		Freeze: true, YSplit: judulDi, TopLeftCell: fmt.Sprintf("A%d", judulDi+1), ActivePane: "bottomLeft",
	})
	return judulDi, nil
}

// gayaTpl = gaya sel templat, meniru templat susunan tim Procurement: catatan
// tebal di atas, judul kolom tebal berlatar abu-abu dan berbingkai, baris
// contoh berbingkai. Seluruh isinya berformat Teks (lihat tulisLembar).
type gayaTpl struct {
	judulBesar, catatan, header, isi, isiTengah, isiPolos int
}

func buatGaya(wb *excelize.File) (gayaTpl, error) {
	bingkai := []excelize.Border{
		{Type: "left", Color: "000000", Style: 1}, {Type: "right", Color: "000000", Style: 1},
		{Type: "top", Color: "000000", Style: 1}, {Type: "bottom", Color: "000000", Style: 1},
	}
	teks := 49
	gaya := []*excelize.Style{
		{Font: &excelize.Font{Bold: true, Size: 18, Family: "Calibri"}, Alignment: &excelize.Alignment{Vertical: "center"}},
		{Font: &excelize.Font{Bold: true, Size: 14, Family: "Calibri"}, Alignment: &excelize.Alignment{Vertical: "center"}},
		{
			Font:      &excelize.Font{Bold: true, Size: 11, Family: "Calibri"},
			Fill:      excelize.Fill{Type: "pattern", Pattern: 1, Color: []string{"D0CECE"}},
			Border:    bingkai,
			Alignment: &excelize.Alignment{Horizontal: "center", Vertical: "center"},
			NumFmt:    teks,
		},
		{Border: bingkai, NumFmt: teks},
		{Border: bingkai, NumFmt: teks, Alignment: &excelize.Alignment{Horizontal: "center"}},
		{Font: &excelize.Font{Size: 11, Family: "Calibri"}, Alignment: &excelize.Alignment{Vertical: "center"}},
	}
	id := make([]int, len(gaya))
	for i, s := range gaya {
		var err error
		if id[i], err = wb.NewStyle(s); err != nil {
			return gayaTpl{}, err
		}
	}
	return gayaTpl{id[0], id[1], id[2], id[3], id[4], id[5]}, nil
}

// tataLembar = ukuran tiap sheet, disalin dari templat tim Procurement
// (template-import-supplier.xlsx) supaya berkas unduhannya sama persis.
type tataLembar struct {
	// lebar per judul kolom; judul yang tidak tercantum memakai lebarBawaan.
	lebar       map[string]float64
	lebarBawaan float64
	// tinggi baris catatan pertama dan kedua.
	tinggi [2]float64
	// tengah = judul kolom yang isinya rata tengah.
	tengah map[string]bool
}

var tata = map[string]tataLembar{
	SheetPetunjuk: {
		lebar: map[string]float64{
			"Sheet": 27, "Kolom": 32.90625, "Mandatory?": 30.36328125, "Format": 28.453125, "Keterangan": 139,
		},
		tinggi: [2]float64{23.5, 14.5},
	},
	SheetVendor: {
		lebar: map[string]float64{
			KolomKunci: 7.90625, "Supplier ID": 9.90625, "Supplier Group": 17.81640625,
			"Nama Supplier": 13.453125, KolomHubungan: 21, "Tipe Supplier": 11.6328125, "Jenis Alamat": 19,
			"Negara": 17.81640625, "Provinsi": 17, "Kota/Kabupaten": 23.08984375,
			"Kecamatan": 26.36328125, "Kelurahan/Desa": 20, "Kode Pos": 14.08984375,
			"Alamat Lengkap": 19.08984375, "Fax": 7.54296875, "Email": 17.1796875, "Kategori Bisnis": 24, "Web": 20, KolomPaymentTerms: 15,
			"Metode Pembayaran": 19,
			"Nama Sesuai NPWP":  24.26953125, "NPWP 16 Digit/TIN": 21.26953125, "NITKU": 12.26953125,
			"Alamat NPWP": 16.1796875, "Status PKP": 12.7265625,
		},
		tinggi: [2]float64{18.5, 18.5},
		tengah: map[string]bool{KolomKunci: true},
	},
	SheetAddress: {
		lebar: map[string]float64{
			KolomKunci: 7.90625, "Supplier ID": 9.90625, "Nama Supplier": 17.81640625, "Jenis Alamat": 19,
			"Negara": 17.81640625, "Provinsi": 17, "Kota/Kabupaten": 23.08984375,
			"Kecamatan": 26.36328125, "Kelurahan/Desa": 20, "Kode Pos": 14.08984375,
			"Alamat Lengkap": 40, KolomPeruntukan: 21, KolomAlamatUtama: 13,
		},
		tinggi: [2]float64{18.5, 18.5},
		tengah: map[string]bool{KolomKunci: true, KolomAlamatUtama: true},
	},
	SheetContact: {
		lebar: map[string]float64{
			KolomKunci: 7.81640625, "Supplier ID": 9.90625, "Nama Supplier": 17.81640625, "No": 3.1796875,
			"Tipe Kontak": 10.81640625, "Nama Depan": 12.08984375, "Nama Belakang": 13.81640625,
			KolomNomorKontak1: 19, KolomNomorKontak2: 18.54296875, KolomEmailCP: 24, KolomKontakUtama: 13,
		},
		tinggi: [2]float64{18.5, 14},
		tengah: map[string]bool{KolomKunci: true, "No": true, KolomKontakUtama: true},
	},
	SheetTax: {
		lebar: map[string]float64{
			KolomKunci: 11.453125, "Supplier ID": 9.90625, "Nama Supplier": 17.81640625, "No": 3.1796875,
			"Subjek Pajak Supplier": 19, "Jenis Transaksi Pajak": 18.453125,
			"Objek Pajak Supplier": 18.36328125, KolomKualifikasiTpl: 16.26953125,
			"Keterangan": 10.453125, KolomSertifikatTpl: 15, KolomKodeBoqTpl: 20.26953125,
			"Tarif PPh & Kategori PPh": 22.1796875,
		},
		tinggi: [2]float64{18.5, 18.5},
		tengah: map[string]bool{KolomKunci: true},
	},
	SheetBank: {
		lebar:       map[string]float64{KolomKunci: 7, "No": 3.1796875, KolomRekeningUtama: 14},
		lebarBawaan: 19.26953125,
		tinggi:      [2]float64{18.5, 18.5},
		tengah:      map[string]bool{KolomKunci: true, "No": true, KolomRekeningUtama: true},
	},
}

// tulisLembar menulis catatan di baris teratas, judul di bawahnya, lalu isi,
// dengan ukuran dan gaya dari tata.
func tulisLembar(wb *excelize.File, nama string, catatan, header []string, rows [][]string, g gayaTpl) error {
	if _, err := wb.NewSheet(nama); err != nil {
		return err
	}
	for i, c := range catatan {
		if err := tulisBaris(wb, nama, i+1, []string{c}); err != nil {
			return err
		}
	}
	judulDi := len(catatan) + 1
	if err := tulisBaris(wb, nama, judulDi, header); err != nil {
		return err
	}
	// Seluruh kolom berformat Teks. Tanpa ini Excel mengubah NPWP, NITKU,
	// nomor rekening, dan nomor HP yang diketik menjadi angka — nol di depannya
	// hilang dan angka panjangnya menjadi 6.789012346E+14.
	if teks, err := wb.NewStyle(&excelize.Style{NumFmt: 49}); err == nil {
		kolomAkhir, _ := excelize.ColumnNumberToName(len(header))
		_ = wb.SetColStyle(nama, "A:"+kolomAkhir, teks)
	}
	for i, r := range rows {
		if err := tulisBaris(wb, nama, judulDi+1+i, r); err != nil {
			return err
		}
	}

	t := tata[nama]
	for i := range catatan {
		cell := fmt.Sprintf("A%d", i+1)
		_ = wb.SetCellStyle(nama, cell, cell, g.catatan)
		if i < len(t.tinggi) && t.tinggi[i] > 0 {
			_ = wb.SetRowHeight(nama, i+1, t.tinggi[i])
		}
	}
	kolomAkhir, _ := excelize.ColumnNumberToName(len(header))
	_ = wb.SetCellStyle(nama, fmt.Sprintf("A%d", judulDi), fmt.Sprintf("%s%d", kolomAkhir, judulDi), g.header)
	for j, h := range header {
		kol, _ := excelize.ColumnNumberToName(j + 1)
		gaya := g.isi
		if t.tengah[h] {
			gaya = g.isiTengah
		}
		if len(rows) > 0 {
			_ = wb.SetCellStyle(nama, fmt.Sprintf("%s%d", kol, judulDi+1), fmt.Sprintf("%s%d", kol, judulDi+len(rows)), gaya)
		}
		w, ok := t.lebar[h]
		if !ok {
			w = t.lebarBawaan
		}
		if w > 0 {
			_ = wb.SetColWidth(nama, kol, kol, w)
		}
	}
	return nil
}

// tulisPetunjuk menyusun tabel keterangan kolom dari aturan yang berlaku.
func tulisPetunjuk(wb *excelize.File, lembar []lembarTpl, g gayaTpl) error {
	rows := [][]string{}
	for _, u := range urutanPetunjuk {
		k, ok := kolomDi(lembar, u.sheet, u.judul)
		if !ok {
			return fmt.Errorf("petunjuk: kolom %s / %s tidak ada di templat", u.sheet, u.judul)
		}
		rows = append(rows, barisPetunjuk(u.tampil, k))
	}
	rows = append(rows, []string{"Dokumen", "(tidak lewat berkas ini)", "", "",
		"Dokumen tidak diisi di berkas impor. Setelah suppliernya masuk, kartu Dokumen Vendor di halaman " +
			"registrasinya menampilkan dokumen wajibnya menurut isian di atas — " +
			vendor.DocNPWP + " dan " + vendor.DocKTP + " untuk supplier Indonesia, " +
			vendor.DocNIB + " untuk badan usaha, " + vendor.DocNonPKP + " atau " + vendor.DocSPPKP +
			" menurut Status PKP, dokumen yang disyaratkan objek pajak dan Sertifikat Khususnya, serta " +
			vendor.DocPassbook + " untuk SETIAP rekening (" + vendor.DocBankStatement + " opsional). " +
			"Nomor dokumen dan masa berlakunya diisi di sana, bersamaan dengan berkasnya; " +
			vendor.DocSKB + " wajib menyebut Berlaku Dari dan Berlaku Sampai."})

	if err := tulisLembar(wb, SheetPetunjuk,
		[]string{"Isi hanya kolom/field di bawah ini pada sheet Vendor Master, Address, Contact Person, Vendor Tax, dan Bank Account", ""},
		[]string{"Sheet", "Kolom", "Mandatory?", "Format", "Keterangan"}, rows, g); err != nil {
		return err
	}
	// Judulnya lebih besar dari catatan sheet data.
	_ = wb.SetCellStyle(SheetPetunjuk, "A1", "A2", g.judulBesar)
	zoom := 85.0
	return wb.SetSheetView(SheetPetunjuk, 0, &excelize.ViewOptions{ZoomScale: &zoom})
}

// barisPetunjuk menerjemahkan satu kolom menjadi satu baris keterangan.
func barisPetunjuk(sheet string, k kolomTpl) []string {
	if k.rule == "" {
		return []string{sheet, k.judul, k.wajib, k.format, k.ket}
	}
	r, ok := vendor.RuleByKey(k.rule)
	if !ok {
		// Tidak mungkin terjadi selama peta kolomnya benar — dan kalau toh
		// terjadi, lebih baik terbaca di templat daripada diam-diam kosong.
		return []string{sheet, k.judul, "?", "", "aturan " + k.rule + " tidak ditemukan"}
	}

	wajib := Opsional
	if r.Required {
		wajib = Wajib
	}
	if k.wajib != "" {
		wajib = k.wajib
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
	if k.format != "" {
		format = []string{k.format}
	}

	keterangan := k.ket
	if strings.TrimSpace(keterangan) == "" && keterangan != "" {
		// " " = sengaja dikosongkan (templat Procurement tidak memberi
		// keterangan untuk kolom ini); formatnya sudah menjelaskan.
		return []string{sheet, k.judul, wajib, strings.Join(format, ", "), ""}
	}
	if keterangan == "" {
		keterangan = r.Hint
		if choices := r.Choices(); len(choices) > 0 {
			pilihan := "Pilihan: " + strings.Join(choices, " · ")
			if keterangan == "" {
				keterangan = pilihan
			} else {
				keterangan = pilihan + ". " + keterangan
			}
		}
		if r.Source != "" && keterangan == "" {
			keterangan = "Tulis persis seperti yang tampil di portal."
		}
	}

	return []string{sheet, k.judul, wajib, strings.Join(format, ", "), keterangan}
}
