package database

// Seed data referensi PPh dari pph_seed.json.
// Bersifat idempotent: baris yang sudah ada dilewati, baris baru di file JSON
// otomatis masuk saat backend restart — tidak perlu reset database.

import (
	_ "embed"
	"encoding/json"
	"log"

	"backend/internal/model"
)

//go:embed pph_seed.json
var pphSeedJSON []byte

func SeedPphReference() {
	cleanupLegacyIndividualRows()

	var refs []model.PphReference
	if err := json.Unmarshal(pphSeedJSON, &refs); err != nil {
		log.Fatalf("seed: pph_seed.json tidak bisa dibaca: %v", err)
	}

	tx, err := DB.Begin()
	if err != nil {
		log.Fatalf("seed: gagal memulai transaksi: %v", err)
	}
	defer tx.Rollback()

	stmt, err := tx.Prepare(`INSERT INTO pph_reference
		(tax_category, object_category, object_type, qualification, rate, rate_note,
		 pph_category, required_doc, requires_validity)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
		ON CONFLICT (tax_category, object_category, object_type, qualification) DO NOTHING`)
	if err != nil {
		log.Fatalf("seed: gagal menyiapkan statement: %v", err)
	}
	defer stmt.Close()

	inserted := int64(0)
	for _, r := range refs {
		res, err := stmt.Exec(r.TaxCategory, r.ObjectCategory, r.ObjectType, r.Qualification,
			r.Rate, r.RateNote, r.PphCategory, r.RequiredDoc, r.RequiresValidity)
		if err != nil {
			log.Fatalf("seed: gagal menyisipkan referensi PPh: %v", err)
		}
		if n, _ := res.RowsAffected(); n > 0 {
			inserted += n
		}
	}
	if err := tx.Commit(); err != nil {
		log.Fatalf("seed: gagal commit: %v", err)
	}
	log.Printf("database: seed pph_reference — %d baris baru (total di file: %d)", inserted, len(refs))
}

// cleanupLegacyIndividualRows membuang struktur lama "Orang Pribadi"
// (grup Honorarium & Imbalan / Payroll) yang sudah diganti: Kategori Objek Pajak
// kini berisi nama imbalannya langsung dan Jenis PPh berisi bracket tarif.
// Baris yang sudah dipakai mapping vendor tidak disentuh.
func cleanupLegacyIndividualRows() {
	_, err := DB.Exec(`DELETE FROM pph_reference p
		WHERE p.tax_category = 'Orang Pribadi'
		  AND p.object_category IN ('Honorarium & Imbalan', 'Payroll')
		  AND NOT EXISTS (SELECT 1 FROM vendor_tax_mappings m WHERE m.pph_reference_id = p.id)`)
	if err != nil {
		log.Printf("database: pembersihan struktur lama Orang Pribadi dilewati: %v", err)
	}
}
