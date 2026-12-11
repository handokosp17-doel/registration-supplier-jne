package vendor

// Aturan pengisian tiap field — satu sumber untuk form registrasi maupun form
// perbaikan.
//
// Sebelum ini, form registrasi punya validasinya sendiri di frontend sementara
// form perbaikan hanya menyediakan kotak teks polos. Akibatnya supplier bisa
// mengisi "Status PKP" dengan tulisan bebas saat memperbaiki, padahal saat
// mendaftar nilainya harus dipilih dari dua pilihan.
//
// Sekarang aturannya didefinisikan sekali di sini:
//   - server memakainya untuk menolak nilai yang tidak sah
//   - frontend mengambilnya lewat GET /api/reference/field-rules dan memakainya
//     untuk merender kontrol yang tepat (dropdown, angka saja, batas panjang)
//
// Daftar isian yang panjang dan sering berubah (provinsi, kota, kecamatan,
// kelurahan, bank) tidak ditulis di sini. Field seperti itu hanya diberi
// penanda Source; frontend yang menyediakan pilihannya dari sumber yang sudah
// dipakai form registrasi, supaya tidak ada dua daftar yang bisa berbeda.

import (
	"database/sql"
	"errors"
	"fmt"
	"math"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"

	"backend/internal/httpx"
	"backend/internal/model"
	"backend/internal/options"
	"backend/internal/workflow"
)

// Jenis kontrol yang diminta ke frontend.
const (
	InputText     = "text"
	InputTextarea = "textarea"
	InputEmail    = "email"
	InputDigits   = "digits" // hanya angka, dibatasi MaxLen
	InputSelect   = "select"
)

// Sumber daftar pilihan yang dikelola frontend.
const (
	SourceProvince = "province"
	SourceCity     = "city"
	SourceDistrict = "district"
	SourceVillage  = "village"
	SourceBank     = "bank"
	SourceCountry  = "country"
	SourceCurrency = "currency"

	// Dua yang terakhir datang dari tabel, bukan dari berkas di frontend:
	// /api/reference/pph dan /api/reference/special-provisions. Nilainya id,
	// dan yang dipilih orang adalah rangkaian bertingkat Jenis Transaksi →
	// Objek Pajak → Kualifikasi — satu kotak teks tidak akan pernah cukup.
	SourcePph       = "pph"
	SourceProvision = "provision"
)

// DefaultCountry = kode ISO 3166-1 alpha-2 Indonesia.
//
// Dipakai sebagai isian bawaan kolom negara. Hampir seluruh supplier JNE ada di
// sini, dan registrasi yang dikirim klien lama tidak memuat kolomnya sama
// sekali.
const DefaultCountry = "ID"

// FieldRule = aturan pengisian satu field.
type FieldRule struct {
	Key        string   `json:"key"`
	Label      string   `json:"label"`
	Input      string   `json:"input"`
	Required   bool     `json:"required"`
	MaxLen     int      `json:"max_len,omitempty"`
	MinLen     int      `json:"min_len,omitempty"`
	Options    []string `json:"options,omitempty"`
	Source     string   `json:"source,omitempty"`
	AllowOther bool     `json:"allow_other,omitempty"`
	Hint       string   `json:"hint,omitempty"`

	// pattern dipakai server; tidak dikirim ke frontend karena frontend sudah
	// dibatasi lewat Input dan MaxLen.
	pattern *regexp.Regexp
	patErr  string

	// list = nama daftar dropdown (internal/options) yang menggantikan Options.
	// Isinya diatur superadmin, jadi dibaca setiap kali dibutuhkan, bukan
	// ditulis di tabel ini.
	list string
}

// Choices = pilihan sah sebuah aturan: dari daftar dropdown bila aturannya
// menunjuk satu, selain itu Options yang tertulis di sini.
func (r *FieldRule) Choices() []string {
	if r.list != "" {
		return options.Codes(r.list)
	}
	return r.Options
}

var (
	reDigits = regexp.MustCompile(`^[0-9]+$`)
	// Nomor pajak: angka untuk NPWP Indonesia, huruf+angka untuk TIN asing.
	reTaxID = regexp.MustCompile(`^[A-Za-z0-9./ -]+$`)
	// Nomor rekening: angka untuk bank Indonesia, huruf+angka untuk IBAN.
	reAccountNo = regexp.MustCompile(`^[A-Za-z0-9]+$`)
	// Huruf kecil diterima: disimpan sebagai huruf besar oleh NormalizeSwift.
	reSwift = regexp.MustCompile(`(?i)^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$`)
	reEmail = regexp.MustCompile(`^[^@\s]+@[^@\s]+\.[^@\s]+$`)
	// Alamat web: http(s):// opsional, lalu domain bertitik, port dan path opsional.
	reURL = regexp.MustCompile(`(?i)^(https?://)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}(:\d{1,5})?(/\S*)?$`)
	// Kode pos lintas negara: Indonesia 5 angka, negara lain bisa memuat huruf.
	rePostal = regexp.MustCompile(`^[A-Za-z0-9 -]+$`)
	// Angka persen, koma atau titik desimal, boleh diakhiri tanda %.
	reRatePercent = regexp.MustCompile(`^\d{1,3}([.,]\d{1,4})?\s*%?$`)
)

// staffOnlyFields = kolom yang hanya boleh diubah tim internal.
//
// Tarif dan kategori PPh menentukan berapa pajak yang dipotong dari
// pembayaran supplier itu sendiri. Membiarkan supplier mengisinya — lewat
// perbaikan data maupun permintaan ubah data — berarti membiarkan pihak yang
// dipotong menentukan potongannya.
var staffOnlyFields = map[string]bool{
	"mapping.rate_override":         true,
	"mapping.pph_category_override": true,
}

// IsStaffOnlyField menjawab apakah key perbaikan ini hanya untuk tim internal.
func IsStaffOnlyField(fixKey string) bool { return staffOnlyFields[ruleKeyOf(fixKey)] }

// ParseRatePercent membaca tarif yang diketik dalam persen ("1,5", "2%") dan
// mengembalikannya sebagai pecahan (0.015). String kosong = nil = ikut tabel.
func ParseRatePercent(s string) (*float64, error) {
	s = strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(s), "%"))
	if s == "" {
		return nil, nil
	}
	f, err := strconv.ParseFloat(strings.ReplaceAll(s, ",", "."), 64)
	if err != nil || f < 0 || f > 100 {
		return nil, fmt.Errorf("Tarif PPh %q tidak sah — tulis angka persen antara 0 dan 100, mis. 1,5", s)
	}
	pecahan := math.Round(f*10000) / 1000000 // persen → pecahan, 4 desimal persen
	return &pecahan, nil
}

// SameRate membandingkan dua tarif pecahan tanpa tertipu galat floating point.
func SameRate(a, b *float64) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return math.Abs(*a-*b) < 1e-9
}

// rules dikunci pada key kanonik:
//
//	vendor.<kolom>     → kolom tabel vendors
//	contact.<kolom>    → kolom satu contact person
//	mapping.kode_boq   → Kode BOQ satu objek pajak
var rules = map[string]*FieldRule{
	// ---------- Data supplier ----------
	"vendor.vendor_name": {
		Label: "Nama Supplier", Input: InputText, Required: true, MaxLen: 120,
		Hint: "Ditulis lengkap dengan jenis usahanya, mis. PT Maju Jaya.",
	},
	"vendor.record_type": {
		Label: "Tipe Supplier", Input: InputSelect, Required: true,
		Options: []string{"Corporate", "Individual"},
	},
	"vendor.address_type": {
		Label: "Jenis Alamat", Input: InputSelect, Required: true,
		Source: "address_type", list: "address_type",
	},
	"vendor.address_purpose": {
		// Data Model 2026-12: Peruntukan Alamat, opsional.
		Label: "Peruntukan Alamat", Input: InputSelect,
		Source: "address_purpose", list: "address_purpose",
	},
	"vendor.address": {
		Label: "Alamat Lengkap", Input: InputTextarea, Required: true, MaxLen: 255, MinLen: 5,
		Hint: "Nama jalan, nomor, RT/RW. Kelurahan dan kecamatan diisi di kolomnya sendiri.",
	},
	"vendor.province": {
		Label: "Provinsi", Input: InputSelect, Required: true, Source: SourceProvince,
	},
	"vendor.city": {
		Label: "Kota/Kabupaten", Input: InputSelect, Required: true, Source: SourceCity,
	},
	"vendor.district": {
		Label: "Kecamatan", Input: InputSelect, Required: true, Source: SourceDistrict,
	},
	"vendor.village": {
		Label: "Kelurahan/Desa", Input: InputSelect, Required: true, Source: SourceVillage,
	},
	"vendor.postal_code": {
		Label: "Kode Pos", Input: InputDigits, Required: true, MaxLen: 5, MinLen: 5,
		pattern: reDigits, patErr: "Kode Pos harus 5 angka",
	},
	// Email resmi perusahaan (Data Model: Email Perusahaan, satu per supplier).
	// Email tiap PIC tinggal di kontaknya sendiri — contact.email.
	"vendor.email": {
		Label: "Email Perusahaan", Input: InputEmail, Required: true, MaxLen: 120,
		pattern: reEmail, patErr: "Format email tidak valid",
	},
	"vendor.fax": {
		Label: "Fax", Input: InputDigits, MaxLen: 20,
	},

	// Kategori bidang usaha utama (Data Model: Business Category, wajib, satu
	// per supplier). Pilihannya dari daftar dropdown "business_category".
	"vendor.business_category": {
		Label: "Kategori Bisnis", Input: InputSelect, Required: true,
		Source: "business_category", list: "business_category",
	},
	// Situs web resmi perusahaan (Data Model: Web, opsional). Boleh tanpa
	// https://, misalnya www.majulogistik.co.id.
	"vendor.web_url": {
		Label: "Web", Input: InputText, MaxLen: 255,
		pattern: reURL, patErr: "Format web tidak valid, mis. www.perusahaan.co.id atau https://perusahaan.co.id",
		Hint: "Contoh: www.majulogistik.co.id",
	},

	// ---------- Pajak ----------
	"vendor.npwp_name": {
		Label: "Nama sesuai NPWP", Input: InputText, Required: true, MaxLen: 120,
	},
	"vendor.npwp_16": {
		// Bukan InputDigits dan tidak dipatok 16 karakter: kolom yang sama
		// menampung TIN vendor luar negeri, yang di banyak negara memuat huruf
		// dan panjangnya berbeda-beda. Batas bawah 8 cukup untuk menangkap salah
		// ketik tanpa menolak format negara mana pun.
		Label: "NPWP 16 Digit", Input: InputText, Required: true, MaxLen: 40, MinLen: 8,
		pattern: reTaxID, patErr: "Nomor pajak hanya boleh berisi huruf, angka, titik, garis miring, spasi, dan tanda hubung",
		Hint: "16 digit tanpa titik. Vendor luar negeri mengisi TIN negaranya.",
	},
	"vendor.npwp_nitku": {
		// Wajib untuk supplier Indonesia; vendor luar negeri tidak punya NITKU
		// sama sekali dan kolomnya memang tidak pernah ditampilkan kepada mereka.
		//
		// Panjangnya baku 22 digit. Min dan Max disamakan karena nomor sepanjang
		// 21 digit bukan NITKU yang kurang satu — ia nomor yang salah.
		Label: "NITKU", Input: InputDigits, Required: true, MaxLen: 22, MinLen: 22,
		pattern: reDigits, patErr: "NITKU hanya boleh berisi angka",
		Hint: "22 digit, nomor identitas tempat kegiatan usaha.",
	},
	"vendor.npwp_address": {
		Label: "Alamat NPWP", Input: InputTextarea, Required: true, MaxLen: 255, MinLen: 5,
	},
	"vendor.pkp_status": {
		Label: "Status PKP", Input: InputSelect, Required: true,
		Options: []string{"PKP", "Non-PKP"},
	},

	// ---------- Negara ----------
	"vendor.country": {
		Label: "Negara", Input: InputSelect, Required: true, Source: SourceCountry,
	},
	// ---------- Pembayaran ----------
	//
	// Metode pembayaran tinggal di level vendor; rekeningnya tidak. Sejak satu
	// vendor boleh punya banyak rekening, aturan kolom rekening ada di bawah
	// dengan awalan "bank." dan berlaku untuk tiap rekening.
	"vendor.payment_method": {
		Label: "Metode Pembayaran", Input: InputSelect, Required: true,
		// Hanya transfer bank — pembayaran tunai tidak lagi diterima JNE.
		Options: []string{"Bank Transfer"},
	},

	// ---------- Rekening bank (per rekening) ----------
	"bank.bank_group": {
		Label: "Bank Grup", Input: InputSelect, Required: true, Source: SourceBank,
	},
	"bank.bank_code3": {
		// Tidak pernah tampil sebagai isian sendiri: frontend mengirimnya
		// berpasangan dengan bank_group, dari daftar bank yang sama. Aturannya
		// ada supaya nilai yang masuk tetap diperiksa, bukan diterima mentah.
		Label: "Singkatan Bank", Input: InputText, MaxLen: 20,
	},
	"bank.bank_account_name": {
		Label: "Nama Pemilik Rekening", Input: InputText, Required: true, MaxLen: 120,
		Hint: "Ditulis persis seperti di buku tabungan.",
	},
	"bank.bank_account_number": {
		// Bukan InputDigits: rekening di luar Indonesia memakai IBAN yang memuat
		// huruf. Penyaring "hanya angka" di formulir tetap berlaku untuk bank
		// Indonesia, tetapi aturan yang dipakai server harus memuat keduanya —
		// kalau tidak, supplier luar negeri tidak akan pernah bisa memperbaiki
		// nomor rekeningnya sendiri.
		Label: "Nomor Rekening Bank", Input: InputText, Required: true, MaxLen: 34, MinLen: 6,
		pattern: reAccountNo, patErr: "Nomor rekening hanya boleh berisi huruf dan angka",
	},
	"bank.bank_currency": {
		// Daftarnya dari ISO 4217 di frontend, bukan empat pilihan yang ditulis
		// tangan di sini: supplier luar negeri dibayar dalam mata uang yang
		// tidak bisa ditebak sebelumnya.
		Label: "Mata Uang", Input: InputSelect, Required: true, Source: SourceCurrency,
	},
	"bank.bank_country": {
		Label: "Negara Bank", Input: InputSelect, Required: true, Source: SourceCountry,
	},
	"bank.bank_swift_code": {
		// Data Model: Vendor Bank › Swift Code, Mandatory. 4 huruf kode bank,
		// 2 huruf kode negara, 2 karakter kode lokasi, lalu 3 karakter kode
		// cabang yang opsional — jadi 8 atau 11 karakter.
		Label: "Swift Code", Input: InputText, Required: true, MinLen: 8, MaxLen: 11,
		pattern: reSwift, patErr: "Swift Code: 6 karakter pertama harus huruf (4 huruf kode bank + 2 huruf kode negara), lalu 2 huruf/angka kode lokasi, dan 3 huruf/angka kode cabang yang opsional — total 8 atau 11 karakter, mis. CENAIDJA atau CENAIDJAXXX",
		Hint: "Kode SWIFT/BIC bank sesuai buku rekening, mis. CENAIDJA (BCA).",
	},
	"bank.bank_branch": {
		Label: "Cabang Bank", Input: InputText,
	},

	// ---------- Alamat tambahan (per alamat, kartu #2 dst.) ----------
	//
	// Kolomnya sama dengan Alamat Utama (vendor.address_*). Kode Pos tidak
	// dipatok 5 angka: alamat tambahan boleh di luar negeri, dan formulir
	// sudah membatasi 5 angka untuk alamat di Indonesia.
	"address.address_type": {
		Label: "Jenis Alamat", Input: InputSelect, Required: true,
		Source: "address_type", list: "address_type",
	},
	"address.address_purpose": {
		Label: "Peruntukan Alamat", Input: InputSelect,
		Source: "address_purpose", list: "address_purpose",
	},
	"address.country": {
		Label: "Negara", Input: InputSelect, Required: true, Source: SourceCountry,
	},
	"address.province": {
		Label: "Provinsi", Input: InputSelect, Required: true, Source: SourceProvince,
	},
	"address.city": {
		Label: "Kota/Kabupaten", Input: InputSelect, Required: true, Source: SourceCity,
	},
	"address.district": {
		Label: "Kecamatan", Input: InputSelect, Source: SourceDistrict,
	},
	"address.village": {
		Label: "Kelurahan/Desa", Input: InputSelect, Source: SourceVillage,
	},
	"address.postal_code": {
		Label: "Kode Pos", Input: InputText, Required: true, MaxLen: 12, MinLen: 3,
		pattern: rePostal, patErr: "Kode Pos hanya boleh berisi huruf, angka, spasi, dan tanda hubung",
	},
	"address.address": {
		Label: "Alamat Lengkap", Input: InputTextarea, Required: true, MaxLen: 255, MinLen: 5,
	},

	// ---------- Contact person ----------
	"contact.first_name": {
		Label: "Nama Depan", Input: InputText, Required: true, MaxLen: 60,
	},
	"contact.last_name": {
		// Tidak wajib: sebagian orang Indonesia memang hanya punya satu nama,
		// dan memaksakan nama belakang membuat mereka mengarang isian.
		Label: "Nama Belakang", Input: InputText, MaxLen: 60,
	},
	"contact.contact_type": {
		// Daftarnya diatur superadmin (dropdown contact_type). "Owner" ada untuk
		// usaha perorangan: pemiliknya sendiri yang jadi contact person.
		Label: "Tipe Kontak", Input: InputSelect, Required: true,
		Source: "contact_type", list: "contact_type",
	},
	// Departemen dan jabatan tidak wajib: kontak yang sudah ada sebelum kolomnya
	// lahir kosong, dan memaksanya terisi akan mengunci pengajuan ulang
	// registrasi lama.
	"contact.department": {
		Label: "Departemen", Input: InputSelect, MaxLen: 120, AllowOther: true,
		Source: "department", list: "department",
	},
	"contact.job_title": {
		Label: "Jabatan", Input: InputSelect, MaxLen: 120, AllowOther: true,
		Source: "job_title", list: "job_title",
	},
	"contact.phone": {
		Label: "Nomor Kontak 1", Input: InputDigits, Required: true, MaxLen: 15, MinLen: 9,
		pattern: reDigits, patErr: "Nomor kontak hanya boleh berisi angka",
	},
	"contact.phone2": {
		Label: "Nomor Kontak 2", Input: InputDigits, MaxLen: 15,
		pattern: reDigits, patErr: "Nomor kontak hanya boleh berisi angka",
	},
	"contact.email": {
		// Data Model: Email CP — wajib untuk setiap contact person. Berbeda dari
		// Email Perusahaan (vendor.email) yang satu untuk seluruh supplier.
		Label: "Email CP", Input: InputEmail, Required: true, MaxLen: 120,
		pattern: reEmail, patErr: "Format email tidak valid",
	},

	// ---------- Objek pajak ----------
	//
	// Nilai yang tersimpan adalah id baris referensinya, bukan kalimatnya.
	// Jenis Transaksi Pajak, Objek Pajak Supplier, Kualifikasi, Tarif PPh,
	// Kategori PPh, dan Dokumen Wajib semuanya dibaca lewat JOIN ke baris itu —
	// jadi satu pilihan mengubah keenamnya sekaligus, dan tidak ada jalan bagi
	// keenamnya untuk saling bertentangan.
	//
	// Subjek Pajak Supplier tidak punya barisnya sendiri di sini: ia dikunci
	// satu untuk seluruh registrasi, dan penjaganya ada di fixMappingReference.
	"mapping.pph_reference_id": {
		Label: "Objek Pajak Supplier", Input: InputSelect, Required: true, Source: SourcePph,
		Hint: "Pilih ulang Jenis Transaksi, Objek Pajak, dan Kualifikasi — tarif serta kategori PPh-nya ikut terhitung sendiri.",
	},
	"mapping.special_provision_id": {
		Label: "Sertifikat Khusus", Input: InputSelect, Source: SourceProvision,
		Hint: "Kosongkan bila objek pajak ini tidak memakai sertifikat apa pun.",
	},
	"mapping.note": {
		Label: "Keterangan Objek Pajak", Input: InputText, MaxLen: 200,
		Hint: "Wajib bila objek pajaknya \"Lain-lain\" — tuliskan biaya apa yang dimaksud.",
	},
	// Tarif & Kategori PPh khusus — HANYA tim internal (lihat staffOnlyFields).
	// Diketik dalam persen karena begitulah tarif dibaca orang ("1,5"), tetapi
	// disimpan sebagai pecahan (0.015) seperti kolom rate di tabel referensi.
	"mapping.rate_override": {
		Label: "Tarif PPh Khusus (%)", Input: InputText, MaxLen: 10,
		pattern: reRatePercent, patErr: "Tarif PPh ditulis sebagai angka persen, mis. 1,5 atau 2%",
		Hint: "Kosongkan untuk ikut tarif tabel. Diisi hanya bila vendor ini punya tarif yang berbeda.",
	},
	"mapping.pph_category_override": {
		Label: "Kategori PPh Khusus", Input: InputText, MaxLen: 40,
		Hint: "Kosongkan untuk ikut kategori tabel, mis. PPh 23 atau PPh 4 (2).",
	},
	"mapping.kode_boq": {
		// Wajib untuk setiap objek pajak yang dipotong PPh: kodenya yang dipakai
		// menerbitkan bukti potong. Formulir sudah lama menuntutnya; aturan ini
		// menyamakan jalur lain (impor massal, input tim internal, perubahan
		// data). Pembelian barang dikecualikan — lihat KodeBoqApplies.
		Label: "Kode Bukti Potong Pajak / Kode Pajak BOQ", Input: InputText, Required: true, MaxLen: 40,
		Hint: "Sesuai kode bukti potong yang dimiliki supplier, mis. 24-100-01.",
	},
}

// Kode Bukti Potong Pajak / Kode Pajak BOQ.
//
// Kodenya DIKETIK supplier — kode bukti potong yang ia pakai. Kolom kode_boq
// di pph_reference (dari Masterfile PPh) hanya CONTOH yang ditampilkan di
// samping isiannya, bukan nilai yang diisikan sistem.

// KodeBoqApplies menjawab apakah objek pajak berkategori ini punya Kode BOQ.
// Pembelian barang/material murni tidak dipotong PPh, jadi tidak ada bukti
// potong dan kolomnya dibiarkan kosong. Cerminan kodeBoqApplies di frontend
// (lib/taxObjects.ts) — keduanya harus sama.
func KodeBoqApplies(objectCategory string) bool {
	return !strings.HasPrefix(strings.ToLower(strings.TrimSpace(objectCategory)), "pembelian barang")
}

type queryRower interface {
	QueryRow(query string, args ...any) *sql.Row
}

// KodeBoqFor menghasilkan kode yang disimpan untuk satu objek pajak baru:
// isian supplier — wajib dan diperiksa aturan mapping.kode_boq — atau kosong
// untuk pembelian barang, apa pun isiannya.
//
// Dipakai jalur yang MEMBUAT objek pajak — formulir registrasi, input tim
// internal, dan impor massal — supaya ketiganya menyimpan hal yang sama.
func KodeBoqFor(q queryRower, referenceID int, typed string) (string, error) {
	var kategori string
	err := q.QueryRow(`SELECT object_category FROM pph_reference WHERE id = $1`, referenceID).Scan(&kategori)
	if errors.Is(err, sql.ErrNoRows) {
		return "", errors.New("Objek pajak yang dipilih tidak ada di daftar")
	}
	if err != nil {
		return "", errors.New("Gagal membaca daftar objek pajak")
	}
	if !KodeBoqApplies(kategori) {
		return "", nil
	}
	if err := ValidateRuleValue("mapping.kode_boq", typed); err != nil {
		return "", err
	}
	return strings.TrimSpace(typed), nil
}

// OrderedFixKeys mengurutkan key perbaikan supaya hasilnya tidak bergantung
// pada urutan acak map: abjad, dengan Kode BOQ objek pajak paling akhir.
// Objek pajak menentukan apakah kodenya boleh diisi (pembelian barang tidak),
// jadi objek pajak yang diganti bersamaan harus sudah tersimpan lebih dulu.
func OrderedFixKeys[T any](fields map[string]T) []string {
	keys := make([]string, 0, len(fields))
	for k := range fields {
		keys = append(keys, k)
	}
	sort.Slice(keys, func(i, j int) bool {
		bi, bj := strings.HasSuffix(keys[i], ".kode_boq"), strings.HasSuffix(keys[j], ".kode_boq")
		if bi != bj {
			return bj
		}
		return keys[i] < keys[j]
	})
	return keys
}

// IsRowKind menjawab apakah awalan key menunjuk data majemuk — baris yang
// bisa lebih dari satu per vendor, dengan key <jenis>.<id>.<kolom>.
func IsRowKind(kind string) bool {
	switch kind {
	case "contact", "mapping", "bank", "address":
		return true
	}
	return false
}

// ruleKeyOf menerjemahkan key perbaikan menjadi key kanonik pada tabel rules.
//
//	vendor.address       → vendor.address
//	contact.7.phone      → contact.phone
//	mapping.3.kode_boq   → mapping.kode_boq
func ruleKeyOf(fixKey string) string {
	parts := strings.Split(fixKey, ".")
	switch {
	case len(parts) == 2 && parts[0] == "vendor":
		return fixKey
	case len(parts) == 3 && IsRowKind(parts[0]):
		return parts[0] + "." + parts[2]
	default:
		return ""
	}
}

// RuleFor mengembalikan aturan sebuah field perbaikan.
func RuleFor(fixKey string) (*FieldRule, bool) {
	r, ok := rules[ruleKeyOf(fixKey)]
	return r, ok
}

// FieldLabel menerjemahkan key menjadi nama yang dikenal pengguna.
//
// Sumber utamanya daftar field registrasi, tetapi daftar itu melewatkan field
// yang isinya kosong — jadi key seperti vendor.district bisa tidak ketemu dan
// nama mentahnya bocor ke antarmuka. Aturan pengisian dipakai sebagai cadangan
// karena memuat label setiap kolom, terisi maupun tidak.
func FieldLabel(v *model.Vendor, key string) string {
	if v != nil {
		for _, f := range listSupplierFields(v) {
			if f.Key == key {
				return f.Label
			}
		}
	}
	if r, ok := rules[key]; ok {
		return r.Label
	}

	// Key sekolom: "Rekening #1 (utama) · Nomor Rekening".
	//
	// Sejak penolakan boleh menyebut kolom, pesan "masih ada data yang belum
	// Anda periksa" bisa memuat key seperti bank.4.bank_account_number. Tanpa
	// baris ini ia jatuh ke label barisnya saja — "Rekening Bank" — dan
	// supplier tetap tidak tahu kolom mana yang dimaksud.
	if p := strings.Split(key, "."); len(p) == 3 {
		row := FieldLabel(v, p[0]+"."+p[1])
		if r, ok := rules[p[0]+"."+p[2]]; ok {
			return row + " · " + r.Label
		}
		return row
	}
	switch {
	case strings.HasPrefix(key, "bank."):
		return "Rekening Bank"
	case strings.HasPrefix(key, "contact."):
		return "Contact Person"
	case strings.HasPrefix(key, "address."):
		return "Alamat Tambahan"
	case strings.HasPrefix(key, "mapping."):
		return "Objek Pajak"
	case strings.HasPrefix(key, "document."):
		return "Dokumen"
	}
	return key
}

// ValidateFieldValue memeriksa satu nilai terhadap aturannya, dengan key
// PERBAIKAN — yang memuat id barisnya, mis. contact.7.phone.
//
// Field tanpa aturan dianggap tidak boleh diubah: lebih baik menolak daripada
// membiarkan kolom yang belum dipikirkan lolos begitu saja.
func ValidateFieldValue(fixKey, value string) error {
	r, ok := RuleFor(fixKey)
	if !ok {
		return fmt.Errorf("Field tidak dikenal: %s", fixKey)
	}
	return validateAgainst(r, value)
}

// RuleByKey membaca satu aturan menurut key kanoniknya.
//
// Ada supaya penyusun templat impor bisa menuliskan "wajib atau tidak",
// panjangnya, dan pilihannya dari tabel yang sama dengan yang menolak isian.
// Templat yang keterangannya diketik tangan akan menyesatkan pada hari pertama
// salah satu aturannya berubah.
func RuleByKey(ruleKey string) (*FieldRule, bool) {
	r, ok := rules[ruleKey]
	return r, ok
}

// ValidateRuleValue memeriksa satu nilai terhadap aturan berkunci KANONIK —
// tanpa id baris, mis. contact.phone.
//
// Dipakai jalur yang menilai kolom, bukan baris tertentu: impor massal membaca
// sebuah kolom Excel dan bertanya "isi kolom ini sah atau tidak", sedangkan id
// barisnya belum ada — barisnya memang belum lahir.
//
// Dipisahkan karena ValidateFieldValue menerjemahkan key lebih dulu
// (contact.7.phone → contact.phone), dan key kanonik yang dikirim ke sana
// tidak lolos penerjemahan itu: ia dijawab "Field tidak dikenal" padahal
// aturannya ada persis di tabel yang sama.
func ValidateRuleValue(ruleKey, value string) error {
	r, ok := rules[ruleKey]
	if !ok {
		return fmt.Errorf("Aturan tidak dikenal: %s", ruleKey)
	}
	return validateAgainst(r, value)
}

// validateAgainst adalah pemeriksa sesungguhnya. Keduanya di atas hanya berbeda
// cara menemukan aturannya; yang MENILAI harus satu, kalau tidak dua jalur
// masuk akan punya arti "sah" yang berbeda.
func validateAgainst(r *FieldRule, value string) error {
	v := strings.TrimSpace(value)

	if v == "" {
		if r.Required {
			return fmt.Errorf("%s wajib diisi", r.Label)
		}
		return nil
	}
	if r.MaxLen > 0 && len([]rune(v)) > r.MaxLen {
		return fmt.Errorf("%s maksimal %d karakter", r.Label, r.MaxLen)
	}
	if r.MinLen > 0 && len([]rune(v)) < r.MinLen {
		return fmt.Errorf("%s minimal %d karakter", r.Label, r.MinLen)
	}
	if r.pattern != nil && !r.pattern.MatchString(v) {
		return fmt.Errorf("%s", r.patErr)
	}
	if choices := r.Choices(); len(choices) > 0 {
		for _, opt := range choices {
			if opt == v {
				return nil
			}
		}
		if r.AllowOther {
			return nil
		}
		return fmt.Errorf("%s harus dipilih dari: %s", r.Label, strings.Join(choices, ", "))
	}
	return nil
}

// GET /api/reference/field-rules?country=<ISO>
//
// Dipakai form perbaikan supplier untuk merender kontrol yang sama dengan form
// registrasi, dan panel pengajuan perubahan untuk menampilkan nama blok.
//
// country menamai tiga kolom pajak sesuai asal supplier. Tabel rules sendiri
// tetap satu dan tidak bergantung pada siapa yang bertanya — yang berubah
// hanya salinan yang dikirim, karena kolom yang sama memang punya dua nama:
// NPWP untuk supplier Indonesia, TIN untuk yang di luar. Tanpa ini, supplier
// luar negeri membaca "NPWP 16 Digit wajib diisi" pada kolom yang saat
// mendaftar ia kenal sebagai TIN.
//
// Kosong berarti Indonesia, sama seperti bawaan formulirnya.
func GetFieldRules(c *gin.Context) {
	country := strings.TrimSpace(c.Query("country"))
	taxLabel := map[string]string{
		"vendor.npwp_name":    model.NpwpNameLabel(country),
		"vendor.npwp_16":      model.NpwpNumberLabel(country),
		"vendor.npwp_address": model.NpwpAddressLabel(country),
	}

	out := make(map[string]FieldRule, len(rules))
	for key, r := range rules {
		rule := *r
		rule.Key = key
		rule.Options = r.Choices()
		if label, ok := taxLabel[key]; ok {
			rule.Label = label
		}
		out[key] = rule
	}
	httpx.OK(c, gin.H{
		"rules":  out,
		"blocks": workflow.Blocks,
	})
}

// ================= Nomor dokumen =================

// docNumberDigits = panjang baku nomor sebuah jenis dokumen.
//
// Hanya dua yang punya bentuk baku. NIK selalu 16 angka dan NIB selalu 13;
// nomor akta, nomor surat, dan NTPN tidak punya bentuk yang bisa dituntut.
//
// Ditegakkan di server, bukan hanya di formulir: berkas juga masuk lewat
// perbaikan data, permintaan ubah, dan unggahan tim internal — tiga jalur yang
// tidak melewati validasi formulir sama sekali.
var docNumberDigits = map[string]int{
	"KTP": 16,
	"NIB": 13,
}

var reDocDigits = regexp.MustCompile(`^[0-9]+$`)

// DocScopeOf = bidang (scope) pemilik sebuah jenis dokumen, termasuk
// pemindahan Field Ownership oleh superadmin. Diisi paket review saat program
// mulai (review.ScopeOfDocument) — paket vendor tidak boleh mengimpor review.
// Bawaannya "" = dianggap bukan milik Procurement, jadi nomor tetap dituntut.
var DocScopeOf = func(docType string) string { return "" }

// DocNumberRequired menjawab apakah dokumen berjenis docType wajib bernomor.
//
// Keputusan UAT 2026-11-26: untuk dokumen milik Procurement yang wajib hanya
// nomor NPWP — dokumen Procurement lainnya (KTP, NIB, Akta, SBU, Surat PKS,
// Penawaran Harga, dokumen lain-lain) nomornya boleh dikosongkan. Dokumen
// milik tim lain (Tax, Treasury) tetap wajib bernomor. Cerminannya di
// frontend: docNumberRequired (frontend/lib/documentTypes.ts).
func DocNumberRequired(docType string) bool {
	t := strings.TrimSpace(docType)
	if strings.EqualFold(t, DocNPWP) {
		return true
	}
	return DocScopeOf(t) != workflow.ScopeIdentity
}

// RequireDocNumber = ValidateDocNumber ditambah kewajiban mengisinya
// (DocNumberRequired). Dipakai setiap jalur yang menerima nomor dokumen
// bersama berkasnya.
func RequireDocNumber(docType, number string) error {
	if strings.TrimSpace(number) == "" && DocNumberRequired(docType) {
		return fmt.Errorf("Nomor dokumen %s wajib diisi", strings.TrimSpace(docType))
	}
	return ValidateDocNumber(docType, number)
}

// ValidateDocNumber memeriksa nomor sebuah dokumen terhadap bentuk bakunya.
//
// Nomor kosong dilewatkan: "wajib diisi atau tidak" ditentukan jenis dokumennya
// dan sudah diputuskan di tempat lain. Yang diperiksa di sini hanya bentuknya,
// dan bentuk dari sesuatu yang tidak ada bukan urusan fungsi ini.
func ValidateDocNumber(docType, number string) error {
	n, ok := docNumberDigits[strings.TrimSpace(docType)]
	if !ok {
		return nil
	}
	number = strings.TrimSpace(number)
	if number == "" {
		return nil
	}
	if len([]rune(number)) != n || !reDocDigits.MatchString(number) {
		return fmt.Errorf("Nomor %s harus %d angka, tanpa spasi atau tanda baca", docType, n)
	}
	return nil
}

// Nama jenis dokumen identitas, persis seperti di daftar dokumen formulir
// (frontend/lib/documentTypes.ts). Nama inilah yang tersimpan di kolom
// doc_type, jadi harus sama huruf demi huruf.
const (
	DocNPWP   = "NPWP"
	DocKTP    = "KTP"
	DocNIB    = "NIB"
	DocNonPKP = "Surat Keterangan Non PKP"
	DocSPPKP  = "Surat Pengukuhan PKP (SPPKP)"

	// Berkas yang menempel pada SETIAP rekening bank: buku rekening wajib,
	// surat pernyataan bank opsional.
	DocPassbook      = "Buku Rekening / Rekening Koran"
	DocBankStatement = "Surat Pernyataan Rekening dari Bank (Bermaterai)"
)

// BankDocTypes = dokumen yang wajib ada untuk tiap rekening, sama dengan
// formulir registrasi (documentIssue: buku rekening).
var BankDocTypes = []string{DocPassbook}

// BankOptionalDocTypes = dokumen rekening yang boleh dilampirkan tetapi tidak
// menahan apa pun. Surat pernyataan bank tidak selalu bisa didapat supplier —
// bank tidak wajib menerbitkannya — jadi buku rekening saja sudah cukup sebagai
// bukti kepemilikan.
var BankOptionalDocTypes = []string{DocBankStatement}

// DocTypesFromRequiredDoc menerjemahkan kolom required_doc objek pajak menjadi
// jenis dokumen yang diunggah. Cerminan docTypesFromRequiredDoc di formulir
// registrasi — keduanya harus sama supaya impor menuntut dokumen yang sama
// dengan input manual.
func DocTypesFromRequiredDoc(rd string) []string {
	out := []string{}
	if strings.Contains(rd, "Sertifikat") {
		out = append(out, "Sertifikat Badan Usaha / Kompetensi Kerja (SBU)")
	}
	if strings.Contains(rd, "SKET") {
		out = append(out, "SKET Legalisir KPP")
	}
	if strings.Contains(rd, "Bukti Setor") {
		out = append(out, "Bukti Setor PPh 0,5%")
	}
	if strings.Contains(rd, "SKB") {
		out = append(out, "SKB PPh 23 (Legalisir KPP)")
	}
	if strings.Contains(rd, "Surat Pernyataan") {
		out = append(out, "Surat Pernyataan Software License")
	}
	// Jenis dokumen yang ditambahkan superadmin tidak punya kata kunci di atas;
	// ia dituntut bila namanya disebut persis di kolom required_doc (layar Data
	// Pajak memilihnya dari daftar yang sama). Hanya yang tidak dikunci: jenis
	// bawaan seperti NPWP sudah punya aturannya sendiri.
	for _, jenis := range strings.Split(rd, ",") {
		jenis = strings.TrimSpace(jenis)
		if jenis == "" || containsFold(out, jenis) {
			continue
		}
		if containsFold(options.CustomCodes("document_type"), jenis) {
			out = append(out, jenis)
		}
	}
	return out
}

func containsFold(list []string, s string) bool {
	for _, x := range list {
		if strings.EqualFold(x, s) {
			return true
		}
	}
	return false
}

// MandatoryDocTypes menyebut dokumen identitas yang WAJIB dimiliki satu vendor.
//
// Cerminan aturan formulir registrasi (app/supplier/registrations/new, bagian
// requiredDocs). Sebelumnya aturan ini hanya hidup di layar, sehingga vendor
// yang masuk lewat impor bisa lahir tanpa NPWP maupun KTP sama sekali —
// padahal supplier yang mendaftar sendiri tidak akan pernah bisa menekan Kirim
// tanpa keduanya.
//
//	NPWP      — selalu (supplier Indonesia)
//	KTP       — selalu: identitas perorangan, atau KTP PIC/direksi badan usaha
//	NIB       — badan usaha
//	Non PKP   — badan usaha yang bukan PKP
//	SPPKP     — siapa pun yang berstatus PKP; surat itulah yang MENJADIKANNYA PKP
//
// Supplier luar negeri tidak punya satu pun dokumen Indonesia di atas.
// Dokumen mereka (Form DGT, SKD/COR) bergantung pada jawaban ya/tidak di
// formulir yang tidak ada padanannya di berkas impor, jadi tidak dituntut.
//
// Dokumen yang dituntut objek pajak (SBU, SKB, dan sejenisnya) tidak ikut di
// sini: itu urusan objek pajaknya, bukan identitas vendornya.
func MandatoryDocTypes(country, recordType, taxCategory, pkpStatus string) []string {
	if model.IsForeign(strings.TrimSpace(country)) {
		return nil
	}
	corporate := strings.EqualFold(strings.TrimSpace(recordType), "Corporate")
	badan := corporate || strings.TrimSpace(taxCategory) == "Badan"
	pkp := strings.TrimSpace(pkpStatus) == "PKP"

	out := []string{DocNPWP, DocKTP}
	if badan {
		out = append(out, DocNIB)
	}
	if corporate && !pkp {
		out = append(out, DocNonPKP)
	}
	if pkp {
		out = append(out, DocSPPKP)
	}
	return out
}

// SpecialTaxCategory berlaku untuk tipe supplier mana pun.
//
// Ia bukan kedudukan perpajakan melainkan jenis transaksinya — tarif SMU,
// pelayaran, charter — jadi badan usaha maupun perorangan sama-sama bisa
// memilihnya.
const SpecialTaxCategory = "Supplier Khusus"

// AllowedTaxCategory menjawab apakah sebuah Subjek Pajak boleh dipakai oleh
// tipe supplier tertentu.
//
//	Corporate  → Badan, Supplier Khusus
//	Individual → Orang Pribadi, Supplier Khusus
//
// Badan dan Orang Pribadi saling meniadakan: sebuah PT tidak bisa dipotong
// sebagai orang pribadi. Salah pilih di sini menghasilkan SELURUH tarif PPh
// yang salah, dan tidak ada satu pun kolom lain yang akan menunjukkannya —
// angkanya tetap terlihat wajar, hanya saja diambil dari baris yang keliru.
//
// Ditegakkan di server, bukan hanya disaring di layar: registrasi juga masuk
// lewat input tim internal dan impor massal, dan keduanya tidak melewati
// penyaring itu.
func AllowedTaxCategory(recordType, taxCategory string) bool {
	taxCategory = strings.TrimSpace(taxCategory)
	if taxCategory == SpecialTaxCategory {
		return true
	}
	if strings.EqualFold(strings.TrimSpace(recordType), "Individual") {
		return taxCategory == "Orang Pribadi"
	}
	return taxCategory == "Badan"
}

// Objek pajak yang namanya sendiri tidak menjelaskan apa pun.
//
// Tabel referensi memuat beberapa baris penampung — "Lain-lain", "Jasa
// Lainnya". Di tabel master itu jawaban yang jujur, tetapi di sebuah registrasi
// ia tidak memberi tahu verifikator apa pun. Yang menutup lubangnya adalah
// kolom keterangan bebas.
//
// Yang diperiksa adalah KATA TERAKHIR namanya, bukan ada-tidaknya kata "lain"
// di dalamnya. Tabel ini penuh nama panjang berbahasa hukum yang memuat kata
// itu di tengah kalimat — "Imbalan Peserta Kegiatan selain Pegawai Tetap",
// "Payroll & Imbalan Lain bagi Pegawai Tetap", "Sewa dan Penghasilan Lain
// Sehubungan dengan Penggunaan Harta" — dan ketiganya justru objek yang sangat
// spesifik. Mencocokkan sekadar "mengandung lain" akan menuntut keterangan pada
// dua puluh lebih baris yang tidak memerlukannya, dan tuntutan yang jelas
// keliru adalah tuntutan yang diisi asal-asalan.
var noteSuffixes = []string{"lain-lain", "lainnya"}

func isCatchAll(name string) bool {
	name = strings.ToLower(strings.TrimSpace(name))
	for _, akhiran := range noteSuffixes {
		if name == akhiran || strings.HasSuffix(name, " "+akhiran) {
			return true
		}
	}
	return false
}

// RequiresNote menjawab apakah sebuah objek pajak wajib punya keterangan.
//
// Ketiga tingkatnya diperiksa — Jenis Transaksi Pajak, Objek Pajak Supplier,
// dan Kualifikasi — karena penampung bisa muncul di tingkat mana pun, dan yang
// membuat sebuah baris tidak bisa dibaca adalah penampung di tingkat mana pun.
func RequiresNote(objectCategory, objectType, qualification string) bool {
	return isCatchAll(objectCategory) || isCatchAll(objectType) || isCatchAll(qualification)
}
