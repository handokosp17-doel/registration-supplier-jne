package importer

// Pemeriksaan isi berkas impor, sebelum apa pun tersimpan.
//
// Aturannya SAMA PERSIS dengan formulir registrasi, dan dipakai dari sumber
// yang sama — tabel aturan di vendor/rules.go, lewat vendor.ValidateRuleValue.
// Bukan disalin ke sini: salinan aturan adalah aturan yang akan berbeda,
// dan bedanya baru ketahuan berbulan-bulan kemudian lewat satu baris data yang
// tidak bisa dijelaskan asal-usulnya.
//
// Sebelumnya jalur ini sengaja dibuat lebih longgar, dengan alasan bahwa vendor
// impor sudah lama bertransaksi dan buktinya ada di lemari, bukan di sistem.
// Yang terbukti dari kelonggaran itu bukan kemudahan, melainkan dua kelas data
// di satu tabel: satu yang setiap kolomnya memenuhi aturan, satu lagi yang
// tidak — dan setiap pembaca sesudahnya (export, staging ERP, form perbaikan)
// harus memutuskan sendiri apa yang harus dilakukan terhadap kelas kedua.
//
// Yang diperiksa di sini karena tidak ada di formulir: nomor registrasi kembar,
// dan baris anak yang menunjuk vendor yang tidak ada di berkas.

import (
	"fmt"
	"strings"

	"backend/internal/model"
	"backend/internal/vendor"
)

// Row = satu vendor yang siap disimpan, beserta anak-anaknya.
type Row struct {
	// Line = nomor baris DATA di sheet Vendor Master, mulai 1. Bukan nomor
	// baris Excel: baris judul tidak dihitung.
	Line int
	// Key = kunci penghubung antar sheet (kolom "Row Key"). BUKAN nomor
	// registrasi: nomornya dibuat sistem setelah barisnya tersimpan.
	Key  string
	Data map[string]string
	// Addresses = baris sheet Address, alamat utama di depan. Kosong pada
	// berkas lama yang menulis satu alamat di Vendor Master.
	Addresses []map[string]string
	Banks     []map[string]string
	Taxes     []map[string]string
	Contacts  []map[string]string
	Errors    []string

	// TaxRefs = id baris pph_reference untuk tiap elemen Taxes, sejajar
	// indeksnya. Diisi saat pemeriksaan, dipakai saat penyimpanan.
	//
	// Dibawa begini, bukan dicari ulang saat menyimpan, supaya yang tersimpan
	// adalah baris yang SAMA dengan yang diperiksa. Dua pencarian terpisah
	// dengan aturan yang sedikit berbeda adalah cara paling halus untuk
	// menyimpan tarif yang tidak pernah divalidasi.
	TaxRefs []int

	// TaxRates dan TaxCats = tarif & kategori PPh KHUSUS per objek pajak,
	// sejajar dengan Taxes. nil / "" berarti ikut tabel — termasuk bila selnya
	// diisi persis sama dengan tabel, supaya berkas hasil Export yang diunggah
	// ulang tidak tiba-tiba membuat semua vendor punya "tarif khusus".
	TaxRates []*float64
	TaxCats  []string

	// TaxProvs = id Sertifikat Khusus per objek pajak, sejajar dengan Taxes.
	// 0 = tanpa sertifikat.
	TaxProvs []int
}

// OK bila tidak ada satu pun keluhan.
func (r Row) OK() bool { return len(r.Errors) == 0 }

// Result = hasil pemeriksaan seluruh berkas.
type Result struct {
	Rows []Row
	// Keluhan yang tidak menempel pada baris mana pun — mis. rekening yang
	// menunjuk nomor registrasi yang tidak ada di sheet Vendor Master.
	Orphans []string
}

func (res Result) Valid() int {
	n := 0
	for _, r := range res.Rows {
		if r.OK() {
			n++
		}
	}
	return n
}

func (res Result) Invalid() int { return len(res.Rows) - res.Valid() }

// Reference = tabel acuan yang dibutuhkan pemeriksaan, dibaca sekali oleh
// pemanggil.
//
// Dikirim sebagai data, bukan dibaca sendiri oleh Check, supaya pemeriksaannya
// tetap satu fungsi murni: berkas masuk, daftar keluhan keluar. Itu yang
// membuatnya bisa dijalankan atas berkas contoh tanpa database.
type Reference struct {
	// Pph berisi seluruh baris objek pajak yang masih aktif.
	Pph []model.PphReference

	// Npwp dan VendorID memetakan nomor yang SUDAH dipakai ke nama vendornya.
	//
	// Keduanya dipakai menahan vendor yang sama masuk dua kali. Nomor
	// registrasi tidak bisa dipakai untuk itu sejak ia dibuat sistem: berkas
	// tidak membawanya, dan dua unggahan berkas yang sama akan menghasilkan dua
	// nomor berbeda untuk perusahaan yang sama.
	//
	// Yang dipetakan namanya, bukan sekadar "ada", karena pesan "NPWP ini sudah
	// dipakai" tanpa menyebut oleh siapa mengirim orang mencari sendiri ke
	// dashboard.
	Npwp     map[string]string
	VendorID map[string]string

	// KategoriPph = kategori PPh di luar tabel objek pajak yang juga sah
	// (mis. dari ketentuan khusus). Kategori yang ada di Pph selalu sah.
	KategoriPph []string

	// Pilihan = dropdown portal untuk menerjemahkan isian (lihat normalize.go).
	// nil = isian pilihan diterima apa adanya.
	Pilihan *Pilihan

	// Sertifikat = Sertifikat Khusus yang masih aktif.
	Sertifikat []model.SpecialProvision
}

// kategoriDikenal: kategori khusus hanya boleh salah satu yang sudah dikenal
// sistem — sama dengan aturan saat Tim Tax mengubahnya dari panel.
func kategoriDikenal(ref Reference, v string) bool {
	for _, r := range ref.Pph {
		if sama(r.PphCategory, v) {
			return true
		}
	}
	for _, k := range ref.KategoriPph {
		if sama(k, v) {
			return true
		}
	}
	return false
}

// bacaTarifKhusus membaca kolom PPh Rate. Kosong atau sama dengan tabel = ikut
// tabel (nil). Teks yang bukan angka hanya diterima bila sama dengan keterangan
// tarif di tabel (mis. "Tarif Pasal 17"), karena itulah yang ditulis Export.
func bacaTarifKhusus(sel string, tabel model.PphReference) (*float64, string) {
	sel = strings.TrimSpace(sel)
	if sel == "" || (tabel.RateNote != "" && sama(sel, tabel.RateNote)) {
		return nil, ""
	}
	nilai, err := vendor.ParseRatePercent(sel)
	if err != nil {
		return nil, "PPh Rate: " + err.Error()
	}
	if vendor.SameRate(nilai, tabel.Rate) {
		return nil, ""
	}
	return nilai, ""
}

// kolomVendor memetakan judul kolom sheet Vendor Master ke key aturan.
//
// Judul di kiri adalah apa yang dilihat orang saat membuka berkasnya; key di
// kanan adalah apa yang dikenal vendor/rules.go. Kolom yang tidak ada di peta
// ini tidak punya aturan dan diterima apa adanya — Vendor ID, Vendor Group,
// Business Unit, dan sejenisnya memang kolom bebas yang diisi ERP.
var kolomVendor = []struct {
	judul, rule string
}{
	{"Vendor Name", "vendor.vendor_name"},
	{"Record Type", "vendor.record_type"},
	{"Address Type", "vendor.address_type"},
	{"Address Purpose", "vendor.address_purpose"},
	{"Address", "vendor.address"},
	{"Country", "vendor.country"},
	{"Province", "vendor.province"},
	{"City", "vendor.city"},
	{"District", "vendor.district"},
	{"Village", "vendor.village"},
	{"Postal Code", "vendor.postal_code"},
	{"Email", "vendor.email"},
	{"Fax", "vendor.fax"},
	{"Business Category", "vendor.business_category"},
	{"Web", "vendor.web_url"},
	{"NPWP Name", "vendor.npwp_name"},
	{"NPWP 16 / TIN", "vendor.npwp_16"},
	{"NPWP Address", "vendor.npwp_address"},
	{"PKP Status", "vendor.pkp_status"},
	{"Payment Method", "vendor.payment_method"},
	{"Contact Name", "contact.first_name"},
	{"Contact Type", "contact.contact_type"},
	{"Phone", "contact.phone"},
}

// kolomBank memetakan judul kolom sheet Bank Account.
var kolomBank = []struct {
	judul, rule string
}{
	{"Bank Group", "bank.bank_group"},
	{"Bank Account Name", "bank.bank_account_name"},
	{"Bank Account Number", "bank.bank_account_number"},
	{"Bank Currency", "bank.bank_currency"},
	{"Bank Country", "bank.bank_country"},
	{"Swift Code", "bank.bank_swift_code"},
	{"Bank Branch", "bank.bank_branch"},
}

// kolomKontak memetakan judul kolom sheet Contact Person.
//
// "Contact Name" sengaja tidak ada: ia turunan dari nama depan + nama belakang
// dan dihitung ulang saat disimpan (lihat vendor.ContactFullName). Memeriksanya
// sebagai kolom tersendiri berarti menuntut orang mengisi tiga kolom yang dua
// di antaranya sudah menentukan yang ketiga.
var kolomKontak = []struct {
	judul, rule string
}{
	{"First Name", "contact.first_name"},
	{"Last Name", "contact.last_name"},
	{"Contact Type", "contact.contact_type"},
	{"Phone", "contact.phone"},
	{"Phone 2", "contact.phone2"},
	{"Department", "contact.department"},
	{"Job Title", "contact.job_title"},
}

// kolomAlamat = kolom satu alamat, judul kanonik. Alamat utama disalin ke
// kolom yang sama di Vendor Master (lengkapiDariAnak) dan diperiksa dengan
// aturan vendor.*; alamat berikutnya diperiksa dengan aturan address.*.
var kolomAlamat = []struct {
	judul, rule string
}{
	{"Address Type", "address.address_type"},
	{"Address Purpose", "address.address_purpose"},
	{"Country", "address.country"},
	{"Province", "address.province"},
	{"City", "address.city"},
	{"District", "address.district"},
	{"Village", "address.village"},
	{"Postal Code", "address.postal_code"},
	{"Address", "address.address"},
}

// adalahKolomAlamat menjawab apakah sebuah kolom Vendor Master bagian dari
// alamat utama.
func adalahKolomAlamat(judul string) bool {
	for _, k := range kolomAlamat {
		if k.judul == judul {
			return true
		}
	}
	return false
}

// Check memeriksa seluruh berkas. Tidak menyentuh database sama sekali.
//
// Urutannya:
//
//  1. baris vendor dibaca (sebagai salinan) dan kuncinya diperiksa
//  2. baris sheet anak ditempelkan ke vendornya
//  3. kolom tingkat vendor yang pada templat ditulis di sheet anak dilengkapi
//  4. isian pilihan diterjemahkan ke nilai portal
//  5. baru seluruh aturannya dijalankan
//
// Langkah 3 harus mendahului pemeriksaan: templat menulis kontak dan Subjek
// Pajak di sheet anak, dan memeriksa Vendor Master sebelum keduanya ditarik
// akan menolak kolom yang memang sengaja tidak ada di sana.
func Check(f *File, ref Reference) Result {
	var res Result
	nama := penamaKolom(f.Vendor.indo)

	// Kunci di dalam berkas itu sendiri, untuk mendeteksi kembar sesama baris.
	seen := map[string]int{}
	npwpSeen := map[string]int{}
	vendorIDSeen := map[string]int{}

	for i, asli := range f.Vendor.rows {
		data := salin(asli)
		row := Row{Line: f.Vendor.lineNo[i], Key: kunci(data), Data: data}

		if row.Key == "" {
			row.Errors = append(row.Errors, KolomKunci+" kosong — isi 1, 2, 3, dan seterusnya, "+
				"lalu pakai angka yang sama di sheet lain untuk vendor ini")
		} else if lain, ok := seen[row.Key]; ok {
			row.Errors = append(row.Errors,
				fmt.Sprintf("%s %q kembar dengan vendor #%d", KolomKunci, row.Key, lain))
		} else {
			seen[row.Key] = row.Line
		}
		res.Rows = append(res.Rows, row)
	}

	attach(&res, f.Address, seen, func(r *Row, m map[string]string) { r.Addresses = append(r.Addresses, salin(m)) },
		SheetAddress)
	attach(&res, f.Bank, seen, func(r *Row, m map[string]string) { r.Banks = append(r.Banks, salin(m)) },
		SheetBank)
	attach(&res, f.Tax, seen, func(r *Row, m map[string]string) { r.Taxes = append(r.Taxes, salin(m)) },
		SheetTax)
	attach(&res, f.Contact, seen, func(r *Row, m map[string]string) { r.Contacts = append(r.Contacts, salin(m)) },
		SheetContact)

	for i := range res.Rows {
		row := &res.Rows[i]
		data := row.Data

		// Baris bertanda Ya di kolom Alamat/Kontak/Rekening Utama dipindah ke
		// depan: yang pertama itulah yang disalin ke Vendor Master dan
		// disimpan sebagai yang utama, sama seperti di formulir.
		row.Addresses = utamaDulu(row, row.Addresses, "alamat", KolomAlamatUtama)
		row.Contacts = utamaDulu(row, row.Contacts, "kontak", KolomKontakUtama)
		row.Banks = utamaDulu(row, row.Banks, "rekening", KolomRekeningUtama)

		lengkapiDariAnak(row, nama)
		terjemahkanVendor(row, ref.Pilihan, nama)

		tanpaAlamat := len(row.Addresses) == 0 && strings.TrimSpace(data["Address"]) == "" &&
			strings.TrimSpace(data["Address Type"]) == ""
		if tanpaAlamat {
			row.Errors = append(row.Errors, fmt.Sprintf(
				"Tidak ada alamat: tambahkan barisnya di sheet %s", SheetAddress))
		}

		for _, k := range kolomVendor {
			if adalahKolomAlamat(k.judul) && tanpaAlamat {
				continue
			}
			// Kolom kontak di Vendor Master hanya salinan kontak pertama. Bila
			// sheet Contact Person memuat barisnya, kontak itulah yang diperiksa
			// (periksaKontak) — memeriksanya dua kali hanya menggandakan pesan.
			if kolomKontakUtama[k.judul] && len(row.Contacts) > 0 {
				continue
			}
			if kolomKontakUtama[k.judul] && strings.TrimSpace(data["Contact Name"]) == "" {
				if k.judul == "Contact Name" {
					row.Errors = append(row.Errors, fmt.Sprintf(
						"Tidak ada contact person: tambahkan barisnya di sheet %s", SheetContact))
				}
				continue
			}
			if err := periksaKolom(data, k.judul, k.rule, nama(SheetVendor, k.judul)); err != "" {
				if adalahKolomAlamat(k.judul) && len(row.Addresses) > 0 {
					err = "Alamat #1 · " + err
				}
				row.Errors = append(row.Errors, err)
			}
		}

		// Vendor yang sama tidak boleh masuk dua kali — tidak lewat berkas yang
		// diunggah ulang, dan tidak lewat dua baris yang menyebut perusahaan
		// yang sama dengan nama berbeda.
		periksaKembar(row, "NPWP 16 / TIN", ref.Npwp, npwpSeen)
		periksaKembar(row, "Vendor ID", ref.VendorID, vendorIDSeen)

		// Hubungan bisnis hanya boleh dua istilah vendor master ERP, atau kosong.
		//
		// Kolom ini masuk ke export ERP apa adanya, jadi nilai yang tidak dikenal
		// ERP tidak berhenti di sini — ia berhenti di staging, berhari-hari
		// kemudian, di tangan orang yang tidak tahu asalnya. Daftarnya dibaca dari
		// tempat yang sama dengan kartu Hubungan Bisnis (vendor.RelationshipValues),
		// supaya satu nilai tidak bisa sah lewat impor dan ditolak lewat kartu.
		//
		// Sejak templat 2026-11-18 kolom ini WAJIB: yang mengimpor adalah
		// Procurement sendiri, jadi keputusannya sudah ada saat datanya diketik.
		if rel := strings.TrimSpace(data[KolomHubungan]); rel == "" {
			row.Errors = append(row.Errors, fmt.Sprintf(
				"%s wajib diisi — pilihannya %s",
				KolomHubungan, strings.Join(vendor.RelationshipValues(), " / ")))
		} else if !hubunganSah(rel) {
			row.Errors = append(row.Errors, fmt.Sprintf(
				"%s: %q tidak dikenal — pilihannya %s",
				KolomHubungan, rel, strings.Join(vendor.RelationshipValues(), " / ")))
		}

		// Payment Terms boleh kosong (= default), tetapi yang diisi harus
		// berupa jumlah hari. Dulu nilai yang salah diam-diam diganti default —
		// pengisinya tidak pernah tahu bahwa yang ia ketik tidak dipakai.
		if pt := strings.TrimSpace(data[KolomPaymentTerms]); pt != "" {
			if _, ok := vendor.NormalizePaymentTerms(pt); !ok {
				row.Errors = append(row.Errors, fmt.Sprintf(
					"%s: %q bukan jumlah hari — tulis D + 3 digit (mis. %s) atau jumlah harinya saja, "+
						"atau kosongkan untuk default %s",
					KolomPaymentTerms, pt, vendor.DefaultPaymentTerms, vendor.DefaultPaymentTerms))
			}
		}

		// Subjek Pajak di tingkat vendor dikunci satu untuk seluruh registrasi,
		// dan harus cocok dengan tipe suppliernya — sebuah PT tidak bisa
		// dipotong sebagai orang pribadi. Objek pajaknya sendiri diperiksa
		// terpisah di periksaPajak.
		judulKat := nama(SheetVendor, "Vendor Tax Category")
		if f.Vendor.indo {
			judulKat = nama(SheetTax, "Vendor Tax Category")
		}
		if kat := strings.TrimSpace(data["Vendor Tax Category"]); kat == "" {
			// Pada templat, kosongnya sudah dilaporkan periksaPajak (tidak ada
			// objek pajak) atau lengkapiDariAnak (Subjek Pajak berbeda-beda).
			if !f.Vendor.indo {
				row.Errors = append(row.Errors, judulKat+": Subjek Pajak wajib diisi")
			}
		} else if !vendor.AllowedTaxCategory(data["Record Type"], kat) {
			row.Errors = append(row.Errors, fmt.Sprintf(
				"%s: %q tidak berlaku untuk %s %q — Corporate memakai Badan, Individual memakai "+
					"Orang Pribadi, %s boleh untuk keduanya",
				judulKat, kat, nama(SheetVendor, "Record Type"), data["Record Type"], vendor.SpecialTaxCategory))
		}

		// NITKU hanya berlaku untuk supplier Indonesia. Vendor luar negeri tidak
		// punya nomor itu sama sekali, dan formulir pun tidak pernah
		// menampilkannya kepada mereka — menuntutnya di sini akan membuat
		// seluruh vendor asing mustahil diimpor.
		if !model.IsForeign(countryOr(data["Country"])) {
			if err := periksaKolom(data, "NITKU", "vendor.npwp_nitku", "NITKU"); err != "" {
				row.Errors = append(row.Errors, err)
			}
			// NPWP Indonesia baku 16 angka — formulir menuntut hal yang sama
			// (NPWP_LEN). Aturan vendor.npwp_16 sengaja longgar karena kolomnya
			// juga menampung TIN luar negeri; panjang bakunya dituntut di sini.
			if npwp := strings.TrimSpace(data["NPWP 16 / TIN"]); npwp != "" && !npwpIndonesiaSah(npwp) {
				pesan := fmt.Sprintf("%s: NPWP supplier Indonesia harus tepat 16 digit angka, tanpa titik/strip (terisi %q)",
					nama(SheetVendor, "NPWP 16 / TIN"), npwp)
				// NPWP lama 15 digit: aturan DJP menjadikannya 16 digit dengan 0
				// di depan. Disebutkan, bukan diubah diam-diam — yang mengisi
				// perlu tahu nomor mana yang akhirnya tersimpan.
				if len(npwp) == 15 && semuaAngka(npwp) {
					pesan += fmt.Sprintf(" — NPWP lama 15 digit: tulis 0 di depannya, yaitu 0%s", npwp)
				}
				row.Errors = append(row.Errors, pesan)
			}
		}
	}

	// Rekening & objek pajak diperiksa setelah menempel, karena keduanya dinilai
	// terhadap vendornya: subjek pajak harus cocok dengan tipe suppliernya, dan
	// vendor tanpa rekening sama sekali tidak bisa dibayar.
	for i := range res.Rows {
		periksaAlamat(&res.Rows[i], ref.Pilihan, nama)
		periksaBank(&res.Rows[i], ref.Pilihan, nama)
		periksaPajak(&res.Rows[i], ref, nama)
		periksaKontak(&res.Rows[i], nama)
	}

	return res
}

// kolomKontakUtama = kolom Vendor Master yang menyalin kontak pertama.
var kolomKontakUtama = map[string]bool{"Contact Name": true, "Contact Type": true, "Phone": true}

// penamaKolom menentukan nama kolom yang disebut di pesan kesalahan: judul
// templat bila berkasnya berbentuk templat, judul Export bila bukan. Pesan
// harus menyebut kolom yang benar-benar dilihat pengisinya.
func penamaKolom(indo bool) func(sheet, kolom string) string {
	return func(sheet, kolom string) string {
		if indo {
			if t := judulTemplat(sheet, kolom); t != "" {
				return t
			}
		}
		return kolom
	}
}

// periksaKolom menjalankan aturan formulir atas satu sel.
//
// Pesannya diberi awalan judul kolomnya karena aturan menyebut nama field
// menurut formulir ("Nama Supplier"), sedangkan yang sedang dibaca orang adalah
// sebuah kolom Excel ("Vendor Name"). Tanpa keduanya, yang membaca laporan
// harus menebak kolom mana yang dimaksud.
func periksaKolom(data map[string]string, judul, rule, tampil string) string {
	// ValidateRuleValue, bukan ValidateFieldValue: peta kolom di atas memakai
	// key KANONIK (contact.phone), sedangkan yang kedua menerima key perbaikan
	// yang memuat id barisnya (contact.7.phone). Barisnya belum lahir saat
	// berkas diperiksa, jadi idnya belum ada untuk disebut.
	if err := vendor.ValidateRuleValue(rule, data[judul]); err != nil {
		return fmt.Sprintf("%s: %s", tampil, err.Error())
	}
	return ""
}

// periksaBank menuntut setidaknya satu rekening, lalu memeriksa tiap kolomnya.
//
// Kolom rekening di sheet Vendor Master ikut dibaca sebagai rekening pertama,
// sama seperti saat menyimpan — berkas satu-sheet tetap sah.
func periksaBank(r *Row, p *Pilihan, nama func(sheet, kolom string) string) {
	banks := r.Banks
	if len(banks) == 0 {
		banks = []map[string]string{{
			"Bank Group": r.Data["Bank Group"], "Bank Account Name": r.Data["Bank Account Name"],
			"Bank Account Number": r.Data["Bank Account Number"],
			"Bank Currency":       r.Data["Bank Currency"], "Bank Country": r.Data["Bank Country"],
		}}
		if strings.TrimSpace(r.Data["Bank Account Number"]) == "" {
			r.Errors = append(r.Errors, fmt.Sprintf(
				"Tidak ada rekening bank: isi kolom rekening di sheet %s, atau tambahkan barisnya di sheet %s",
				SheetVendor, SheetBank))
			return
		}
	}

	dipakai := map[string]int{}
	for i, b := range banks {
		for _, salah := range terjemahkanBank(b, p) {
			r.Errors = append(r.Errors, fmt.Sprintf("Rekening #%d · %s", i+1, salah))
		}
		for _, k := range kolomBank {
			if err := periksaKolom(b, k.judul, k.rule, nama(SheetBank, k.judul)); err != "" {
				r.Errors = append(r.Errors, fmt.Sprintf("Rekening #%d · %s", i+1, err))
			}
		}

		no := strings.TrimSpace(b["Bank Account Number"])
		if no == "" {
			continue
		}
		// Rekening bank Indonesia murni angka — formulir menyaringnya begitu.
		// Huruf hanya sah untuk IBAN bank luar negeri.
		if !model.IsForeign(countryOr(b["Bank Country"])) && !semuaAngka(no) {
			r.Errors = append(r.Errors, fmt.Sprintf(
				"Rekening #%d · %s: nomor rekening bank Indonesia hanya boleh berisi angka (terisi %q)",
				i+1, nama(SheetBank, "Bank Account Number"), no))
		}
		// Rekening yang sama ditulis dua kali hampir selalu salah salin baris:
		// tersimpan dua rekening identik, dan rekening yang dimaksud hilang.
		if lain, ada := dipakai[strings.ToUpper(no)]; ada {
			r.Errors = append(r.Errors, fmt.Sprintf(
				"Rekening #%d · %s %q tercantum dua kali (sama dengan rekening #%d)",
				i+1, nama(SheetBank, "Bank Account Number"), no, lain))
		} else {
			dipakai[strings.ToUpper(no)] = i + 1
		}
	}
}

// utamaDulu memindahkan baris bertanda Ya di kolom Utama ke depan.
//
// Kosong dibaca Tidak. Bila tidak satu pun bertanda Ya, urutan berkas
// dipertahankan dan baris pertama menjadi yang utama — berkas lama yang belum
// punya kolomnya tetap sah. Lebih dari satu Ya ditolak: yang mana yang
// dimaksud tidak bisa ditebak, dan salah pilih berarti rekening pembayaran
// atau alamat penagihan yang keliru.
func utamaDulu(r *Row, baris []map[string]string, apa, judul string) []map[string]string {
	utama := -1
	for i, b := range baris {
		switch strings.ToLower(strings.TrimSpace(b[KolomUtama])) {
		case "", "tidak", "no":
		case "ya", "yes":
			if utama >= 0 {
				r.Errors = append(r.Errors, fmt.Sprintf(
					"%s: lebih dari satu %s bertanda Ya (baris #%d dan #%d) — pilih satu", judul, apa, utama+1, i+1))
				return baris
			}
			utama = i
		default:
			r.Errors = append(r.Errors, fmt.Sprintf(
				"%s %s baris #%d: %q tidak dikenal — isi Ya atau Tidak", judul, apa, i+1, b[KolomUtama]))
		}
	}
	if utama <= 0 {
		return baris
	}
	out := append([]map[string]string{baris[utama]}, baris[:utama]...)
	return append(out, baris[utama+1:]...)
}

// periksaAlamat memeriksa alamat kedua dan seterusnya. Alamat utama sudah
// disalin ke Vendor Master dan diperiksa bersama kolom vendor lainnya.
func periksaAlamat(r *Row, p *Pilihan, nama func(sheet, kolom string) string) {
	for i := 1; i < len(r.Addresses); i++ {
		a := r.Addresses[i]
		for _, salah := range terjemahkanAlamat(a, p) {
			r.Errors = append(r.Errors, fmt.Sprintf("Alamat #%d · %s", i+1, salah))
		}
		for _, k := range kolomAlamat {
			// Kolom yang sama dengan yang diperiksa formulir untuk alamat
			// tambahan (vendor.insertAddresses): wilayahnya tidak dituntut,
			// karena alamat tambahan boleh di luar negeri.
			if !alamatTambahanDiperiksa[k.judul] {
				continue
			}
			if err := periksaKolom(a, k.judul, k.rule, nama(SheetAddress, k.judul)); err != "" {
				r.Errors = append(r.Errors, fmt.Sprintf("Alamat #%d · %s", i+1, err))
			}
		}
	}
}

// alamatTambahanDiperiksa = kolom alamat tambahan yang diperiksa formulir.
var alamatTambahanDiperiksa = map[string]bool{
	"Address Type": true, "Address Purpose": true, "City": true, "Postal Code": true, "Address": true,
}

// npwpIndonesiaSah: tepat 16 angka.
func npwpIndonesiaSah(v string) bool { return len(v) == 16 && semuaAngka(v) }

func semuaAngka(v string) bool {
	if v == "" {
		return false
	}
	for _, c := range v {
		if c < '0' || c > '9' {
			return false
		}
	}
	return true
}

// periksaPajak memeriksa objek pajak: ada, cocok dengan tipe suppliernya, dan
// keterangannya terisi bila objeknya bersifat penampung.
func periksaPajak(r *Row, ref Reference, nama func(sheet, kolom string) string) {
	if len(r.Taxes) == 0 {
		r.Errors = append(r.Errors, fmt.Sprintf(
			"Tidak ada objek pajak: tambahkan barisnya di sheet %s", SheetTax))
		return
	}

	r.TaxRefs = make([]int, len(r.Taxes))
	r.TaxRates = make([]*float64, len(r.Taxes))
	r.TaxCats = make([]string, len(r.Taxes))
	r.TaxProvs = make([]int, len(r.Taxes))

	recordType := r.Data["Record Type"]
	for i, t := range r.Taxes {
		nomor := fmt.Sprintf("Objek pajak #%d", i+1)

		kategori := strings.TrimSpace(t["Vendor Tax Category"])
		if kategori == "" {
			r.Errors = append(r.Errors, nomor+": "+nama(SheetTax, "Vendor Tax Category")+" kosong")
			continue
		}
		// Satu registrasi hanya punya satu Subjek Pajak; formulir menguncinya
		// begitu objek pajak pertama dipilih.
		if v := strings.TrimSpace(r.Data["Vendor Tax Category"]); v != "" && !sama(v, kategori) {
			r.Errors = append(r.Errors, fmt.Sprintf(
				"%s: Subjek Pajak %q berbeda dari %q — satu supplier hanya boleh satu Subjek Pajak",
				nomor, kategori, v))
			continue
		}
		// Salah pilih di sini menghasilkan SELURUH tarif PPh yang salah, dan
		// tidak ada kolom lain yang akan menunjukkannya — angkanya tetap
		// terlihat wajar, hanya diambil dari baris yang keliru.
		if !vendor.AllowedTaxCategory(recordType, kategori) {
			r.Errors = append(r.Errors, fmt.Sprintf(
				"%s: Subjek Pajak %q tidak berlaku untuk %s %q",
				nomor, kategori, nama(SheetVendor, "Record Type"), recordType))
			continue
		}

		cocok := cariReferensi(ref.Pph, kategori, t["Tax Object Category"], t["PPh Object Type"])
		if len(cocok) == 0 {
			r.Errors = append(r.Errors, fmt.Sprintf(
				"%s: kombinasi %q / %q / %q tidak ada di tabel objek pajak",
				nomor, kategori, t["Tax Object Category"], t["PPh Object Type"]))
			continue
		}

		// Kualifikasi menentukan TARIFNYA, bukan sekadar keterangan. Satu objek
		// "Pekerjaan Kontruksi" punya tarif 1,75%, 2,65%, dan 4% tergantung
		// sertifikat yang dipegang — memilih baris pertama yang kebetulan cocok
		// berarti menyimpan tarif yang tidak pernah dinyatakan siapa pun.
		row, err := pilihKualifikasi(cocok, t[KolomKualifikasi])
		if err != "" {
			r.Errors = append(r.Errors, nomor+": "+err)
			continue
		}
		r.TaxRefs[i] = row.ID

		// Tarif & kategori khusus: opsional. Yang berbeda dari tabel disimpan
		// sebagai tarif khusus dan ditandai di panel verifikasi, sehingga Tim
		// Tax menilainya ulang seperti isian lain.
		tarif, salah := bacaTarifKhusus(t["PPh Rate"], row)
		if salah != "" {
			r.Errors = append(r.Errors, nomor+": "+salah)
		}
		r.TaxRates[i] = tarif
		if k := strings.TrimSpace(t["PPh Category"]); k != "" && !sama(k, row.PphCategory) {
			if !kategoriDikenal(ref, k) {
				r.Errors = append(r.Errors, fmt.Sprintf(
					"%s: PPh Category %q tidak dikenal — pakai kategori yang ada di tabel Data Pajak", nomor, k))
			} else {
				r.TaxCats[i] = k
			}
		}

		// Objek penampung ("Lain-lain") tidak memberi tahu verifikator apa pun.
		// Yang menutup lubangnya kolom keterangan, dan aturannya sama persis
		// dengan yang berlaku di formulir.
		if vendor.RequiresNote(row.ObjectCategory, row.ObjectType, row.Qualification) &&
			strings.TrimSpace(t["Keterangan"]) == "" {
			r.Errors = append(r.Errors, fmt.Sprintf(
				"%s: objek %q bersifat lain-lain, kolom Keterangan wajib diisi", nomor, row.ObjectType))
		}
		if err := vendor.ValidateRuleValue("mapping.note", t["Keterangan"]); err != nil {
			r.Errors = append(r.Errors, fmt.Sprintf("%s: Keterangan: %s", nomor, err.Error()))
		}
		id, salah := pilihSertifikat(ref.Sertifikat, t[KolomSertifikat], recordType)
		if salah != "" {
			r.Errors = append(r.Errors, fmt.Sprintf("%s: %s: %s", nomor, nama(SheetTax, KolomSertifikat), salah))
		}
		r.TaxProvs[i] = id

		// Pembelian barang tidak punya Kode BOQ (vendor.KodeBoqApplies): isinya
		// diabaikan dan disimpan kosong, jadi kolom kosong pun sah.
		if vendor.KodeBoqApplies(row.ObjectCategory) {
			if err := vendor.ValidateRuleValue("mapping.kode_boq", t["Kode Pajak BOQ"]); err != nil {
				r.Errors = append(r.Errors, fmt.Sprintf("%s: %s: %s", nomor, nama(SheetTax, "Kode Pajak BOQ"), err.Error()))
			}
		}
	}
}

// pilihSertifikat mencocokkan kolom Sertifikat Khusus dengan daftar yang
// aktif, menurut nama yang tampil di portal atau kodenya. Kosong = tanpa
// sertifikat (0).
//
// Daftarnya kosong bila pemeriksaan berjalan tanpa database; isian yang ada
// lalu ditolak, karena menyimpan objek pajak tanpa sertifikat yang diminta
// berarti menyimpan tarif yang salah tanpa ada yang tahu.
func pilihSertifikat(list []model.SpecialProvision, isi, recordType string) (int, string) {
	isi = strings.TrimSpace(isi)
	if isi == "" {
		return 0, ""
	}
	for _, sp := range list {
		if !sama(sp.Label, isi) && !sama(sp.Code, isi) && !samaLabelMasterfile(sp.Code, isi) {
			continue
		}
		if sp.AppliesTo != "" && !sama(sp.AppliesTo, recordType) {
			return 0, fmt.Sprintf("%q hanya untuk Tipe Supplier %s", sp.Label, sp.AppliesTo)
		}
		return sp.ID, ""
	}
	nama := make([]string, 0, len(list))
	for _, sp := range list {
		nama = append(nama, sp.Label)
	}
	return 0, fmt.Sprintf("%q tidak dikenal — pilihannya: %s", isi, strings.Join(nama, " | "))
}

// labelMasterfile = nama Sertifikat Khusus seperti ditulis Masterfile PPh
// dan templat Procurement, yang berbeda dari nama di portal. Pengisi templat
// menyalinnya dari sana, jadi keduanya diterima.
var labelMasterfile = map[string][]string{
	"umkm_05":            {"Khusus UMKM dengan Omzet ≤ Rp.4, 800,000,000 / Tahun"},
	"umkm_setor_sendiri": {"Khusus UMKM dengan Omzet ≤ Rp.4, 800,000,000 / Tahun (Setor Sendiri)"},
	"umkm_op":            {"Khusus UMKM Orang Pribadi dengan Omzet ≤ Rp. 500,000,000 / Tahun"},
	"skb_pph23":          {"Supplier objek PPh 23 dengan Surat Keterangan Bebas (SKB) Pemotongan PPh Pasal 23"},
}

// samaLabelMasterfile membandingkan tanpa peduli spasi berlebih — nama di
// masterfile kerap memuat spasi ganda ("Rp.4, 800,000,000").
func samaLabelMasterfile(code, isi string) bool {
	for _, l := range labelMasterfile[code] {
		if strings.EqualFold(rapikanJudul(l), rapikanJudul(isi)) {
			return true
		}
	}
	return false
}

// KolomKualifikasi adalah judul kolom kualifikasi di sheet Vendor Tax, sama
// persis dengan yang ditulis Export.
const KolomKualifikasi = "Qualification / Condition"

// cariReferensi mengumpulkan SELURUH baris objek pajak yang cocok pada tiga
// tingkat teratas. Pencocokannya tidak peka huruf besar-kecil: berkas yang
// diketik ulang orang jarang sama persis kapitalnya, dan menolaknya karena itu
// bukan pemeriksaan melainkan pekerjaan tambahan.
func cariReferensi(list []model.PphReference, kategori, objectCategory, objectType string) []model.PphReference {
	out := []model.PphReference{}
	for _, r := range list {
		if sama(r.TaxCategory, kategori) && sama(r.ObjectCategory, objectCategory) &&
			sama(r.ObjectType, objectType) {
			out = append(out, r)
		}
	}
	return out
}

// pilihKualifikasi memilih satu baris dari yang cocok, menurut kolom
// kualifikasinya.
//
// Bila hanya ada satu kemungkinan, kolom itu boleh kosong — tidak ada yang bisa
// dipilih keliru. Bila ada beberapa, kosong berarti tarifnya belum ditentukan,
// dan pilihannya disebutkan supaya yang memperbaiki berkas tidak perlu menebak.
func pilihKualifikasi(cocok []model.PphReference, nilai string) (model.PphReference, string) {
	nilai = strings.TrimSpace(nilai)
	if len(cocok) == 1 && (nilai == "" || sama(cocok[0].Qualification, nilai)) {
		return cocok[0], ""
	}
	for _, r := range cocok {
		if sama(r.Qualification, nilai) {
			return r, ""
		}
	}

	pilihan := make([]string, 0, len(cocok))
	for _, r := range cocok {
		if q := strings.TrimSpace(r.Qualification); q != "" {
			pilihan = append(pilihan, q)
		}
	}
	if nilai == "" {
		return model.PphReference{}, fmt.Sprintf(
			"kolom %q wajib diisi karena objek ini punya %d kualifikasi dengan tarif berbeda (%s)",
			KolomKualifikasi, len(cocok), strings.Join(pilihan, " | "))
	}
	return model.PphReference{}, fmt.Sprintf(
		"kualifikasi %q tidak dikenal untuk objek ini (pilihannya: %s)", nilai, strings.Join(pilihan, " | "))
}

func sama(a, b string) bool {
	return strings.EqualFold(strings.TrimSpace(a), strings.TrimSpace(b))
}

// attach menempelkan baris sheet anak ke vendor yang sesuai.
//
// Yang tidak menemukan induknya TIDAK diam-diam dibuang. Rekening yang salah
// ketik nomor registrasinya adalah rekening yang hilang tanpa jejak — dan
// hilangnya baru ketahuan saat ada pembayaran yang tidak bisa dijalankan.
func attach(res *Result, s sheetRows, seen map[string]int, add func(*Row, map[string]string), sheet string) {
	for i, m := range s.rows {
		key := kunci(m)
		line := s.lineNo[i]
		if key == "" {
			res.Orphans = append(res.Orphans,
				fmt.Sprintf("%s baris ke-%d: %s kosong", sheet, line, KolomKunci))
			continue
		}
		if _, ok := seen[key]; !ok {
			res.Orphans = append(res.Orphans, fmt.Sprintf(
				"%s baris ke-%d: %s %q tidak ada di sheet %s", sheet, line, KolomKunci, key, SheetVendor))
			continue
		}
		for j := range res.Rows {
			if res.Rows[j].Key == key {
				add(&res.Rows[j], m)
				break
			}
		}
	}
}

// periksaKontak memeriksa tiap baris contact person.
//
// Sheetnya boleh kosong: kolom kontak di Vendor Master sudah diperiksa sebagai
// kontak utama lewat kolomVendor, dan satu kontak sudah cukup untuk menghubungi
// vendor. Yang diperiksa di sini adalah kontak KEDUA dan seterusnya — baris
// yang tanpa sheet ini tidak punya tempat.
func periksaKontak(r *Row, nama func(sheet, kolom string) string) {
	for i, ct := range r.Contacts {
		// Email CP kosong memakai Email Perusahaan: berkas yang disusun sebelum
		// kolomnya ada tetap sah, dan kontaknya tetap punya alamat yang bisa
		// dihubungi. Diisi di sini supaya yang disimpan sama dengan yang
		// diperiksa.
		//
		// Bila Email Perusahaan pun kosong, kesalahannya sudah dilaporkan di
		// kolom itu; mengulanginya per kontak hanya menggandakan pesan.
		if strings.TrimSpace(ct["Email"]) == "" {
			ct["Email"] = strings.TrimSpace(r.Data["Email"])
		}
		if ct["Email"] != "" {
			if err := periksaKolom(ct, "Email", "contact.email", nama(SheetContact, "Email")); err != "" {
				r.Errors = append(r.Errors, fmt.Sprintf("Kontak #%d · %s", i+1, err))
			}
		}
		for _, k := range kolomKontak {
			if err := periksaKolom(ct, k.judul, k.rule, nama(SheetContact, k.judul)); err != "" {
				r.Errors = append(r.Errors, fmt.Sprintf("Kontak #%d · %s", i+1, err))
			}
		}
	}
}

// rekeningOf = daftar rekening vendor yang akan disimpan: sheet Bank Account,
// atau kolom rekening di Vendor Master bila sheet itu tidak memuat barisnya.
func rekeningOf(r Row) []map[string]string {
	if len(r.Banks) > 0 {
		return r.Banks
	}
	d := r.Data
	if strings.TrimSpace(d["Bank Account Number"]) == "" {
		return nil
	}
	return []map[string]string{{
		"Bank Group": d["Bank Group"], "Bank Name": d["Bank Name"],
		"Bank Account Name": d["Bank Account Name"], "Bank Account Number": d["Bank Account Number"],
		"Bank Currency": d["Bank Currency"], "Bank Country": d["Bank Country"],
	}}
}

// periksaKembar menahan nomor yang sudah dipakai — oleh vendor lain di sistem,
// atau oleh baris lain di berkas yang sama.
//
// Sel kosong dilewati: "belum diisi" bukan "sama dengan yang lain". Kolom
// Vendor ID memang kerap kosong pada vendor yang belum punya kode ERP, dan
// menganggap dua kosong sebagai kembar akan menolak seluruh berkas semacam itu.
func periksaKembar(row *Row, judul string, dipakai map[string]string, terlihat map[string]int) {
	nomor := strings.TrimSpace(row.Data[judul])
	if nomor == "" {
		return
	}
	kunci := strings.ToUpper(nomor)

	if nama, ada := dipakai[kunci]; ada {
		row.Errors = append(row.Errors, fmt.Sprintf(
			"%s %q sudah dipakai vendor %q di sistem", judul, nomor, nama))
		return
	}
	if lain, ada := terlihat[kunci]; ada {
		row.Errors = append(row.Errors, fmt.Sprintf(
			"%s %q kembar dengan vendor #%d", judul, nomor, lain))
		return
	}
	terlihat[kunci] = row.Line
}

// hubunganSah menjawab apakah nilai Business Relationship dikenal ERP.
func hubunganSah(v string) bool {
	for _, x := range vendor.RelationshipValues() {
		if x == v {
			return true
		}
	}
	return false
}
