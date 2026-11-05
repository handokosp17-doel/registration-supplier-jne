package main

// Mode -isi-ulang: mengisi kembali berkas dokumen vendor UAT yang hilang dari
// storage, tanpa menyentuh registrasinya.
//
// Berkas bisa hilang padahal baris vendor_documents-nya masih ada — mis.
// backend memakai disk container tanpa volume, lalu restart. Menghapus dan
// mendaftarkan ulang vendornya memang memulihkan berkas, tetapi nomor
// registrasi berganti dan progres verifikasi tim UAT ikut hilang.
//
// Supplier tidak boleh mengunggah ke registrasi yang sedang diverifikasi, jadi
// berkas penggantinya diunggah lewat API ke SATU draf penampung milik akun
// UAT — supaya berkasnya mendarat di storage backend yang sebenarnya — lalu
// nama simpanannya dipindah ke baris dokumen lama. Draf penampung dihapus di
// akhir. Nomor, masa berlaku, dan keputusan verifikasi dokumennya tetap.
//
// Yang disentuh hanya dokumen vendor milik akun UAT, dan hanya yang berkasnya
// benar-benar tidak ada (404).

import (
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"backend/internal/database"
	"backend/internal/importer"
)

func isiUlangBerkas(base, email string, res importer.Result) error {
	password := os.Getenv("UAT_AKUN_PASSWORD")
	if strings.TrimSpace(email) == "" || password == "" {
		return fmt.Errorf("mode -isi-ulang butuh -akun <email> dan UAT_AKUN_PASSWORD")
	}
	k, err := masukSupplier(base, email, password)
	if err != nil {
		return err
	}

	type dok struct {
		id                                     int
		vendor, jenis, nomor, berkas, simpanan string
		dari, sampai                           string
	}
	rows, err := database.DB.Query(`SELECT d.id, v.vendor_name, d.doc_type, COALESCE(d.doc_number, ''),
			d.file_name, d.stored_name,
			COALESCE(to_char(d.valid_from, 'YYYY-MM-DD'), ''), COALESCE(to_char(d.valid_to, 'YYYY-MM-DD'), '')
		FROM vendor_documents d JOIN vendors v ON v.id = d.vendor_id
		JOIN vendor_users u ON u.id = v.owner_user_id
		WHERE lower(u.email) = lower($1) AND v.status <> 'draft'
		ORDER BY d.vendor_id, d.id`, email)
	if err != nil {
		return err
	}
	semua := []dok{}
	for rows.Next() {
		var d dok
		if err := rows.Scan(&d.id, &d.vendor, &d.jenis, &d.nomor, &d.berkas, &d.simpanan, &d.dari, &d.sampai); err != nil {
			rows.Close()
			return err
		}
		semua = append(semua, d)
	}
	rows.Close()

	hilang := []dok{}
	for _, d := range semua {
		ada, err := k.berkasAda(d.simpanan)
		if err != nil {
			return fmt.Errorf("memeriksa %s: %w", d.simpanan, err)
		}
		if !ada {
			hilang = append(hilang, d)
		}
	}
	fmt.Printf("%d dokumen milik %s, %d berkasnya hilang\n", len(semua), email, len(hilang))
	if len(hilang) == 0 {
		return nil
	}

	// Draf penampung dari baris pertama yang lolos — isinya tidak penting,
	// asal diterima POST /api/vendors.
	var contoh *importer.Row
	for i := range res.Rows {
		if res.Rows[i].OK() {
			contoh = &res.Rows[i]
			break
		}
	}
	if contoh == nil {
		return fmt.Errorf("tidak ada baris yang lolos untuk membuat draf penampung")
	}
	in := susunInput(*contoh, bankAlias())
	in.VendorName = "PENAMPUNG BERKAS UAT (dihapus otomatis)"
	var draf struct {
		ID int `json:"id"`
	}
	if err := k.json("/api/vendors", in, &draf); err != nil {
		return fmt.Errorf("draf penampung: %w", err)
	}
	defer func() {
		if _, err := database.DB.Exec(`DELETE FROM vendors WHERE id = $1 AND status = 'draft'`, draf.ID); err != nil {
			fmt.Printf("PERINGATAN: draf penampung id %d tidak terhapus: %v\n", draf.ID, err)
		}
	}()

	for i, d := range hilang {
		ext := strings.ToLower(filepath.Ext(d.berkas))
		isi, mime := pdfDummy(d.jenis, d.vendor, d.nomor), "application/pdf"
		switch ext {
		case ".jpg", ".jpeg", ".png":
			f := map[string]string{".jpg": "jpg", ".jpeg": "jpg", ".png": "png"}[ext]
			if isi, err = gambarDummy(f, d.jenis, d.vendor, d.nomor); err != nil {
				return err
			}
			mime = "image/" + map[string]string{"jpg": "jpeg", "png": "png"}[f]
		default:
			if ext != ".pdf" {
				d.berkas = strings.TrimSuffix(d.berkas, filepath.Ext(d.berkas)) + ".pdf"
			}
		}
		// Jenis yang wajib bermasa berlaku ditolak tanpa tanggal. Baris
		// penampung dibuang setelahnya, jadi tanggal pengganti untuk dokumen
		// lama yang belum punya masa berlaku tidak tersimpan ke mana pun.
		dari, sampai := d.dari, d.sampai
		if dari == "" || sampai == "" {
			dari, sampai = time.Now().Format("2006-01-02"), time.Now().AddDate(1, 0, 0).Format("2006-01-02")
		}
		time.Sleep(300 * time.Millisecond)
		kirim := func() error {
			return k.kirimBerkas(draf.ID, d.jenis, d.nomor, dari, sampai, d.berkas, isi, mime)
		}
		if err := k.ulangi(kirim, func() bool { return false }); err != nil {
			return fmt.Errorf("unggah pengganti dokumen %d (%s %s): %w", d.id, d.vendor, d.jenis, err)
		}
		// Baris yang baru lahir di draf: ambil nama simpanannya, pindahkan ke
		// dokumen lama, lalu buang barisnya. Berkasnya tetap di storage.
		tx, err := database.DB.Begin()
		if err != nil {
			return err
		}
		var baruID int
		var baru string
		if err := tx.QueryRow(`SELECT id, stored_name FROM vendor_documents
			WHERE vendor_id = $1 ORDER BY id DESC LIMIT 1`, draf.ID).Scan(&baruID, &baru); err != nil {
			_ = tx.Rollback()
			return err
		}
		if _, err := tx.Exec(`UPDATE vendor_documents SET stored_name = $1, file_name = $2 WHERE id = $3`,
			baru, d.berkas, d.id); err != nil {
			_ = tx.Rollback()
			return err
		}
		if _, err := tx.Exec(`DELETE FROM vendor_documents WHERE id = $1`, baruID); err != nil {
			_ = tx.Rollback()
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		fmt.Printf("  [%d/%d] %s — %s\n", i+1, len(hilang), d.vendor, d.jenis)
	}
	fmt.Printf("\n%d berkas diisi ulang. Registrasi, nomor dokumen, dan progres verifikasi tidak berubah.\n", len(hilang))
	return nil
}

// berkasAda menanyakan berkas lewat jalur supplier. 404 = hilang dari storage;
// 200 atau redirect ke signed URL = ada.
func (k *klienAPI) berkasAda(simpanan string) (bool, error) {
	klien := *k.http
	klien.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	res, err := klien.Get(k.base + "/api/vendor/files/" + simpanan)
	if err != nil {
		return false, err
	}
	res.Body.Close()
	switch {
	case res.StatusCode == http.StatusNotFound:
		return false, nil
	case res.StatusCode < 400:
		return true, nil
	}
	return false, fmt.Errorf("status %d", res.StatusCode)
}
