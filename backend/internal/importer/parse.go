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

// Lima sheet yang dibaca. Address ada sejak templat 2026-12-18; berkas lama
// yang menulis satu alamat di Vendor Master tetap terbaca.
//
// Sheet Vendor Documents hasil Export TIDAK dibaca. Dokumen vendor hasil impor
// ditentukan oleh isian vendornya sendiri — negara, Record Type, PKP Status,
// objek pajak, rekening (vendor.RequiredDocSlots) — dan nomor serta masa
// berlakunya diisi bersamaan dengan berkasnya di kartu Dokumen Vendor. Dulu
// sheet itulah yang menentukan dokumen mana yang muncul untuk diunggah, dan
// berkas yang sheetnya hanya memuat NPWP dan KTP melahirkan vendor yang hanya
// menuntut keduanya. Berkas hasil Export yang masih membawa sheet itu tetap
// terbaca; sheetnya diabaikan.
const (
	SheetVendor  = "Vendor Master"
	SheetAddress = "Address"
	SheetBank    = "Bank Account"
	SheetTax     = "Vendor Tax"
	SheetContact = "Contact Person"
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

// judulTemplat = judul templat untuk sebuah judul kanonik, untuk pesan
// kesalahan yang dibaca pemakai templat. Kosong bila tidak ada padanannya.
func judulTemplat(sheet, kanon string) string {
	if j, ok := judulPilihan[sheet][kanon]; ok {
		return j
	}
	for asal, ke := range aliasKolom[sheet] {
		if ke == kanon {
			return asal
		}
	}
	return ""
}

// judulPilihan = judul templat yang disebut pesan kesalahan bila satu judul
// kanonik punya beberapa judul templat (judul baru dan judul lamanya). Tanpa
// ini judulTemplat memilih acak — urutan map Go tidak tetap — dan pesan yang
// sama bisa menyebut "Nomor Handphone 1" hari ini dan "Nomor Kontak 1" besok.
var judulPilihan = map[string]map[string]string{
	SheetAddress: {"Address Purpose": KolomPeruntukan},
	SheetContact: {"Phone": KolomNomorKontak1, "Phone 2": KolomNomorKontak2},
	SheetTax: {
		KolomKualifikasi: KolomKualifikasiTpl, KolomSertifikat: KolomSertifikatTpl,
		"Kode Pajak BOQ": KolomKodeBoqTpl,
	},
}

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
	// templat = judul sheet ini ada di bawah baris catatan (bentuk templat);
	// hanya bentuk inilah yang punya baris contoh.
	templat bool
	// indo = judulnya judul templat berbahasa Indonesia — juga pada berkas
	// baris-gagal yang disusun dari templat, yang judulnya ada di baris 1.
	// Pesan kesalahan lalu menyebut kolom dengan judul yang sama.
	indo bool
	// kolom = judul kanonik tiap judul di header, sejajar indeksnya. Isi rows
	// dikunci dengan judul kanonik (lihat aliasKolom), header tetap judul
	// aslinya — berkas baris-gagal ditulis dengan judul yang dikenal pengisinya.
	kolom []string
}

// File = seluruh isi berkas yang sudah dibaca, siap diperiksa.
type File struct {
	Digest  string // sha256 isi berkas; lihat handler.go
	Vendor  sheetRows
	Address sheetRows
	Bank    sheetRows
	Tax     sheetRows
	Contact sheetRows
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
			"Gunakan templat dari tombol Unduh templat, atau berkas hasil Export", SheetVendor)
	}
	if out.Vendor, err = readSheet(f, SheetVendor); err != nil {
		return nil, err
	}
	if missing := missingColumns(out.Vendor); len(missing) > 0 {
		return nil, fmt.Errorf("sheet %q kehilangan kolom wajib: %s",
			SheetVendor, strings.Join(missing, ", "))
	}

	// Sheet sisanya boleh tidak ada. Yang mana yang benar-benar wajib
	// diputuskan pemeriksanya, bukan pembacanya: berkas satu-sheet pun masih
	// membawa alamat, kontak, dan rekening di kolom Vendor Master.
	for _, s := range []struct {
		nama string
		ke   *sheetRows
	}{
		{SheetAddress, &out.Address},
		{SheetBank, &out.Bank},
		{SheetTax, &out.Tax},
		{SheetContact, &out.Contact},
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

	// Baris judul: baris 1 pada hasil Export, baris 3 pada templat (di bawah
	// dua baris catatan). Bila kolom kunci tidak ditemukan di mana pun, baris
	// 1 dipakai — pemeriksa kolom wajib yang kemudian menyebut apa yang hilang.
	judulDi := cariBarisJudul(raw)
	templat := judulDi > 0
	if judulDi < 0 {
		judulDi = 0
	}
	out.templat = templat

	header := make([]string, len(raw[judulDi]))
	for i, h := range raw[judulDi] {
		if h = rapikanJudul(h); h != "" {
			header[i] = kanonik(name, h)
			if header[i] != h {
				out.indo = true
			}
			out.header = append(out.header, h)
			out.kolom = append(out.kolom, header[i])
		}
	}

	for i := judulDi + 1; i < len(raw); i++ {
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
		// Baris contoh templat tidak ikut diimpor, di sheet mana pun.
		if templat && kunci(row) == KunciContoh {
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
	for _, k := range s.kolom {
		ada[k] = true
	}
	var missing []string
	if !ada[KolomKunci] && !ada[KolomKunciLama] {
		missing = append(missing, KolomKunci)
	}
	for _, c := range requiredVendorColumns {
		if !ada[c] {
			if t := judulTemplat(SheetVendor, c); t != "" {
				c = t + " / " + c
			}
			missing = append(missing, c)
		}
	}
	return missing
}
