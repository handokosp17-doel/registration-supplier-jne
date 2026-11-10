package database

// Penyamaan sekali jalan pph_reference & special_provisions dengan berkas
// "Masterfile PPh - Input BOQ Code.xlsx" (2026-11).
//
// Masterfile itu menambahkan satu kolom yang sebelumnya tidak ada di mana pun:
// Kode Pajak dalam BOQ — kode bukti potong per objek pajak. Selain itu ia
// memberi tarif dan Kategori PPh untuk baris Tarif SMU Supplier/Airlines yang
// sebelumnya "Klasifikasi Internal Manual". Baris objek pajaknya sendiri sama
// persis dengan pph_seed.json, jadi tidak ada baris yang ditambah, diganti
// nama, atau dinonaktifkan di sini.
//
// Yang ditimpakan ke setiap baris seed: tarif, catatan tarif, Kategori PPh,
// dan contoh kode_boq. Dokumen wajib dan status aktif tidak
// disentuh. Kode Sertifikat Khusus ikut diisi menurut kode-nya; baris
// "UMKM (setor sendiri)" yang baru dibuat oleh SeedSpecialProvisions.
//
// Hanya sekali per database (dicatat di data_fixes), supaya suntingan
// superadmin sesudahnya tidak ditimpa lagi setiap restart.

import (
	"database/sql"
	"encoding/json"
	"log"

	"backend/internal/model"
)

const pphBoqSyncName = "pph_reference = Masterfile PPh - Input BOQ Code (2026-11-10)"

func syncPphReferenceToBoqMasterfile(refs []model.PphReference) {
	if _, err := DB.Exec(`CREATE TABLE IF NOT EXISTS data_fixes (
		name TEXT PRIMARY KEY,
		applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`); err != nil {
		log.Printf("database: tabel data_fixes tidak bisa dibuat, penyamaan masterfile BOQ dilewati: %v", err)
		return
	}
	var done bool
	if err := DB.QueryRow(`SELECT EXISTS (SELECT 1 FROM data_fixes WHERE name = $1)`,
		pphBoqSyncName).Scan(&done); err != nil || done {
		return
	}

	var provs []model.SpecialProvision
	if err := json.Unmarshal(provisionSeedJSON, &provs); err != nil {
		log.Printf("database: penyamaan masterfile BOQ dilewati, provision_seed.json tidak terbaca: %v", err)
		return
	}

	tx, err := DB.Begin()
	if err != nil {
		log.Printf("database: penyamaan masterfile BOQ dilewati: %v", err)
		return
	}
	defer tx.Rollback()

	if err := applyBoqMasterfile(tx, refs, provs); err != nil {
		log.Printf("database: penyamaan masterfile BOQ GAGAL, tidak ada yang diubah: %v", err)
		return
	}
	if _, err := tx.Exec(`INSERT INTO data_fixes (name) VALUES ($1)`, pphBoqSyncName); err != nil {
		log.Printf("database: penyamaan masterfile BOQ dilewati: %v", err)
		return
	}
	if err := tx.Commit(); err != nil {
		log.Printf("database: penyamaan masterfile BOQ gagal di-commit: %v", err)
		return
	}
	log.Printf("database: pph_reference disamakan dengan Masterfile PPh - Input BOQ Code (%d baris)", len(refs))
}

func applyBoqMasterfile(tx *sql.Tx, refs []model.PphReference, provs []model.SpecialProvision) error {
	for _, r := range refs {
		if _, err := tx.Exec(`UPDATE pph_reference
			SET rate = $5, rate_note = $6, pph_category = $7, kode_boq = $8
			WHERE tax_category = $1 AND object_category = $2 AND object_type = $3 AND qualification = $4`,
			r.TaxCategory, r.ObjectCategory, r.ObjectType, r.Qualification,
			r.Rate, r.RateNote, r.PphCategory, r.KodeBoq); err != nil {
			return err
		}
	}
	for _, p := range provs {
		if _, err := tx.Exec(`UPDATE special_provisions SET kode_boq = $2 WHERE code = $1`,
			p.Code, p.KodeBoq); err != nil {
			return err
		}
	}
	return nil
}
