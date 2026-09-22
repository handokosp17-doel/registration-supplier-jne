package importer

// Membaca berkas Excel impor massal master data vendor.
//
// Bentuk berkasnya SAMA PERSIS dengan hasil Export — sheet, judul kolom, dan
// artinya. Itu bukan kebetulan: tim bisa mengekspor apa yang sudah ada,
// menyuntingnya di Excel, lalu mengunggahnya kembali, dan tidak ada templat
// kedua yang harus dirawat sejajar dengan yang pertama.
//
// Kolom dicocokkan menurut JUDULNYA, bukan posisinya. Berkas yang kolomnya
// digeser, disisipi, atau dibuang sebagian tetap terbaca; yang tidak terbaca
// hanya berkas yang judul kolom wajibnya benar-benar tidak ada — dan itu
// dilaporkan dengan menyebut judul mana yang hilang.

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"strings"

	"github.com/xuri/excelize/v2"
)

// Kelima sheet hasil Export, semuanya dibaca.
//
// Sheet Vendor Documents adalah satu-satunya yang tidak bisa dibawa utuh:
// dokumen pada akhirnya adalah BERKAS, dan berkas tidak muat di dalam sel. Yang
// diambil darinya nomor dan masa berlakunya — itu saja sudah membuat
// verifikator bisa mencocokkan NPWP dan NIB dengan yang tertulis di kolom
// lain — sedangkan berkasnya diunggah belakangan lewat kartu Dokumen.
const (
	SheetVendor   = "Vendor Master"
	SheetBank     = "Bank Account"
	SheetTax      = "Vendor Tax"
	SheetContact  = "Contact Person"
	SheetDocument = "Vendor Documents"
)

// KolomKunci menghubungkan satu vendor dengan baris-barisnya di sheet lain.
//
// Isinya kunci milik berkas itu sendiri — 1, 2, 3, atau apa pun asal konsisten
// antar sheet. Ia BUKAN nomor registrasi: nomor registrasi dibuat sistem
// setelah barisnya tersimpan (lihat vendor.RegistrationNo), sama seperti
// pendaftaran yang datang dari supplier.
//
// KolomKunciLama adalah judul yang dipakai berkas hasil Export, yang memang
// memuat nomor registrasi sungguhan di kolom itu. Berkas seperti itu tetap
// terbaca — nomornya diperlakukan sebagai kunci baris, dan vendor yang
// benar-benar sama akan tertangkap oleh pemeriksaan NPWP & Vendor ID.
const (
	KolomKunci     = "Row Key"
	KolomKunciLama = "Registration No"
)

// kunci membaca kolom penghubung sebuah baris, judul mana pun yang dipakai.
func kunci(m map[string]string) string {
	if v := strings.TrimSpace(m[KolomKunci]); v != "" {
		return v
	}
	return strings.TrimSpace(m[KolomKunciLama])
}

// Judul kolom yang harus ada di sheet Vendor Master. Kolom kunci boleh memakai
// judul mana pun dari kedua yang dikenal, jadi ia diperiksa tersendiri.
var requiredVendorColumns = []string{"Vendor Name"}

// sheetRows = satu sheet yang sudah dipetakan: judul kolom → nilai.
type sheetRows struct {
	// Nomor baris DATA (mulai 1), bukan nomor baris Excel.
	//
	// Baris judul tidak ikut dihitung, dan baris kosong dilewati. Yang membaca
	// laporan berpikir "vendor keberapa yang bermasalah", bukan "sel di baris
	// keberapa" — dan menyebut vendor pertama sebagai "baris 2" membuat setiap
	// orang berhenti sejenak untuk mengurangi satu.
	lineNo []int
	rows   []map[string]string

	// header menyimpan judul kolom MENURUT URUTAN ASLINYA di berkas.
	//
	// rows sendiri berupa map, dan map tidak punya urutan. Urutan itu baru
	// dibutuhkan saat berkas baris-gagal disusun: susunan kolomnya harus sama
	// persis dengan berkas yang diunggah, supaya yang memperbaikinya di Excel
	// menemukan kolom di tempat yang ia ingat.
	header []string
}

// File = seluruh isi berkas yang sudah dibaca, siap diperiksa.
type File struct {
	Digest   string // sha256 isi berkas; lihat handler.go
	Vendor   sheetRows
	Bank     sheetRows
	Tax      sheetRows
	Contact  sheetRows
	Document sheetRows
}

// Read membaca berkas Excel dari r.
func Read(r io.Reader) (*File, error) {
	raw, err := io.ReadAll(r)
	if err != nil {
		return nil, fmt.Errorf("berkas tidak terbaca: %w", err)
	}
	sum := sha256.Sum256(raw)

	f, err := excelize.OpenReader(strings.NewReader(string(raw)))
	if err != nil {
		return nil, fmt.Errorf("berkas bukan Excel (.xlsx) yang sah: %w", err)
	}
	defer f.Close()

	out := &File{Digest: hex.EncodeToString(sum[:])}

	if !hasSheet(f, SheetVendor) {
		return nil, fmt.Errorf("sheet %q tidak ada di berkas ini. "+
			"Gunakan berkas hasil Export sebagai templat", SheetVendor)
	}
	if out.Vendor, err = readSheet(f, SheetVendor); err != nil {
		return nil, err
	}
	if missing := missingColumns(out.Vendor); len(missing) > 0 {
		return nil, fmt.Errorf("sheet %q kehilangan kolom wajib: %s",
			SheetVendor, strings.Join(missing, ", "))
	}

	// Keempat sheet sisanya boleh tidak ada. Yang mana yang benar-benar wajib
	// diputuskan pemeriksanya, bukan pembacanya: berkas satu-sheet pun masih
	// membawa kontak dan rekening di kolom Vendor Master.
	for _, s := range []struct {
		nama string
		ke   *sheetRows
	}{
		{SheetBank, &out.Bank},
		{SheetTax, &out.Tax},
		{SheetContact, &out.Contact},
		{SheetDocument, &out.Document},
	} {
		if !hasSheet(f, s.nama) {
			continue
		}
		if *s.ke, err = readSheet(f, s.nama); err != nil {
			return nil, err
		}
	}

	return out, nil
}

func hasSheet(f *excelize.File, name string) bool {
	for _, s := range f.GetSheetList() {
		if s == name {
			return true
		}
	}
	return false
}

// readSheet mengubah satu sheet menjadi daftar map judul→nilai.
//
// Baris yang seluruh selnya kosong dilewati tanpa dilaporkan: Excel kerap
// menyimpan ratusan baris kosong di bawah data, dan melaporkannya sebagai
// "baris bermasalah" akan mengubur masalah yang sungguhan.
func readSheet(f *excelize.File, name string) (sheetRows, error) {
	var out sheetRows

	raw, err := f.GetRows(name)
	if err != nil {
		return out, fmt.Errorf("sheet %q tidak terbaca: %w", name, err)
	}
	if len(raw) == 0 {
		return out, nil
	}

	header := make([]string, len(raw[0]))
	for i, h := range raw[0] {
		header[i] = strings.TrimSpace(h)
	}
	for _, h := range header {
		if h != "" {
			out.header = append(out.header, h)
		}
	}

	for i := 1; i < len(raw); i++ {
		cells := raw[i]
		row := map[string]string{}
		isi := false
		for j, h := range header {
			if h == "" || j >= len(cells) {
				continue
			}
			v := strings.TrimSpace(cells[j])
			row[h] = v
			if v != "" {
				isi = true
			}
		}
		if !isi {
			continue
		}
		out.lineNo = append(out.lineNo, len(out.rows)+1)
		out.rows = append(out.rows, row)
	}
	return out, nil
}

func missingColumns(s sheetRows) []string {
	// Judul dibaca dari baris pertama; bila sheetnya kosong sama sekali, tidak
	// ada satu pun kolom — itu juga "kehilangan kolom wajib".
	ada := map[string]bool{}
	for _, k := range s.header {
		ada[k] = true
	}
	var missing []string
	if !ada[KolomKunci] && !ada[KolomKunciLama] {
		missing = append(missing, KolomKunci)
	}
	for _, c := range requiredVendorColumns {
		if !ada[c] {
			missing = append(missing, c)
		}
	}
	return missing
}
