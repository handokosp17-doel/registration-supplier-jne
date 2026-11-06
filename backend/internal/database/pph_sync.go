package database

// Penyamaan sekali jalan tabel pph_reference dengan sheet "Master & Mapping
// Tax" (Source dokumen Data & Data Model.xlsx).
//
// Sheet itu acuan BARIS-nya: objek pajak, kualifikasi, dan urutannya. TARIF
// dan Kategori PPh-nya TIDAK diambil dari sheet, karena kolom tarif di sheet
// tersalin ke bawah per kelompok (semua konstruksi 1,75%, semua rentang PPh 21
// 5%, semua sewa PPh 4(2) 10%) dan tidak sesuai peraturan. Tarif mengikuti:
//
//	konstruksi  PP 9/2022 — 1,75% / 2,65% / 4% / 3,5% / 6% menurut kualifikasi,
//	            sama untuk Badan dan Orang Pribadi
//	PPh 21      tarif progresif Pasal 17 (5/15/25/30/35%) × 50% bruto
//	sewa        tanah/bangunan PPh 4(2) 10%; harta lain PPh 23 2%;
//	            sewa guna usaha dengan hak opsi tidak dipotong (Non PPh)
//
// Kualifikasi menengah/besar/spesialis juga tetap di bawah Pekerjaan
// Kontruksi (sheet menaruhnya di Terintegrasi; PP 9/2022 tidak).
// Tarif SMU memang klasifikasi internal, jadi teksnya mengikuti sheet.
//
// Seeder biasa memakai ON CONFLICT DO NOTHING — database yang sudah berjalan
// (lokal maupun Railway) tidak akan ikut berubah. Langkah ini yang
// menyamakannya dengan pph_seed.json:
//
//  1. Baris yang hanya BERGANTI NAMA diganti namanya di tempat, supaya
//     registrasi yang menunjuk id-nya tetap menunjuk baris yang sama.
//  2. Setiap baris di seed ditimpakan: tarif, kategori PPh, dokumen wajib.
//  3. Baris yang tidak ada di sheet dinonaktifkan — bukan dihapus, karena
//     registrasi lama masih menunjuknya dan harus tetap terbaca.
//
// Hanya sekali per database (dicatat di data_fixes). Sesudahnya superadmin
// bebas menyunting lewat layar Data Pajak tanpa ditimpa lagi setiap restart.

import (
	"database/sql"
	"log"

	"backend/internal/model"
)

const pphSheetSyncName = "pph_reference = sheet Master & Mapping Tax, tarif sesuai peraturan (2026-11)"

// Pergantian nama: kunci lama → kunci baru. Kunci = (subjek pajak, jenis
// transaksi, objek pajak, kualifikasi), sama dengan UNIQUE di tabelnya.
var pphRenames = []struct{ old, new [4]string }{
	// Kualifikasinya dulu mengulang nama objek pajaknya; di sheet kosong.
	{
		[4]string{"Supplier Khusus", "Agen Angkutan Laut", "Pengiriman Darat via Laut", "Pengiriman Darat via Laut"},
		[4]string{"Supplier Khusus", "Agen Angkutan Laut", "Pengiriman Darat via Laut", ""},
	},
	{
		[4]string{"Supplier Khusus", "Perusahaan Pelayaran Dalam Negeri", "Pengiriman Darat via Laut", "Pengiriman Darat via Laut"},
		[4]string{"Supplier Khusus", "Perusahaan Pelayaran Dalam Negeri", "Pengiriman Darat via Laut", ""},
	},
}

func syncPphReferenceToSheet(refs []model.PphReference) {
	if _, err := DB.Exec(`CREATE TABLE IF NOT EXISTS data_fixes (
		name TEXT PRIMARY KEY,
		applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`); err != nil {
		log.Printf("database: tabel data_fixes tidak bisa dibuat, penyamaan sheet pajak dilewati: %v", err)
		return
	}
	var done bool
	if err := DB.QueryRow(`SELECT EXISTS (SELECT 1 FROM data_fixes WHERE name = $1)`,
		pphSheetSyncName).Scan(&done); err != nil || done {
		return
	}

	tx, err := DB.Begin()
	if err != nil {
		log.Printf("database: penyamaan sheet pajak dilewati: %v", err)
		return
	}
	defer tx.Rollback()

	if err := applyPphSheet(tx, refs); err != nil {
		log.Printf("database: penyamaan sheet pajak GAGAL, tidak ada yang diubah: %v", err)
		return
	}
	if _, err := tx.Exec(`INSERT INTO data_fixes (name) VALUES ($1)`, pphSheetSyncName); err != nil {
		log.Printf("database: penyamaan sheet pajak dilewati: %v", err)
		return
	}
	if err := tx.Commit(); err != nil {
		log.Printf("database: penyamaan sheet pajak gagal di-commit: %v", err)
		return
	}
	log.Printf("database: pph_reference disamakan dengan pph_seed.json (sheet Master & Mapping Tax, %d baris)", len(refs))
}

func applyPphSheet(tx *sql.Tx, refs []model.PphReference) error {
	const key = `tax_category = $1 AND object_category = $2 AND object_type = $3 AND qualification = $4`

	for _, r := range pphRenames {
		if _, err := tx.Exec(`UPDATE pph_reference SET tax_category = $5, object_category = $6,
				object_type = $7, qualification = $8
			WHERE `+key+` AND NOT EXISTS (SELECT 1 FROM pph_reference
				WHERE tax_category = $5 AND object_category = $6 AND object_type = $7 AND qualification = $8)`,
			r.old[0], r.old[1], r.old[2], r.old[3], r.new[0], r.new[1], r.new[2], r.new[3]); err != nil {
			return err
		}
	}
	// Rentang bruto PPh 21 dulu memakai dua spasi sesudah ">"; di sheet satu.
	if _, err := tx.Exec(`UPDATE pph_reference p SET object_type = replace(p.object_type, '>  ', '> ')
		WHERE p.object_type LIKE '%>  %' AND NOT EXISTS (SELECT 1 FROM pph_reference q
			WHERE q.tax_category = p.tax_category AND q.object_category = p.object_category
			  AND q.object_type = replace(p.object_type, '>  ', '> ') AND q.qualification = p.qualification)`); err != nil {
		return err
	}

	if _, err := tx.Exec(`UPDATE pph_reference SET active = FALSE`); err != nil {
		return err
	}
	for _, r := range refs {
		if _, err := tx.Exec(`INSERT INTO pph_reference
				(tax_category, object_category, object_type, qualification, rate, rate_note,
				 pph_category, required_doc, requires_validity, active)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,TRUE)
			ON CONFLICT (tax_category, object_category, object_type, qualification) DO UPDATE SET
				rate = EXCLUDED.rate, rate_note = EXCLUDED.rate_note,
				pph_category = EXCLUDED.pph_category, required_doc = EXCLUDED.required_doc,
				requires_validity = EXCLUDED.requires_validity, active = TRUE`,
			r.TaxCategory, r.ObjectCategory, r.ObjectType, r.Qualification, r.Rate, r.RateNote,
			r.PphCategory, r.RequiredDoc, r.RequiresValidity); err != nil {
			return err
		}
	}
	return nil
}
