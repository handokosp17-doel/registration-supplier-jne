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

// Nama sheet yang dibaca. Sheet lain di berkas yang sama diabaikan — hasil
// Export memuat lima sheet, dan tiga di antaranya (Contact Person, Vendor
// Documents) memuat hal yang tidak bisa diimpor: dokumen adalah berkas.
const (
	SheetVendor = "Vendor Master"
	SheetBank   = "Bank Account"
	SheetTax    = "Vendor Tax"
)

// Judul kolom yang harus ada di sheet Vendor Master. Sisanya opsional.
var requiredVendorColumns = []string{"Registration No", "Vendor Name"}

// sheetRows = satu sheet yang sudah dipetakan: judul kolom → nilai.
type sheetRows struct {
	// Nomor baris asli di Excel (mulai 2), supaya laporan kesalahan menyebut
	// baris yang benar-benar dilihat orang saat membuka berkasnya.
	lineNo []int
	rows   []map[string]string
}

// File = seluruh isi berkas yang sudah dibaca, siap diperiksa.
type File struct {
	Digest string // sha256 isi berkas; lihat handler.go
	Vendor sheetRows
	Bank   sheetRows
	Tax    sheetRows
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

	// Dua sheet ini boleh tidak ada — vendor tanpa rekening dan tanpa objek
	// pajak tetap bisa diimpor, dan pemeriksanya yang akan menyebutkannya.
	if hasSheet(f, SheetBank) {
		if out.Bank, err = readSheet(f, SheetBank); err != nil {
			return nil, err
		}
	}
	if hasSheet(f, SheetTax) {
		if out.Tax, err = readSheet(f, SheetTax); err != nil {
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
		out.lineNo = append(out.lineNo, i+1)
		out.rows = append(out.rows, row)
	}
	return out, nil
}

func missingColumns(s sheetRows) []string {
	// Judul dibaca dari baris pertama; bila sheetnya kosong sama sekali, tidak
	// ada satu pun kolom — itu juga "kehilangan kolom wajib".
	ada := map[string]bool{}
	for _, r := range s.rows {
		for k := range r {
			ada[k] = true
		}
		break
	}
	var missing []string
	for _, c := range requiredVendorColumns {
		if !ada[c] {
			missing = append(missing, c)
		}
	}
	return missing
}
