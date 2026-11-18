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
// tidak ada (404) ATAU berkasnya bukan berkas Drive yang ditautkan sheet
// (mis. dummy dari isi ulang sebelumnya yang gagal mencocokkan vendornya).
//
// Berkas penggantinya berkas asli dari link Google Drive di sheet dokumen bila
// ada (dicocokkan lewat NPWP vendor → Row Key, lalu jenis dokumennya); selain
// itu dummy, seperti saat inject pertama.

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"backend/internal/database"
	"backend/internal/importer"
)

func isiUlangBerkas(base, email, berkasExcel string, res importer.Result) error {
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
		dari, sampai, npwp                     string
	}
	rows, err := database.DB.Query(`SELECT d.id, v.vendor_name, d.doc_type, COALESCE(d.doc_number, ''),
			d.file_name, d.stored_name,
			COALESCE(to_char(d.valid_from, 'YYYY-MM-DD'), ''), COALESCE(to_char(d.valid_to, 'YYYY-MM-DD'), ''),
			v.npwp_16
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
		if err := rows.Scan(&d.id, &d.vendor, &d.jenis, &d.nomor, &d.berkas, &d.simpanan, &d.dari, &d.sampai, &d.npwp); err != nil {
			rows.Close()
			return err
		}
		semua = append(semua, d)
	}
	rows.Close()

	// Sumber berkas asli: sheet dokumen per Row Key, Row Key per NPWP.
	dokSheet, err := bacaDokumenSheet(berkasExcel)
	if err != nil {
		return fmt.Errorf("membaca sheet dokumen: %w", err)
	}
	// NPWP dicocokkan tanpa nol di depan: vendor yang di-inject saat NPWP
	// 15 digit masih diterima tersimpan 15 digit, sedangkan Excel kini
	// dirapikan jadi 16 digit ("0" + 15 digit).
	npwpKunci := func(n string) string { return strings.TrimLeft(strings.TrimSpace(n), "0") }
	kunciNPWP := map[string]string{}
	for _, r := range res.Rows {
		if n := npwpKunci(r.Data["NPWP 16 / TIN"]); n != "" {
			kunciNPWP[n] = r.Key
		}
	}
	// Dokumen ke-n berjenis sama milik satu vendor ↔ baris sheet ke-n
	// berjenis itu (rekening kedua ↔ buku rekening kedua, dst.). Dihitung
	// atas SEMUA dokumen, bukan hanya yang hilang, supaya urutannya tetap.
	urutan := map[int]int{}
	ke := map[string]int{}
	for _, d := range semua {
		kunci := d.npwp + "|" + strings.ToLower(d.jenis)
		urutan[d.id] = ke[kunci]
		ke[kunci]++
	}
	sumberDari := func(d dok) *dokumenSheet {
		kunci, ok := kunciNPWP[npwpKunci(d.npwp)]
		if !ok {
			return nil
		}
		var cocok []dokumenSheet
		for _, s := range dokSheet[kunci] {
			if strings.EqualFold(s.jenis, d.jenis) && s.tautan != "" {
				cocok = append(cocok, s)
			}
		}
		if len(cocok) == 0 {
			return nil
		}
		if n := urutan[d.id]; n < len(cocok) {
			return &cocok[n]
		}
		return &cocok[0]
	}

	hilang := []dok{}
	nHilang, nSalah := 0, 0
	for _, d := range semua {
		ada, err := k.berkasAda(d.simpanan)
		if err != nil {
			return fmt.Errorf("memeriksa %s: %w", d.simpanan, err)
		}
		if !ada {
			hilang = append(hilang, d)
			nHilang++
			continue
		}
		// Berkasnya ada, tetapi isinya bukan berkas Drive yang ditautkan
		// sheet. Dibandingkan ISINYA, bukan namanya: isi ulang versi lama
		// memberi dummy nama berkas aslinya. Diganti hanya bila berkas
		// Drive-nya bisa diunduh, supaya berkas yang ada tidak ditimpa dummy.
		if src := sumberDari(d); src != nil {
			drive, _, _, err := unduhDrive(src.tautan)
			if err != nil {
				fmt.Printf("  ! %s — %s: berkas Drive tidak bisa dipakai (%v), berkas lama dibiarkan\n", d.vendor, d.jenis, err)
				continue
			}
			sekarang, err := k.ambilBerkas(d.simpanan)
			if err != nil {
				fmt.Printf("  ! %s — %s: berkas sekarang tidak bisa dibandingkan (%v), dilewati\n", d.vendor, d.jenis, err)
				continue
			}
			// Berkas Drive yang dikecilkan tidak pernah sama byte demi byte;
			// untuk itu yang diganti hanya bila yang tersimpan masih dummy.
			beda := !bytes.Equal(sekarang, drive)
			if driveDikecilkan(src.tautan) {
				beda = adalahDummy(sekarang)
			}
			if beda {
				hilang = append(hilang, d)
				nSalah++
			}
		}
	}
	fmt.Printf("%d dokumen milik %s: %d berkasnya hilang, %d belum memakai berkas Drive dari sheet\n",
		len(semua), email, nHilang, nSalah)
	if len(hilang) == 0 {
		return nil
	}

	// Draf penampung dari baris pertama — isinya tidak penting, asal diterima
	// POST /api/vendors. Baris yang "gagal" karena NPWP-nya sudah terdaftar
	// tetap bisa dipakai: membuat draf tidak memeriksa NPWP kembar.
	if len(res.Rows) == 0 {
		return fmt.Errorf("berkas Excel tidak punya baris vendor untuk membuat draf penampung")
	}
	contoh := &res.Rows[0]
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
		asal := "dummy"
		if src := sumberDari(d); src != nil {
			if b, ext2, mime2, err := unduhDrive(src.tautan); err != nil {
				fmt.Printf("  ! %s — %s: berkas Drive tidak dipakai (%v), memakai dummy\n", d.vendor, d.jenis, err)
			} else {
				isi, mime, asal = b, mime2, "Drive"
				nama := strings.TrimSuffix(src.namaBerkas, filepath.Ext(src.namaBerkas))
				if nama == "" {
					nama = strings.TrimSuffix(d.berkas, filepath.Ext(d.berkas))
				}
				d.berkas = strings.NewReplacer("/", "-", "\\", "-").Replace(nama) + ext2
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
		fmt.Printf("  [%d/%d] %s — %s (%s)\n", i+1, len(hilang), d.vendor, d.jenis, asal)
	}
	fmt.Printf("\n%d berkas diisi ulang/diganti. Registrasi, nomor dokumen, dan progres verifikasi tidak berubah.\n", len(hilang))
	return nil
}

// ambilBerkas mengunduh isi berkas lewat jalur supplier (mengikuti redirect
// ke signed URL bila storage-nya S3).
func (k *klienAPI) ambilBerkas(simpanan string) ([]byte, error) {
	res, err := k.http.Get(k.base + "/api/vendor/files/" + simpanan)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("status %d", res.StatusCode)
	}
	return io.ReadAll(io.LimitReader(res.Body, 50<<20))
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
