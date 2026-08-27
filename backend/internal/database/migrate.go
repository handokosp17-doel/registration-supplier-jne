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
		{"perubahan data setelah disetujui", schemaEditRequests},
		{"ringkasan harian", schemaDigest},
		{"antrean email", schemaEmailOutbox},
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

-- Kecamatan & kelurahan. Sejak awal keduanya diisi dan divalidasi di form
-- registrasi, tetapi tidak punya kolom sehingga nilainya terbuang saat disimpan.
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS district TEXT NOT NULL DEFAULT '';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS village TEXT NOT NULL DEFAULT '';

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
	-- Nama dipecah dua sejak nama depan dan belakang perlu dibedakan saat
	-- staging ke ERP. Kolom "name" tetap ada sebagai gabungan keduanya.
	first_name TEXT NOT NULL DEFAULT '',
	last_name TEXT NOT NULL DEFAULT '',
	name TEXT NOT NULL DEFAULT '',
	contact_type TEXT NOT NULL DEFAULT '',
	email TEXT NOT NULL DEFAULT '',
	phone TEXT NOT NULL DEFAULT '',
	sort_order INT NOT NULL DEFAULT 0
);

ALTER TABLE vendor_contacts ADD COLUMN IF NOT EXISTS phone2 TEXT NOT NULL DEFAULT '';
ALTER TABLE vendor_contacts ADD COLUMN IF NOT EXISTS first_name TEXT NOT NULL DEFAULT '';
ALTER TABLE vendor_contacts ADD COLUMN IF NOT EXISTS last_name TEXT NOT NULL DEFAULT '';

-- Isi lama dipecah sekali: kata pertama jadi nama depan, sisanya nama belakang.
-- Hanya menyentuh baris yang belum pernah dipecah, jadi aman dijalankan ulang.
UPDATE vendor_contacts
SET first_name = split_part(name, ' ', 1),
    last_name  = ltrim(substr(name, length(split_part(name, ' ', 1)) + 1))
WHERE first_name = '' AND name <> '';`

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

// ---------- Perubahan data setelah disetujui ----------

const schemaEditRequests = `
-- Field yang sedang terbuka untuk diedit supplier.
--
-- Tabel ini yang menentukan boleh-tidaknya sebuah field disentuh, menggantikan
-- kesimpulan lama "boleh diedit selama keputusannya masih ditolak". Isinya
-- bertahan sampai registrasi dikirim ulang, sehingga supplier boleh menyimpan
-- berkali-kali tanpa kehilangan akses ke kolom yang sama.
CREATE TABLE IF NOT EXISTS vendor_edit_unlocks (
	vendor_id INT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
	field_key TEXT NOT NULL,
	-- rejected | requested | block
	reason TEXT NOT NULL DEFAULT 'rejected',
	request_id INT,
	-- touched = supplier sudah meninjau field ini pada putaran perbaikan ini.
	-- Registrasi tidak boleh dikirim selama masih ada yang belum ditinjau; inilah
	-- yang mencegah kota berubah sementara kode posnya tertinggal.
	touched BOOLEAN NOT NULL DEFAULT FALSE,
	created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	PRIMARY KEY (vendor_id, field_key)
);
ALTER TABLE vendor_edit_unlocks ADD COLUMN IF NOT EXISTS touched BOOLEAN NOT NULL DEFAULT FALSE;

-- Permintaan supplier untuk mengubah data yang sudah disetujui.
--
-- Hanya Procurement yang memutuskan. Supplier boleh mengajukan lagi tanpa batas
-- bila permintaannya ditolak.
CREATE TABLE IF NOT EXISTS vendor_edit_requests (
	id SERIAL PRIMARY KEY,
	vendor_id INT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
	requested_by INT REFERENCES vendor_users(id) ON DELETE SET NULL,
	reason TEXT NOT NULL DEFAULT '',
	-- pending | approved | rejected | applied
	status TEXT NOT NULL DEFAULT 'pending',
	decided_by TEXT NOT NULL DEFAULT '',
	decision_note TEXT NOT NULL DEFAULT '',
	decided_at TIMESTAMPTZ,
	applied_at TIMESTAMPTZ,
	created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_edit_requests_vendor ON vendor_edit_requests(vendor_id, status);
CREATE INDEX IF NOT EXISTS idx_edit_requests_status ON vendor_edit_requests(status);

-- Field yang diminta pada satu permintaan, beserta nilai usulannya.
--
-- requested = false berarti field ini ikut karena satu blok dengan yang diminta.
--
-- Sejak pengajuan disatukan menjadi satu langkah, supplier langsung mengisi
-- nilai barunya di sini. Nilainya belum menyentuh data asli — baru diterapkan
-- kalau Procurement menyetujui, sehingga data yang berlaku tetap utuh selama
-- permintaannya masih dipertimbangkan.
CREATE TABLE IF NOT EXISTS vendor_edit_request_fields (
	request_id INT NOT NULL REFERENCES vendor_edit_requests(id) ON DELETE CASCADE,
	field_key TEXT NOT NULL,
	requested BOOLEAN NOT NULL DEFAULT TRUE,
	PRIMARY KEY (request_id, field_key)
);

ALTER TABLE vendor_edit_request_fields ADD COLUMN IF NOT EXISTS old_value TEXT NOT NULL DEFAULT '';
ALTER TABLE vendor_edit_request_fields ADD COLUMN IF NOT EXISTS new_value TEXT NOT NULL DEFAULT '';
-- Berkas pengganti untuk field dokumen. Disimpan di direktori unggahan sejak
-- diajukan, tetapi belum menggantikan berkas yang berlaku; kalau permintaannya
-- ditolak, berkas ini dihapus.
ALTER TABLE vendor_edit_request_fields ADD COLUMN IF NOT EXISTS new_file_name TEXT NOT NULL DEFAULT '';
ALTER TABLE vendor_edit_request_fields ADD COLUMN IF NOT EXISTS new_stored_name TEXT NOT NULL DEFAULT '';

-- Alasan disimpan PER DATA, bukan satu untuk seluruh permintaan.
--
-- Satu permintaan bisa memuat hal-hal yang tidak berhubungan — pindah kantor
-- sekaligus ganti bank. Satu kotak alasan memaksa keduanya dijelaskan dalam
-- satu kalimat, dan Procurement kehilangan dasar untuk menilai masing-masing.
-- Anggota satu blok berbagi alasan yang sama karena memang satu peristiwa.
ALTER TABLE vendor_edit_request_fields ADD COLUMN IF NOT EXISTS reason TEXT NOT NULL DEFAULT '';
-- group_key = id blok (mis. "alamat") atau key datanya sendiri bila berdiri
-- sendiri. Dipakai untuk mengelompokkan kembali saat ditampilkan.
ALTER TABLE vendor_edit_request_fields ADD COLUMN IF NOT EXISTS group_key TEXT NOT NULL DEFAULT '';

-- Hanya boleh ada satu permintaan yang MENUNGGU KEPUTUSAN per registrasi, supaya
-- Procurement tidak menerima antrean permintaan kembar dari supplier yang sama.
--
-- Indeks lama ikut menghitung status 'approved' sebagai "menggantung", karena
-- dulu disetujui berarti "field dibuka, supplier belum mengirim". Sejak alurnya
-- disatukan, disetujui berarti perubahannya sudah diterapkan dan selesai — jadi
-- aturan lama membuat supplier tidak pernah bisa mengajukan permintaan kedua.
DROP INDEX IF EXISTS idx_edit_requests_one_open;

CREATE UNIQUE INDEX IF NOT EXISTS idx_edit_requests_one_pending
	ON vendor_edit_requests(vendor_id)
	WHERE status = 'pending';

-- Riwayat perubahan satu registrasi.
--
-- Isinya dua macam baris:
--
--	field — nilai sebuah data berubah, lengkap dengan isi lama dan barunya
--	event — tonggak alur, mis. dikirim ulang atau permintaan ubah disetujui
--
-- Hanya perubahan yang benar-benar mengubah nilai yang dicatat. Supplier yang
-- menekan "sudah sesuai" tanpa mengganti apa pun tidak menghasilkan baris,
-- supaya riwayatnya tetap bisa dibaca.
CREATE TABLE IF NOT EXISTS vendor_change_log (
	id SERIAL PRIMARY KEY,
	vendor_id INT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
	revision INT NOT NULL DEFAULT 0,
	kind TEXT NOT NULL DEFAULT 'field',
	field_key TEXT NOT NULL DEFAULT '',
	label TEXT NOT NULL DEFAULT '',
	old_value TEXT NOT NULL DEFAULT '',
	new_value TEXT NOT NULL DEFAULT '',
	note TEXT NOT NULL DEFAULT '',
	actor TEXT NOT NULL DEFAULT '',
	created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_change_log_vendor ON vendor_change_log(vendor_id, id DESC);`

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

// ---------- Antrean email ----------

const schemaEmailOutbox = `
-- Antrean email keluar.
--
-- Sebelumnya email dikirim langsung di goroutine: kalau SMTP sedang tidak bisa
-- dihubungi, kegagalannya berakhir sebagai satu baris log dan email itu hilang
-- selamanya. Yang hilang bukan hal sepele — kode aktivasi akun, tautan reset
-- password, pemberitahuan bahwa registrasi perlu diperbaiki. Supplier yang
-- menunggu email yang tidak pernah datang tidak punya cara tahu apa yang
-- terjadi, dan tidak ada seorang pun di JNE yang tahu ia sedang menunggu.
--
-- Sekarang setiap email menjadi baris di sini lebih dulu, baru dikirim. Antrean
-- yang tersimpan di database berarti backend boleh mati kapan saja: yang belum
-- terkirim masih ada saat ia menyala lagi.
CREATE TABLE IF NOT EXISTS email_outbox (
	id SERIAL PRIMARY KEY,
	recipient TEXT NOT NULL,
	subject TEXT NOT NULL DEFAULT '',
	body TEXT NOT NULL DEFAULT '',
	-- pending → sent, atau pending → failed setelah percobaan habis.
	status TEXT NOT NULL DEFAULT 'pending',
	attempts INT NOT NULL DEFAULT 0,
	last_error TEXT NOT NULL DEFAULT '',
	-- Waktu paling awal boleh dicoba lagi; inilah jeda menaik antar percobaan.
	next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	sent_at TIMESTAMPTZ
);

-- Pekerja hanya pernah bertanya "mana yang pending dan sudah waktunya", jadi
-- indeksnya dipersempit ke baris itu saja. Riwayat email yang sudah terkirim
-- boleh sebanyak apa pun tanpa memperlambat antrean.
CREATE INDEX IF NOT EXISTS idx_outbox_due
	ON email_outbox(next_attempt_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_outbox_recent ON email_outbox(id DESC);`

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
