package main

import (
	"database/sql"
	_ "embed"
	"encoding/json"
	"log"
	"os"
	"time"

	_ "github.com/lib/pq"
)

//go:embed pph_seed.json
var pphSeedJSON []byte

var db *sql.DB

func connectDB() {
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		dsn = "postgres://admin:secretpassword@localhost:5432/mydatabase?sslmode=disable"
	}

	var err error
	for i := 0; i < 30; i++ {
		db, err = sql.Open("postgres", dsn)
		if err == nil {
			err = db.Ping()
		}
		if err == nil {
			log.Println("Database connected")
			return
		}
		log.Printf("Waiting for database... (%v)", err)
		time.Sleep(2 * time.Second)
	}
	log.Fatalf("Could not connect to database: %v", err)
}

func migrate() {
	schema := `
	CREATE TABLE IF NOT EXISTS pph_reference (
		id SERIAL PRIMARY KEY,
		tax_category TEXT NOT NULL,
		object_category TEXT NOT NULL,
		object_type TEXT NOT NULL,
		qualification TEXT NOT NULL DEFAULT '',
		rate DOUBLE PRECISION,
		rate_note TEXT NOT NULL DEFAULT '',
		pph_category TEXT NOT NULL DEFAULT '',
		required_doc TEXT NOT NULL DEFAULT '',
		requires_validity BOOLEAN NOT NULL DEFAULT FALSE,
		UNIQUE (tax_category, object_category, object_type, qualification)
	);

	CREATE TABLE IF NOT EXISTS vendors (
		id SERIAL PRIMARY KEY,
		registration_no TEXT UNIQUE NOT NULL DEFAULT '',
		vendor_name TEXT NOT NULL,
		record_type TEXT NOT NULL DEFAULT '',
		vendor_tax_category TEXT NOT NULL DEFAULT '',
		address_type TEXT NOT NULL DEFAULT '',
		address TEXT NOT NULL DEFAULT '',
		province TEXT NOT NULL DEFAULT '',
		city TEXT NOT NULL DEFAULT '',
		postal_code TEXT NOT NULL DEFAULT '',
		contact_name TEXT NOT NULL DEFAULT '',
		contact_type TEXT NOT NULL DEFAULT '',
		email TEXT NOT NULL DEFAULT '',
		phone TEXT NOT NULL DEFAULT '',
		mobile TEXT NOT NULL DEFAULT '',
		npwp_name TEXT NOT NULL DEFAULT '',
		npwp_address TEXT NOT NULL DEFAULT '',
		npwp_nitku TEXT NOT NULL DEFAULT '',
		pkp_status TEXT NOT NULL DEFAULT '',
		payment_method TEXT NOT NULL DEFAULT '',
		bank_name TEXT NOT NULL DEFAULT '',
		bank_account_name TEXT NOT NULL DEFAULT '',
		bank_account_number TEXT NOT NULL DEFAULT '',
		bank_currency TEXT NOT NULL DEFAULT '',
		created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	);

	CREATE TABLE IF NOT EXISTS vendor_tax_mappings (
		id SERIAL PRIMARY KEY,
		vendor_id INT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
		pph_reference_id INT NOT NULL REFERENCES pph_reference(id),
		kode_boq TEXT NOT NULL DEFAULT '',
		is_default BOOLEAN NOT NULL DEFAULT FALSE
	);

	ALTER TABLE vendors ADD COLUMN IF NOT EXISTS primary_contact TEXT NOT NULL DEFAULT '';
	ALTER TABLE vendors ADD COLUMN IF NOT EXISTS fax TEXT NOT NULL DEFAULT '';

	-- Kolom master-only: tidak ada di form registrasi, diisi manual di master data (mis. saat staging ERP)
	ALTER TABLE vendors ADD COLUMN IF NOT EXISTS vendor_code TEXT NOT NULL DEFAULT '';
	ALTER TABLE vendors ADD COLUMN IF NOT EXISTS vendor_group TEXT NOT NULL DEFAULT '';
	ALTER TABLE vendors ADD COLUMN IF NOT EXISTS business_relationship TEXT NOT NULL DEFAULT '';
	ALTER TABLE vendors ADD COLUMN IF NOT EXISTS business_unit TEXT NOT NULL DEFAULT '';
	ALTER TABLE vendors ADD COLUMN IF NOT EXISTS sales_tax_group TEXT NOT NULL DEFAULT '';
	ALTER TABLE vendors ADD COLUMN IF NOT EXISTS payment_terms TEXT NOT NULL DEFAULT '';
	ALTER TABLE vendors ADD COLUMN IF NOT EXISTS pay_group TEXT NOT NULL DEFAULT '';
	ALTER TABLE vendors ADD COLUMN IF NOT EXISTS bank_group TEXT NOT NULL DEFAULT '';
	ALTER TABLE vendors ADD COLUMN IF NOT EXISTS bank_description TEXT NOT NULL DEFAULT '';
	ALTER TABLE vendors ADD COLUMN IF NOT EXISTS bank_code TEXT NOT NULL DEFAULT '';

	CREATE TABLE IF NOT EXISTS vendor_documents (
		id SERIAL PRIMARY KEY,
		vendor_id INT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
		doc_type TEXT NOT NULL,
		file_name TEXT NOT NULL,
		stored_name TEXT NOT NULL,
		uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now()
	);

	CREATE TABLE IF NOT EXISTS vendor_contacts (
		id SERIAL PRIMARY KEY,
		vendor_id INT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
		name TEXT NOT NULL DEFAULT '',
		contact_type TEXT NOT NULL DEFAULT '',
		email TEXT NOT NULL DEFAULT '',
		phone TEXT NOT NULL DEFAULT '',
		sort_order INT NOT NULL DEFAULT 0
	);

	ALTER TABLE vendor_contacts ADD COLUMN IF NOT EXISTS phone2 TEXT NOT NULL DEFAULT '';`

	if _, err := db.Exec(schema); err != nil {
		log.Fatalf("Migration failed: %v", err)
	}

	// Validitas dokumen (Required Document/Valid From/Valid To) dipindah dari tax mapping
	// ke level dokumen (master): setiap dokumen yang diupload punya rentang berlakunya sendiri.
	if _, err := db.Exec(`ALTER TABLE vendor_tax_mappings DROP COLUMN IF EXISTS doc_valid_from`); err != nil {
		log.Printf("drop doc_valid_from skipped: %v", err)
	}
	if _, err := db.Exec(`ALTER TABLE vendor_tax_mappings DROP COLUMN IF EXISTS doc_valid_to`); err != nil {
		log.Printf("drop doc_valid_to skipped: %v", err)
	}
	if _, err := db.Exec(`ALTER TABLE vendor_documents ADD COLUMN IF NOT EXISTS valid_from DATE`); err != nil {
		log.Fatalf("add valid_from failed: %v", err)
	}
	if _, err := db.Exec(`ALTER TABLE vendor_documents ADD COLUMN IF NOT EXISTS valid_to DATE`); err != nil {
		log.Fatalf("add valid_to failed: %v", err)
	}
	// issued_date lama dipindahkan maknanya jadi valid_from lalu kolomnya dibuang
	if _, err := db.Exec(`UPDATE vendor_documents SET valid_from = issued_date WHERE valid_from IS NULL AND issued_date IS NOT NULL`); err != nil {
		log.Printf("issued_date backfill skipped: %v", err)
	}
	if _, err := db.Exec(`ALTER TABLE vendor_documents DROP COLUMN IF EXISTS issued_date`); err != nil {
		log.Printf("drop issued_date skipped: %v", err)
	}

	// Dokumen bisa terikat ke satu tax mapping (per Kode BOQ): Surat PKS / Surat Penawaran Harga.
	// NULL = dokumen level vendor (NPWP, KTP, dll.)
	if _, err := db.Exec(`ALTER TABLE vendor_documents ADD COLUMN IF NOT EXISTS mapping_id INT REFERENCES vendor_tax_mappings(id) ON DELETE CASCADE`); err != nil {
		log.Fatalf("add mapping_id failed: %v", err)
	}

	// Nomor identitas/registrasi dokumen (mis. NPWP 15/16 digit, NIK 16 digit, NIB 13 digit,
	// Nomor Akta/SK Kemenkumham, Nomor Sertifikat SBU, Nomor Surat KET/SKB dari KPP, NTPN, dll.)
	if _, err := db.Exec(`ALTER TABLE vendor_documents ADD COLUMN IF NOT EXISTS doc_number TEXT NOT NULL DEFAULT ''`); err != nil {
		log.Fatalf("add doc_number failed: %v", err)
	}

	// Perbaikan data: pemisah dokumen wajib pakai koma, bukan " + " (untuk DB yang sudah terlanjur di-seed)
	if _, err := db.Exec(`UPDATE pph_reference SET required_doc = replace(required_doc, ' + ', ', ')`); err != nil {
		log.Printf("required_doc fix skipped: %v", err)
	}

	migrateApproval()
	log.Println("Migration OK")
}

// migrateApproval menambahkan kolom & tabel untuk alur persetujuan bertahap
// (lihat review.go). Dipisah agar mudah dibaca dan aman dijalankan berulang.
func migrateApproval() {
	schema := `
	-- Status registrasi: draft | submitted | approved | rejected
	ALTER TABLE vendors ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'submitted';
	-- Stage review yang sedang berjalan (0 = role pertama)
	ALTER TABLE vendors ADD COLUMN IF NOT EXISTS review_stage INT NOT NULL DEFAULT 0;
	-- Pemilik registrasi (akun supplier yang login lewat Google). NULL = data lama/registrasi tanpa akun.
	ALTER TABLE vendors ADD COLUMN IF NOT EXISTS owner_user_id INT REFERENCES vendor_users(id) ON DELETE SET NULL;
	ALTER TABLE vendors ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ;
	ALTER TABLE vendors ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

	CREATE INDEX IF NOT EXISTS idx_vendors_owner ON vendors(owner_user_id);
	CREATE INDEX IF NOT EXISTS idx_vendors_status ON vendors(status, review_stage);

	-- Satu baris = keputusan satu stage terhadap satu field.
	CREATE TABLE IF NOT EXISTS vendor_field_reviews (
		id SERIAL PRIMARY KEY,
		vendor_id INT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
		stage INT NOT NULL DEFAULT 0,
		role TEXT NOT NULL DEFAULT '',
		field_key TEXT NOT NULL,
		status TEXT NOT NULL,
		note TEXT NOT NULL DEFAULT '',
		reviewer TEXT NOT NULL DEFAULT '',
		updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
		UNIQUE (vendor_id, stage, field_key)
	);
	CREATE INDEX IF NOT EXISTS idx_field_reviews_vendor ON vendor_field_reviews(vendor_id, stage);`

	if _, err := db.Exec(schema); err != nil {
		log.Fatalf("Approval migration failed: %v", err)
	}

	// submitted_at untuk data lama diisi dari created_at supaya urutan antrean review masuk akal.
	if _, err := db.Exec(`UPDATE vendors SET submitted_at = created_at WHERE submitted_at IS NULL`); err != nil {
		log.Printf("backfill submitted_at skipped: %v", err)
	}
}

func seedPphReference() {
	// Struktur lama Orang Pribadi (grup "Honorarium & Imbalan"/"Payroll") diganti:
	// Kategori Objek Pajak = nama imbalannya langsung, Jenis PPh = bracket tarif.
	// Hapus baris berstruktur lama bila belum dipakai mapping vendor.
	if _, err := db.Exec(`DELETE FROM pph_reference p
		WHERE p.tax_category = 'Orang Pribadi'
		  AND p.object_category IN ('Honorarium & Imbalan', 'Payroll')
		  AND NOT EXISTS (SELECT 1 FROM vendor_tax_mappings m WHERE m.pph_reference_id = p.id)`); err != nil {
		log.Printf("cleanup struktur lama Orang Pribadi skipped: %v", err)
	}

	var refs []PphReference
	if err := json.Unmarshal(pphSeedJSON, &refs); err != nil {
		log.Fatalf("Cannot parse pph_seed.json: %v", err)
	}

	tx, err := db.Begin()
	if err != nil {
		log.Fatalf("Seed tx failed: %v", err)
	}
	// Idempotent: baris yang sudah ada dilewati, baris baru di pph_seed.json
	// otomatis masuk saat backend restart (tanpa perlu reset database).
	stmt, err := tx.Prepare(`INSERT INTO pph_reference
		(tax_category, object_category, object_type, qualification, rate, rate_note, pph_category, required_doc, requires_validity)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
		ON CONFLICT (tax_category, object_category, object_type, qualification) DO NOTHING`)
	if err != nil {
		log.Fatalf("Seed prepare failed: %v", err)
	}
	defer stmt.Close()

	inserted := int64(0)
	for _, r := range refs {
		res, err := stmt.Exec(r.TaxCategory, r.ObjectCategory, r.ObjectType, r.Qualification,
			r.Rate, r.RateNote, r.PphCategory, r.RequiredDoc, r.RequiresValidity)
		if err != nil {
			tx.Rollback()
			log.Fatalf("Seed insert failed: %v", err)
		}
		if n, _ := res.RowsAffected(); n > 0 {
			inserted += n
		}
	}
	if err := tx.Commit(); err != nil {
		log.Fatalf("Seed commit failed: %v", err)
	}
	log.Printf("pph_reference seed: %d baris baru (total di file: %d)", inserted, len(refs))
}
