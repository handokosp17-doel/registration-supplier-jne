package importer

// Kasus negatif impor massal (UAT 2026-11-25: "perbanyak case negatif manual
// bulky").
//
// Polanya satu: berkas berbentuk templat Procurement dengan SATU vendor yang
// sah (kasusSah), lalu tiap kasus merusak tepat satu hal dan memastikan
// pemeriksa menolaknya dengan pesan yang menyebut apa yang salah. Vendor yang
// sah itu sendiri juga diuji lolos — kalau tidak, kasus negatif yang "gagal"
// bisa saja gagal karena alasan lain.
//
// Berkasnya disusun sungguhan sebagai .xlsx lalu dibaca lewat Read, jadi yang
// diuji adalah jalur yang sama dengan unggahan di dashboard: judul templat,
// dua baris catatan, baris contoh ber-Row Key 1 yang dilewati.

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"testing"

	"github.com/xuri/excelize/v2"

	"backend/internal/model"
	"backend/internal/options"
	"backend/internal/vendor"
)

// berkasUji = isi satu berkas templat, per sheet, dikunci judul templat.
type berkasUji struct {
	vendor, alamat, kontak, pajak, bank []map[string]string
	// tanpaSheet = sheet yang sengaja tidak ditulis.
	tanpaSheet map[string]bool
	// buangKolom = judul kolom Vendor Master yang sengaja dihapus.
	buangKolom map[string]bool
	// judulLain = judul kolom yang ditulis berbeda dari templat (judul lama).
	judulLain map[string]string
	// tambahan = sheet lain yang ikut ditulis apa adanya (mis. Daftar Kasus).
	tambahan map[string][][]string
}

func kasusSah() *berkasUji {
	return &berkasUji{
		vendor: []map[string]string{{
			KolomKunci:          "2",
			"Supplier ID":       "V00001",
			"Nama Supplier":     "PT Uji Negatif",
			KolomHubungan:       vendor.RelationshipSpendAuthorized,
			"Tipe Supplier":     "Corporate",
			"Email":             "finance@uji.co.id",
			"Kategori Bisnis":   "Logistics & Transportation",
			"Web":               "www.uji.co.id",
			KolomPaymentTerms:   "D030",
			"Nama Sesuai NPWP":  "PT Uji Negatif",
			"NPWP 16 Digit/TIN": "0912345678901234",
			"NITKU":             "0912345678901234000000",
			"Alamat NPWP":       "Jl. Contoh No. 1, Jakarta Timur",
			"Status PKP":        "PKP",
		}},
		alamat: []map[string]string{{
			KolomKunci: "2", "Nama Supplier": "PT Uji Negatif",
			"Jenis Alamat": "Kantor Pusat", "Negara": "Indonesia", "Provinsi": "DKI Jakarta",
			"Kota/Kabupaten": "Kota Jakarta Timur", "Kecamatan": "Cakung", "Kelurahan/Desa": "Pulo Gadung",
			"Kode Pos": "13920", "Alamat Lengkap": "Jl. Contoh No. 1", KolomPeruntukan: "Kantor Utama",
			KolomAlamatUtama: "Ya",
		}},
		kontak: []map[string]string{{
			KolomKunci: "2", "Nama Supplier": "PT Uji Negatif", "No": "1",
			"Tipe Kontak": "Invoice & Billing", "Nama Depan": "Joko", "Nama Belakang": "Nurdin",
			KolomNomorKontak1: "082129384738",
		}},
		pajak: []map[string]string{{
			KolomKunci: "2", "Nama Supplier": "PT Uji Negatif", "No": "1",
			"Subjek Pajak Supplier": "Badan", "Jenis Transaksi Pajak": "Jasa",
			"Objek Pajak Supplier": "Jasa Teknik", KolomKodeBoqTpl: "24-104-01",
		}},
		bank: []map[string]string{{
			KolomKunci: "2", "Nama Supplier": "PT Uji Negatif", "No": "1",
			"Negara Bank": "Indonesia", "Metode Pembayaran": "Bank Transfer",
			"Bank Group": "Bank Central Asia (BCA)", "Mata Uang": "IDR - Rupiah",
			"Nama Pemilik Rekening": "PT Uji Negatif", "Nomor Rekening Bank": "7236726338",
			"Swift Code": "CENAIDJAXXX",
		}},
	}
}

// xlsx menyusun berkas templat: dua baris catatan, judul di baris 3, baris
// contoh ber-Row Key 1 di baris 4, lalu datanya.
func (b *berkasUji) xlsx(t *testing.T) []byte {
	t.Helper()
	wb := excelize.NewFile()
	defer wb.Close()
	for _, s := range []struct {
		nama string
		isi  []map[string]string
	}{{SheetVendor, b.vendor}, {SheetAddress, b.alamat}, {SheetContact, b.kontak}, {SheetTax, b.pajak},
		{SheetBank, b.bank}} {
		if b.tanpaSheet[s.nama] {
			continue
		}
		if _, err := wb.NewSheet(s.nama); err != nil {
			t.Fatal(err)
		}
		judul := []string{}
		for _, j := range JudulTemplat(s.nama) {
			if s.nama == SheetVendor && b.buangKolom[j] {
				continue
			}
			judul = append(judul, j)
		}
		tulis := func(baris int, nilai []string) {
			sel, _ := excelize.CoordinatesToCellName(1, baris)
			row := make([]any, len(nilai))
			for i, v := range nilai {
				row[i] = v
			}
			if err := wb.SetSheetRow(s.nama, sel, &row); err != nil {
				t.Fatal(err)
			}
		}
		tulis(1, []string{"- catatan templat"})
		tulis(2, []string{"Mandatory"})
		tertulis := make([]string, len(judul))
		for i, j := range judul {
			tertulis[i] = j
			if lain, ok := b.judulLain[j]; ok {
				tertulis[i] = lain
			}
		}
		tulis(3, tertulis)
		contoh := make([]string, len(judul))
		contoh[0] = KunciContoh
		tulis(4, contoh)
		for i, m := range s.isi {
			nilai := make([]string, len(judul))
			for j, h := range judul {
				nilai[j] = m[h]
			}
			tulis(5+i, nilai)
		}
	}
	for nama, baris := range b.tambahan {
		if _, err := wb.NewSheet(nama); err != nil {
			t.Fatal(err)
		}
		for i, isi := range baris {
			sel, _ := excelize.CoordinatesToCellName(1, i+1)
			row := make([]any, len(isi))
			for j, v := range isi {
				row[j] = v
			}
			if err := wb.SetSheetRow(nama, sel, &row); err != nil {
				t.Fatal(err)
			}
		}
	}
	wb.DeleteSheet("Sheet1")
	var buf bytes.Buffer
	if err := wb.Write(&buf); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

// acuanUji = tabel acuan dari SEED ASLI portal — objek pajak
// (database/pph_seed.json), Sertifikat Khusus (provision_seed.json), dan
// dropdown (options/seed/*.csv) — tanpa database. Nama yang dipakai kasus
// uji dengan begitu nama yang sungguh ada di portal, dan berkas kasus negatif
// untuk UAT (TestTulisBerkasNegatifUAT) bisa diunggah apa adanya.
//
// Dropdown berdaftar (Tipe Kontak, Jenis Alamat, Kategori Bisnis) dipasang lewat options.Prime
// supaya isian di luar daftar benar-benar ditolak.
func acuanUji(t *testing.T) Reference {
	t.Helper()
	// Dropdown dipasang ulang setiap kali: cache options kedaluwarsa per menit.
	options.Prime("contact_type", bacaSeed(t, "contact_type"))
	options.Prime("address_type", bacaSeed(t, "address_type"))
	options.Prime("business_category", bacaSeed(t, "business_category"))
	options.Prime("address_purpose", bacaSeed(t, "address_purpose"))
	// Sisanya cukup dibaca sekali.
	if acuanTersimpan == nil {
		ref := susunAcuanUji(t)
		acuanTersimpan = &ref
	}
	return *acuanTersimpan
}

var acuanTersimpan *Reference

func susunAcuanUji(t *testing.T) Reference {
	t.Helper()
	var pph []model.PphReference
	bacaJSON(t, "../database/pph_seed.json", &pph)
	for i := range pph {
		pph[i].ID, pph[i].Active = i+1, true
	}
	var sertifikat []model.SpecialProvision
	bacaJSON(t, "../database/provision_seed.json", &sertifikat)
	for i := range sertifikat {
		sertifikat[i].ID = i + 1
	}

	p := &Pilihan{Negara: map[string]string{}, MataUang: map[string]string{},
		JenisAlamat: map[string]string{}, Peruntukan: map[string]string{}, Bank: map[string]BankPilihan{}}
	for list, ke := range map[string]map[string]string{
		"country": p.Negara, "currency": p.MataUang, "address_type": p.JenisAlamat,
		"address_purpose": p.Peruntukan,
	} {
		for _, o := range bacaSeed(t, list) {
			ke[strings.ToLower(o.Code)] = o.Code
			ke[strings.ToLower(o.Name)] = o.Code
		}
	}
	for _, o := range bacaSeed(t, "bank") {
		b := BankPilihan{Nama: o.Name, Kode: o.Code}
		p.Bank[strings.ToLower(o.Code)] = b
		p.Bank[strings.ToLower(o.Name)] = b
	}
	return Reference{
		Pph:        pph,
		Sertifikat: sertifikat,
		Pilihan:    p,
		Npwp:       map[string]string{"0911111111111111": "PT Sudah Terdaftar"},
		VendorID:   map[string]string{"V09999": "PT Sudah Terdaftar"},
	}
}

func bacaJSON(t *testing.T, path string, ke any) {
	t.Helper()
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(raw, ke); err != nil {
		t.Fatalf("%s: %v", path, err)
	}
}

// bacaSeed = isi options/seed/<list>.csv (code,parent_code,name), daftar datar saja.
func bacaSeed(t *testing.T, list string) []options.Option {
	t.Helper()
	raw, err := os.ReadFile("../options/seed/" + list + ".csv")
	if err != nil {
		t.Fatal(err)
	}
	recs, err := csv.NewReader(bytes.NewReader(raw)).ReadAll()
	if err != nil {
		t.Fatal(err)
	}
	out := []options.Option{}
	for i, r := range recs {
		if i == 0 || len(r) != 3 || r[1] != "" {
			continue
		}
		out = append(out, options.Option{Code: r[0], Name: r[2], Active: true})
	}
	return out
}

// periksa membaca berkasnya lewat Read lalu menjalankan Check. err dari Read
// dikembalikan apa adanya — sebagian kasus memang ditolak sejak dibaca.
func periksa(t *testing.T, b *berkasUji) (Result, error) {
	t.Helper()
	f, err := Read(bytes.NewReader(b.xlsx(t)))
	if err != nil {
		return Result{}, err
	}
	return Check(f, acuanUji(t)), nil
}

func semuaKeluhan(res Result) string {
	out := append([]string{}, res.Orphans...)
	for _, r := range res.Rows {
		out = append(out, r.Errors...)
	}
	return strings.Join(out, "\n")
}

func TestImporVendorSahLolos(t *testing.T) {
	res, err := periksa(t, kasusSah())
	if err != nil {
		t.Fatal(err)
	}
	if len(res.Rows) != 1 || res.Valid() != 1 || len(res.Orphans) > 0 {
		t.Fatalf("vendor sah ditolak:\n%s", semuaKeluhan(res))
	}
}

func TestImporKasusNegatif(t *testing.T) {
	for _, k := range kasusNegatif() {
		t.Run(k.nama, func(t *testing.T) {
			b := kasusSah()
			k.rusak(b)
			res, err := periksa(t, b)
			if k.dibaca {
				if err == nil || !strings.Contains(err.Error(), k.pesan) {
					t.Fatalf("mau ditolak saat dibaca dengan %q, dapat err=%v", k.pesan, err)
				}
				return
			}
			if err != nil {
				t.Fatalf("berkas tidak terbaca: %v", err)
			}
			semua := semuaKeluhan(res)
			if res.Invalid() == 0 && len(res.Orphans) == 0 {
				t.Fatalf("lolos padahal mau ditolak dengan %q", k.pesan)
			}
			if !strings.Contains(semua, k.pesan) {
				t.Fatalf("pesan %q tidak muncul; yang muncul:\n%s", k.pesan, semua)
			}
		})
	}
}

// kasusUji = satu kerusakan dan pesan yang harus muncul karenanya.
type kasusUji struct {
	nama   string
	rusak  func(*berkasUji)
	pesan  string // potongan pesan yang wajib muncul
	dibaca bool   // true = sudah ditolak Read, sebelum Check
	// sebaris = kerusakannya hanya menyentuh baris vendor itu sendiri, jadi
	// bisa digabung dengan kasus lain dalam satu berkas UAT.
	sebaris bool
}

func kasusNegatif() []kasusUji {
	v := func(kolom, isi string) func(*berkasUji) {
		return func(b *berkasUji) { b.vendor[0][kolom] = isi }
	}
	alamat := func(kolom, isi string) func(*berkasUji) {
		return func(b *berkasUji) { b.alamat[0][kolom] = isi }
	}
	alamatKedua := func(b *berkasUji) {
		lain := salin(b.alamat[0])
		lain["Jenis Alamat"], lain[KolomPeruntukan], lain[KolomAlamatUtama] = "Kantor Cabang", "Kantor Penagihan", "Tidak"
		lain["Kota/Kabupaten"], lain["Kode Pos"] = "Kota Bandung", "40111"
		b.alamat = append(b.alamat, lain)
	}
	kontak := func(kolom, isi string) func(*berkasUji) {
		return func(b *berkasUji) { b.kontak[0][kolom] = isi }
	}
	pajak := func(kolom, isi string) func(*berkasUji) {
		return func(b *berkasUji) { b.pajak[0][kolom] = isi }
	}
	bank := func(kolom, isi string) func(*berkasUji) {
		return func(b *berkasUji) { b.bank[0][kolom] = isi }
	}
	gabung := func(fs ...func(*berkasUji)) func(*berkasUji) {
		return func(b *berkasUji) {
			for _, f := range fs {
				f(b)
			}
		}
	}

	kasus := []struct {
		nama   string
		rusak  func(*berkasUji)
		pesan  string // potongan pesan yang wajib muncul
		dibaca bool   // true = sudah ditolak Read, sebelum Check
	}{
		// ---------- Struktur berkas ----------
		{"sheet Vendor Master tidak ada", func(b *berkasUji) { b.tanpaSheet = map[string]bool{SheetVendor: true} },
			"sheet \"Vendor Master\" tidak ada", true},
		{"kolom wajib Nama Supplier dihapus", func(b *berkasUji) { b.buangKolom = map[string]bool{"Nama Supplier": true} },
			"kehilangan kolom wajib", true},
		{"tanpa sheet Bank Account", func(b *berkasUji) { b.tanpaSheet = map[string]bool{SheetBank: true} },
			"Tidak ada rekening bank", false},
		{"tanpa sheet Vendor Tax", func(b *berkasUji) { b.tanpaSheet = map[string]bool{SheetTax: true} },
			"Tidak ada objek pajak", false},
		{"tanpa sheet Contact Person", func(b *berkasUji) { b.tanpaSheet = map[string]bool{SheetContact: true} },
			"Tidak ada contact person", false},
		{"tanpa sheet Address", func(b *berkasUji) { b.tanpaSheet = map[string]bool{SheetAddress: true} },
			"Tidak ada alamat: tambahkan barisnya di sheet Address", false},

		// ---------- Row Key ----------
		{"Row Key kosong", v(KolomKunci, ""), "Row Key kosong", false},
		{"Row Key kembar", func(b *berkasUji) {
			dup := salin(b.vendor[0])
			dup["NPWP 16 Digit/TIN"], dup["NITKU"], dup["Supplier ID"] = "0922222222222222", "0922222222222222000000", "V00002"
			b.vendor = append(b.vendor, dup)
		}, "kembar dengan vendor", false},
		{"rekening menunjuk Row Key yang tidak ada", bank(KolomKunci, "99"), "tidak ada di sheet Vendor Master", false},
		{"kontak menunjuk Row Key yang tidak ada", func(b *berkasUji) {
			lain := salin(b.kontak[0])
			lain[KolomKunci] = "77"
			b.kontak = append(b.kontak, lain)
		}, "Row Key \"77\" tidak ada", false},
		{"objek pajak tanpa Row Key", func(b *berkasUji) {
			lain := salin(b.pajak[0])
			lain[KolomKunci] = ""
			lain["Nama Supplier"] = "PT Uji Negatif"
			b.pajak = append(b.pajak, lain)
		}, "Row Key kosong", false},

		// ---------- Vendor Master: wajib & format ----------
		{"Nama Supplier kosong", v("Nama Supplier", ""), "Nama Supplier wajib diisi", false},
		{"Tipe Supplier di luar pilihan", v("Tipe Supplier", "Koperasi"), "Tipe Supplier harus dipilih", false},

		// ---------- Address ----------
		{"Jenis Alamat di luar daftar", alamat("Jenis Alamat", "Gudang"), "Jenis Alamat harus dipilih", false},
		{"Negara tidak dikenal", alamat("Negara", "Atlantis"), "tidak ada di daftar Negara portal", false},
		{"Kode Pos 4 angka", alamat("Kode Pos", "1392"), "Kode Pos minimal 5 karakter", false},
		{"Kode Pos berhuruf", alamat("Kode Pos", "1392A"), "Kode Pos harus 5 angka", false},
		{"Alamat Lengkap terlalu pendek", alamat("Alamat Lengkap", "Jl"), "Alamat Lengkap minimal 5 karakter", false},
		{"Peruntukan Alamat di luar daftar", alamat(KolomPeruntukan, "Gudang Rahasia"), "Peruntukan Alamat harus dipilih", false},
		{"Alamat Utama bukan Ya/Tidak", alamat(KolomAlamatUtama, "Mungkin"), "isi Ya atau Tidak", false},
		{"dua alamat bertanda Ya", gabung(alamatKedua, func(b *berkasUji) { b.alamat[1][KolomAlamatUtama] = "Ya" }),
			"lebih dari satu alamat bertanda Ya", false},
		{"alamat kedua Jenis Alamat salah", gabung(alamatKedua, func(b *berkasUji) { b.alamat[1]["Jenis Alamat"] = "Gudang" }),
			"Alamat #2 · Jenis Alamat", false},
		{"Email tanpa @", v("Email", "finance.uji.co.id"), "Format email tidak valid", false},
		{"Email kosong", v("Email", ""), "Email Perusahaan wajib diisi", false},
		{"Business Relationship kosong", v(KolomHubungan, ""), "Business Relationship wajib diisi", false},
		{"Business Relationship tidak dikenal", v(KolomHubungan, "Preferred"), "tidak dikenal", false},
		{"Payment Terms bukan jumlah hari", v(KolomPaymentTerms, "30 hari kerja"), "bukan jumlah hari", false},
		{"Status PKP di luar pilihan", v("Status PKP", "PKP Final"), "Status PKP harus dipilih", false},
		{"Nama Sesuai NPWP kosong", v("Nama Sesuai NPWP", ""), "Nama sesuai NPWP wajib diisi", false},
		{"Alamat NPWP kosong", v("Alamat NPWP", ""), "Alamat NPWP wajib diisi", false},

		// ---------- NPWP, NITKU, Supplier ID ----------
		{"NPWP kosong", v("NPWP 16 Digit/TIN", ""), "wajib diisi", false},
		{"NPWP Indonesia 15 digit", v("NPWP 16 Digit/TIN", "091234567890123"), "tulis 0 di depannya, yaitu 0091234567890123", false},
		{"NPWP Indonesia berhuruf", v("NPWP 16 Digit/TIN", "09123456789012AB"), "harus tepat 16 digit", false},
		{"NPWP sudah dipakai vendor lain di sistem", gabung(
			v("NPWP 16 Digit/TIN", "0911111111111111"), v("NITKU", "0911111111111111000000")),
			"sudah dipakai vendor \"PT Sudah Terdaftar\"", false},
		{"NPWP kembar di dalam berkas", func(b *berkasUji) {
			dup := salin(b.vendor[0])
			dup[KolomKunci], dup["Supplier ID"] = "3", "V00003"
			b.vendor = append(b.vendor, dup)
		}, "NPWP 16 / TIN \"0912345678901234\" kembar", false},
		{"NITKU kosong", v("NITKU", ""), "NITKU wajib diisi", false},
		{"NITKU 21 digit", v("NITKU", "091234567890123400000"), "NITKU minimal 22 karakter", false},
		{"Supplier ID sudah dipakai", v("Supplier ID", "V09999"), "Vendor ID \"V09999\" sudah dipakai", false},

		// ---------- Contact Person ----------
		{"Tipe Kontak di luar daftar", kontak("Tipe Kontak", "Kurir"), "Tipe Kontak harus dipilih", false},
		{"Nama Depan kontak kosong", kontak("Nama Depan", ""), "Nama Depan wajib diisi", false},
		{"Nomor Kontak 1 kosong", kontak(KolomNomorKontak1, ""), "Nomor Kontak 1 wajib diisi", false},
		{"Nomor Kontak 1 berisi strip", kontak(KolomNomorKontak1, "0812-2938-4738"), "Nomor kontak hanya boleh berisi angka", false},
		{"Nomor Kontak 1 terlalu pendek", kontak(KolomNomorKontak1, "08123"), "Nomor Kontak 1 minimal 9 karakter", false},
		{"Nomor Kontak 2 berhuruf", kontak(KolomNomorKontak2, "08abc12345"), "Nomor kontak hanya boleh berisi angka", false},

		// ---------- Vendor Tax ----------
		{"Subjek Pajak tidak cocok dengan Tipe Supplier", pajak("Subjek Pajak Supplier", "Orang Pribadi"),
			"tidak berlaku untuk", false},
		{"Subjek Pajak berbeda-beda", func(b *berkasUji) {
			lain := salin(b.pajak[0])
			lain["No"], lain["Subjek Pajak Supplier"] = "2", "Orang Pribadi"
			b.pajak = append(b.pajak, lain)
		}, "satu supplier hanya boleh satu Subjek Pajak", false},
		{"Objek pajak tidak ada di tabel", pajak("Objek Pajak Supplier", "Jasa Astrologi"), "tidak ada di tabel objek pajak", false},
		{"Kualifikasi wajib bila tarifnya bertingkat", gabung(
			pajak("Jenis Transaksi Pajak", "Kontruksi atas Jasa dan Material (Badan Usaha & Perorangan)"), pajak("Objek Pajak Supplier", "Pekerjaan Kontruksi")),
			"wajib diisi karena objek ini punya 4 kualifikasi", false},
		{"Kualifikasi tidak dikenal", gabung(
			pajak("Jenis Transaksi Pajak", "Kontruksi atas Jasa dan Material (Badan Usaha & Perorangan)"), pajak("Objek Pajak Supplier", "Pekerjaan Kontruksi"),
			pajak(KolomKualifikasiTpl, "Kualifikasi Raksasa")),
			"kualifikasi \"Kualifikasi Raksasa\" tidak dikenal", false},
		{"Objek lain-lain tanpa Keterangan", pajak("Objek Pajak Supplier", "Jasa Lainnya"),
			"kolom Keterangan wajib diisi", false},
		{"Kode BOQ kosong untuk jasa", pajak(KolomKodeBoqTpl, ""), "Kode Pajak BOQ wajib diisi", false},
		{"Sertifikat Khusus tidak dikenal", pajak(KolomSertifikatTpl, "Sertifikat Bebas Semua"), "tidak dikenal", false},
		{"Sertifikat Khusus hanya untuk Individual", pajak(KolomSertifikatTpl, "UMKM orang pribadi dengan omzet ≤ Rp500.000.000 / tahun"),
			"hanya untuk Tipe Supplier Individual", false},

		// ---------- Bank Account ----------
		{"Bank Group tidak dikenal", bank("Bank Group", "Bank Antah Berantah"), "tidak ada di daftar bank portal", false},
		{"Mata Uang tidak dikenal", bank("Mata Uang", "XYZ - Koin"), "tidak ada di daftar Mata Uang portal", false},
		{"Negara Bank tidak dikenal", bank("Negara Bank", "Narnia"), "Negara Bank \"Narnia\" tidak ada", false},
		{"Nama Pemilik Rekening kosong", bank("Nama Pemilik Rekening", ""), "Nama Pemilik Rekening wajib diisi", false},
		{"Nomor Rekening kosong", bank("Nomor Rekening Bank", ""), "Nomor Rekening Bank wajib diisi", false},
		{"Nomor Rekening bertanda baca", bank("Nomor Rekening Bank", "723-672-6338"), "hanya boleh berisi huruf dan angka", false},
		{"Nomor Rekening bank Indonesia berhuruf", bank("Nomor Rekening Bank", "72367AB338"), "nomor rekening bank Indonesia hanya boleh berisi angka", false},
		{"Nomor Rekening kembar di satu vendor", func(b *berkasUji) {
			lain := salin(b.bank[0])
			lain["No"] = "2"
			b.bank = append(b.bank, lain)
		}, "tercantum dua kali (sama dengan rekening #1)", false},
		{"Swift Code kosong", bank("Swift Code", ""), "Swift Code wajib diisi", false},
		{"Swift Code salah bentuk", bank("Swift Code", "1234IDJA"), "Swift Code: 6 karakter pertama harus huruf", false},
		{"Metode Pembayaran tunai", bank("Metode Pembayaran", "Tunai"), "Metode Pembayaran harus dipilih", false},
		{"Metode Pembayaran tunai di Vendor Master", v("Metode Pembayaran", "Tunai"), "Metode Pembayaran harus dipilih", false},
		{"dua rekening bertanda Ya", func(b *berkasUji) {
			b.bank[0][KolomRekeningUtama] = "Ya"
			lain := salin(b.bank[0])
			lain["No"], lain["Nomor Rekening Bank"] = "2", "7236726339"
			b.bank = append(b.bank, lain)
		}, "lebih dari satu rekening bertanda Ya", false},
	}

	// Kasus yang hanya merusak baris vendornya sendiri — bukan struktur
	// berkas, bukan Row Key, dan tidak bergantung pada data yang sudah ada di
	// sistem — bisa digabung dalam satu berkas UAT.
	tidakSebaris := map[string]bool{
		"Row Key kosong": true, "Row Key kembar": true, "NPWP kembar di dalam berkas": true,
		"NPWP sudah dipakai vendor lain di sistem": true, "Supplier ID sudah dipakai": true,
		"rekening menunjuk Row Key yang tidak ada": true, "kontak menunjuk Row Key yang tidak ada": true,
		"objek pajak tanpa Row Key": true,
		"tanpa sheet Bank Account":  true, "tanpa sheet Vendor Tax": true, "tanpa sheet Contact Person": true,
		"tanpa sheet Address": true,
	}
	out := make([]kasusUji, 0, len(kasus))
	for _, k := range kasus {
		out = append(out, kasusUji{nama: k.nama, rusak: k.rusak, pesan: k.pesan, dibaca: k.dibaca,
			sebaris: !k.dibaca && !tidakSebaris[k.nama]})
	}
	return out
}

// Judul kolom lama "Nomor Handphone 1/2" tetap dibaca setelah diganti
// "Nomor Kontak" — berkas yang sudah diisi tidak boleh mendadak gagal.
func TestJudulNomorKontakLamaDanBaru(t *testing.T) {
	for _, judul := range []string{"Nomor Handphone 1", KolomNomorKontak1, "nomor kontak 1 "} {
		if got := kanonik(SheetContact, judul); got != "Phone" {
			t.Errorf("%q → %q, mau Phone", judul, got)
		}
	}
	for _, judul := range []string{"Nomor Handphone 2", KolomNomorKontak2} {
		if got := kanonik(SheetContact, judul); got != "Phone 2" {
			t.Errorf("%q → %q, mau Phone 2", judul, got)
		}
	}
}

// Kasus yang justru HARUS lolos — supaya aturan yang ditambahkan untuk kasus
// negatif tidak ikut menolak isian yang sah.
func TestImporKasusSahLain(t *testing.T) {
	for nama, ubah := range map[string]func(*berkasUji){
		"Pembelian Barang tanpa Kode BOQ": func(b *berkasUji) {
			b.pajak[0]["Jenis Transaksi Pajak"] = "Pembelian Barang / Material"
			b.pajak[0]["Objek Pajak Supplier"] = ""
			b.pajak[0][KolomKodeBoqTpl] = ""
		},
		"judul lama Nomor Handphone 1/2": func(b *berkasUji) {
			b.judulLain = map[string]string{KolomNomorKontak1: "Nomor Handphone 1", KolomNomorKontak2: "Nomor Handphone 2"}
			b.kontak[0][KolomNomorKontak2] = "0215550123"
		},
		"Tipe Kontak Payment & Tax":      func(b *berkasUji) { b.kontak[0]["Tipe Kontak"] = "Payment & Tax" },
		"Payment Terms kosong (default)": func(b *berkasUji) { b.vendor[0][KolomPaymentTerms] = "" },
		"Payment Terms angka saja":       func(b *berkasUji) { b.vendor[0][KolomPaymentTerms] = "45" },
		"dua rekening berbeda": func(b *berkasUji) {
			lain := salin(b.bank[0])
			lain["No"], lain["Nomor Rekening Bank"] = "2", "7236726339"
			b.bank = append(b.bank, lain)
		},
		"kualifikasi konstruksi diisi": func(b *berkasUji) {
			b.pajak[0]["Jenis Transaksi Pajak"] = "Kontruksi atas Jasa dan Material (Badan Usaha & Perorangan)"
			b.pajak[0]["Objek Pajak Supplier"] = "Pekerjaan Kontruksi"
			b.pajak[0][KolomKualifikasiTpl] = "Memiliki Sertifikat Badan Usaha Kualifikasi Kecil"
		},
		"Jasa Lainnya dengan Keterangan": func(b *berkasUji) {
			b.pajak[0]["Objek Pajak Supplier"] = "Jasa Lainnya"
			b.pajak[0]["Keterangan"] = "Jasa penataan arsip"
		},
		"Sertifikat UMKM untuk Corporate": func(b *berkasUji) {
			b.pajak[0][KolomSertifikatTpl] = "Khusus UMKM dengan Omzet ≤ Rp.4, 800,000,000 / Tahun"
		},
		"dua alamat, Alamat Utama kosong": func(b *berkasUji) {
			lain := salin(b.alamat[0])
			lain["Jenis Alamat"], lain[KolomPeruntukan] = "Kantor Cabang", "Kantor Penagihan"
			b.alamat[0][KolomAlamatUtama] = ""
			b.alamat = append(b.alamat, lain)
		},
		"Peruntukan kosong & nilai ERP": func(b *berkasUji) {
			lain := salin(b.alamat[0])
			lain[KolomPeruntukan], lain[KolomAlamatUtama] = "Billing Office", "Tidak"
			b.alamat[0][KolomPeruntukan] = ""
			b.alamat = append(b.alamat, lain)
		},
		"Metode Pembayaran hanya di Vendor Master": func(b *berkasUji) {
			b.vendor[0]["Metode Pembayaran"] = "Bank Transfer"
			b.bank[0]["Metode Pembayaran"] = ""
		},
		"Cabang Bank & Rekening Utama diisi": func(b *berkasUji) {
			b.bank[0][KolomCabangBank], b.bank[0][KolomRekeningUtama] = "KCU Sudirman", "Ya"
		},
		"kontak kedua jadi Kontak Utama": func(b *berkasUji) {
			lain := salin(b.kontak[0])
			lain["No"], lain["Nama Depan"], lain[KolomKontakUtama] = "2", "Dedi", "Ya"
			b.kontak[0][KolomKontakUtama] = "Tidak"
			b.kontak = append(b.kontak, lain)
		},
	} {
		t.Run(nama, func(t *testing.T) {
			b := kasusSah()
			ubah(b)
			res, err := periksa(t, b)
			if err != nil {
				t.Fatal(err)
			}
			if res.Invalid() > 0 || len(res.Orphans) > 0 {
				t.Fatalf("ditolak padahal sah:\n%s", semuaKeluhan(res))
			}
		})
	}
}

// TestTulisBerkasNegatifUAT menyusun SATU berkas berisi seluruh kasus negatif
// sebaris — satu vendor per kasus — ditambah satu vendor sah, lalu memastikan
// setiap vendor ditolak dengan pesan yang diharapkan (dan vendor sahnya lolos).
//
// Dengan UAT_NEGATIF_OUT=<path.xlsx> berkasnya juga ditulis ke sana, untuk
// diunggah tim UAT lewat Import di dashboard. Sheet "Daftar Kasus" di dalamnya
// menyebut apa yang dirusak di tiap Row Key dan pesan yang harus muncul;
// sheet itu diabaikan pembaca impor.
func TestTulisBerkasNegatifUAT(t *testing.T) {
	gabungan := kasusSah()
	daftar := [][]string{{"Row Key", "Kasus", "Hasil yang diharapkan"},
		{"2", "Vendor sah (pembanding)", "LOLOS — tidak ada kesalahan"}}
	harap := map[string]string{}

	n := 0
	for _, k := range kasusNegatif() {
		if !k.sebaris {
			continue
		}
		n++
		key := fmt.Sprint(100 + n)
		b := kasusSah()
		// Nomor unik per vendor supaya kasus-kasus itu tidak saling kembar.
		npwp := fmt.Sprintf("09%014d", 100+n)
		b.vendor[0]["NPWP 16 Digit/TIN"], b.vendor[0]["NITKU"] = npwp, npwp+"000000"
		b.vendor[0]["Supplier ID"] = ""
		b.vendor[0]["Nama Supplier"] = "PT Kasus " + key
		b.bank[0]["Nomor Rekening Bank"] = fmt.Sprintf("88%08d", 100+n)
		k.rusak(b)
		for _, sheet := range [][]map[string]string{b.vendor, b.alamat, b.kontak, b.pajak, b.bank} {
			for _, row := range sheet {
				if row[KolomKunci] == "2" {
					row[KolomKunci] = key
				}
			}
		}
		gabungan.vendor = append(gabungan.vendor, b.vendor...)
		gabungan.alamat = append(gabungan.alamat, b.alamat...)
		gabungan.kontak = append(gabungan.kontak, b.kontak...)
		gabungan.pajak = append(gabungan.pajak, b.pajak...)
		gabungan.bank = append(gabungan.bank, b.bank...)
		daftar = append(daftar, []string{key, k.nama, "DITOLAK — pesan memuat: " + k.pesan})
		harap[key] = k.pesan
	}
	gabungan.tambahan = map[string][][]string{"Daftar Kasus": daftar}

	isi := gabungan.xlsx(t)
	f, err := Read(bytes.NewReader(isi))
	if err != nil {
		t.Fatal(err)
	}
	res := Check(f, acuanUji(t))
	if len(res.Orphans) > 0 {
		t.Fatalf("ada baris tanpa induk:\n%s", strings.Join(res.Orphans, "\n"))
	}
	for _, r := range res.Rows {
		pesan, negatif := harap[r.Key]
		switch {
		case r.Key == "2" && !r.OK():
			t.Errorf("vendor sah ditolak:\n%s", strings.Join(r.Errors, "\n"))
		case negatif && !strings.Contains(strings.Join(r.Errors, "\n"), pesan):
			t.Errorf("Row Key %s: pesan %q tidak muncul; yang muncul:\n%s", r.Key, pesan, strings.Join(r.Errors, "\n"))
		}
	}
	if len(res.Rows) != n+1 {
		t.Fatalf("vendor terbaca %d, mau %d", len(res.Rows), n+1)
	}

	if out := os.Getenv("UAT_NEGATIF_OUT"); out != "" {
		if err := os.WriteFile(out, isi, 0o644); err != nil {
			t.Fatal(err)
		}
		t.Logf("berkas UAT: %s (%d kasus negatif + 1 vendor sah)", out, n)
	}
}

// Email CP: berkas lama tanpa kolom itu tetap bisa diimpor (memakai Email
// Perusahaan), sedangkan Email CP yang diisi menang atas Email Perusahaan.
func TestEmailKontakJatuhKeEmailPerusahaan(t *testing.T) {
	vendor := map[string]string{"Email": " info@pt.co.id "}
	if got := emailKontak(map[string]string{}, vendor); got != "info@pt.co.id" {
		t.Errorf("Email CP kosong: dapat %q, mau Email Perusahaan", got)
	}
	if got := emailKontak(map[string]string{"Email": "budi@pt.co.id"}, vendor); got != "budi@pt.co.id" {
		t.Errorf("Email CP terisi: dapat %q", got)
	}
	if kanonik(SheetContact, KolomEmailCP) != "Email" {
		t.Errorf("judul %q harus dibaca sebagai kolom Email", KolomEmailCP)
	}
}

// Baris bertanda Ya menjadi yang utama: alamat itu yang disalin ke Vendor
// Master (kolom vendors), dan kontak/rekening itu yang pertama tersimpan.
func TestBarisUtamaPindahKeDepan(t *testing.T) {
	b := kasusSah()
	lain := salin(b.alamat[0])
	lain["Jenis Alamat"], lain["Kota/Kabupaten"], lain[KolomPeruntukan] = "Kantor Cabang", "Kota Bandung", "Kantor Penagihan"
	lain[KolomAlamatUtama] = "Ya"
	b.alamat[0][KolomAlamatUtama] = "Tidak"
	b.alamat = append(b.alamat, lain)

	rek := salin(b.bank[0])
	rek["No"], rek["Nomor Rekening Bank"], rek[KolomRekeningUtama] = "2", "7236726339", "Ya"
	b.bank = append(b.bank, rek)

	res, err := periksa(t, b)
	if err != nil {
		t.Fatal(err)
	}
	if res.Invalid() > 0 {
		t.Fatalf("ditolak:\n%s", semuaKeluhan(res))
	}
	r := res.Rows[0]
	if r.Data["City"] != "Kota Bandung" || r.Data["Address Purpose"] != "Billing Office" || r.Data["Address Type"] != "Branch Office" {
		t.Errorf("alamat utama di Vendor Master: %v / %v / %v", r.Data["City"], r.Data["Address Purpose"], r.Data["Address Type"])
	}
	if len(r.Addresses) != 2 || r.Addresses[1]["City"] != "Kota Jakarta Timur" {
		t.Errorf("alamat tambahan: %v", r.Addresses)
	}
	if r.Banks[0]["Bank Account Number"] != "7236726339" {
		t.Errorf("rekening utama: %v", r.Banks[0])
	}
}
