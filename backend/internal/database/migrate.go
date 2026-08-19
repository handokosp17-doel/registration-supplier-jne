package database

// Semua perubahan skema ada di sini dan dijalankan otomatis saat backend start.
// Setiap statement ditulis idempotent (IF NOT EXISTS / IF EXISTS) supaya aman
// dijalankan berulang pada database yang sudah berisi data.

import "log"

// Migrate menjalankan seluruh migrasi secara berurutan.
func Migrate() {
	steps := []struct {
		name string
		sql  string
	}{
		{"akun", schemaAccounts},
		{"referensi pajak", schemaPphReference},
		{"registrasi vendor", schemaVendors},
		{"dokumen & kontak", schemaDocumentsContacts},
		{"alur persetujuan", schemaApproval},
		{"ringkasan harian", schemaDigest},
	}
	for _, s := range steps {
		if _, err := DB.Exec(s.sql); err != nil {
			log.Fatalf("migrasi %q gagal: %v", s.name, err)
		}
	}
	backfill()
	log.Println("database: migrasi selesai")
}

// ---------- Akun ----------

const schemaAccounts = `
-- Akun internal JNE: admin & reviewer. Role menentukan stage review mana yang boleh diisi.
CREATE TABLE IF NOT EXISTS admin_users (
	id SERIAL PRIMARY KEY,
	username TEXT UNIQUE NOT NULL,
	password_hash TEXT NOT NULL,
	role TEXT NOT NULL DEFAULT 'admin',
	created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Alamat tujuan ringkasan harian. Bukan kredensial, jadi boleh diperbarui
-- otomatis dari STAFF_EMAILS setiap backend start.
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT '';

-- Akun supplier. Bisa dibuat lewat pendaftaran email+password maupun login Google.
CREATE TABLE IF NOT EXISTS vendor_users (
	id SERIAL PRIMARY KEY,
	google_sub TEXT UNIQUE,
	email TEXT UNIQUE NOT NULL,
	name TEXT NOT NULL DEFAULT '',
	picture TEXT NOT NULL DEFAULT '',
	created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	last_login_at TIMESTAMPTZ
);

-- Kolom untuk akun email+password. Dibuat terpisah agar database lama ikut ter-upgrade.
ALTER TABLE vendor_users ADD COLUMN IF NOT EXISTS password_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE vendor_users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;
-- verify_token menyimpan kode aktivasi 6 digit yang dikirim lewat email.
ALTER TABLE vendor_users ADD COLUMN IF NOT EXISTS verify_token TEXT;
ALTER TABLE vendor_users ADD COLUMN IF NOT EXISTS verify_expires_at TIMESTAMPTZ;
-- Jumlah kode salah yang sudah dicoba. Kode 6 digit hanya punya sejuta
-- kemungkinan, jadi percobaan harus dibatasi.
ALTER TABLE vendor_users ADD COLUMN IF NOT EXISTS verify_attempts INT NOT NULL DEFAULT 0;
ALTER TABLE vendor_users ADD COLUMN IF NOT EXISTS reset_token TEXT;
ALTER TABLE vendor_users ADD COLUMN IF NOT EXISTS reset_expires_at TIMESTAMPTZ;

-- google_sub kini boleh NULL (akun email+password tidak punya). Postgres mengizinkan
-- banyak NULL pada kolom UNIQUE, jadi constraint uniknya tetap berlaku.
ALTER TABLE vendor_users ALTER COLUMN google_sub DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_vendor_users_verify ON vendor_users(verify_token);
CREATE INDEX IF NOT EXISTS idx_vendor_users_reset ON vendor_users(reset_token);`

// ---------- Referensi pajak ----------

const schemaPphReference = `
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
);`

// ---------- Registrasi vendor ----------

const schemaVendors = `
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

ALTER TABLE vendors ADD COLUMN IF NOT EXISTS primary_contact TEXT NOT NULL DEFAULT '';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS fax TEXT NOT NULL DEFAULT '';

-- Kolom master-only: tidak ada di form registrasi, diisi manual saat staging ke ERP.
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

CREATE TABLE IF NOT EXISTS vendor_tax_mappings (
	id SERIAL PRIMARY KEY,
	vendor_id INT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
	pph_reference_id INT NOT NULL REFERENCES pph_reference(id),
	kode_boq TEXT NOT NULL DEFAULT '',
	is_default BOOLEAN NOT NULL DEFAULT FALSE
);

-- Validitas dokumen dipindah dari tax mapping ke level dokumen.
ALTER TABLE vendor_tax_mappings DROP COLUMN IF EXISTS doc_valid_from;
ALTER TABLE vendor_tax_mappings DROP COLUMN IF EXISTS doc_valid_to;`

// ---------- Dokumen & kontak ----------

const schemaDocumentsContacts = `
CREATE TABLE IF NOT EXISTS vendor_documents (
	id SERIAL PRIMARY KEY,
	vendor_id INT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
	doc_type TEXT NOT NULL,
	file_name TEXT NOT NULL,
	stored_name TEXT NOT NULL,
	uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE vendor_documents ADD COLUMN IF NOT EXISTS valid_from DATE;
ALTER TABLE vendor_documents ADD COLUMN IF NOT EXISTS valid_to DATE;
-- Nomor identitas dokumen (NPWP, NIK, NIB, Nomor Akta, Nomor Sertifikat SBU, NTPN, dll.)
ALTER TABLE vendor_documents ADD COLUMN IF NOT EXISTS doc_number TEXT NOT NULL DEFAULT '';
-- Dokumen bisa terikat ke satu objek pajak (Surat PKS / Penawaran Harga per Kode BOQ).
-- NULL = dokumen level vendor (NPWP, KTP, dll.)
ALTER TABLE vendor_documents ADD COLUMN IF NOT EXISTS mapping_id INT
	REFERENCES vendor_tax_mappings(id) ON DELETE CASCADE;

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

// ---------- Alur persetujuan ----------

const schemaApproval = `
-- Status registrasi: draft | submitted | approved | rejected
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'submitted';
-- Stage review yang sedang berjalan (0 = role pertama)
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS review_stage INT NOT NULL DEFAULT 0;
-- Pemilik registrasi. NULL = data lama yang dibuat sebelum ada akun supplier.
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS owner_user_id INT
	REFERENCES vendor_users(id) ON DELETE SET NULL;
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ;
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
-- Berapa kali supplier mengirim ulang setelah diminta perbaikan.
-- 0 = kiriman pertama. Dipakai reviewer untuk tahu ini putaran keberapa.
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS revision INT NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_vendors_owner ON vendors(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_vendors_status ON vendors(status, review_stage);

-- Satu baris = keputusan satu role terhadap satu field.
-- Kolom stage menyimpan indeks role di REVIEW_STAGES agar nilainya stabil;
-- kolom role menyimpan namanya untuk keperluan tampilan.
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
CREATE INDEX IF NOT EXISTS idx_field_reviews_vendor ON vendor_field_reviews(vendor_id, stage);

-- Penanda satu role sudah menyelesaikan bagiannya untuk satu registrasi.
-- Verifikasi berjalan paralel, jadi tabel inilah yang menentukan kapan seluruh
-- proses dianggap selesai: ketika jumlah barisnya sama dengan jumlah role aktif.
CREATE TABLE IF NOT EXISTS vendor_review_signoffs (
	id SERIAL PRIMARY KEY,
	vendor_id INT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
	role TEXT NOT NULL,
	reviewer TEXT NOT NULL DEFAULT '',
	has_rejection BOOLEAN NOT NULL DEFAULT FALSE,
	signed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	UNIQUE (vendor_id, role)
);
CREATE INDEX IF NOT EXISTS idx_signoffs_vendor ON vendor_review_signoffs(vendor_id);`

// ---------- Ringkasan harian ----------

const schemaDigest = `
-- Penanda ringkasan harian yang sudah terkirim.
--
-- Kunci primernya tanggal, jadi restart backend berapa kali pun pada hari yang
-- sama tidak akan mengirim ringkasan dua kali ke tim internal.
CREATE TABLE IF NOT EXISTS daily_digest_log (
	digest_date DATE PRIMARY KEY,
	sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	registrations INT NOT NULL DEFAULT 0,
	recipients INT NOT NULL DEFAULT 0
);`

// backfill memperbaiki data lama. Gagal di sini tidak fatal — hanya dicatat,
// karena kolom sumbernya mungkin memang sudah tidak ada.
func backfill() {
	steps := []struct {
		desc string
		sql  string
	}{
		{"issued_date lama menjadi valid_from",
			`UPDATE vendor_documents SET valid_from = issued_date
			 WHERE valid_from IS NULL AND issued_date IS NOT NULL`},
		{"membuang kolom issued_date",
			`ALTER TABLE vendor_documents DROP COLUMN IF EXISTS issued_date`},
		{"pemisah dokumen wajib memakai koma",
			`UPDATE pph_reference SET required_doc = replace(required_doc, ' + ', ', ')`},
		{"submitted_at data lama diisi dari created_at",
			`UPDATE vendors SET submitted_at = created_at WHERE submitted_at IS NULL`},
	}
	for _, s := range steps {
		if _, err := DB.Exec(s.sql); err != nil {
			log.Printf("database: backfill %q dilewati: %v", s.desc, err)
		}
	}
}
