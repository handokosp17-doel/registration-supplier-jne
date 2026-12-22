package database

// Semua perubahan skema ada di sini dan dijalankan otomatis saat backend start.
// Setiap statement ditulis idempotent (IF NOT EXISTS / IF EXISTS) supaya aman
// dijalankan berulang pada database yang sudah berisi data.

import (
	"fmt"
	"log"
	"regexp"
)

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
		{"masa berlaku data vendor", schemaValidity},
		{"audit log", schemaAudit},
		{"pilihan dropdown", schemaDropdownOptions},
		{"persetujuan edit tim internal", schemaCorrectionRequests},
		{"riwayat & kunci keputusan verifikasi", schemaReviewHistory},
		{"tanggal pengajuan pertama", schemaFirstSubmitted},
		{"role staf & field ownership", schemaStaffRoles},
		// Selalu TERAKHIR: ia bekerja atas tabel yang sudah ada, jadi tabel apa
		// pun yang ditambahkan di langkah sebelumnya ikut tertutup.
		{"kunci akses tabel (RLS)", schemaRowLevelSecurity},
	}
	for _, s := range steps {
		if _, err := DB.Exec(s.sql); err != nil {
			log.Fatalf("migrasi %q gagal: %v", s.name, err)
		}
	}
	setDefaultTimeZone()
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

-- Akun yang dinonaktifkan superadmin tidak bisa login lagi, tetapi barisnya
-- tetap ada. Menghapusnya akan memutus jejak verifikasi yang pernah ia buat —
-- keputusan yang tercatat atas nama seseorang harus tetap bisa ditelusuri
-- sesudah orangnya pindah tim atau keluar.
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;

-- Akun yang dibuat superadmin memakai password default, lalu menunggu
-- pemiliknya membuka tautan aktivasi di emailnya. DEFAULT TRUE untuk activated:
-- akun yang sudah ada sebelum kolom ini lahir sudah dipakai, jadi tidak boleh
-- tiba-tiba terkunci menunggu email yang tidak pernah dikirim.
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS activated BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS activation_token TEXT;
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS activation_expires_at TIMESTAMPTZ;
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;

-- Sesi staf yang terbit sebelum waktu ini ditolak: diisi saat password diganti
-- dan saat username, role, atau status aktif akunnya diubah superadmin. Token
-- staf tidak disimpan di server, jadi inilah satu-satunya cara mencabutnya
-- sebelum kedaluwarsa.
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS sessions_valid_after TIMESTAMPTZ;

-- Akun bawaan (ADMIN_USERNAME dan jne_<role>) yang PERNAH dibuat seeding.
-- Seeding hanya membuat nama yang belum tercatat di sini, jadi akun bawaan yang
-- diganti nama atau dihapus superadmin tidak lahir kembali saat restart.
CREATE TABLE IF NOT EXISTS seeded_staff_accounts (
	username TEXT PRIMARY KEY,
	seeded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Akun staf tidak lagi memakai password default bersama: pemiliknya membuat
-- password sendiri di halaman aktivasi. Akun lama yang sudah diaktivasi tetapi
-- masih memakai password default itu bisa didahului rekan yang tahu nilainya,
-- jadi aktivasinya dibatalkan: superadmin mengirim ulang tautan, dan
-- pemiliknya membuat password sendiri lewat tautan itu. Hanya mengenai akun
-- lama; akun baru tidak pernah lahir dengan must_change_password.
UPDATE admin_users
   SET activated = FALSE, activation_token = NULL, activation_expires_at = NULL,
       must_change_password = FALSE, sessions_valid_after = now()
 WHERE must_change_password AND activated;

-- Akun supplier, dibuat lewat pendaftaran email+password atau oleh tim internal.
CREATE TABLE IF NOT EXISTS vendor_users (
	id SERIAL PRIMARY KEY,
	email TEXT UNIQUE NOT NULL,
	name TEXT NOT NULL DEFAULT '',
	created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	last_login_at TIMESTAMPTZ
);

-- Kolom untuk akun email+password. Dibuat terpisah agar database lama ikut ter-upgrade.
ALTER TABLE vendor_users ADD COLUMN IF NOT EXISTS password_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE vendor_users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;
-- verify_token menyimpan kode aktivasi 6 digit yang dikirim lewat email.
ALTER TABLE vendor_users ADD COLUMN IF NOT EXISTS verify_token TEXT;
ALTER TABLE vendor_users ADD COLUMN IF NOT EXISTS verify_expires_at TIMESTAMPTZ;
-- Kapan kode terakhir dikirim. Dipakai menegakkan jeda antar pengiriman.
--
-- Disimpan sendiri, tidak diturunkan dari verify_expires_at: keduanya
-- sama-sama hitungan menit, tetapi keduanya menjawab pertanyaan berbeda
-- (berapa lama kode berlaku vs berapa lama harus menunggu sebelum minta lagi)
-- dan mengubah salah satunya tidak boleh diam-diam mengubah yang lain.
ALTER TABLE vendor_users ADD COLUMN IF NOT EXISTS verify_sent_at TIMESTAMPTZ;
-- Jumlah kode salah yang sudah dicoba. Kode 6 digit hanya punya sejuta
-- kemungkinan, jadi percobaan harus dibatasi.
ALTER TABLE vendor_users ADD COLUMN IF NOT EXISTS verify_attempts INT NOT NULL DEFAULT 0;
-- Akun yang dibuatkan tim internal lahir dengan password acak yang dikirim
-- lewat email. Selama penanda ini menyala, satu-satunya halaman yang bisa
-- dibuka pemiliknya adalah pembuatan password baru.
--
-- Password acak itu pernah melewati inbox dalam bentuk terbaca, dan inbox
-- bukan tempat penyimpanan rahasia: ia diteruskan, tersimpan di ponsel yang
-- dipinjam, dan terbaca siapa pun yang sempat membukanya. Memaksanya diganti
-- sekali di awal membuat umur rahasia itu sependek mungkin.
ALTER TABLE vendor_users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE vendor_users ADD COLUMN IF NOT EXISTS reset_token TEXT;
ALTER TABLE vendor_users ADD COLUMN IF NOT EXISTS reset_expires_at TIMESTAMPTZ;
-- Kapan tautan reset terakhir dikirim. Dipakai menegakkan jeda antar
-- permintaan "Lupa password": tanpa jeda, satu alamat bisa dibanjiri email,
-- dan setiap permintaan baru mematikan tautan di email sebelumnya.
ALTER TABLE vendor_users ADD COLUMN IF NOT EXISTS reset_sent_at TIMESTAMPTZ;
-- Sesi supplier yang terbit sebelum waktu ini ditolak. Diisi saat password
-- diganti atau direset, supaya sesi yang mungkin sudah dicuri ikut berakhir,
-- sama seperti admin_users.sessions_valid_after untuk staf.
ALTER TABLE vendor_users ADD COLUMN IF NOT EXISTS sessions_valid_after TIMESTAMPTZ;

-- Sisa login Google, yang sudah dihapus. Akun yang dulu dibuat lewat Google
-- tetap ada (dicocokkan lewat email) dan membuat password lewat "Lupa password".
ALTER TABLE vendor_users DROP COLUMN IF EXISTS google_sub;
ALTER TABLE vendor_users DROP COLUMN IF EXISTS picture;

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
);

-- Baris yang dinonaktifkan superadmin hilang dari pilihan supplier baru, tetapi
-- TIDAK dihapus: vendor_tax_mappings menunjuk id-nya, dan registrasi lama harus
-- tetap bisa dibaca dengan tarif yang berlaku saat itu.
ALTER TABLE pph_reference ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;

-- CONTOH Kode Bukti Potong Pajak / Kode Pajak BOQ per objek pajak (Masterfile
-- PPh - Input BOQ Code). Hanya ditampilkan sebagai contoh; kode sebenarnya
-- diketik supplier di vendor_tax_mappings.kode_boq.
ALTER TABLE pph_reference ADD COLUMN IF NOT EXISTS kode_boq TEXT NOT NULL DEFAULT '';`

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

-- Kategori bisnis (daftar business_category) dan situs web perusahaan
-- (Data Model 2026-12). '' = belum diisi, untuk registrasi yang lahir sebelumnya.
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS business_category TEXT NOT NULL DEFAULT '';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS web_url TEXT NOT NULL DEFAULT '';

-- Kecamatan & kelurahan. Sejak awal keduanya diisi dan divalidasi di form
-- registrasi, tetapi tidak punya kolom sehingga nilainya terbuang saat disimpan.
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS district TEXT NOT NULL DEFAULT '';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS village TEXT NOT NULL DEFAULT '';

-- Negara alamat supplier dan negara bank, kode ISO 3166-1 alpha-2.
--
-- Bawaannya ID: seluruh registrasi yang sudah ada memang supplier Indonesia,
-- dan kolom kosong akan membuat mereka tampak "tanpa negara" di export.
--
-- Untuk supplier Indonesia, province/city/district/village tetap diisi dari
-- daftar wilayah. Untuk negara lain keempatnya diketik bebas — kolomnya sama,
-- hanya cara mengisinya yang berbeda.
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS country TEXT NOT NULL DEFAULT 'ID';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS bank_country TEXT NOT NULL DEFAULT 'ID';

-- NPWP 16 digit dan NITKU dipisah.
--
-- Keduanya nomor yang berbeda: NPWP 16 digit milik wajib pajaknya, NITKU
-- (22 digit) milik unit/cabangnya. Sebelumnya keduanya dijejalkan ke satu
-- kolom bebas, sehingga Tax harus memilah sendiri mana yang mana dan tidak
-- ada panjang yang bisa diperiksa.
--
-- Kolom npwp_nitku dipertahankan dan kini menampung NITKU saja. Isi lama yang
-- berbentuk "<npwp>-<nitku>" dipecah sekali; yang isinya hanya 16 digit pindah
-- seluruhnya ke npwp_16.
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS npwp_16 TEXT NOT NULL DEFAULT '';

UPDATE vendors
SET npwp_16   = btrim(split_part(npwp_nitku, '-', 1)),
    npwp_nitku = btrim(substr(npwp_nitku, length(split_part(npwp_nitku, '-', 1)) + 2))
WHERE npwp_16 = '' AND npwp_nitku <> '';

-- Kolom master-only: tidak ada di form registrasi, diisi manual saat staging ke ERP.
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS vendor_code TEXT NOT NULL DEFAULT '';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS vendor_group TEXT NOT NULL DEFAULT '';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS business_relationship TEXT NOT NULL DEFAULT '';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS business_unit TEXT NOT NULL DEFAULT '';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS sales_tax_group TEXT NOT NULL DEFAULT '';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS payment_terms TEXT NOT NULL DEFAULT '';
-- Payment Terms tidak diisi vendor: semua mulai dari D030 (30 hari), lalu
-- Procurement boleh menimpanya (vendor.SetPaymentTerms). Default lamanya D014;
-- vendor yang masih D014 dipindah sekali ke D030 (lihat fixOnce di backfill).
ALTER TABLE vendors ALTER COLUMN payment_terms SET DEFAULT 'D030';
UPDATE vendors SET payment_terms = 'D030' WHERE payment_terms = '';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS pay_group TEXT NOT NULL DEFAULT '';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS bank_group TEXT NOT NULL DEFAULT '';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS bank_description TEXT NOT NULL DEFAULT '';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS bank_code TEXT NOT NULL DEFAULT '';

-- Sertifikat Khusus: keadaan supplier yang mengubah tarif objek pajak apa pun.
--
-- Sebelumnya ia sebuah object_category di dalam kategori "Supplier Khusus",
-- sehingga hanya bisa dicapai oleh supplier yang kategori pajaknya itu.
-- Padahal SKB, SKET, dan surat pernyataan royalti bisa dimiliki supplier Badan
-- maupun Orang Pribadi — keduanya tetap punya objek pajak normal, hanya
-- tarifnya yang berbeda karena selembar surat. Jadi ia dipisah menjadi
-- pertanyaan tersendiri yang menempel pada objek pajak mana pun.
CREATE TABLE IF NOT EXISTS special_provisions (
	id SERIAL PRIMARY KEY,
	code TEXT UNIQUE NOT NULL,
	label TEXT NOT NULL,
	rate DOUBLE PRECISION,
	pph_category TEXT NOT NULL DEFAULT '',
	required_doc TEXT NOT NULL DEFAULT '',
	requires_validity BOOLEAN NOT NULL DEFAULT FALSE,
	-- applies_to kosong = berlaku untuk semua; "Individual" = hanya perorangan.
	-- Satu-satunya yang dibatasi adalah UMKM orang pribadi, karena namanya
	-- sendiri sudah menyebut siapa yang berhak.
	applies_to TEXT NOT NULL DEFAULT '',
	sort_order INT NOT NULL DEFAULT 0
);

ALTER TABLE special_provisions ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;

-- Penanda "sudah disunting orang".
--
-- Seeder Sertifikat Khusus memakai ON CONFLICT DO UPDATE: setiap backend start,
-- isi provision_seed.json ditimpakan ke barisnya. Itu benar selama tabel ini
-- hanya diisi berkas seed — tetapi begitu superadmin bisa menyuntingnya lewat
-- layar, perilaku yang sama berarti suntingannya lenyap diam-diam pada restart
-- berikutnya. Baris yang pernah disentuh manusia ditandai di sini, dan seeder
-- melewatinya. Baris yang belum pernah disentuh tetap ikut perbaikan dari
-- berkas seed.
ALTER TABLE special_provisions ADD COLUMN IF NOT EXISTS edited BOOLEAN NOT NULL DEFAULT FALSE;

-- Kode bukti potong saat sertifikat ini dipakai. '' = ikut kode objek pajaknya
-- (SKB), '-' = tidak ada bukti potong.
ALTER TABLE special_provisions ADD COLUMN IF NOT EXISTS kode_boq TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS vendor_tax_mappings (
	id SERIAL PRIMARY KEY,
	vendor_id INT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
	pph_reference_id INT NOT NULL REFERENCES pph_reference(id),
	kode_boq TEXT NOT NULL DEFAULT '',
	is_default BOOLEAN NOT NULL DEFAULT FALSE
);

-- Validitas dokumen dipindah dari tax mapping ke level dokumen.
ALTER TABLE vendor_tax_mappings DROP COLUMN IF EXISTS doc_valid_from;
ALTER TABLE vendor_tax_mappings DROP COLUMN IF EXISTS doc_valid_to;

-- Sertifikat Khusus yang melekat pada satu objek pajak. NULL = tarif normal.
ALTER TABLE vendor_tax_mappings ADD COLUMN IF NOT EXISTS special_provision_id INT
	REFERENCES special_provisions(id) ON DELETE SET NULL;

-- Keterangan bebas untuk objek pajak yang namanya sendiri tidak menjelaskan apa
-- pun.
--
-- Beberapa baris referensi memang bernama "Lain-lain" — itu jawaban yang jujur
-- di tabel master, tetapi tidak berarti apa-apa di sebuah registrasi. Tanpa
-- kolom ini, verifikator melihat "Lain-lain" dan harus bertanya balik ke
-- supplier apa yang sebenarnya dimaksud.
ALTER TABLE vendor_tax_mappings ADD COLUMN IF NOT EXISTS note TEXT NOT NULL DEFAULT '';

-- Tarif & Kategori PPh khusus per objek pajak SATU vendor.
--
-- Tabel referensi menyimpan tarif yang berlaku umum. Sebagian vendor punya
-- kesepakatan atau ketetapan pajaknya sendiri, dan menampungnya dengan mengubah
-- tabel referensi akan mengubah tarif SEMUA vendor lain yang memakai baris itu.
--
-- NULL / kosong berarti "ikut tabel". Yang terisi hanya yang benar-benar
-- menyimpang — nilai yang sama dengan tabel disimpan sebagai NULL, supaya
-- "tarif khusus" di layar selalu berarti ada yang berbeda.
--
-- Hanya tim internal yang bisa mengisinya, dan setiap perubahannya membatalkan
-- keputusan Tax atas objek pajak itu: tarif pajak dinilai tim pajak.
ALTER TABLE vendor_tax_mappings ADD COLUMN IF NOT EXISTS rate_override NUMERIC;
ALTER TABLE vendor_tax_mappings ADD COLUMN IF NOT EXISTS pph_category_override TEXT NOT NULL DEFAULT '';`

// ---------- Dokumen & kontak ----------

const schemaDocumentsContacts = `
-- Rekening bank vendor. Dibuat lebih dulu karena vendor_documents merujuknya.
--
-- Sebelumnya rekening adalah sekumpulan kolom di tabel vendors, jadi satu
-- vendor hanya bisa punya satu. Kolom-kolom itu tetap ada dan tetap berisi
-- rekening utama — persis seperti vendors.contact_name yang menyalin kontak
-- pertama — supaya staging ke ERP dan sheet Vendor Master tidak perlu berubah.
CREATE TABLE IF NOT EXISTS vendor_bank_accounts (
	id SERIAL PRIMARY KEY,
	vendor_id INT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
	bank_group TEXT NOT NULL DEFAULT '',
	-- Singkatan bank (BCA, Mandiri, BJB). Disimpan karena tidak bisa diturunkan
	-- dari nama banknya: "Bank BJB (Jabar Banten)" bersingkatan BJB, bukan JAB,
	-- dan delapan bank lain sama menyimpangnya. Nama Bank dirakit darinya.
	bank_code3 TEXT NOT NULL DEFAULT '',
	bank_name TEXT NOT NULL DEFAULT '',
	bank_account_name TEXT NOT NULL DEFAULT '',
	bank_account_number TEXT NOT NULL DEFAULT '',
	bank_currency TEXT NOT NULL DEFAULT 'IDR',
	bank_country TEXT NOT NULL DEFAULT 'ID',
	sort_order INT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_bank_accounts_vendor ON vendor_bank_accounts (vendor_id, sort_order, id);
-- Kode SWIFT/BIC bank (Data Model: Vendor Bank › Swift Code).
ALTER TABLE vendor_bank_accounts ADD COLUMN IF NOT EXISTS bank_swift_code TEXT NOT NULL DEFAULT '';
ALTER TABLE vendor_bank_accounts ADD COLUMN IF NOT EXISTS bank_branch TEXT NOT NULL DEFAULT '';

-- Rekening tunggal yang sudah tersimpan dipindahkan menjadi baris pertama.
-- Hanya menyentuh vendor yang belum punya baris sama sekali, jadi aman
-- dijalankan ulang dan tidak menimpa rekening yang ditambahkan kemudian.
INSERT INTO vendor_bank_accounts
	(vendor_id, bank_group, bank_code3, bank_name, bank_account_name, bank_account_number,
	 bank_currency, bank_country, sort_order)
SELECT v.id, v.bank_group, split_part(v.bank_name, '_', 1), v.bank_name, v.bank_account_name, v.bank_account_number,
       COALESCE(NULLIF(v.bank_currency, ''), 'IDR'), COALESCE(NULLIF(v.bank_country, ''), 'ID'), 0
FROM vendors v
WHERE v.bank_account_number <> ''
  AND NOT EXISTS (SELECT 1 FROM vendor_bank_accounts b WHERE b.vendor_id = v.id);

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

-- Buku rekening terikat ke satu rekening, bukan ke vendor.
--
-- Sejak rekening boleh lebih dari satu, "buku rekening" tanpa keterangan
-- rekening mana menjadi tidak bisa diverifikasi: Treasury tidak bisa
-- mencocokkan nomor rekening #2 dengan buku tabungan rekening #1.
ALTER TABLE vendor_documents ADD COLUMN IF NOT EXISTS bank_account_id INT
	REFERENCES vendor_bank_accounts(id) ON DELETE CASCADE;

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

-- Departemen dan jabatan contact person. Isinya kode dari daftar dropdown
-- "department" dan "job_title" (internal/options), diatur superadmin — jadi
-- sengaja tanpa CHECK: pilihan yang ditambah atau dinonaktifkan dari layar
-- admin tidak boleh membentur aturan di tingkat tabel.
--
-- '' = belum diisi. Kontak yang sudah ada sebelum kolom ini lahir tetap sah,
-- dan keduanya tidak wajib diisi di formulir.
ALTER TABLE vendor_contacts ADD COLUMN IF NOT EXISTS department TEXT NOT NULL DEFAULT '';
ALTER TABLE vendor_contacts ADD COLUMN IF NOT EXISTS job_title TEXT NOT NULL DEFAULT '';

-- Isi lama dipecah sekali: kata pertama jadi nama depan, sisanya nama belakang.
-- Hanya menyentuh baris yang belum pernah dipecah, jadi aman dijalankan ulang.
UPDATE vendor_contacts
SET first_name = split_part(name, ' ', 1),
    last_name  = ltrim(substr(name, length(split_part(name, ' ', 1)) + 1))
WHERE first_name = '' AND name <> '';

-- Alamat lebih dari satu (Data Model 2026-12): satu supplier bisa punya kantor
-- lain atas nama perusahaan yang sama, mis. alamat penagihan yang berbeda dari
-- alamat kirim PO.
--
-- Alamat Utama TETAP di kolom vendors (address_type, address, country, ...):
-- email, ringkasan, Vendor Master, dan seluruh jalur perbaikan membacanya dari
-- sana. Tabel ini hanya memuat alamat tambahan — kartu #2 dan seterusnya —
-- jadi registrasi lama tidak perlu dipindahkan sama sekali.
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS address_purpose TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS vendor_addresses (
	id SERIAL PRIMARY KEY,
	vendor_id INT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
	address_type TEXT NOT NULL DEFAULT '',
	address_purpose TEXT NOT NULL DEFAULT '',
	country TEXT NOT NULL DEFAULT 'ID',
	province TEXT NOT NULL DEFAULT '',
	city TEXT NOT NULL DEFAULT '',
	district TEXT NOT NULL DEFAULT '',
	village TEXT NOT NULL DEFAULT '',
	postal_code TEXT NOT NULL DEFAULT '',
	address TEXT NOT NULL DEFAULT '',
	sort_order INT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_vendor_addresses_vendor ON vendor_addresses (vendor_id, sort_order, id);`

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

-- Penanda vendor yang masuk lewat impor massal master data, bukan lewat
-- pendaftaran supplier.
--
-- Barisnya berstatus "approved" tanpa satu pun tim pernah memeriksanya —
-- datanya memang sudah lama berjalan di ERP. Tetapi "approved" di sistem ini
-- selama ini berarti "tiga tim sudah mencentang bagiannya", dan dua hal berbeda
-- yang tampil sama adalah cara paling rapi untuk menyesatkan orang. Kolom ini
-- yang membedakannya, dan dashboard menampilkannya sebagai lencana tersendiri.
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS imported_by TEXT NOT NULL DEFAULT '';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS imported_at TIMESTAMPTZ;

-- Kapan PIC tim lain dikabari bahwa dokumen wajib vendor input internal sudah
-- lengkap (UAT 2026-11-26). NULL = belum pernah; kabarnya dikirim sekali.
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS docs_ready_notified_at TIMESTAMPTZ;

-- Asal putaran verifikasi ulang yang sedang berjalan: 'edit_request' bila
-- dibuka persetujuan permintaan ubah data supplier, '' bila oleh hal lain
-- (koreksi tim internal). Menentukan kalimat email hasil akhirnya.
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS reverify_source TEXT NOT NULL DEFAULT '';

-- Sisa fitur nonaktifkan/hapus registrasi yang sudah dicabut: registrasi
-- tidak bisa dinonaktifkan maupun dihapus. Kolomnya dibiarkan (tidak dibaca
-- lagi) supaya database yang sudah berjalan tidak perlu diubah.
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS deactivated_at TIMESTAMPTZ;
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS deactivated_by TEXT NOT NULL DEFAULT '';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS deactivation_reason TEXT NOT NULL DEFAULT '';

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

-- Kolom yang benar-benar ditolak di dalam satu baris majemuk.
--
-- Daftar nama kolom dipisah koma, mis. "bank_account_number". Kosong berarti
-- seluruh baris — perilaku lama, dan tetap benar untuk field bernilai tunggal
-- yang memang tidak punya kolom.
--
-- Ini yang memisahkan "apa yang diputuskan verifikator" dari "apa yang harus
-- disentuh supplier". Menolak sebuah rekening karena nomornya salah tidak lagi
-- memaksa supplier meninjau ulang nama pemilik, mata uang, dan negara banknya.
ALTER TABLE vendor_field_reviews ADD COLUMN IF NOT EXISTS columns TEXT NOT NULL DEFAULT '';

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

-- Supplier menyatakan berkas lama sudah sesuai, tanpa mengunggah ulang.
--
-- Data yang tercetak di sebuah berkas ditolak (mis. nomor NPWP) mewajibkan
-- berkasnya diunggah ulang saat perbaikan — kecuali supplier menyatakan berkas
-- yang ada memang sudah benar. Pernyataan itu dicatat di sini dan ditampilkan
-- ke verifikator di baris dokumennya, supaya ia bisa menolak lagi bila tidak
-- setuju. Berlaku untuk putaran perbaikan saat dibuat (confirmed_at
-- dibandingkan dengan saat datanya ditolak); unggahan baru menggantikannya.
CREATE TABLE IF NOT EXISTS vendor_doc_confirmations (
	vendor_id INT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
	document_id INT NOT NULL REFERENCES vendor_documents(id) ON DELETE CASCADE,
	confirmed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	PRIMARY KEY (vendor_id, document_id)
);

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

-- reverify = setelah disetujui, perubahannya masih diverifikasi ulang tim lain
-- (Tax/Treasury). FALSE = perubahan data Procurement yang langsung berlaku.
-- Dibaca tracker permintaan ubah data di portal supplier.
ALTER TABLE vendor_edit_requests ADD COLUMN IF NOT EXISTS reverify BOOLEAN NOT NULL DEFAULT FALSE;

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
-- owner_key = rekening pemilik dokumen baru ("bank.<id>" / "bank.baru<N>");
-- kosong untuk dokumen vendor. Buku rekening milik rekening yang ditambahkan
-- permintaan yang sama baru mendapat id rekeningnya saat disetujui.
ALTER TABLE vendor_edit_request_fields ADD COLUMN IF NOT EXISTS owner_key TEXT NOT NULL DEFAULT '';
-- doc_meta = nomor & masa berlaku berkas usulan (JSON vendor.docMeta); kosong
-- untuk permintaan lama — dokumennya mempertahankan isian lamanya.
ALTER TABLE vendor_edit_request_fields ADD COLUMN IF NOT EXISTS doc_meta TEXT NOT NULL DEFAULT '';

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

// ---------- Masa berlaku data vendor ----------

const schemaValidity = `
-- Sampai berapa lama data vendor ini dianggap masih berlaku.
--
-- Ditetapkan Procurement SETELAH registrasi disetujui, bukan diisi supplier:
-- yang menentukan lamanya adalah kontrak dan kebijakan pengadaan, bukan
-- pendaftarnya. NULL berarti belum ditetapkan — bukan "berlaku selamanya",
-- karena keduanya perlu dibedakan di dashboard.
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS valid_until DATE;
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS validity_set_by TEXT NOT NULL DEFAULT '';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS validity_set_at TIMESTAMPTZ;

-- Dicari saat penjadwal memilih siapa yang perlu diingatkan hari ini.
CREATE INDEX IF NOT EXISTS idx_vendors_valid_until ON vendors(valid_until)
	WHERE valid_until IS NOT NULL;

-- Penanda pengingat yang sudah terkirim.
--
-- Kunci primernya memuat valid_until, bukan hanya (vendor, jenis). Itu disengaja:
-- kalau Procurement memperpanjang masa berlakunya, tanggalnya berubah, barisnya
-- jadi baris lain, dan rangkaian pengingat berjalan lagi untuk tanggal yang baru.
-- Kalau kuncinya hanya (vendor, jenis), perpanjangan pertama akan membuat vendor
-- itu tidak pernah diingatkan lagi seumur hidup.
CREATE TABLE IF NOT EXISTS vendor_validity_notices (
	vendor_id INT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
	kind TEXT NOT NULL,
	valid_until DATE NOT NULL,
	sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	PRIMARY KEY (vendor_id, kind, valid_until)
);`

// ---------- Kunci akses tabel ----------

const schemaRowLevelSecurity = `
-- Row Level Security dinyalakan untuk SETIAP tabel, tanpa satu pun policy.
--
-- Ini bukan fitur yang dipakai aplikasi. Aplikasi terhubung sebagai pemilik
-- tabel, dan pemilik tabel tidak tunduk pada RLS — jadi seluruh query berjalan
-- persis seperti sebelumnya. Yang berubah hanya nasib SEMUA role lain: tanpa
-- policy, mereka tidak mendapat satu baris pun.
--
-- Alasannya ada di luar Postgres. Pada Supabase, schema public diterbitkan
-- sebagai REST API, dan tabel di dalamnya menerima grant untuk role "anon"
-- secara bawaan. anon key memang dirancang untuk publik — ia ikut terkirim ke
-- setiap browser. Tanpa baris-baris di bawah, NPWP, nomor rekening, dan seluruh
-- rujukan dokumen supplier bisa dibaca dan diubah oleh siapa pun yang punya
-- kunci itu, lewat pintu yang aplikasi ini sendiri tidak pernah pakai.
--
-- Pada Postgres biasa (Docker lokal, server sendiri) ini tidak mengubah apa pun
-- yang terlihat: tidak ada REST API, dan pemilik tabel tetap bisa membaca
-- semuanya. Jadi satu perilaku untuk semua tempat, bukan cabang khusus Supabase
-- yang hanya diuji di satu sisi.
--
-- Berulang atas isi schema, bukan daftar 18 nama yang ditulis tangan. Daftar
-- seperti itu selalu tertinggal satu tabel di kemudian hari, dan tabel yang
-- tertinggal justru yang terbuka — kegagalan yang tidak menimbulkan galat apa
-- pun dan karena itu tidak akan ketahuan.
DO $$
DECLARE
	t record;
	n int := 0;
BEGIN
	FOR t IN
		SELECT tablename FROM pg_tables WHERE schemaname = current_schema()
	LOOP
		EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t.tablename);
		n := n + 1;
	END LOOP;
	RAISE NOTICE 'RLS aktif untuk % tabel di schema %', n, current_schema();
END $$;`

// ---------- Role staf & field ownership ----------
const schemaStaffRoles = `
-- Role akun staf: tingkatan (PIC / Head Department), tim, dan tanggung
-- jawabnya. admin_users.role menyimpan key-nya. Role bawaan diisi saat start
-- (roles.Seed); kunci PIC bawaan sama dengan nama tim ("procurement", "tax",
-- "treasury") sehingga akun lama tidak perlu dipindahkan. "admin" tidak
-- disimpan di sini: superadmin memegang semuanya.
CREATE TABLE IF NOT EXISTS staff_roles (
	key TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	level TEXT NOT NULL,
	department TEXT NOT NULL,
	permissions TEXT[] NOT NULL DEFAULT '{}',
	builtin BOOLEAN NOT NULL DEFAULT FALSE,
	created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Pemindahan pemilik data dari pembagian bawaannya. Item yang tidak ada di
-- sini mengikuti bawaan di kode (review/fields.go).
CREATE TABLE IF NOT EXISTS field_ownership (
	item_key TEXT PRIMARY KEY,
	scope TEXT NOT NULL,
	updated_by TEXT NOT NULL DEFAULT '',
	updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
`

// ---------- Tanggal pengajuan pertama ----------
const schemaFirstSubmitted = `
-- submitted_at ditimpa setiap kali registrasi kembali masuk verifikasi (kirim
-- ulang, permintaan ubah data disetujui). Untuk laporan yang ditanyakan adalah
-- "kapan supplier ini PERTAMA KALI mengajukan", dan jawaban itu hilang begitu
-- submitted_at ditimpa. Kolom ini diisi sekali lalu tidak pernah berubah.
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS first_submitted_at TIMESTAMPTZ;

-- Diisi oleh trigger, bukan oleh tiap jalur yang mengirim registrasi: jalurnya
-- banyak (supplier, buat manual, impor, injeksi data uji), dan jalur yang lupa
-- mengisinya akan menghasilkan baris yang diam-diam hilang dari export.
CREATE OR REPLACE FUNCTION vendors_first_submitted() RETURNS trigger AS $$
BEGIN
	IF NEW.first_submitted_at IS NULL AND NEW.submitted_at IS NOT NULL THEN
		NEW.first_submitted_at := NEW.submitted_at;
	END IF;
	RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS vendors_first_submitted ON vendors;
CREATE TRIGGER vendors_first_submitted BEFORE INSERT OR UPDATE OF submitted_at ON vendors
	FOR EACH ROW EXECUTE FUNCTION vendors_first_submitted();

-- Data lama: pengajuan pertama dibaca dari riwayat ("Registrasi dikirim untuk
-- diverifikasi"), dan bila riwayatnya tidak ada, dari submitted_at.
UPDATE vendors v SET first_submitted_at = COALESCE(
	(SELECT min(l.created_at) FROM vendor_change_log l
	  WHERE l.vendor_id = v.id AND l.kind = 'event' AND l.label = 'Registrasi dikirim untuk diverifikasi'),
	v.submitted_at)
WHERE v.first_submitted_at IS NULL AND v.submitted_at IS NOT NULL;

-- first_approved_at = kapan registrasi PERTAMA KALI disetujui penuh, dasar
-- "Aging Supplier" di export. reviewed_at tidak bisa dipakai: ia dikosongkan
-- setiap kali registrasi kembali masuk verifikasi (permintaan ubah data), jadi
-- umur suppliernya akan kembali ke nol setiap kali datanya diperbarui.
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS first_approved_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION vendors_first_approved() RETURNS trigger AS $$
BEGIN
	IF NEW.first_approved_at IS NULL AND NEW.status = 'approved' THEN
		NEW.first_approved_at := COALESCE(NEW.reviewed_at, now());
	END IF;
	RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS vendors_first_approved ON vendors;
CREATE TRIGGER vendors_first_approved BEFORE INSERT OR UPDATE OF status, reviewed_at ON vendors
	FOR EACH ROW EXECUTE FUNCTION vendors_first_approved();

-- Data lama: dibaca dari riwayat ("Registrasi disetujui"), dan bila riwayatnya
-- tidak ada, dari reviewed_at.
UPDATE vendors v SET first_approved_at = COALESCE(
	(SELECT min(l.created_at) FROM vendor_change_log l
	  WHERE l.vendor_id = v.id AND l.kind = 'event' AND l.label = 'Registrasi disetujui'),
	v.reviewed_at)
WHERE v.first_approved_at IS NULL AND v.status = 'approved';
`

// ---------- Riwayat & kunci keputusan verifikasi ----------
const schemaReviewHistory = `
-- Keputusan yang sudah disetujui pada putaran sebelumnya dikunci saat
-- registrasi kembali masuk verifikasi (kirim ulang supplier, edit tim internal,
-- permintaan ubah data). Yang diperiksa ulang hanya data yang berubah atau
-- dulu ditolak — persetujuan atas data yang tidak disentuh tidak dibuka lagi.
ALTER TABLE vendor_field_reviews ADD COLUMN IF NOT EXISTS locked BOOLEAN NOT NULL DEFAULT FALSE;

-- Satu baris = satu keputusan yang pernah disimpan untuk sebuah field.
-- vendor_field_reviews hanya memegang keputusan TERAKHIR; mengubah Setuju
-- menjadi Tolak (atau sebaliknya) menimpanya. Tabel ini yang menyimpan jejak
-- keputusan sebelumnya, termasuk yang barisnya sudah dibuang saat kirim ulang.
CREATE TABLE IF NOT EXISTS vendor_field_review_history (
	id SERIAL PRIMARY KEY,
	vendor_id INT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
	role TEXT NOT NULL DEFAULT '',
	field_key TEXT NOT NULL,
	status TEXT NOT NULL,
	note TEXT NOT NULL DEFAULT '',
	columns TEXT NOT NULL DEFAULT '',
	reviewer TEXT NOT NULL DEFAULT '',
	decided_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_review_history_vendor ON vendor_field_review_history(vendor_id, field_key, id);

-- Registrasi yang sudah dikirim ulang SEBELUM kunci ini ada: persetujuan yang
-- diberikan sebelum pengajuan terakhirnya adalah persetujuan yang dibawa ke
-- putaran ini, jadi dikunci seperti yang dilakukan lockCarriedApprovals.
UPDATE vendor_field_reviews r SET locked = TRUE
FROM vendors v
WHERE r.vendor_id = v.id AND v.status = 'submitted' AND v.revision > 0
  AND r.status = 'approved' AND NOT r.locked AND r.updated_at < v.submitted_at;

-- Keputusan yang sudah ada sebelum tabel riwayat dibuat menjadi entri
-- pertamanya. Hanya untuk field yang belum punya riwayat, jadi aman dijalankan
-- di setiap start.
INSERT INTO vendor_field_review_history (vendor_id, role, field_key, status, note, columns, reviewer, decided_at)
SELECT r.vendor_id, r.role, r.field_key, r.status, r.note, r.columns, r.reviewer, r.updated_at
FROM vendor_field_reviews r
WHERE NOT EXISTS (SELECT 1 FROM vendor_field_review_history h
	WHERE h.vendor_id = r.vendor_id AND h.field_key = r.field_key);`

// ---------- Audit log ----------

const schemaAudit = `
-- Jejak siapa melakukan apa, kapan, dari mana (lihat internal/audit).
CREATE TABLE IF NOT EXISTS audit_log (
	id BIGSERIAL PRIMARY KEY,
	at TIMESTAMPTZ NOT NULL DEFAULT now(),
	actor TEXT NOT NULL DEFAULT '',
	actor_kind TEXT NOT NULL DEFAULT '',
	role TEXT NOT NULL DEFAULT '',
	ip TEXT NOT NULL DEFAULT '',
	user_agent TEXT NOT NULL DEFAULT '',
	action TEXT NOT NULL,
	method TEXT NOT NULL DEFAULT '',
	route TEXT NOT NULL DEFAULT '',
	target_type TEXT NOT NULL DEFAULT '',
	target_id TEXT NOT NULL DEFAULT '',
	status INT NOT NULL DEFAULT 0,
	outcome TEXT NOT NULL DEFAULT 'ok',
	detail JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS audit_log_at_idx ON audit_log (at DESC);
CREATE INDEX IF NOT EXISTS audit_log_actor_idx ON audit_log (actor);
CREATE INDEX IF NOT EXISTS audit_log_action_idx ON audit_log (action);
CREATE INDEX IF NOT EXISTS audit_log_target_idx ON audit_log (target_type, target_id);

-- Kunci: catatan tidak bisa diubah, dihapus, atau dikosongkan — juga oleh
-- backend ini. Pengecualian satu-satunya: DELETE di dalam transaksi yang
-- menyalakan set_config('audit.purge', 'on', true), yaitu pembersihan masa
-- simpan (audit.Purge).
CREATE OR REPLACE FUNCTION audit_log_lock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP = 'DELETE' AND current_setting('audit.purge', true) = 'on' THEN
		RETURN OLD;
	END IF;
	RAISE EXCEPTION 'audit_log tidak boleh diubah atau dihapus (%)', TG_OP;
END
$$;
DROP TRIGGER IF EXISTS audit_log_lock_row ON audit_log;
CREATE TRIGGER audit_log_lock_row BEFORE UPDATE OR DELETE ON audit_log
	FOR EACH ROW EXECUTE FUNCTION audit_log_lock();
DROP TRIGGER IF EXISTS audit_log_lock_truncate ON audit_log;
CREATE TRIGGER audit_log_lock_truncate BEFORE TRUNCATE ON audit_log
	FOR EACH STATEMENT EXECUTE FUNCTION audit_log_lock();`

// ---------- Pilihan dropdown ----------

// Isinya diisi options.Seed saat tabelnya masih kosong; alasannya di kepala
// internal/options/options.go.
const schemaDropdownOptions = `
CREATE TABLE IF NOT EXISTS dropdown_options (
	id SERIAL PRIMARY KEY,
	-- Nama daftar: bank, currency, country, province, city, ... (options.Lists).
	list TEXT NOT NULL,
	-- Nilai yang tersimpan pada vendor. Tidak bisa diubah setelah dibuat.
	code TEXT NOT NULL,
	-- Kode induk untuk daftar bertingkat (kota → provinsi); '' untuk daftar datar.
	parent_code TEXT NOT NULL DEFAULT '',
	name TEXT NOT NULL,
	sort_order INT NOT NULL DEFAULT 0,
	active BOOLEAN NOT NULL DEFAULT TRUE,
	-- Dipakai langsung oleh aturan aplikasi: tidak bisa dinonaktifkan atau dihapus.
	locked BOOLEAN NOT NULL DEFAULT FALSE,
	UNIQUE (list, code)
);
-- Dropdown selalu bertanya "anak-anak induk ini, yang aktif, urut tampil".
CREATE INDEX IF NOT EXISTS idx_dropdown_options_parent
	ON dropdown_options(list, parent_code, sort_order);`

// ---------- Persetujuan edit tim internal ----------

const schemaCorrectionRequests = `
-- Edit data registrasi oleh tim verifikator yang menunggu persetujuan
-- superadmin. Datanya belum berubah selama barisnya berstatus pending; lihat
-- vendor/correction_request.go.
CREATE TABLE IF NOT EXISTS vendor_correction_requests (
	id SERIAL PRIMARY KEY,
	vendor_id INT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
	-- fields = edit kolom (Fields berisi key → nilai baru);
	-- document = ganti berkas satu dokumen (document_id + berkas usulan).
	kind TEXT NOT NULL DEFAULT 'fields',
	fields JSONB NOT NULL DEFAULT '{}'::jsonb,
	-- Isi tiap field saat diajukan, untuk menolak persetujuan atas data yang
	-- sudah berubah lewat jalur lain.
	before_values JSONB NOT NULL DEFAULT '{}'::jsonb,
	-- "Sebelum → sesudah" yang dibaca penyetuju.
	changes JSONB NOT NULL DEFAULT '[]'::jsonb,
	document_id INT,
	old_file_name TEXT NOT NULL DEFAULT '',
	file_name TEXT NOT NULL DEFAULT '',
	stored_name TEXT NOT NULL DEFAULT '',
	requested_by TEXT NOT NULL,
	requested_role TEXT NOT NULL DEFAULT '',
	-- pending | approved | rejected
	status TEXT NOT NULL DEFAULT 'pending',
	decided_by TEXT NOT NULL DEFAULT '',
	decision_note TEXT NOT NULL DEFAULT '',
	created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	decided_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_correction_requests_status
	ON vendor_correction_requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_correction_requests_vendor
	ON vendor_correction_requests(vendor_id, status);
-- Berkas pengganti yang WAJIB ikut sebuah edit kolom (kind = fields): kartu
-- NPWP saat nama/nomornya diedit, buku rekening saat nomor rekeningnya diedit.
-- Disetujui dan diterapkan bersama kolomnya, dalam satu transaksi.
ALTER TABLE vendor_correction_requests ADD COLUMN IF NOT EXISTS documents JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Isi data SEBELUM edit tim internal pada registrasi yang sudah disetujui,
-- satu baris per data verifikasi (vendor.<kolom>, contact.<id>, bank.<id>,
-- mapping.<id>, document.<id>). Bila verifikator menolak hasil editnya, data
-- dikembalikan dari sini; begitu verifikasi ulangnya selesai barisnya dihapus.
-- Lihat vendor/staffedit_undo.go.
CREATE TABLE IF NOT EXISTS vendor_staff_edit_undo (
	id SERIAL PRIMARY KEY,
	vendor_id INT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
	review_key TEXT NOT NULL,
	-- Kolom-kolom barisnya sebelum diedit (row_to_json).
	snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
	-- "Sebelum → sesudah" untuk pemberitahuan bila editnya dibatalkan.
	changes JSONB NOT NULL DEFAULT '[]'::jsonb,
	editor TEXT NOT NULL DEFAULT '',
	created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	UNIQUE (vendor_id, review_key)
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
CREATE INDEX IF NOT EXISTS idx_outbox_recent ON email_outbox(id DESC);

-- Jenis email, dipakai untuk membatalkan yang sudah tergantikan.
--
-- Kosong berarti "berdiri sendiri": pemberitahuan hasil verifikasi, ringkasan
-- harian, pengingat masa berlaku. Email semacam itu tidak pernah menggantikan
-- yang lain — dua pemberitahuan berbeda tetap dua hal yang perlu dibaca.
--
-- Yang diberi jenis hanya email yang isinya SEKALI PAKAI dan langsung mati
-- begitu ada penggantinya: kode aktivasi dan tautan reset password.
ALTER TABLE email_outbox ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT '';

-- Dicari saat membatalkan yang tergantikan; sempit ke baris yang masih relevan.
CREATE INDEX IF NOT EXISTS idx_outbox_supersede
	ON email_outbox(recipient, kind) WHERE status = 'pending';`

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

		// (Langkah "Tarif SMU Supplier dipisah dari Tarif SMU Airlines" dicabut:
		// sheet Master & Mapping Tax memuat SMU, Handling, dst. di KEDUA
		// kategori. Lihat pph_sync.go.)

		// Jenis dokumennya disebut "SKET Legalisir KPP" di seluruh tabel
		// referensi, tetapi daftar unggahan memakai nama panjang bernomor
		// peraturan. Dua nama untuk satu berkas, dan nomor peraturannya ikut
		// basi setiap kali aturannya diganti.
		{"nama dokumen SUKET PP 23 / PP 55 disamakan",
			`UPDATE vendor_documents SET doc_type = 'SKET Legalisir KPP'
			 WHERE doc_type = 'SUKET PP 23 / PP 55 (Legalisir KPP)'`},

		// Sertifikat Khusus "setor sendiri" dicabut atas permintaan tim Tax.
		// DINONAKTIFKAN, bukan dihapus: registrasi lama menunjuk barisnya dan
		// harus tetap terbaca dengan tarif yang berlaku dulu. Baris yang sudah
		// disunting superadmin tidak disentuh — keputusannya lebih baru.
		{"Sertifikat Khusus setor sendiri dinonaktifkan",
			`UPDATE special_provisions SET active = FALSE
			 WHERE code = 'umkm_setor_sendiri' AND edited = FALSE`},
	}
	for _, s := range steps {
		if _, err := DB.Exec(s.sql); err != nil {
			log.Printf("database: backfill %q dilewati: %v", s.desc, err)
		}
	}

	// Default Payment Terms naik dari D014 ke D030 (catatan UAT 11/11/2026).
	// Semua vendor yang masih D014 ikut dipindah — SEKALI saja, supaya vendor
	// yang sesudahnya sengaja di-setup Procurement ke D014 tidak ikut tertimpa
	// di setiap startup.
	// Sebelum aturan satu langkah Procurement, SETIAP permintaan yang disetujui
	// diverifikasi ulang.
	fixOnce("edit request lama: reverify (UAT 2026-11-18)",
		`UPDATE vendor_edit_requests SET reverify = TRUE WHERE status IN ('approved', 'applied')`)

	// Registrasi yang SEDANG diverifikasi ulang karena permintaan ubah data
	// saat kolom reverify_source lahir.
	fixOnce("reverify_source permintaan ubah data yang berjalan (UAT 2026-11-26)",
		`UPDATE vendors v SET reverify_source = 'edit_request'
		 WHERE v.status = 'submitted' AND COALESCE((
		     SELECT r.reverify FROM vendor_edit_requests r
		     WHERE r.vendor_id = v.id AND r.status IN ('approved', 'applied')
		     ORDER BY r.id DESC LIMIT 1), FALSE)`)

	fixOnce("payment_terms D014 -> D030 (UAT 2026-11-11)",
		`UPDATE vendors SET payment_terms = 'D030' WHERE payment_terms = 'D014'`)
}

// fixOnce menjalankan perbaikan data satu kali seumur database. Namanya
// dicatat di data_fixes (tabel yang sama dengan roles.revokeOnce); perbaikan
// yang gagal tidak dicatat, jadi dicoba lagi pada startup berikutnya.
func fixOnce(name, sql string) {
	if _, err := DB.Exec(`CREATE TABLE IF NOT EXISTS data_fixes (
		name TEXT PRIMARY KEY,
		applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`); err != nil {
		log.Printf("database: data_fixes tidak bisa dibuat, %q ditunda: %v", name, err)
		return
	}
	tx, err := DB.Begin()
	if err != nil {
		log.Printf("database: %q ditunda: %v", name, err)
		return
	}
	defer tx.Rollback()
	res, err := tx.Exec(`INSERT INTO data_fixes (name) VALUES ($1) ON CONFLICT (name) DO NOTHING`, name)
	if err != nil {
		log.Printf("database: %q ditunda: %v", name, err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return // sudah pernah
	}
	out, err := tx.Exec(sql)
	if err != nil {
		log.Printf("database: %q gagal: %v", name, err)
		return
	}
	if err := tx.Commit(); err != nil {
		log.Printf("database: %q gagal disimpan: %v", name, err)
		return
	}
	n, _ := out.RowsAffected()
	log.Printf("database: %s — %d baris", name, n)
}

const (
	tzDatabaseSQL = `DO $$ BEGIN EXECUTE format('ALTER DATABASE %%I SET timezone TO %%L', current_database(), '%s'); END $$`
	tzRoleSQL     = `DO $$ BEGIN EXECUTE format('ALTER ROLE %%I SET timezone TO %%L', current_user, '%s'); END $$`
)

// setDefaultTimeZone menjadikan zona waktu WIB bawaan database & role ini,
// lapis kedua di samping parameter DSN (database.withTimeZone): connection
// pooler seperti Supabase/Supavisor tidak selalu meneruskan parameter sesi.
// Berlaku untuk koneksi BARU. Kegagalan (hak akses kurang) hanya dicatat.
func setDefaultTimeZone() {
	// Hanya huruf, angka, dan / _ + - : nama zona dari env ditempel ke SQL.
	tz := TimeZone()
	if !regexp.MustCompile(`^[A-Za-z0-9/_+-]+$`).MatchString(tz) {
		log.Printf("database: DB_TIMEZONE %q tidak sah, diabaikan", tz)
		return
	}
	for _, q := range []string{
		fmt.Sprintf(tzDatabaseSQL, tz),
		fmt.Sprintf(tzRoleSQL, tz),
	} {
		if _, err := DB.Exec(q); err != nil {
			log.Printf("database: zona waktu bawaan tidak bisa diatur (%v) — mengandalkan parameter koneksi", err)
		}
	}
	var now string
	if err := DB.QueryRow(`SELECT current_setting('TimeZone')`).Scan(&now); err == nil {
		log.Printf("database: zona waktu sesi %s", now)
	}
}
