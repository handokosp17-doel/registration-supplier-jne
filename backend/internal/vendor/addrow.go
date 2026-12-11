package vendor

// Penambahan data berulang lewat permintaan ubah.
//
// Sampai sini, permintaan ubah hanya bisa MENGUBAH data yang sudah ada. Supplier
// yang ganti bendahara atau membuka rekening kedua tidak punya jalan sama
// sekali — harus menghubungi tim internal, dan tim internal tidak punya layar
// untuk itu.
//
// Key data baru memakai penanda yang tidak mungkin bentrok dengan id asli:
//
//	contact.baru1.first_name
//	bank.baru2.bank_account_number
//
// Bentuknya sengaja sama dengan key perbaikan biasa supaya seluruh jalur yang
// sudah ada — pengelompokan alasan, daftar usulan, riwayat — bekerja tanpa tahu
// bedanya. Yang membedakan hanya dua tempat: pemeriksaan "data ini ada atau
// tidak" saat pengajuan, dan penerapan saat disetujui, di mana beberapa kolom
// harus jadi satu INSERT alih-alih beberapa UPDATE.
//
// Objek pajak sengaja TIDAK ikut. Ia mewajibkan Surat PKS/Penawaran per objek
// dan terikat kategori pajak vendor; menambahnya di sini berarti menegakkan
// kewajiban dokumen di jalur yang belum punya mekanismenya.

import (
	"database/sql"
	"errors"
	"fmt"
	"sort"
	"strconv"
	"strings"

	"backend/internal/model"
)

// newRowMarker mengawali bagian id pada key data baru.
const newRowMarker = "baru"

// newRowKinds membatasi jenis data yang boleh ditambah, beserta kolom yang
// wajib ada sebelum barisnya boleh dibuat.
var newRowKinds = map[string][]string{
	"contact": {"first_name", "contact_type", "phone", "email"},
	"address": {"address_type", "country", "province", "city", "postal_code", "address"},
	"bank": {
		"bank_group", "bank_account_name", "bank_account_number",
		"bank_currency", "bank_country", "bank_swift_code",
	},
}

// IsNewRowKey menjawab apakah sebuah key perbaikan menunjuk data yang belum ada.
//
// Bentuknya <jenis>.baru<N>.<kolom>; "baru" tidak pernah menjadi id sungguhan
// karena id di database selalu angka.
func IsNewRowKey(key string) bool {
	p := strings.Split(key, ".")
	if len(p) != 3 {
		return false
	}
	if _, ok := newRowKinds[p[0]]; !ok {
		return false
	}
	return strings.HasPrefix(p[1], newRowMarker)
}

// IsNewDocKey menjawab apakah key menunjuk DOKUMEN yang belum pernah diunggah.
//
// Bentuknya document.baru<N> — dua bagian, bukan tiga, karena sebuah dokumen
// tidak punya kolom: yang menentukannya hanya jenis dan berkasnya. Jenisnya
// dibawa di new_value, bukan di dalam key, supaya nama jenis yang memuat titik
// atau garis miring tidak pernah memecah key-nya.
func IsNewDocKey(key string) bool {
	p := strings.Split(key, ".")
	return len(p) == 2 && p[0] == "document" && strings.HasPrefix(p[1], newRowMarker)
}

// insertNewDocument mencatat dokumen yang baru diunggah lewat permintaan ubah,
// lengkap dengan nomor dan masa berlakunya (meta nil = kosong, untuk
// permintaan yang diajukan sebelum isian itu ada). bankAccountID terisi untuk
// dokumen milik satu rekening (buku rekening).
func insertNewDocument(tx *sql.Tx, vendorID int, docType, fileName, storedName string, bankAccountID *int,
	meta *docMeta) error {
	if strings.TrimSpace(docType) == "" {
		return errors.New("Jenis dokumen baru tidak disebutkan")
	}
	m := docMeta{}
	if meta != nil {
		m = *meta
	}
	from, to := m.dates()
	if _, err := tx.Exec(`INSERT INTO vendor_documents
		(vendor_id, doc_type, doc_number, file_name, stored_name, valid_from, valid_to, bank_account_id)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
		vendorID, docType, m.Number, fileName, storedName, from, to, bankAccountID); err != nil {
		return errors.New("Gagal menambahkan dokumen baru")
	}
	return nil
}

// checkDocOwner memastikan pemilik dokumen baru memang ada: rekening vendor
// ini, atau rekening baru yang diajukan bersamaan.
func checkDocOwner(v *model.Vendor, owner string, sent map[string]string) (string, error) {
	if owner == "" {
		return "", nil
	}
	p := strings.Split(owner, ".")
	if len(p) == 2 && p[0] == "bank" {
		if strings.HasPrefix(p[1], newRowMarker) {
			for k := range sent {
				if strings.HasPrefix(k, owner+".") {
					return owner, nil
				}
			}
		} else if id, err := strconv.Atoi(p[1]); err == nil {
			for _, b := range v.BankAccounts {
				if b.ID == id {
					return owner, nil
				}
			}
		}
	}
	return "", fmt.Errorf("Rekening pemilik dokumen tidak ditemukan: %s", owner)
}

// docOwnerBank menerjemahkan pemilik dokumen menjadi id rekening saat
// disetujui. idBaru = rekening yang baru saja dibuat permintaan yang sama.
func docOwnerBank(owner string, idBaru map[string]int) (*int, error) {
	if owner == "" {
		return nil, nil
	}
	if id, ok := idBaru[owner]; ok {
		return &id, nil
	}
	if id, err := strconv.Atoi(strings.TrimPrefix(owner, "bank.")); err == nil && strings.HasPrefix(owner, "bank.") {
		return &id, nil
	}
	return nil, fmt.Errorf("Rekening pemilik dokumen tidak ditemukan: %s", owner)
}

// IsNewRowReviewKey sama, untuk key review (<jenis>.baru<N>).
func IsNewRowReviewKey(key string) bool {
	p := strings.Split(key, ".")
	if len(p) != 2 {
		return false
	}
	_, ok := newRowKinds[p[0]]
	return ok && strings.HasPrefix(p[1], newRowMarker)
}

// NewRowLabel menamai data baru untuk ditampilkan ke supplier dan Procurement.
func NewRowLabel(reviewKey string) string {
	switch {
	case strings.HasPrefix(reviewKey, "contact."):
		return "Kontak Baru"
	case strings.HasPrefix(reviewKey, "bank."):
		return "Rekening Baru"
	case strings.HasPrefix(reviewKey, "address."):
		return "Alamat Baru"
	default:
		return "Data Baru"
	}
}

// columnLabel menamai satu kolom data baru, mis. "Nomor Handphone 1".
//
// Diambil dari aturan pengisian yang sama dengan formulir registrasi, supaya
// supplier membaca nama kolom yang persis sama di kedua tempat.
func columnLabel(key string) string {
	p := strings.Split(key, ".")
	if len(p) != 3 {
		return key
	}
	if r, ok := rules[p[0]+"."+p[2]]; ok {
		return r.Label
	}
	return p[2]
}

// ValidateNewRow memeriksa satu data baru sudah lengkap sebelum diajukan.
//
// cols berisi kolom yang dikirim supplier beserta isinya. Kolom wajib yang
// kosong ditolak di sini, bukan saat penerapan: permintaan yang lolos ke
// Procurement seharusnya sudah pasti bisa diterapkan, supaya persetujuan tidak
// gagal di tengah jalan dengan pesan teknis.
func ValidateNewRow(reviewKey string, cols map[string]string) error {
	kind := strings.SplitN(reviewKey, ".", 2)[0]
	wajib, ok := newRowKinds[kind]
	if !ok {
		return fmt.Errorf("Jenis data baru tidak dikenal: %s", reviewKey)
	}

	label := NewRowLabel(reviewKey)
	for _, col := range wajib {
		if strings.TrimSpace(cols[col]) == "" {
			r, ada := rules[kind+"."+col]
			nama := col
			if ada {
				nama = r.Label
			}
			return fmt.Errorf("%s: %s wajib diisi", label, nama)
		}
	}

	// Kolom yang dikirim harus dikenal DAN isinya sah menurut aturan yang sama
	// dengan formulir registrasi — tidak ada jalur yang lebih longgar.
	for col, val := range cols {
		if _, ada := rules[kind+"."+col]; !ada {
			return fmt.Errorf("%s: kolom %s tidak dikenal", label, col)
		}
		// ValidateFieldValue menerima key perbaikan 3 bagian dan mengambil
		// aturannya dari bagian KETIGA (lihat ruleKeyOf). Jadi kolomnya harus
		// di belakang — "contact.x.phone", bukan "contact.phone.x".
		if err := ValidateFieldValue(kind+"."+newRowMarker+"."+col, val); err != nil {
			return fmt.Errorf("%s: %w", label, err)
		}
	}
	return nil
}

// insertNewRow membuat satu baris baru dari kolom yang diajukan.
//
// Mengembalikan keterangan singkat untuk riwayat perubahan, supaya "kontak
// ditambahkan" bisa ditelusuri sama seperti "nomor telepon diubah".
//
// Id baris barunya ikut dikembalikan: dokumen milik rekening baru menunjuknya.
func insertNewRow(tx *sql.Tx, vendorID int, reviewKey string, cols map[string]string) (string, int, error) {
	switch strings.SplitN(reviewKey, ".", 2)[0] {
	case "contact":
		ringkas, err := insertContactRow(tx, vendorID, cols)
		return ringkas, 0, err
	case "address":
		ringkas, err := insertAddressRow(tx, vendorID, cols)
		return ringkas, 0, err
	case "bank":
		return insertBankRow(tx, vendorID, cols)
	default:
		return "", 0, fmt.Errorf("Jenis data baru tidak dikenal: %s", reviewKey)
	}
}

func insertContactRow(tx *sql.Tx, vendorID int, cols map[string]string) (string, error) {
	full := ContactFullName(cols["first_name"], cols["last_name"])

	// sort_order diletakkan di belakang yang sudah ada: kontak pertama tetap
	// kontak utama, dan menambah kontak tidak boleh diam-diam memindahkan
	// nomor yang dipakai sistem lain.
	if _, err := tx.Exec(`INSERT INTO vendor_contacts
		(vendor_id, first_name, last_name, name, contact_type, department, job_title, email, phone, phone2, sort_order)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,
		        COALESCE((SELECT MAX(sort_order) + 1 FROM vendor_contacts WHERE vendor_id = $1), 0))`,
		vendorID, cols["first_name"], cols["last_name"], full,
		cols["contact_type"], strings.TrimSpace(cols["department"]), strings.TrimSpace(cols["job_title"]),
		strings.TrimSpace(cols["email"]), cols["phone"], cols["phone2"]); err != nil {
		return "", errors.New("Gagal menambahkan kontak baru")
	}
	return strings.TrimSpace(full + " · " + cols["contact_type"]), nil
}

func insertAddressRow(tx *sql.Tx, vendorID int, cols map[string]string) (string, error) {
	// Di belakang yang sudah ada: urutan kartu alamat tidak boleh bergeser.
	if _, err := tx.Exec(`INSERT INTO vendor_addresses
		(vendor_id, address_type, address_purpose, country, province, city, district, village,
		 postal_code, address, sort_order)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,
		        COALESCE((SELECT MAX(sort_order) + 1 FROM vendor_addresses WHERE vendor_id = $1), 0))`,
		vendorID, cols["address_type"], cols["address_purpose"], countryOr(cols["country"]),
		cols["province"], cols["city"], cols["district"], cols["village"],
		strings.TrimSpace(cols["postal_code"]), strings.TrimSpace(cols["address"])); err != nil {
		return "", errors.New("Gagal menambahkan alamat baru")
	}
	return strings.TrimSpace(cols["address_type"] + " · " + cols["city"]), nil
}

func insertBankRow(tx *sql.Tx, vendorID int, cols map[string]string) (string, int, error) {
	code3 := cols["bank_code3"]
	if strings.TrimSpace(code3) == "" {
		// Klien lama tidak mengirim singkatannya. Nama banknya sendiri jadi
		// sumber tiga hurufnya — sama seperti perlakuan bank luar negeri.
		code3 = cols["bank_group"]
	}

	var id int
	if err := tx.QueryRow(`INSERT INTO vendor_bank_accounts
		(vendor_id, bank_group, bank_code3, bank_name, bank_account_name,
		 bank_account_number, bank_currency, bank_country, sort_order, bank_swift_code, bank_branch)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,
		        COALESCE((SELECT MAX(sort_order) + 1 FROM vendor_bank_accounts WHERE vendor_id = $1), 0), $9, $10)
		RETURNING id`,
		vendorID, cols["bank_group"], code3,
		BankDisplayName(code3, cols["bank_account_number"]),
		cols["bank_account_name"], cols["bank_account_number"],
		cols["bank_currency"], countryOr(cols["bank_country"]), NormalizeSwift(cols["bank_swift_code"]),
		cols["bank_branch"]).Scan(&id); err != nil {
		return "", 0, errors.New("Gagal menambahkan rekening baru")
	}
	return strings.TrimSpace(cols["bank_group"] + " · " + cols["bank_account_number"]), id, nil
}

// groupNewRows memilah kolom-kolom data baru menurut barisnya.
//
// Urutan key dijaga stabil supaya dua permintaan dengan isi sama menghasilkan
// urutan penyisipan yang sama — riwayat jadi bisa dibandingkan.
func groupNewRows(keys []string, valueOf func(string) string) (order []string, byRow map[string]map[string]string) {
	byRow = map[string]map[string]string{}
	for _, k := range keys {
		if !IsNewRowKey(k) {
			continue
		}
		p := strings.Split(k, ".")
		row := p[0] + "." + p[1]
		if byRow[row] == nil {
			byRow[row] = map[string]string{}
			order = append(order, row)
		}
		byRow[row][p[2]] = valueOf(k)
	}
	sort.Strings(order)
	return order, byRow
}
