package importer

// Jalur impor tanpa HTTP, untuk perintah cmd/inject-uat.
//
// Pemeriksaan dan penyimpanannya SAMA dengan tombol Jalankan di layar Impor
// (Commit): bacaReferensi → Check → simpanVendor dalam satu transaksi. Yang
// berbeda hanya satu: akun supplier tidak dibuatkan, jadi tidak ada email
// password yang terkirim ke alamat di berkas — alamat data UAT biasanya
// karangan, dan sebagian domainnya bisa saja milik orang sungguhan.

import (
	"fmt"

	"backend/internal/database"
)

// CheckFile memeriksa berkas terhadap isi database saat ini (NPWP & Vendor ID
// yang sudah dipakai, objek pajak yang aktif).
func CheckFile(f *File) (Result, error) {
	ref, err := bacaReferensi()
	if err != nil {
		return Result{}, err
	}
	return Check(f, ref), nil
}

// SaveValid menyimpan seluruh baris yang lolos dalam satu transaksi dan
// mengembalikan id vendornya, sejajar urutan baris. Satu kegagalan database
// membatalkan semuanya.
func SaveValid(res Result, staf string) ([]int, error) {
	tx, err := database.DB.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	ids := []int{}
	for _, row := range res.Rows {
		if !row.OK() {
			continue
		}
		id, err := simpanVendor(tx, row, staf)
		if err != nil {
			return nil, fmt.Errorf("vendor #%d (%s): %w", row.Line, row.Data["Vendor Name"], err)
		}
		ids = append(ids, id)
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return ids, nil
}
