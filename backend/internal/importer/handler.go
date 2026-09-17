package importer

// Dua endpoint: pratinjau, lalu jalankan.
//
// Pratinjau tidak menyentuh database sama sekali. Ia menjawab satu pertanyaan —
// "kalau saya tekan Jalankan, apa yang akan terjadi?" — dan jawabannya berupa
// jumlah baris sah, jumlah bermasalah, dan alasannya per baris.
//
// Berkasnya diunggah dua kali, sekali untuk tiap endpoint, dan itu disengaja:
// menyimpan hasil pratinjau di server berarti menyimpan keadaan yang harus
// dibersihkan, kedaluwarsa, dan dijaga agar tidak terbaca orang lain. Yang
// dijaga cukup satu hal — bahwa berkas yang dijalankan sama dengan yang
// dipratinjau — dan itu dijaga oleh sidik jari sha256 isinya.

import (
	"database/sql"
	"fmt"
	"strings"

	"github.com/gin-gonic/gin"

	"backend/internal/auth"
	"backend/internal/database"
	"backend/internal/httpx"
	"backend/internal/vendor"
	"backend/internal/workflow"
)

// maxUploadBytes membatasi ukuran berkas. 10 MB sudah memuat puluhan ribu baris
// vendor; yang lebih besar dari itu hampir pasti berkas yang salah.
const maxUploadBytes = 10 << 20

// CanImport: sama dengan yang boleh menetapkan masa berlaku & hubungan bisnis.
// Ketiganya keputusan atas master data vendor, bukan pemeriksaan isinya.
func CanImport(role string) bool { return vendor.CanSetValidity(role) }

// Preview — POST /api/import/preview (multipart, field "file")
func Preview(c *gin.Context) {
	f, res, ok := bacaDanPeriksa(c)
	if !ok {
		return
	}

	// Baris dipotong supaya jawabannya tidak menjadi berkas kedua. Yang
	// dikirim penuh adalah yang BERMASALAH — itu yang harus dibaca satu per
	// satu; yang sah cukup diketahui jumlahnya.
	httpx.OK(c, gin.H{
		"digest":  f.Digest,
		"total":   len(res.Rows),
		"valid":   res.Valid(),
		"invalid": res.Invalid(),
		"orphans": res.Orphans,
		"issues":  masalah(res),
		"sample":  contoh(res),
	})
}

// Commit — POST /api/import/commit (multipart: "file" + "digest")
func Commit(c *gin.Context) {
	f, res, ok := bacaDanPeriksa(c)
	if !ok {
		return
	}

	if d := strings.TrimSpace(c.PostForm("digest")); d != f.Digest {
		httpx.Conflict(c, "Berkasnya berbeda dengan yang dipratinjau. Ulangi pratinjau lebih dulu.")
		return
	}
	if res.Valid() == 0 {
		httpx.BadRequest(c, "Tidak ada baris yang bisa diimpor.")
		return
	}

	staf := auth.Username(c)

	// Satu transaksi untuk seluruh berkas. Impor yang berhenti di tengah
	// meninggalkan separuh master data — dan tidak ada yang tahu separuh yang
	// mana tanpa membandingkan baris demi baris.
	tx, err := database.DB.Begin()
	if err != nil {
		httpx.Internal(c, "importer.Commit/begin", err)
		return
	}
	defer func() { _ = tx.Rollback() }()

	masuk := 0
	for _, row := range res.Rows {
		if !row.OK() {
			continue
		}
		if err := simpanVendor(tx, row, staf); err != nil {
			httpx.Internal(c, "importer.Commit/simpan", err)
			return
		}
		masuk++
	}

	if err := tx.Commit(); err != nil {
		httpx.Internal(c, "importer.Commit", err)
		return
	}

	httpx.OK(c, gin.H{
		"imported": masuk,
		"skipped":  res.Invalid(),
		"message":  fmt.Sprintf("%d vendor diimpor, %d baris dilewati.", masuk, res.Invalid()),
	})
}

// ---------- Pembantu ----------

func bacaDanPeriksa(c *gin.Context) (*File, Result, bool) {
	if !CanImport(auth.Role(c)) {
		httpx.Forbidden(c, "Hanya tim Procurement yang boleh mengimpor master data vendor.")
		return nil, Result{}, false
	}

	fh, err := c.FormFile("file")
	if err != nil {
		httpx.BadRequest(c, "Berkas belum dipilih.")
		return nil, Result{}, false
	}
	if fh.Size > maxUploadBytes {
		httpx.BadRequest(c, "Berkas terlalu besar (maksimal 10 MB).")
		return nil, Result{}, false
	}

	src, err := fh.Open()
	if err != nil {
		httpx.Internal(c, "importer/open", err)
		return nil, Result{}, false
	}
	defer src.Close()

	f, err := Read(src)
	if err != nil {
		httpx.BadRequest(c, err.Error())
		return nil, Result{}, false
	}

	keys, err := existingRegistrationNos()
	if err != nil {
		httpx.Internal(c, "importer/keys", err)
		return nil, Result{}, false
	}

	return f, Check(f, keys), true
}

func existingRegistrationNos() (map[string]bool, error) {
	rows, err := database.DB.Query(`SELECT registration_no FROM vendors WHERE registration_no <> ''`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := map[string]bool{}
	for rows.Next() {
		var s string
		if err := rows.Scan(&s); err != nil {
			return nil, err
		}
		out[s] = true
	}
	return out, rows.Err()
}

// dbTx = bagian *sql.Tx yang dipakai simpanVendor. Antarmuka, bukan tipe
// konkret, supaya fungsinya bisa diuji tanpa database sungguhan.
type dbTx interface {
	Exec(query string, args ...any) (sql.Result, error)
	QueryRow(query string, args ...any) *sql.Row
}

// simpanVendor menuliskan satu baris beserta rekening dan objek pajaknya.
//
// Statusnya "approved": vendor ini sudah lama berjalan, dan memasukkannya ke
// antrean verifikasi berarti meminta tiga tim memeriksa ulang ratusan vendor
// yang tidak pernah mereka ragukan. Tetapi imported_by diisi, dan itu yang
// membedakannya dari "approved" yang berarti tiga tim sudah mencentang.
func simpanVendor(tx dbTx, row Row, staf string) error {
	d := row.Data

	// Kolom bank & kontak di tabel vendors adalah salinan rekening/kontak
	// pertama. Salinan itu dipakai staging ke ERP dan sheet Vendor Master, jadi
	// ia harus terisi sejak baris ini lahir — bukan menunggu ada yang
	// menyentuhnya lewat alur perbaikan.
	var utama map[string]string
	if len(row.Banks) > 0 {
		utama = row.Banks[0]
	} else {
		// Sheet Bank Account boleh tidak ada; kolom bank di sheet Vendor Master
		// tetap dibaca supaya berkas satu-sheet pun tetap membawa rekeningnya.
		utama = map[string]string{
			"Bank Group": d["Bank Group"], "Bank Name": d["Bank Name"],
			"Bank Account Name": d["Bank Account Name"], "Bank Account Number": d["Bank Account Number"],
			"Bank Currency": d["Bank Currency"], "Bank Country": d["Bank Country"],
		}
	}

	var id int
	err := tx.QueryRow(`
		INSERT INTO vendors (
			registration_no, vendor_name, record_type, vendor_tax_category,
			address_type, address, country, province, city, district, village, postal_code,
			contact_name, contact_type, email, phone,
			npwp_name, npwp_address, npwp_16, npwp_nitku, pkp_status,
			payment_method, bank_group, bank_name, bank_account_name, bank_account_number,
			bank_currency, bank_country,
			vendor_code, vendor_group, business_relationship,
			business_unit, sales_tax_group, payment_terms, pay_group,
			status, submitted_at, reviewed_at, imported_by, imported_at
		) VALUES (
			$1,$2,$3,$4,
			$5,$6,$7,$8,$9,$10,$11,$12,
			$13,$14,$15,$16,
			$17,$18,$19,$20,$21,
			$22,$23,$24,$25,$26,
			$27,$28,
			$29,$30,$31,
			$32,$33,$34,$35,
			$36, now(), now(), $37, now()
		) RETURNING id`,
		row.Key, d["Vendor Name"], d["Record Type"], d["Vendor Tax Category"],
		d["Address Type"], d["Address"], countryOr(d["Country"]), d["Province"], d["City"],
		d["District"], d["Village"], d["Postal Code"],
		d["Contact Name"], d["Contact Type"], d["Email"], d["Phone"],
		d["NPWP Name"], d["NPWP Address"], d["NPWP 16 / TIN"], d["NITKU"], d["PKP Status"],
		d["Payment Method"], utama["Bank Group"], utama["Bank Name"],
		utama["Bank Account Name"], utama["Bank Account Number"],
		currencyOr(utama["Bank Currency"]), countryOr(utama["Bank Country"]),
		d["Vendor ID"], d["Vendor Group"], d["Business Relationship"],
		d["Business Unit / Operating Unit"], d["Sales Tax Group"], d["Payment Terms"], d["Pay Group"],
		workflow.StatusApproved, staf,
	).Scan(&id)
	if err != nil {
		return err
	}

	// Kontak utama dari kolom yang ada di sheet Vendor Master. Sheet Contact
	// Person tidak dibaca: satu kontak sudah cukup untuk menghubungi vendor,
	// dan sisanya bisa ditambahkan lewat permintaan ubah data seperti biasa.
	if nama := strings.TrimSpace(d["Contact Name"]); nama != "" {
		if _, err := tx.Exec(`
			INSERT INTO vendor_contacts
				(vendor_id, name, first_name, last_name, contact_type, email, phone, sort_order)
			VALUES ($1,$2,$3,'',$4,$5,$6,0)`,
			id, nama, nama, d["Contact Type"], d["Email"], d["Phone"]); err != nil {
			return err
		}
	}

	banks := row.Banks
	if len(banks) == 0 && strings.TrimSpace(utama["Bank Account Number"]) != "" {
		banks = []map[string]string{utama}
	}
	for i, b := range banks {
		if _, err := tx.Exec(`
			INSERT INTO vendor_bank_accounts
				(vendor_id, bank_group, bank_name, bank_account_name, bank_account_number,
				 bank_currency, bank_country, sort_order)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
			id, b["Bank Group"], b["Bank Name"], b["Bank Account Name"], b["Bank Account Number"],
			currencyOr(b["Bank Currency"]), countryOr(b["Bank Country"]), i); err != nil {
			return err
		}
	}

	// Objek pajak dicocokkan ke pph_reference yang sudah ada. Yang tidak cocok
	// DILEWATI, bukan dibuatkan barisnya sendiri: menambah baris referensi dari
	// berkas impor berarti tabel tarif tumbuh oleh salah ketik.
	for _, t := range row.Taxes {
		var refID int
		err := tx.QueryRow(`
			SELECT id FROM pph_reference
			WHERE tax_category = $1 AND object_category = $2 AND object_type = $3
			LIMIT 1`,
			t["Vendor Tax Category"], t["Tax Object Category"], t["PPh Object Type"]).Scan(&refID)
		if err != nil {
			continue
		}
		// Keterangan ikut bila berkasnya memuat kolomnya. Berkas lama tidak
		// punya kolom itu, dan peta kolom menjawab "" untuk judul yang tidak
		// ada — jadi tidak perlu dua jalur.
		if _, err := tx.Exec(`
			INSERT INTO vendor_tax_mappings (vendor_id, pph_reference_id, kode_boq, is_default, note)
			VALUES ($1,$2,$3,FALSE,$4)`,
			id, refID, t["Kode Pajak BOQ"], strings.TrimSpace(t["Keterangan"])); err != nil {
			return err
		}
	}

	return nil
}

func currencyOr(v string) string {
	if strings.TrimSpace(v) == "" {
		return "IDR"
	}
	return strings.TrimSpace(v)
}

func countryOr(v string) string {
	if strings.TrimSpace(v) == "" {
		return vendor.DefaultCountry
	}
	return strings.TrimSpace(v)
}

// masalah merangkum keluhan per baris, dipotong supaya jawabannya tetap bisa
// dibaca. Yang dipotong disebutkan jumlahnya — daftar yang diam-diam terpenggal
// membuat orang mengira sisanya beres.
func masalah(res Result) []gin.H {
	const maks = 100
	out := []gin.H{}
	for _, r := range res.Rows {
		if r.OK() {
			continue
		}
		if len(out) >= maks {
			break
		}
		out = append(out, gin.H{
			"line":   r.Line,
			"key":    r.Key,
			"name":   r.Data["Vendor Name"],
			"errors": r.Errors,
		})
	}
	return out
}

// contoh mengambil beberapa baris sah untuk ditampilkan sebagai pratinjau —
// bukti bahwa kolomnya terbaca sebagaimana yang diharapkan pembacanya.
func contoh(res Result) []gin.H {
	const maks = 5
	out := []gin.H{}
	for _, r := range res.Rows {
		if !r.OK() || len(out) >= maks {
			continue
		}
		out = append(out, gin.H{
			"line":     r.Line,
			"key":      r.Key,
			"name":     r.Data["Vendor Name"],
			"banks":    len(r.Banks),
			"taxes":    len(r.Taxes),
			"relation": r.Data["Business Relationship"],
		})
	}
	return out
}
