package importer

// Dua bentuk berkas yang diterima pembaca.
//
//	hasil Export       judul kolom berbahasa Inggris di baris 1 — bentuk yang
//	                   disunting lalu diunggah ulang, dan bentuk berkas
//	                   baris-gagal
//	templat Procurement judul berbahasa Indonesia, didahului dua baris
//	                   catatan; baris pertama di bawah judul adalah CONTOH
//	                   ber-Row Key 1 yang tidak ikut diimpor
//
// Keduanya bermuara pada judul yang sama. Judul templat diterjemahkan ke judul
// Export di sini (aliasKolom), jadi pemeriksa dan penyimpan cukup mengenal
// satu nama untuk tiap kolom.

import "strings"

// KunciContoh = Row Key baris contoh pada templat. Pada berkas berbentuk
// templat, baris dengan kunci ini dilewati di SEMUA sheet — templatnya memang
// meminta pengisi memulai dari Row Key 2 tanpa menghapus contohnya.
//
// Berkas hasil Export tidak punya baris contoh, jadi di sana Row Key 1 tetap
// vendor sungguhan.
const KunciContoh = "1"

// barisJudulMaks = sejauh mana baris judul dicari dari atas. Templat memakai
// baris 3; batasnya sengaja longgar untuk catatan yang bertambah satu-dua baris.
const barisJudulMaks = 10

// aliasKolom menerjemahkan judul templat ke judul kanonik (judul hasil Export).
// Judul yang tidak ada di sini dipakai apa adanya.
var aliasKolom = map[string]map[string]string{
	SheetVendor: {
		KolomKunciEkspor:    KolomKunciLama,
		"Supplier ID":       "Vendor ID",
		"Supplier Group":    "Vendor Group",
		"Nama Supplier":     "Vendor Name",
		"Tipe Supplier":     "Record Type",
		"Jenis Alamat":      "Address Type",
		"Negara":            "Country",
		"Provinsi":          "Province",
		"Kota/Kabupaten":    "City",
		"Kecamatan":         "District",
		"Kelurahan/Desa":    "Village",
		"Kode Pos":          "Postal Code",
		"Alamat Lengkap":    "Address",
		"Kategori Bisnis":   "Business Category",
		"Metode Pembayaran": "Payment Method",
		"Nama Sesuai NPWP":  "NPWP Name",
		"NPWP 16 Digit/TIN": "NPWP 16 / TIN",
		"Alamat NPWP":       "NPWP Address",
		"Status PKP":        "PKP Status",
	},
	// Templat 2026-12-18: alamat pindah ke sheet sendiri, satu baris per
	// alamat. Judul kanoniknya sama dengan kolom alamat di Vendor Master
	// (berkas lama), jadi pemeriksa dan penyimpan memakai nama yang sama.
	SheetAddress: {
		KolomKunciEkspor: KolomKunciLama,
		"Supplier ID":    "Vendor ID",
		"Nama Supplier":  "Vendor Name",
		"Jenis Alamat":   "Address Type",
		"Negara":         "Country",
		"Provinsi":       "Province",
		"Kota/Kabupaten": "City",
		"Kecamatan":      "District",
		"Kelurahan/Desa": "Village",
		"Kode Pos":       "Postal Code",
		"Alamat Lengkap": "Address",
		KolomPeruntukan:  "Address Purpose",
		KolomAlamatUtama: KolomUtama,
		// Judul hasil Export sebelum 2026-12-18.
		"Peruntukan Alamat": "Address Purpose",
	},
	SheetContact: {
		KolomKunciEkspor:  KolomKunciLama,
		"Supplier ID":     "Vendor ID",
		"Nama Supplier":   "Vendor Name",
		"Departemen":      "Department",
		"Jabatan":         "Job Title",
		KolomKontakUtama:  KolomUtama,
		"Tipe Kontak":     "Contact Type",
		"Nama Depan":      "First Name",
		"Nama Belakang":   "Last Name",
		KolomNomorKontak1: "Phone",
		KolomNomorKontak2: "Phone 2",
		KolomEmailCP:      "Email",
		// Judul sebelum 2026-11-25. Berkas yang sudah diisi dengan judul lama
		// tetap harus bisa diunggah.
		"Nomor Handphone 1": "Phone",
		"Nomor Handphone 2": "Phone 2",
	},
	SheetTax: {
		KolomKunciEkspor:        KolomKunciLama,
		"Supplier ID":           "Vendor ID",
		"Nama Supplier":         "Vendor Name",
		"Subjek Pajak Supplier": "Vendor Tax Category",
		"Jenis Transaksi Pajak": "Tax Object Category",
		"Objek Pajak Supplier":  "PPh Object Type",
		// Judul lama dan judul templat 2026-11 sama-sama dikenali.
		"Kualifikasi/Kondisi": KolomKualifikasi,
		KolomKualifikasiTpl:   KolomKualifikasi,
		"Sertifikat Khusus":   KolomSertifikat,
		KolomSertifikatTpl:    KolomSertifikat,
		// Judul lama tetap dikenali: berkas yang diunduh sebelum labelnya
		// diganti masih harus bisa diunggah.
		"Kode Pajak dalam BOQ":                     "Kode Pajak BOQ",
		"Kode Bukti Potong Pajak / Kode Pajak BOQ": "Kode Pajak BOQ",
	},
	SheetBank: {
		KolomKunciEkspor:        KolomKunciLama,
		"Supplier ID":           "Vendor ID",
		"Nama Supplier":         "Vendor Name",
		"Negara Bank":           "Bank Country",
		"Metode Pembayaran":     "Payment Method",
		"Mata Uang":             "Bank Currency",
		"Nama Pemilik Rekening": "Bank Account Name",
		"Nomor Rekening Bank":   "Bank Account Number",
		KolomCabangBank:         "Bank Branch",
		"Nama Bank":             "Bank Name",
		KolomRekeningUtama:      KolomUtama,
	},
}

// Judul kolom nomor kontak di templat, export, dan layar — satu istilah
// "Nomor Kontak" di mana-mana (UAT 2026-11-25). Sebelumnya "Nomor Handphone",
// padahal yang diisi kerap nomor kantor.
const (
	KolomNomorKontak1 = "Nomor Kontak 1"
	KolomNomorKontak2 = "Nomor Kontak 2"
	// KolomEmailCP = email kerja satu contact person (Data Model: Email CP).
	KolomEmailCP = "Email CP"
)

// Kolom penanda baris utama di sheet anak (templat 2026-12-18): Ya untuk
// alamat/kontak/rekening utama, Tidak untuk yang lain. Ketiganya bermuara pada
// satu judul kanonik, KolomUtama.
const (
	KolomAlamatUtama   = "Alamat Utama"
	KolomKontakUtama   = "Kontak Utama"
	KolomRekeningUtama = "Rekening Utama"
	KolomUtama         = "Primary"
)

// KolomPeruntukan = Peruntukan Alamat. Ejaannya mengikuti templat Procurement
// 2026-12-18 ("Peruntukkan"); judul lama "Peruntukan Alamat" tetap dikenali.
const KolomPeruntukan = "Alamat Peruntukkan"

// KolomCabangBank = cabang bank rekening (dulu "Bank Branch" di templat).
const KolomCabangBank = "Cabang Bank"

// KolomKunciEkspor = judul kolom kunci pada berkas hasil Export, yang judulnya
// mengikuti templat. Isinya nomor registrasi, jadi ia dibaca sebagai
// KolomKunciLama.
const KolomKunciEkspor = "Nomor Registrasi"

// KolomSertifikat = judul kanonik kolom Sertifikat Khusus di sheet Vendor Tax.
const KolomSertifikat = "Special Provision"

// rapikanJudul membuang spasi berlebih: judul templat kerap berakhiran spasi
// ("Nama Depan ") atau terketik dengan spasi ganda.
func rapikanJudul(h string) string {
	return strings.Join(strings.Fields(h), " ")
}

// kanonik menerjemahkan satu judul kolom sheet tertentu. Pencocokannya tidak
// peka huruf besar-kecil.
func kanonik(sheet, judul string) string {
	judul = rapikanJudul(judul)
	for asal, ke := range aliasKolom[sheet] {
		if strings.EqualFold(asal, judul) {
			return ke
		}
	}
	return judul
}

// KolomKanonik = judul kanonik sebuah kolom (mis. "Status PKP" → "PKP Status").
// Dipakai alat di luar paket ini (cmd/inject-uat) yang merapikan berkas
// sebelum menyerahkannya ke Read.
func KolomKanonik(sheet, judul string) string { return kanonik(sheet, judul) }

// BarisJudul = indeks baris judul sebuah sheet (0 untuk Export, 2 untuk
// templat dengan dua baris catatan). -1 bila kolom kunci tidak ditemukan.
func BarisJudul(raw [][]string) int { return cariBarisJudul(raw) }

// cariBarisJudul mengembalikan indeks baris judul: baris pertama yang memuat
// kolom kunci. -1 bila tidak ada sama sekali.
func cariBarisJudul(raw [][]string) int {
	for i := 0; i < len(raw) && i < barisJudulMaks; i++ {
		for _, sel := range raw[i] {
			s := rapikanJudul(sel)
			if strings.EqualFold(s, KolomKunci) || strings.EqualFold(s, KolomKunciLama) ||
				strings.EqualFold(s, KolomKunciEkspor) {
				return i
			}
		}
	}
	return -1
}
