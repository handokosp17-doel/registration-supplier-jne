package options

// Daftar pilihan dropdown yang bisa diubah superadmin.
//
// Dulu setiap daftar di-bundle di frontend (lib/banks.ts, countries.ts,
// currencies.ts, wilayah.ts, ...) atau ditulis di tabel aturan vendor. Satu
// bank baru, satu kecamatan hasil pemekaran, atau satu tipe kontak tambahan
// berarti menyunting kode dan menunggu deployment — persis masalah yang dulu
// diselesaikan layar Data Pajak untuk tarif PPh. Sekarang semuanya satu tabel,
// dropdown_options, dan formulir membacanya lewat /api/reference/options.
//
// YANG TERSIMPAN PADA VENDOR ADALAH `code`, BUKAN BARIS INI.
//
// Kolom vendor menyimpan teks (kode negara "ID", kode mata uang "IDR", tipe
// kontak "Finance", nama provinsi "Jawa Barat"), bukan id baris di sini.
// Karena itu kode tidak bisa diubah setelah dibuat — mengubahnya membuat data
// lama menunjuk sesuatu yang tidak lagi ada — dan menghapus satu pilihan tidak
// mengubah registrasi yang sudah memakainya. Nonaktif adalah jalan yang lebih
// aman: pilihannya hilang dari formulir, datanya tetap terbaca.
//
// Beberapa nilai dikunci (locked) karena kode memang memakainya langsung:
// Indonesia menentukan cabang alamat dan dokumen, Rupiah dan Head Office
// isian bawaan, dan 13 jenis dokumen bawaan dipakai aturan dokumen wajib.
// Yang dikunci tidak bisa dinonaktifkan maupun dihapus.

import (
	"bytes"
	"embed"
	"encoding/csv"
	"errors"
	"fmt"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/lib/pq"

	"backend/internal/database"
)

// List = satu daftar dropdown.
type List struct {
	Key   string `json:"key"`
	Label string `json:"label"`
	// Parent = daftar induknya untuk data bertingkat (kota → provinsi).
	// Kosong untuk daftar datar.
	Parent string `json:"parent,omitempty"`
	// CodeLabel = nama kolom kode di layar admin. Artinya beda per daftar:
	// singkatan bank, kode ISO, kode wilayah Kemendagri, atau nilai yang
	// tersimpan apa adanya.
	CodeLabel string `json:"code_label"`
	// NameIsCode = nama sama dengan kode; layar admin tidak menawarkan kolom
	// nama terpisah. Berlaku untuk daftar yang nilainya disimpan apa adanya.
	NameIsCode bool `json:"name_is_code,omitempty"`

	locked map[string]bool
}

// Lists = seluruh daftar, dalam urutan tampil di layar admin.
var Lists = []List{
	{Key: "bank", Label: "Bank Grup", CodeLabel: "Singkatan"},
	{Key: "currency", Label: "Mata Uang", CodeLabel: "Kode ISO",
		locked: set("IDR")},
	{Key: "country", Label: "Negara", CodeLabel: "Kode ISO",
		locked: set("ID")},
	{Key: "business_type", Label: "Jenis Usaha", CodeLabel: "Nilai", NameIsCode: true},
	{Key: "business_category", Label: "Kategori Bisnis", CodeLabel: "Nilai", NameIsCode: true},
	{Key: "address_type", Label: "Jenis Alamat", CodeLabel: "Nilai (ERP)",
		locked: set("Head Office")},
	// Peruntukan Alamat (Data Model 2026-12, site purpose di Oracle). Kodenya
	// istilah Oracle, namanya yang tampil di formulir.
	{Key: "address_purpose", Label: "Peruntukan Alamat", CodeLabel: "Nilai (ERP)"},
	// Tipe Kontak = fungsi urusan PIC (Data Model 2026-12), bukan jabatannya.
	// Jabatan ada di daftar job_title.
	{Key: "contact_type", Label: "Tipe Kontak", CodeLabel: "Nilai", NameIsCode: true},
	// Departemen dan jabatan contact person memakai pilihan yang sama. Dua
	// daftar terpisah, bukan satu: superadmin bisa mengubah salah satunya
	// tanpa memengaruhi yang lain.
	{Key: "department", Label: "Departemen Kontak", CodeLabel: "Nilai", NameIsCode: true},
	{Key: "job_title", Label: "Jabatan Kontak", CodeLabel: "Nilai", NameIsCode: true},
	{Key: "document_type", Label: "Jenis Dokumen", CodeLabel: "Nama", NameIsCode: true,
		// Seluruhnya dipakai aturan dokumen wajib atau opsional (vendor.
		// MandatoryDocTypes, DocTypesFromRequiredDoc, lib/optionalDocs.ts).
		// Jenis baru tetap bisa ditambahkan dan dipilih sebagai dokumen wajib
		// pada objek pajak.
		locked: set("NPWP", "KTP", "NIB", "Akta Pendirian", "Surat Keterangan Non PKP",
			"Surat Pengukuhan PKP (SPPKP)", "Sertifikat Badan Usaha / Kompetensi Kerja (SBU)",
			"SKET Legalisir KPP", "Bukti Setor PPh 0,5%", "SKB PPh 23 (Legalisir KPP)",
			"Surat Pernyataan Software License", "Form DGT",
			"Surat Keterangan Domisili (SKD) / Certificate of Residence (COR)")},
	{Key: "province", Label: "Provinsi", CodeLabel: "Kode"},
	{Key: "city", Label: "Kota/Kabupaten", Parent: "province", CodeLabel: "Kode"},
	{Key: "district", Label: "Kecamatan", Parent: "city", CodeLabel: "Kode"},
	{Key: "village", Label: "Kelurahan/Desa", Parent: "district", CodeLabel: "Kode"},
}

func set(vals ...string) map[string]bool {
	m := make(map[string]bool, len(vals))
	for _, v := range vals {
		m[v] = true
	}
	return m
}

// ListOf mencari definisi daftar menurut kuncinya.
func ListOf(key string) (List, bool) {
	for _, l := range Lists {
		if l.Key == key {
			return l, true
		}
	}
	return List{}, false
}

// Option = satu pilihan.
type Option struct {
	ID         int    `json:"id"`
	Code       string `json:"code"`
	Name       string `json:"name"`
	ParentCode string `json:"parent_code"`
	SortOrder  int    `json:"sort_order"`
	Active     bool   `json:"active"`
	Locked     bool   `json:"locked"`
}

// ---------- Cache ----------
//
// Validasi tipe kontak dan jenis alamat membaca daftar ini untuk setiap nilai
// yang diperiksa, dan satu impor bisa memuat ratusan baris. Sebentar saja
// cukup: perubahan dari layar admin membuang cache-nya sendiri, dan TTL hanya
// menjaga instance lain bila backend dijalankan lebih dari satu.

const cacheTTL = time.Minute

type cached struct {
	at   time.Time
	opts []Option
}

var (
	mu    sync.Mutex
	cache = map[string]cached{}
)

func cacheKey(list, parent string) string { return list + "|" + parent }

// Invalidate membuang seluruh cache satu daftar.
func Invalidate(list string) {
	mu.Lock()
	defer mu.Unlock()
	for k := range cache {
		if strings.HasPrefix(k, list+"|") {
			delete(cache, k)
		}
	}
}

// Active = pilihan aktif satu daftar, urut tampil. parent menyaring daftar
// bertingkat ke anak satu induk; kosong untuk daftar datar.
func Active(list, parent string) ([]Option, error) {
	k := cacheKey(list, parent)
	mu.Lock()
	if c, ok := cache[k]; ok && time.Since(c.at) < cacheTTL {
		mu.Unlock()
		return c.opts, nil
	}
	mu.Unlock()

	// Tanpa database (uji unit aturan dokumen) daftarnya dianggap tidak
	// terbaca, bukan panik — pemanggil sudah menangani kegagalan baca.
	if database.DB == nil {
		return nil, errors.New("database belum tersambung")
	}
	rows, err := database.DB.Query(`
		SELECT id, code, name, parent_code, sort_order, active, locked
		FROM dropdown_options
		WHERE list = $1 AND parent_code = $2 AND active
		ORDER BY sort_order, name`, list, parent)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Option{}
	for rows.Next() {
		var o Option
		if err := rows.Scan(&o.ID, &o.Code, &o.Name, &o.ParentCode, &o.SortOrder, &o.Active, &o.Locked); err != nil {
			return nil, err
		}
		out = append(out, o)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	mu.Lock()
	cache[k] = cached{at: time.Now(), opts: out}
	mu.Unlock()
	return out, nil
}

// Prime mengisi cache satu daftar datar tanpa database.
//
// Untuk uji unit yang menjalankan aturan isian berdropdown (Tipe Kontak, Jenis
// Alamat) tanpa Postgres: tanpa daftarnya, aturan itu menerima isian apa pun,
// dan kasus "pilihan di luar daftar" tidak bisa diuji. Isinya kedaluwarsa
// setelah cacheTTL seperti cache biasa.
func Prime(list string, opts []Option) {
	mu.Lock()
	cache[cacheKey(list, "")] = cached{at: time.Now(), opts: opts}
	mu.Unlock()
}

// Codes = kode pilihan aktif sebuah daftar datar. Gagal membaca database
// dijawab daftar kosong, dan pemanggil memperlakukan kosong sebagai "tidak
// ada daftar untuk dicocokkan" — database yang mati sudah menghentikan
// penyimpanan apa pun lebih dulu.
func Codes(list string) []string {
	opts, err := Active(list, "")
	if err != nil {
		log.Printf("options: daftar %s tidak terbaca: %v", list, err)
		return nil
	}
	out := make([]string, len(opts))
	for i, o := range opts {
		out[i] = o.Code
	}
	return out
}

// CustomCodes = kode pilihan aktif yang TIDAK dikunci — yang ditambahkan atau
// boleh diatur superadmin, bukan yang dipakai langsung oleh aturan aplikasi.
func CustomCodes(list string) []string {
	opts, err := Active(list, "")
	if err != nil {
		log.Printf("options: daftar %s tidak terbaca: %v", list, err)
		return nil
	}
	out := []string{}
	for _, o := range opts {
		if !o.Locked {
			out = append(out, o.Code)
		}
	}
	return out
}

// ---------- Seed ----------

//go:embed seed/*.csv
var seedFS embed.FS

// Seed mengisi daftar yang masih KOSONG dari seed/<list>.csv.
//
// Berbeda dengan pph_reference yang menyisipkan baris baru setiap restart:
// di sini daftar yang sudah berisi tidak disentuh sama sekali. Pilihan yang
// dihapus superadmin harus tetap hilang, bukan muncul lagi pada deployment
// berikutnya. Seed hanya bekal awal.
func Seed() {
	for _, l := range Lists {
		var n int
		if err := database.DB.QueryRow(
			`SELECT count(*) FROM dropdown_options WHERE list = $1`, l.Key).Scan(&n); err != nil {
			log.Fatalf("seed: dropdown %s tidak terbaca: %v", l.Key, err)
		}
		if n > 0 {
			continue
		}
		count, err := seedList(l)
		if err != nil {
			log.Fatalf("seed: dropdown %s gagal: %v", l.Key, err)
		}
		log.Printf("database: seed dropdown %s — %d baris", l.Key, count)
	}

	// Pilihan yang berubah SETELAH database berjalan. Seed di atas hanya
	// mengisi daftar yang masih kosong, jadi perubahannya dijalankan sendiri —
	// sekali saja (data_fixes), supaya pilihan yang kemudian diubah superadmin
	// tidak kembali setiap restart.
	gantiTipeKontakSekali()
}

// TipeKontakLama memetakan Tipe Kontak lama (jabatan/divisi) ke 7 fungsi
// Data Model 2026-12. Owner dan Director adalah jabatan: tipenya menjadi
// General Contact dan jabatannya dipindah ke Job Title (jabatanDariTipeLama).
var TipeKontakLama = map[string]string{
	"Owner":       "General Contact",
	"Director":    "General Contact",
	"Finance":     "Invoice & Billing",
	"Sales":       "Sales & Commercial",
	"Marketing":   "Sales & Commercial",
	"Legal":       "Legal & Contract",
	"Operational": "Order & Delivery",
}

var jabatanDariTipeLama = map[string]string{
	"Owner":    "Owner / Business Owner",
	"Director": "Director",
}

// gantiTipeKontakSekali mengganti daftar Tipe Kontak lama dengan 7 fungsi
// dari seed, sekali per database: pilihan lama dinonaktifkan (bukan dihapus,
// supaya riwayat tetap terbaca) dan kontak yang sudah tersimpan dipindah ke
// nilai barunya. Semua dalam satu transaksi: gagal di tengah = tidak ada
// yang berubah, dan dicoba lagi saat restart berikutnya.
func gantiTipeKontakSekali() {
	const fix = "dropdown contact_type -> 7 fungsi (Data Model 2026-12)"
	raw, err := seedFS.ReadFile("seed/contact_type.csv")
	if err != nil {
		log.Printf("options: %s dilewati: %v", fix, err)
		return
	}
	rows, err := csv.NewReader(bytes.NewReader(raw)).ReadAll()
	if err != nil || len(rows) < 2 {
		log.Printf("options: %s dilewati: seed tidak terbaca: %v", fix, err)
		return
	}
	baru := make([]string, 0, len(rows)-1)
	for _, r := range rows[1:] {
		baru = append(baru, r[0])
	}

	if _, err := database.DB.Exec(`CREATE TABLE IF NOT EXISTS data_fixes (
		name TEXT PRIMARY KEY,
		applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`); err != nil {
		log.Printf("options: data_fixes tidak bisa dibuat, %s dilewati: %v", fix, err)
		return
	}
	tx, err := database.DB.Begin()
	if err != nil {
		log.Printf("options: %s dilewati: %v", fix, err)
		return
	}
	defer tx.Rollback()

	res, err := tx.Exec(`INSERT INTO data_fixes (name) VALUES ($1) ON CONFLICT (name) DO NOTHING`, fix)
	if err != nil {
		log.Printf("options: %s dilewati: %v", fix, err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return // sudah pernah
	}

	langkah := func(q string, args ...any) error {
		_, err := tx.Exec(q, args...)
		return err
	}
	if err := langkah(`UPDATE dropdown_options SET active = FALSE, locked = FALSE
		WHERE list = 'contact_type' AND NOT (code = ANY($1))`, pq.Array(baru)); err != nil {
		log.Printf("options: %s gagal: %v", fix, err)
		return
	}
	for i, code := range baru {
		if err := langkah(`INSERT INTO dropdown_options (list, code, parent_code, name, sort_order, active)
			VALUES ('contact_type', $1, '', $1, $2, TRUE)
			ON CONFLICT (list, code) DO UPDATE SET active = TRUE, sort_order = EXCLUDED.sort_order`, code, i); err != nil {
			log.Printf("options: %s gagal: %v", fix, err)
			return
		}
	}
	for lama, jabatan := range jabatanDariTipeLama {
		if err := langkah(`UPDATE vendor_contacts SET job_title = $2
			WHERE contact_type = $1 AND job_title = ''`, lama, jabatan); err != nil {
			log.Printf("options: %s gagal: %v", fix, err)
			return
		}
	}
	var kontak int64
	for lama, baruNya := range TipeKontakLama {
		r, err := tx.Exec(`UPDATE vendor_contacts SET contact_type = $2 WHERE contact_type = $1`, lama, baruNya)
		if err != nil {
			log.Printf("options: %s gagal: %v", fix, err)
			return
		}
		n, _ := r.RowsAffected()
		kontak += n
		if err := langkah(`UPDATE vendors SET contact_type = $2 WHERE contact_type = $1`, lama, baruNya); err != nil {
			log.Printf("options: %s gagal: %v", fix, err)
			return
		}
	}
	if err := tx.Commit(); err != nil {
		log.Printf("options: %s gagal: %v", fix, err)
		return
	}
	log.Printf("database: %s — %d kontak dipindah", fix, kontak)
}

func seedList(l List) (int, error) {
	raw, err := seedFS.ReadFile("seed/" + l.Key + ".csv")
	if err != nil {
		return 0, err
	}
	records, err := csv.NewReader(bytes.NewReader(raw)).ReadAll()
	if err != nil {
		return 0, err
	}
	if len(records) == 0 {
		return 0, fmt.Errorf("berkas seed kosong")
	}
	records = records[1:] // header: code,parent_code,name

	tx, err := database.DB.Begin()
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()

	// COPY, bukan INSERT satu per satu: kelurahan/desa saja 83 ribu baris.
	stmt, err := tx.Prepare(pq.CopyIn("dropdown_options",
		"list", "code", "parent_code", "name", "sort_order", "active", "locked"))
	if err != nil {
		return 0, err
	}
	for i, r := range records {
		if len(r) != 3 {
			return 0, fmt.Errorf("baris %d: harus 3 kolom", i+2)
		}
		if _, err := stmt.Exec(l.Key, r[0], r[1], r[2], i, true, l.locked[r[0]]); err != nil {
			return 0, err
		}
	}
	if _, err := stmt.Exec(); err != nil {
		return 0, err
	}
	if err := stmt.Close(); err != nil {
		return 0, err
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return len(records), nil
}

// SeedNames = isi awal satu daftar (kode → nama) dari berkas seed bawaan.
// Dipakai alat yang berjalan terhadap database yang belum pernah di-seed —
// mis. cmd/inject-uat terhadap database yang backend-nya belum diperbarui.
func SeedNames(list string) (map[string]string, error) {
	raw, err := seedFS.ReadFile("seed/" + list + ".csv")
	if err != nil {
		return nil, err
	}
	records, err := csv.NewReader(bytes.NewReader(raw)).ReadAll()
	if err != nil {
		return nil, err
	}
	out := map[string]string{}
	for i, r := range records {
		if i == 0 || len(r) != 3 {
			continue
		}
		out[r[0]] = r[2]
	}
	return out, nil
}
