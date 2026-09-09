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
	"fmt"
	"regexp"
	"strings"

	"github.com/gin-gonic/gin"

	"backend/internal/httpx"
	"backend/internal/model"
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
)

// DefaultCountry = kode ISO 3166-1 alpha-2 Indonesia.
//
// Dipakai sebagai isian bawaan kolom negara. Hampir seluruh supplier JNE ada di
// sini, dan registrasi yang dikirim klien lama tidak memuat kolomnya sama
// sekali.
const DefaultCountry = "ID"

// FieldRule = aturan pengisian satu field.
type FieldRule struct {
	Key      string   `json:"key"`
	Label    string   `json:"label"`
	Input    string   `json:"input"`
	Required bool     `json:"required"`
	MaxLen   int      `json:"max_len,omitempty"`
	MinLen   int      `json:"min_len,omitempty"`
	Options  []string `json:"options,omitempty"`
	Source   string   `json:"source,omitempty"`
	Hint     string   `json:"hint,omitempty"`

	// pattern dipakai server; tidak dikirim ke frontend karena frontend sudah
	// dibatasi lewat Input dan MaxLen.
	pattern *regexp.Regexp
	patErr  string
}

var (
	reDigits = regexp.MustCompile(`^[0-9]+$`)
	// Nomor pajak: angka untuk NPWP Indonesia, huruf+angka untuk TIN asing.
	reTaxID = regexp.MustCompile(`^[A-Za-z0-9./ -]+$`)
	// Nomor rekening: angka untuk bank Indonesia, huruf+angka untuk IBAN.
	reAccountNo = regexp.MustCompile(`^[A-Za-z0-9]+$`)
	reEmail     = regexp.MustCompile(`^[^@\s]+@[^@\s]+\.[^@\s]+$`)
)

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
		Options: []string{"Head Office", "Personal", "Branch"},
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
	"vendor.email": {
		Label: "Email Supplier", Input: InputEmail, Required: true, MaxLen: 120,
		pattern: reEmail, patErr: "Format email tidak valid",
	},
	"vendor.fax": {
		Label: "Fax", Input: InputDigits, MaxLen: 20,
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
		Options: []string{"Bank Transfer", "Cash"},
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
		Label: "Nomor Rekening", Input: InputText, Required: true, MaxLen: 34, MinLen: 6,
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

	// ---------- Contact person ----------
	"contact.first_name": {
		Label: "Nama Depan Kontak", Input: InputText, Required: true, MaxLen: 60,
	},
	"contact.last_name": {
		// Tidak wajib: sebagian orang Indonesia memang hanya punya satu nama,
		// dan memaksakan nama belakang membuat mereka mengarang isian.
		Label: "Nama Belakang Kontak", Input: InputText, MaxLen: 60,
	},
	"contact.contact_type": {
		Label: "Tipe Kontak", Input: InputSelect, Required: true,
		// "Owner" untuk usaha perorangan: pemiliknya sendiri yang jadi contact
		// person, dan tidak satu pun jabatan di atas menggambarkannya.
		Options: []string{"Owner", "Finance", "Sales", "Legal", "Operational", "Director"},
	},
	"contact.phone": {
		Label: "Nomor Handphone 1", Input: InputDigits, Required: true, MaxLen: 15, MinLen: 9,
		pattern: reDigits, patErr: "Nomor handphone hanya boleh berisi angka",
	},
	"contact.phone2": {
		Label: "Nomor Handphone 2", Input: InputDigits, MaxLen: 15,
		pattern: reDigits, patErr: "Nomor handphone hanya boleh berisi angka",
	},

	// ---------- Objek pajak ----------
	"mapping.kode_boq": {
		Label: "Kode BOQ", Input: InputText, MaxLen: 40,
		Hint: "Kosongkan bila objek pajak ini tidak terikat BOQ tertentu.",
	},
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
	case len(parts) == 3 && (parts[0] == "contact" || parts[0] == "mapping" || parts[0] == "bank"):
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
	case strings.HasPrefix(key, "mapping."):
		return "Objek Pajak"
	case strings.HasPrefix(key, "document."):
		return "Dokumen"
	}
	return key
}

// ValidateFieldValue memeriksa satu nilai terhadap aturannya.
//
// Field tanpa aturan dianggap tidak boleh diubah: lebih baik menolak daripada
// membiarkan kolom yang belum dipikirkan lolos begitu saja.
func ValidateFieldValue(fixKey, value string) error {
	r, ok := RuleFor(fixKey)
	if !ok {
		return fmt.Errorf("Field tidak dikenal: %s", fixKey)
	}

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
	if len(r.Options) > 0 {
		for _, opt := range r.Options {
			if opt == v {
				return nil
			}
		}
		return fmt.Errorf("%s harus dipilih dari: %s", r.Label, strings.Join(r.Options, ", "))
	}
	return nil
}

// GET /api/reference/field-rules
//
// Dipakai form perbaikan supplier untuk merender kontrol yang sama dengan form
// registrasi, dan panel pengajuan perubahan untuk menampilkan nama blok.
func GetFieldRules(c *gin.Context) {
	out := make(map[string]FieldRule, len(rules))
	for key, r := range rules {
		rule := *r
		rule.Key = key
		out[key] = rule
	}
	httpx.OK(c, gin.H{
		"rules":  out,
		"blocks": workflow.Blocks,
	})
}
