package importer

// Menerjemahkan isian berkas menjadi nilai yang disimpan portal.
//
// Templat meminta pengisinya menulis pilihan "seperti yang tampil di portal":
// Negara "Indonesia", Mata Uang "IDR - Rupiah", Jenis Alamat "Kantor Pusat",
// Bank Group "BCA". Yang tersimpan berbeda — kode negara ID, kode mata uang
// IDR, nilai ERP Head Office, nama bank lengkap — karena itulah yang dibaca
// export ERP dan formulir. Berkas hasil Export sudah memuat nilai simpanannya,
// dan keduanya sama-sama diterima.
//
// Yang diterjemahkan selalu SALINAN baris (lihat salin). Berkas baris-gagal
// ditulis dari baris aslinya, jadi yang memperbaikinya membaca tulisannya
// sendiri, bukan kode yang tidak pernah ia ketik.

import (
	"fmt"
	"strings"

	"backend/internal/options"
	"backend/internal/vendor"
)

// BankPilihan = satu bank di dropdown.
type BankPilihan struct {
	Nama string // nilai tersimpan di bank_group
	Kode string // singkatan; tiga huruf pertamanya membentuk Nama Bank
}

// Pilihan = dropdown portal, dipetakan dari kode MAUPUN nama (huruf kecil)
// ke nilai simpanannya. nil = tidak diterjemahkan dan tidak diperiksa — dipakai
// pemeriksaan tanpa database.
type Pilihan struct {
	Negara      map[string]string
	MataUang    map[string]string
	JenisAlamat map[string]string
	Peruntukan  map[string]string
	Bank        map[string]BankPilihan
}

// BacaPilihan memuat dropdown yang dibutuhkan dari tabel dropdown_options.
func BacaPilihan() (*Pilihan, error) {
	p := &Pilihan{
		Negara:      map[string]string{},
		MataUang:    map[string]string{},
		JenisAlamat: map[string]string{},
		Peruntukan:  map[string]string{},
		Bank:        map[string]BankPilihan{},
	}
	for _, d := range []struct {
		list string
		ke   map[string]string
	}{
		{"country", p.Negara},
		{"currency", p.MataUang},
		{"address_type", p.JenisAlamat},
		{"address_purpose", p.Peruntukan},
	} {
		opts, err := options.Active(d.list, "")
		if err != nil {
			return nil, err
		}
		for _, o := range opts {
			d.ke[strings.ToLower(o.Code)] = o.Code
			d.ke[strings.ToLower(o.Name)] = o.Code
		}
	}
	banks, err := options.Active("bank", "")
	if err != nil {
		return nil, err
	}
	for _, o := range banks {
		b := BankPilihan{Nama: o.Name, Kode: o.Code}
		p.Bank[strings.ToLower(o.Code)] = b
		p.Bank[strings.ToLower(o.Name)] = b
	}
	return p, nil
}

// salin membuat salinan satu baris supaya terjemahannya tidak menyentuh asli.
func salin(m map[string]string) map[string]string {
	out := make(map[string]string, len(m))
	for k, v := range m {
		out[k] = v
	}
	return out
}

// cari mencocokkan isian dengan sebuah dropdown. Kosong = tidak diisi.
func cari(peta map[string]string, isi string) (string, bool) {
	isi = strings.TrimSpace(isi)
	if isi == "" {
		return "", true
	}
	v, ok := peta[strings.ToLower(isi)]
	return v, ok
}

// terjemahkanVendor menerjemahkan kolom pilihan sheet Vendor Master.
func terjemahkanVendor(r *Row, p *Pilihan, nama func(sheet, kolom string) string) {
	if p == nil {
		return
	}
	d := r.Data
	if v, ok := cari(p.Negara, d["Country"]); ok {
		if v != "" {
			d["Country"] = v
		}
	} else {
		r.Errors = append(r.Errors, fmt.Sprintf("%s: %q tidak ada di daftar Negara portal",
			nama(SheetVendor, "Country"), d["Country"]))
	}
	// Jenis Alamat yang tidak dikenal dibiarkan: aturannya (vendor.address_type)
	// yang menolaknya, lengkap dengan daftar pilihannya.
	if v, ok := cari(p.JenisAlamat, d["Address Type"]); ok && v != "" {
		d["Address Type"] = v
	}
	// Peruntukan ditulis seperti di portal ("Kantor Utama"); yang tersimpan
	// nilai ERP-nya ("Main Office"). Yang tidak dikenal ditolak aturannya.
	if v, ok := cari(p.Peruntukan, d["Address Purpose"]); ok && v != "" {
		d["Address Purpose"] = v
	}
}

// terjemahkanAlamat menerjemahkan kolom pilihan satu alamat tambahan.
func terjemahkanAlamat(a map[string]string, p *Pilihan) []string {
	if p == nil {
		return nil
	}
	salah := []string{}
	if v, ok := cari(p.Negara, a["Country"]); ok {
		if v != "" {
			a["Country"] = v
		}
	} else {
		salah = append(salah, fmt.Sprintf("Negara %q tidak ada di daftar Negara portal", a["Country"]))
	}
	if v, ok := cari(p.JenisAlamat, a["Address Type"]); ok && v != "" {
		a["Address Type"] = v
	}
	if v, ok := cari(p.Peruntukan, a["Address Purpose"]); ok && v != "" {
		a["Address Purpose"] = v
	}
	return salah
}

// terjemahkanBank menerjemahkan kolom pilihan satu rekening.
func terjemahkanBank(b map[string]string, p *Pilihan) []string {
	if p == nil {
		return nil
	}
	salah := []string{}
	if v, ok := cari(p.Negara, b["Bank Country"]); ok {
		if v != "" {
			b["Bank Country"] = v
		}
	} else {
		salah = append(salah, fmt.Sprintf("Negara Bank %q tidak ada di daftar Negara portal", b["Bank Country"]))
	}

	// "IDR - Rupiah" adalah kode dan nama sekaligus; kodenya yang dicoba lebih
	// dulu, lalu tulisan utuhnya.
	mu := strings.TrimSpace(b["Bank Currency"])
	if kode, _, ada := strings.Cut(mu, " - "); ada {
		if v, ok := cari(p.MataUang, kode); ok && v != "" {
			mu = v
		}
	}
	if v, ok := cari(p.MataUang, mu); ok {
		if v != "" {
			b["Bank Currency"] = v
		}
	} else {
		salah = append(salah, fmt.Sprintf("Mata Uang %q tidak ada di daftar Mata Uang portal", b["Bank Currency"]))
	}

	if g := strings.TrimSpace(b["Bank Group"]); g != "" {
		if bank, ok := p.Bank[strings.ToLower(g)]; ok {
			b["Bank Group"] = bank.Nama
			b[kolomKode3] = kode3(bank.Kode)
		} else {
			salah = append(salah, fmt.Sprintf("Bank Group %q tidak ada di daftar bank portal", g))
		}
	}
	return salah
}

// kode3 = tiga huruf/angka pertama singkatan bank, huruf besar — sama dengan
// bankCode3 di frontend (lib/banks.ts) yang mengisi bank_code3 formulir.
func kode3(abbr string) string {
	var b strings.Builder
	for _, r := range strings.ToUpper(abbr) {
		if b.Len() == 3 {
			break
		}
		if (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// kolomKode3 = kolom bantu (tidak ada di berkas) berisi singkatan bank yang
// sudah diterjemahkan. Nama Bank dirakit darinya saat menyimpan.
const kolomKode3 = "_bank_code3"

// lengkapiDariAnak mengisi kolom tingkat vendor yang pada templat ditulis di
// sheet anaknya.
//
// Templat tidak punya kolom alamat, kontak, maupun Subjek Pajak di Vendor
// Master: alamat di sheet Address, kontak di sheet Contact Person, Subjek Pajak
// di tiap baris Vendor Tax. Metode Pembayaran ada di Vendor Master dan di tiap
// rekening; yang di Vendor Master didahulukan. Portal menyimpan semuanya juga
// di tingkat vendor, jadi diambil dari sana.
func lengkapiDariAnak(r *Row, nama func(sheet, kolom string) string) {
	d := r.Data

	// Alamat utama dari sheet Address (templat 2026-12-18). Bila sheetnya
	// memuat alamat vendor ini, alamat itulah yang dipakai — juga pada berkas
	// hasil Export lama yang masih menulis alamat di Vendor Master.
	if len(r.Addresses) > 0 {
		for _, k := range kolomAlamat {
			d[k.judul] = r.Addresses[0][k.judul]
		}
	}

	if strings.TrimSpace(d["Vendor Tax Category"]) == "" {
		unik := []string{}
		for _, t := range r.Taxes {
			k := strings.TrimSpace(t["Vendor Tax Category"])
			if k == "" {
				continue
			}
			ada := false
			for _, u := range unik {
				if sama(u, k) {
					ada = true
				}
			}
			if !ada {
				unik = append(unik, k)
			}
		}
		switch {
		case len(unik) == 1:
			d["Vendor Tax Category"] = unik[0]
		case len(unik) > 1:
			r.Errors = append(r.Errors, fmt.Sprintf(
				"%s berbeda-beda di sheet %s (%s) — satu supplier hanya boleh satu Subjek Pajak",
				nama(SheetTax, "Vendor Tax Category"), SheetTax, strings.Join(unik, ", ")))
		}
	}

	if strings.TrimSpace(d["Contact Name"]) == "" && len(r.Contacts) > 0 {
		ct := r.Contacts[0]
		d["Contact Name"] = vendor.ContactFullName(ct["First Name"], ct["Last Name"])
		d["Contact Type"] = ct["Contact Type"]
		d["Phone"] = ct["Phone"]
	}

	if strings.TrimSpace(d["Payment Method"]) == "" {
		for _, b := range r.Banks {
			if m := strings.TrimSpace(b["Payment Method"]); m != "" {
				d["Payment Method"] = m
				break
			}
		}
	}
	// Hanya satu metode yang diterima portal; kolomnya memang boleh kosong.
	if strings.TrimSpace(d["Payment Method"]) == "" {
		d["Payment Method"] = "Bank Transfer"
	}
}
