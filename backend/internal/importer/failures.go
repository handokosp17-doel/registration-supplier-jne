package importer

// Berkas berisi baris yang gagal, untuk diperbaiki di Excel lalu diunggah lagi.
//
// Bentuknya sama persis dengan berkas yang barusan diunggah: sheet yang sama,
// judul kolom yang sama, urutan kolom yang sama. Yang berbeda hanya dua hal —
// isinya hanya baris bermasalah, dan di paling kanan sheet Vendor Master ada
// satu kolom tambahan bernama "Kesalahan" (merah) yang menyebut apa yang
// salah pada baris itu. Gayanya — judul abu-abu, lebar kolom, dropdown — sama
// dengan templat, ditambah sheet Petunjuk singkat di depan.
//
// Kolom tambahan itu diabaikan saat berkasnya dibaca kembali (ia tidak ada di
// peta kolom mana pun), jadi berkas ini bisa diperbaiki lalu diunggah apa
// adanya tanpa perlu menghapus kolomnya lebih dulu. Menyimpan alasan di dalam
// berkas, bukan hanya di layar, adalah bedanya antara memperbaiki lima ratus
// baris sambil mengingat-ingat dan memperbaikinya sambil membacanya.
//
// Rekening dan objek pajak milik baris yang gagal ikut dibawa. Tanpa itu,
// berkas perbaikan yang diunggah ulang akan kehilangan rekening vendornya dan
// gagal lagi — karena alasan yang berbeda dari yang tertulis di dalamnya.

import (
	"bytes"
	"fmt"
	"strings"

	"github.com/xuri/excelize/v2"
)

// KolomKesalahan adalah judul kolom tambahan di berkas baris-gagal.
const KolomKesalahan = "Kesalahan"

// BuildFailureWorkbook menyusun berkas baris-gagal dari hasil pemeriksaan.
//
// Mengembalikan nil bila tidak ada satu pun baris yang gagal — pemanggilnya
// yang memutuskan apa yang dijawab dalam keadaan itu.
func BuildFailureWorkbook(f *File, res Result) ([]byte, error) {
	gagal := map[string]bool{}
	for _, r := range res.Rows {
		if !r.OK() {
			gagal[r.Key] = true
		}
	}
	if len(gagal) == 0 {
		return nil, nil
	}

	wb := excelize.NewFile()
	defer wb.Close()

	// excelize memulai berkas baru dengan satu sheet bernama "Sheet1". Ia
	// dihapus di akhir, setelah sheet sungguhannya ada — berkas tanpa sheet
	// sama sekali tidak sah.
	const bawaan = "Sheet1"

	g, err := buatGaya(wb)
	if err != nil {
		return nil, err
	}
	gagalGaya, err := buatGayaKesalahan(wb)
	if err != nil {
		return nil, err
	}

	// Petunjuk singkat di sheet pertama. Namanya tidak dikenali pembaca
	// berkas, jadi berkas ini tetap bisa diunggah ulang apa adanya.
	if err := tulisPetunjukGagal(wb, len(gagal), g); err != nil {
		return nil, err
	}

	// Sheet Vendor Master: baris gagal + kolom Kesalahan.
	header := append(append([]string{}, f.Vendor.header...), KolomKesalahan)
	if err := tulisSheet(wb, SheetVendor, header, barisGagal(f.Vendor, res), g, gagalGaya); err != nil {
		return nil, err
	}

	// Sheet anak: seluruh baris milik vendor yang gagal, apa adanya.
	//
	// Semuanya, bukan sebagian. Berkas perbaikan yang kehilangan sheet
	// kontaknya akan gagal lagi karena alasan yang berbeda dari yang tertulis
	// di dalamnya — dan yang memperbaikinya tidak punya cara menduga bahwa
	// yang hilang adalah sesuatu yang tadinya ada. Urutannya urutan templat.
	for _, anak := range []struct {
		nama string
		s    sheetRows
	}{
		{SheetAddress, f.Address},
		{SheetContact, f.Contact},
		{SheetTax, f.Tax},
		{SheetBank, f.Bank},
	} {
		if len(anak.s.rows) == 0 {
			continue
		}
		if err := tulisSheet(wb, anak.nama, anak.s.header, barisAnak(anak.s, gagal), g, gagalGaya); err != nil {
			return nil, err
		}
	}

	// Dropdown yang sama dengan templat, supaya memperbaiki pilihan yang salah
	// cukup dengan memilih ulang dari daftar.
	rentang, err := tulisDropdown(wb, g)
	if err != nil {
		return nil, err
	}
	for _, sh := range []struct {
		nama   string
		header []string
	}{
		{SheetVendor, header}, {SheetAddress, f.Address.header}, {SheetContact, f.Contact.header},
		{SheetTax, f.Tax.header}, {SheetBank, f.Bank.header},
	} {
		if _, err := wb.GetSheetIndex(sh.nama); err != nil {
			continue
		}
		judul := make([]string, len(sh.header))
		for i, h := range sh.header {
			judul[i] = rapikanJudul(h)
		}
		if err := pasangDropdown(wb, sh.nama, judul, 2, rentang); err != nil {
			return nil, err
		}
	}

	wb.DeleteSheet(bawaan)
	if idx, err := wb.GetSheetIndex(SheetVendor); err == nil {
		wb.SetActiveSheet(idx)
	}

	var buf bytes.Buffer
	if err := wb.Write(&buf); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// buatGayaKesalahan = gaya kolom Kesalahan: judul merah, isi berlatar merah
// muda dan dibungkus, supaya alasannya terbaca tanpa melebarkan kolom.
func buatGayaKesalahan(wb *excelize.File) (gayaKesalahan, error) {
	bingkai := []excelize.Border{
		{Type: "left", Color: "000000", Style: 1}, {Type: "right", Color: "000000", Style: 1},
		{Type: "top", Color: "000000", Style: 1}, {Type: "bottom", Color: "000000", Style: 1},
	}
	judul, err := wb.NewStyle(&excelize.Style{
		Font:      &excelize.Font{Bold: true, Size: 11, Family: "Calibri", Color: "FFFFFF"},
		Fill:      excelize.Fill{Type: "pattern", Pattern: 1, Color: []string{"C00000"}},
		Border:    bingkai,
		Alignment: &excelize.Alignment{Horizontal: "center", Vertical: "center"},
	})
	if err != nil {
		return gayaKesalahan{}, err
	}
	isi, err := wb.NewStyle(&excelize.Style{
		Font:      &excelize.Font{Color: "9C0006", Family: "Calibri", Size: 11},
		Fill:      excelize.Fill{Type: "pattern", Pattern: 1, Color: []string{"FFC7CE"}},
		Border:    bingkai,
		Alignment: &excelize.Alignment{WrapText: true, Vertical: "top"},
	})
	if err != nil {
		return gayaKesalahan{}, err
	}
	return gayaKesalahan{judul, isi}, nil
}

type gayaKesalahan struct{ judul, isi int }

// tulisPetunjukGagal menulis sheet Petunjuk berkas baris-gagal.
func tulisPetunjukGagal(wb *excelize.File, n int, g gayaTpl) error {
	if _, err := wb.NewSheet(SheetPetunjuk); err != nil {
		return err
	}
	baris := []string{
		fmt.Sprintf("%d supplier GAGAL diimpor", n),
		"",
		"1. Buka sheet " + SheetVendor + ". Kolom \"" + KolomKesalahan + "\" (merah, paling kanan) menyebut apa yang salah pada tiap supplier.",
		"2. Perbaiki isiannya di sheet yang disebut. Kolom berdropdown bisa dipilih ulang dari daftar.",
		"3. Sheet " + SheetContact + ", " + SheetTax + ", dan " + SheetBank + " hanya memuat baris milik supplier yang gagal — jangan dihapus, ikut diimpor ulang.",
		"4. Simpan, lalu unggah berkas ini lagi lewat Impor Massal. Kolom \"" + KolomKesalahan + "\" dan sheet ini diabaikan saat diunggah.",
		"",
		"Supplier yang sudah berhasil diimpor tidak ada di berkas ini, jadi tidak akan masuk dua kali.",
	}
	for i, t := range baris {
		cell := fmt.Sprintf("A%d", i+1)
		_ = wb.SetCellStr(SheetPetunjuk, cell, t)
		gaya := g.isiPolos
		if i == 0 {
			gaya = g.judulBesar
		}
		_ = wb.SetCellStyle(SheetPetunjuk, cell, cell, gaya)
	}
	_ = wb.SetColWidth(SheetPetunjuk, "A", "A", 130)
	_ = wb.SetRowHeight(SheetPetunjuk, 1, 26)
	return nil
}

// barisGagal menyusun isi sheet Vendor Master: nilainya apa adanya, ditambah
// keluhan barisnya di kolom terakhir.
func barisGagal(s sheetRows, res Result) [][]string {
	keluhan := map[int][]string{}
	for _, r := range res.Rows {
		if !r.OK() {
			keluhan[r.Line] = r.Errors
		}
	}

	out := [][]string{}
	for i, m := range s.rows {
		line := s.lineNo[i]
		errs, ok := keluhan[line]
		if !ok {
			continue
		}
		baris := make([]string, 0, len(s.header)+1)
		for _, k := range s.kolom {
			baris = append(baris, m[k])
		}
		// Keluhan digabung dengan "; " — satu sel, satu baris, terbaca tanpa
		// perlu melebarkan kolom atau menggulung teksnya.
		baris = append(baris, strings.Join(errs, "; "))
		out = append(out, baris)
	}
	return out
}

// barisAnak mengambil baris sheet anak yang induknya termasuk yang gagal.
func barisAnak(s sheetRows, gagal map[string]bool) [][]string {
	out := [][]string{}
	for _, m := range s.rows {
		if !gagal[kunci(m)] {
			continue
		}
		baris := make([]string, 0, len(s.header))
		for _, k := range s.kolom {
			baris = append(baris, m[k])
		}
		out = append(out, baris)
	}
	return out
}

// tulisSheet menulis satu sheet berkas baris-gagal dengan gaya templat:
// judul abu-abu berbingkai di baris 1 yang dibekukan, isi berformat Teks,
// lebar kolom mengikuti templat. Kolom Kesalahan (bila ada) diberi warna
// merah.
//
// Judulnya tetap di baris 1, tanpa baris catatan di atasnya: berkas yang
// judulnya di bawah catatan dibaca sebagai templat, dan pada templat Row Key 1
// dianggap baris contoh lalu dilewati. Berkas yang diunggah dari hasil Export
// bisa saja punya vendor sungguhan ber-Row Key 1.
func tulisSheet(wb *excelize.File, nama string, header []string, rows [][]string, g gayaTpl, k gayaKesalahan) error {
	if _, err := wb.NewSheet(nama); err != nil {
		return err
	}
	if len(header) == 0 {
		return nil
	}
	kolomAkhir, _ := excelize.ColumnNumberToName(len(header))
	// Seluruh kolom berformat Teks — lihat tulisLembar.
	if teks, err := wb.NewStyle(&excelize.Style{NumFmt: 49}); err == nil {
		_ = wb.SetColStyle(nama, "A:"+kolomAkhir, teks)
	}
	if err := tulisBaris(wb, nama, 1, header); err != nil {
		return err
	}
	for i, r := range rows {
		if err := tulisBaris(wb, nama, i+2, r); err != nil {
			return err
		}
	}

	_ = wb.SetCellStyle(nama, "A1", kolomAkhir+"1", g.header)
	if len(rows) > 0 {
		_ = wb.SetCellStyle(nama, "A2", fmt.Sprintf("%s%d", kolomAkhir, len(rows)+1), g.isi)
	}
	t := tata[nama]
	for j, h := range header {
		kol, _ := excelize.ColumnNumberToName(j + 1)
		if h == KolomKesalahan {
			_ = wb.SetCellStyle(nama, kol+"1", kol+"1", k.judul)
			if len(rows) > 0 {
				_ = wb.SetCellStyle(nama, kol+"2", fmt.Sprintf("%s%d", kol, len(rows)+1), k.isi)
			}
			_ = wb.SetColWidth(nama, kol, kol, 70)
			continue
		}
		w, ok := t.lebar[rapikanJudul(h)]
		if !ok {
			w = t.lebarBawaan
		}
		if w < 12 {
			// Lebar templat dibuat untuk judul yang terpotong rapi di layar
			// Procurement; di sini isinya yang perlu terbaca.
			w = 16
		}
		_ = wb.SetColWidth(nama, kol, kol, w)
	}
	_ = wb.SetRowHeight(nama, 1, 20)
	return wb.SetPanes(nama, &excelize.Panes{
		Freeze: true, YSplit: 1, TopLeftCell: "A2", ActivePane: "bottomLeft",
	})
}

func tulisBaris(wb *excelize.File, sheet string, rowIdx int, values []string) error {
	for i, v := range values {
		cell, err := excelize.CoordinatesToCellName(i+1, rowIdx)
		if err != nil {
			return err
		}
		// Ditulis sebagai teks, selalu. Nomor rekening dan NPWP yang ditebak
		// Excel sebagai angka kehilangan angka nolnya di depan, dan nomor yang
		// kehilangan nol di depan adalah nomor yang salah.
		if err := wb.SetCellStr(sheet, cell, v); err != nil {
			return err
		}
	}
	return nil
}

// NamaBerkasGagal menyusun nama unduhan yang menjelaskan isinya.
func NamaBerkasGagal(n int) string {
	return fmt.Sprintf("impor-gagal-%d-baris.xlsx", n)
}
