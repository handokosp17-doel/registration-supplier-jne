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
	Wajib            = "Mandatory"
	Opsional         = "Opsional"
	Abaikan          = "Abaikan"
	WajibKondisional = "Kondisional"
)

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
		ket: "Kolom penghubung supplier untuk semua sheet. Isi 2, 3, 4, dan seterusnya — dan pakai angka " +
			"yang sama di sheet lain untuk supplier yang sama. BUKAN nomor registrasi: nomornya dibuat sistem."}
}

func kolomNamaBantu() kolomTpl {
	return kolomTpl{judul: "Nama Supplier", wajib: Opsional, contoh: "PT Contoh Sejahtera",
		ket: "Hanya untuk memudahkan membaca; tidak diimpor. Yang menghubungkan adalah Row Key."}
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
				{judul: "Nama Supplier", rule: "vendor.vendor_name", contoh: "PT Contoh Sejahtera"},
				{judul: "Tipe Supplier", rule: "vendor.record_type", contoh: "Corporate"},
				{judul: "Jenis Alamat", rule: "vendor.address_type", contoh: "Kantor Pusat",
					ket: pilihanPortal("address_type")},
				{judul: "Negara", rule: "vendor.country", contoh: "Indonesia",
					ket: "Tulis seperti yang tampil di portal, mis. Indonesia."},
				{judul: "Provinsi", rule: "vendor.province", contoh: "DKI Jakarta"},
				{judul: "Kota/Kabupaten", rule: "vendor.city", contoh: "Kota Jakarta Timur"},
				{judul: "Kecamatan", rule: "vendor.district", contoh: "Cakung"},
				{judul: "Kelurahan/Desa", rule: "vendor.village", contoh: "Pulo Gadung"},
				{judul: "Kode Pos", rule: "vendor.postal_code", contoh: "13920"},
				{judul: "Alamat Lengkap", rule: "vendor.address", contoh: "Jl. Contoh No. 1"},
				{judul: "Fax", rule: "vendor.fax"},
				{judul: "Email", rule: "vendor.email", contoh: "finance@contoh.co.id", ket: "Sesuai format email."},
				{judul: "Nama Sesuai NPWP", rule: "vendor.npwp_name", contoh: "PT Contoh Sejahtera"},
				{judul: "NPWP 16 Digit/TIN", rule: "vendor.npwp_16", contoh: "0912345678901234"},
				{judul: "NITKU", rule: "vendor.npwp_nitku", contoh: "0912345678901234000000",
					ket: "22 digit tanpa titik. Wajib untuk supplier Indonesia; kosongkan untuk vendor luar negeri."},
				{judul: "Alamat NPWP", rule: "vendor.npwp_address", contoh: "Jl. Contoh No. 1, Jakarta Timur"},
				{judul: "Status PKP", rule: "vendor.pkp_status", contoh: "PKP"},
			},
		},
		{
			sheet:   SheetContact,
			catatan: "- Gunakan kolom \"No\" untuk penanda urutan kontak jika supplier memiliki lebih dari 1 kontak",
			kolom: []kolomTpl{
				kolomKunci(), kolomNamaBantu(), kolomNo("kontak"),
				{judul: "Tipe Kontak", rule: "contact.contact_type", contoh: "Finance"},
				{judul: "Nama Depan", rule: "contact.first_name", contoh: "Joko"},
				{judul: "Nama Belakang", rule: "contact.last_name", contoh: "Nurdin"},
				{judul: "Nomor Handphone 1", rule: "contact.phone", contoh: "082129384738"},
				{judul: "Nomor Handphone 2", rule: "contact.phone2"},
			},
			contohLain: [][]string{{KunciContoh, "PT Contoh Sejahtera", "2", "Sales", "Dedi", "Setyawan", "08352374848", ""}},
		},
		{
			sheet: SheetTax,
			catatan: "- Gunakan kolom \"No\" untuk penanda urutan jenis transaksi jika supplier memiliki lebih dari " +
				"1 jenis transaksi, lalu sesuaikan dengan pilihan yang ada di dalam portal",
			kolom: []kolomTpl{
				kolomKunci(), kolomNamaBantu(), kolomNo("objek pajak"),
				{judul: "Subjek Pajak Supplier", wajib: Wajib, contoh: "Badan",
					ket: "Pilihan: Badan · Orang Pribadi · " + vendor.SpecialTaxCategory +
						". Harus cocok dengan Tipe Supplier: Corporate → Badan, Individual → Orang Pribadi; " +
						vendor.SpecialTaxCategory + " boleh untuk keduanya. Satu supplier hanya boleh satu Subjek Pajak."},
				{judul: "Jenis Transaksi Pajak", wajib: Wajib, contoh: "Jasa",
					ket: "Tulis persis seperti di dropdown portal (halaman Data Pajak), mis. Jasa."},
				{judul: "Objek Pajak Supplier", wajib: WajibKondisional, contoh: "Jasa Konsultan",
					ket: "Wajib bila Jenis Transaksinya punya objek pajak. Tulis persis seperti di dropdown portal, " +
						"mis. Jasa Konsultan, Jasa Teknik."},
				{judul: "Kualifikasi/Kondisi", wajib: WajibKondisional,
					ket: "Wajib bila satu objek punya beberapa kualifikasi dengan tarif berbeda " +
						"(mis. Pekerjaan Kontruksi: 1,75% / 2,65% / 4%)."},
				{judul: "Keterangan", rule: "mapping.note", wajib: WajibKondisional,
					ket: "Wajib bila objek pajaknya bersifat \"Lain-lain\" (mis. Jasa Lainnya) — tuliskan biaya apa " +
						"yang dimaksud. Objek yang tidak ada di dropdown portal: pilih objek Lain-lain-nya lalu " +
						"jelaskan di sini."},
				{judul: "Sertifikat Khusus", wajib: Opsional, ket: sertifikatPortal()},
				{judul: "Kode Pajak dalam BOQ", rule: "mapping.kode_boq", contoh: "24-100-01"},
				{judul: "Tarif PPh & Kategori PPh", wajib: Abaikan,
					ket: "Dihitung sistem dari objek pajak dan Sertifikat Khususnya. Diisi atau tidak, hasilnya sama."},
			},
			contohLain: [][]string{{KunciContoh, "PT Contoh Sejahtera", "2", "Badan", "Jasa", "Jasa Teknik",
				"", "", "", "24-100-02", ""}},
		},
		{
			sheet:   SheetBank,
			catatan: "- Gunakan kolom \"No\" untuk penanda urutan rekening jika supplier memiliki lebih dari 1 rekening",
			kolom: []kolomTpl{
				kolomKunci(), kolomNamaBantu(), kolomNo("rekening"),
				{judul: "Negara Bank", rule: "bank.bank_country", contoh: "Indonesia",
					ket: "Tulis seperti yang tampil di portal, mis. Indonesia."},
				{judul: "Metode Pembayaran", wajib: "Default Bank Transfer", contoh: "Bank Transfer",
					ket: "Pilihan: Bank Transfer. Boleh dikosongkan."},
				{judul: "Bank Group", rule: "bank.bank_group", contoh: "BCA",
					ket: "Singkatan atau nama bank seperti di dropdown portal, mis. BCA atau Bank Central Asia (BCA)."},
				{judul: "Mata Uang", rule: "bank.bank_currency", contoh: "IDR - Rupiah",
					ket: "Kode atau nama seperti di portal, mis. IDR atau IDR - Rupiah."},
				{judul: "Nama Pemilik Rekening", rule: "bank.bank_account_name", contoh: "PT Contoh Sejahtera"},
				{judul: "Nomor Rekening Bank", rule: "bank.bank_account_number", contoh: "7236726338"},
				{judul: "Nama Bank", wajib: Abaikan,
					ket: "Dibuat sistem dari singkatan bank dan 5 digit terakhir nomor rekening, mis. BCA_26338."},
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

// sertifikatPortal menyebut Sertifikat Khusus yang aktif.
func sertifikatPortal() string {
	ket := "Isi bila supplier memiliki sertifikat keringanan pajak / special treatment, tulis persis seperti " +
		"di portal. Dokumen sertifikatnya diunggah setelah impor."
	list, err := vendor.SpecialProvisions(true)
	if err != nil || len(list) == 0 {
		return ket
	}
	nama := make([]string, 0, len(list))
	for _, sp := range list {
		n := sp.Label
		if sp.AppliesTo != "" {
			n += " (hanya " + sp.AppliesTo + ")"
		}
		nama = append(nama, n)
	}
	return ket + " Pilihan: " + strings.Join(nama, " · ")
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
	for _, l := range lembar {
		header := make([]string, len(l.kolom))
		contoh := make([]string, len(l.kolom))
		for i, k := range l.kolom {
			header[i] = k.judul
			contoh[i] = k.contoh
		}
		rows := append([][]string{contoh}, l.contohLain...)
		if err := tulisLembar(wb, l.sheet, []string{l.catatan, catatanContoh}, header, rows, g); err != nil {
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
	judulBesar, catatan, header, isi, isiTengah int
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
	}
	id := make([]int, len(gaya))
	for i, s := range gaya {
		var err error
		if id[i], err = wb.NewStyle(s); err != nil {
			return gayaTpl{}, err
		}
	}
	return gayaTpl{id[0], id[1], id[2], id[3], id[4]}, nil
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
			"Nama Supplier": 13.453125, "Tipe Supplier": 11.6328125, "Jenis Alamat": 19,
			"Negara": 17.81640625, "Provinsi": 17, "Kota/Kabupaten": 23.08984375,
			"Kecamatan": 26.36328125, "Kelurahan/Desa": 20, "Kode Pos": 14.08984375,
			"Alamat Lengkap": 19.08984375, "Fax": 7.54296875, "Email": 17.1796875,
			"Nama Sesuai NPWP": 24.26953125, "NPWP 16 Digit/TIN": 21.26953125, "NITKU": 12.26953125,
			"Alamat NPWP": 16.1796875, "Status PKP": 12.7265625,
		},
		tinggi: [2]float64{18.5, 18.5},
		tengah: map[string]bool{KolomKunci: true},
	},
	SheetContact: {
		lebar: map[string]float64{
			KolomKunci: 7.81640625, "Nama Supplier": 17.81640625, "No": 3.1796875,
			"Tipe Kontak": 10.81640625, "Nama Depan": 12.08984375, "Nama Belakang": 13.81640625,
			"Nomor Handphone 1": 19, "Nomor Handphone 2": 18.54296875,
		},
		tinggi: [2]float64{18.5, 14},
		tengah: map[string]bool{KolomKunci: true, "No": true},
	},
	SheetTax: {
		lebar: map[string]float64{
			KolomKunci: 11.453125, "Nama Supplier": 17.81640625, "No": 3.1796875,
			"Subjek Pajak Supplier": 19, "Jenis Transaksi Pajak": 18.453125,
			"Objek Pajak Supplier": 18.36328125, "Kualifikasi/Kondisi": 16.26953125,
			"Keterangan": 10.453125, "Sertifikat Khusus": 15, "Kode Pajak dalam BOQ": 20.26953125,
			"Tarif PPh & Kategori PPh": 22.1796875,
		},
		tinggi: [2]float64{18.5, 18.5},
		tengah: map[string]bool{KolomKunci: true},
	},
	SheetBank: {
		lebar:       map[string]float64{KolomKunci: 7},
		lebarBawaan: 19.26953125,
		tinggi:      [2]float64{18.5, 18.5},
		tengah:      map[string]bool{KolomKunci: true},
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
	for _, l := range lembar {
		for _, k := range l.kolom {
			rows = append(rows, barisPetunjuk(l.sheet, k))
		}
	}
	rows = append(rows, []string{"Dokumen", "(tidak lewat berkas ini)", "", "",
		"Dokumen tidak diisi di berkas impor. Setelah suppliernya masuk, kartu Dokumen Vendor di halaman " +
			"registrasinya menampilkan dokumen wajibnya menurut isian di atas — " +
			vendor.DocNPWP + " dan " + vendor.DocKTP + " untuk supplier Indonesia, " +
			vendor.DocNIB + " untuk badan usaha, " + vendor.DocNonPKP + " atau " + vendor.DocSPPKP +
			" menurut Status PKP, dokumen yang disyaratkan objek pajak dan Sertifikat Khususnya, serta " +
			vendor.DocPassbook + " dan " + vendor.DocBankStatement + " untuk SETIAP rekening. " +
			"Nomor dokumen dan masa berlakunya diisi di sana, bersamaan dengan berkasnya; " +
			vendor.DocSKB + " wajib menyebut Berlaku Dari dan Berlaku Sampai."})

	if err := tulisLembar(wb, SheetPetunjuk,
		[]string{"Isi hanya kolom di bawah ini pada sheet Vendor Master, Contact Person, Vendor Tax, dan Bank Account", ""},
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
