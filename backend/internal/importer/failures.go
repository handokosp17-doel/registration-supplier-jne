package importer

// Berkas berisi baris yang gagal, untuk diperbaiki di Excel lalu diunggah lagi.
//
// Bentuknya sama persis dengan berkas yang barusan diunggah: sheet yang sama,
// judul kolom yang sama, urutan kolom yang sama. Yang berbeda hanya dua hal —
// isinya hanya baris bermasalah, dan di paling kanan sheet Vendor Master ada
// satu kolom tambahan bernama "Kesalahan" yang menyebut apa yang salah pada
// baris itu.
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

	// Sheet Vendor Master: baris gagal + kolom Kesalahan.
	header := append(append([]string{}, f.Vendor.header...), KolomKesalahan)
	if err := tulisSheet(wb, SheetVendor, header, barisGagal(f.Vendor, res)); err != nil {
		return nil, err
	}

	// Sheet anak: seluruh baris milik vendor yang gagal, apa adanya.
	//
	// Keempatnya, bukan sebagian. Berkas perbaikan yang kehilangan sheet
	// kontaknya akan gagal lagi karena alasan yang berbeda dari yang tertulis
	// di dalamnya — dan yang memperbaikinya tidak punya cara menduga bahwa
	// yang hilang adalah sesuatu yang tadinya ada.
	for _, anak := range []struct {
		nama string
		s    sheetRows
	}{
		{SheetBank, f.Bank},
		{SheetTax, f.Tax},
		{SheetContact, f.Contact},
		{SheetDocument, f.Document},
	} {
		if len(anak.s.rows) == 0 {
			continue
		}
		if err := tulisSheet(wb, anak.nama, anak.s.header, barisAnak(anak.s, gagal)); err != nil {
			return nil, err
		}
	}

	wb.DeleteSheet(bawaan)

	var buf bytes.Buffer
	if err := wb.Write(&buf); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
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
		for _, h := range s.header {
			baris = append(baris, m[h])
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
		for _, h := range s.header {
			baris = append(baris, m[h])
		}
		out = append(out, baris)
	}
	return out
}

func tulisSheet(wb *excelize.File, nama string, header []string, rows [][]string) error {
	if _, err := wb.NewSheet(nama); err != nil {
		return err
	}
	if err := tulisBaris(wb, nama, 1, header); err != nil {
		return err
	}
	for i, r := range rows {
		if err := tulisBaris(wb, nama, i+2, r); err != nil {
			return err
		}
	}
	return nil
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
