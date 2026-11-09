-- Data dummy untuk mencoba filter dashboard staf — HANYA UNTUK DATABASE LOKAL.
--
--   docker compose cp backend/scripts/dummy-data.sql db:/tmp/dummy-data.sql
--   docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -f /tmp/dummy-data.sql'
--
-- Membuat 12 supplier bernama "[DUMMY] ...", masing-masing mewakili satu
-- keadaan yang punya filternya sendiri di dashboard:
--
--   Menunggu verifikasi    belum disentuh tim mana pun (2, beda kelompok pajak)
--   Sudah diverifikasi     Procurement / Tax / Treasury sudah selesai, tim lain belum
--   Menunggu supplier      ada field yang ditolak
--   Disetujui              tiga tim setuju — masa berlaku: belum diatur, masih
--                          lama, hampir habis, kedaluwarsa
--   Permintaan ubah        dari supplier (alamat) dan edit internal (alamat)
--
-- Kelompok pajaknya dibuat berbeda (Barang / Jasa / Penghasilan Lain) supaya
-- filter Kategori ikut terisi, dan tanggal kirimnya disebar 0–40 hari ke
-- belakang supaya urutan "paling lama menunggu" terlihat.
--
-- Cara kerjanya: SATU registrasi yang sudah ada disalin berulang kali beserta
-- kontak, rekening, objek pajak, dan dokumennya. Sumbernya registrasi
-- non-dummy yang sudah disetujui (bila ada), supaya keputusan per field ikut
-- tersalin dan halaman detailnya terlihat wajar. Jadi minimal harus ada satu
-- registrasi dulu — daftarkan satu lewat portal bila databasenya masih kosong.
--
-- Berkas dokumennya TIDAK digandakan: dummy menunjuk berkas yang sama dengan
-- sumbernya. Jangan mengganti dokumen pada supplier dummy — berkas lamanya
-- dihapus dari penyimpanan, dan sumbernya ikut kehilangan berkas itu.
--
-- Aman dijalankan berulang: dummy lama dihapus dulu. Menghapus semuanya:
--
--   DELETE FROM vendors WHERE vendor_name LIKE '[DUMMY]%';
--
-- Tidak ada email yang terkirim dan tidak ada akun yang dibuat.

BEGIN;

DELETE FROM vendors WHERE vendor_name LIKE '[DUMMY]%';

-- Menyalin satu registrasi. roles = tim yang keputusannya ikut disalin dan
-- dianggap sudah mengunci bagiannya.
CREATE FUNCTION pg_temp.dummy_clone(src INT, nama TEXT, nomor INT, pph_ref INT,
                                   roles TEXT[], status_baru TEXT, hari_lalu INT)
RETURNS INT LANGUAGE plpgsql AS $$
DECLARE
	vid INT := nextval(pg_get_serial_sequence('vendors', 'id'));
	waktu TIMESTAMPTZ := now() - make_interval(days => hari_lalu);
BEGIN
	PERFORM set_config('client_min_messages', 'warning', true);
	DROP TABLE IF EXISTS t_v, t_c, t_b, t_m, t_d, peta;
	PERFORM set_config('client_min_messages', 'notice', true);
	CREATE TEMP TABLE peta (jenis TEXT, lama INT, baru INT);

	CREATE TEMP TABLE t_v AS SELECT * FROM vendors WHERE id = src;
	UPDATE t_v SET id = vid, vendor_name = nama, npwp_name = nama,
		registration_no = 'REG-DUMMY-' || lpad(nomor::text, 3, '0'),
		npwp_16 = '99' || lpad(nomor::text, 14, '0'),
		status = status_baru, review_stage = coalesce(array_length(roles, 1), 0), revision = 0,
		owner_user_id = NULL, imported_by = 'dummy', imported_at = waktu,
		created_at = waktu, submitted_at = waktu, first_submitted_at = waktu,
		reviewed_at = CASE WHEN status_baru = 'submitted' THEN NULL ELSE waktu + interval '1 day' END,
		valid_until = NULL, validity_set_by = '', validity_set_at = NULL,
		deactivated_at = NULL, deactivated_by = '', deactivation_reason = '';
	INSERT INTO vendors SELECT * FROM t_v;

	CREATE TEMP TABLE t_c AS SELECT * FROM vendor_contacts WHERE vendor_id = src;
	INSERT INTO peta SELECT 'contact', id, nextval(pg_get_serial_sequence('vendor_contacts', 'id')) FROM t_c;
	UPDATE t_c SET id = p.baru, vendor_id = vid FROM peta p WHERE p.jenis = 'contact' AND p.lama = t_c.id;
	INSERT INTO vendor_contacts SELECT * FROM t_c;

	CREATE TEMP TABLE t_b AS SELECT * FROM vendor_bank_accounts WHERE vendor_id = src;
	INSERT INTO peta SELECT 'bank', id, nextval(pg_get_serial_sequence('vendor_bank_accounts', 'id')) FROM t_b;
	UPDATE t_b SET id = p.baru, vendor_id = vid FROM peta p WHERE p.jenis = 'bank' AND p.lama = t_b.id;
	INSERT INTO vendor_bank_accounts SELECT * FROM t_b;

	CREATE TEMP TABLE t_m AS SELECT * FROM vendor_tax_mappings WHERE vendor_id = src;
	INSERT INTO peta SELECT 'mapping', id, nextval(pg_get_serial_sequence('vendor_tax_mappings', 'id')) FROM t_m;
	UPDATE t_m SET id = p.baru, vendor_id = vid,
		pph_reference_id = coalesce(pph_ref, t_m.pph_reference_id)
		FROM peta p WHERE p.jenis = 'mapping' AND p.lama = t_m.id;
	INSERT INTO vendor_tax_mappings SELECT * FROM t_m;

	CREATE TEMP TABLE t_d AS SELECT * FROM vendor_documents WHERE vendor_id = src;
	INSERT INTO peta SELECT 'document', id, nextval(pg_get_serial_sequence('vendor_documents', 'id')) FROM t_d;
	UPDATE t_d SET id = p.baru, vendor_id = vid FROM peta p WHERE p.jenis = 'document' AND p.lama = t_d.id;
	UPDATE t_d SET mapping_id = p.baru FROM peta p WHERE p.jenis = 'mapping' AND p.lama = t_d.mapping_id;
	UPDATE t_d SET bank_account_id = p.baru FROM peta p WHERE p.jenis = 'bank' AND p.lama = t_d.bank_account_id;
	INSERT INTO vendor_documents SELECT * FROM t_d;

	-- Keputusan per field. Key baris majemuk (contact.<id>, bank.<id>,
	-- mapping.<id>, document.<id>) diterjemahkan ke id salinannya.
	INSERT INTO vendor_field_reviews (vendor_id, stage, role, field_key, status, note, reviewer, updated_at, columns, locked)
	SELECT vid, r.stage, r.role,
		CASE WHEN k IS NULL THEN r.field_key
		     ELSE k[1] || '.' || (SELECT p.baru FROM peta p WHERE p.jenis = k[1] AND p.lama = k[2]::int) || k[3] END,
		'approved', '', 'jne_' || r.role, waktu + interval '1 day', '', FALSE
	FROM vendor_field_reviews r,
	     LATERAL regexp_match(r.field_key, '^(contact|bank|mapping|document)\.(\d+)(.*)$') k
	WHERE r.vendor_id = src AND r.role = ANY(roles)
	  AND (k IS NULL OR EXISTS (SELECT 1 FROM peta p WHERE p.jenis = k[1] AND p.lama = k[2]::int));

	INSERT INTO vendor_review_signoffs (vendor_id, role, reviewer, has_rejection, signed_at)
	SELECT vid, r, 'jne_' || r, FALSE, waktu + interval '1 day' FROM unnest(roles) r;

	RETURN vid;
END $$;

DO $$
DECLARE
	src INT;
	barang INT; jasa INT; sewa INT;
	semua TEXT[] := ARRAY['procurement', 'tax', 'treasury'];
	v INT;
	req INT;
	alamat_lama TEXT;
BEGIN
	SELECT id INTO src FROM vendors
	WHERE vendor_name NOT LIKE '[DUMMY]%'
	ORDER BY (status = 'approved') DESC, (record_type = 'Corporate') DESC, id
	LIMIT 1;
	IF src IS NULL THEN
		RAISE EXCEPTION 'Belum ada registrasi untuk disalin. Daftarkan satu supplier lewat portal dulu.';
	END IF;

	SELECT id INTO barang FROM pph_reference WHERE active AND tax_category = 'Badan'
		AND object_category = 'Pembelian Barang / Material' LIMIT 1;
	SELECT id INTO jasa FROM pph_reference WHERE active AND tax_category = 'Badan'
		AND object_type = 'Jasa Konsultan' LIMIT 1;
	SELECT id INTO sewa FROM pph_reference WHERE active AND tax_category = 'Badan'
		AND object_type LIKE 'Sewa Tanah%' LIMIT 1;

	-- Menunggu verifikasi
	PERFORM pg_temp.dummy_clone(src, '[DUMMY] PT Antrean Baru', 1, jasa, '{}', 'submitted', 1);
	PERFORM pg_temp.dummy_clone(src, '[DUMMY] CV Antrean Lama', 2, barang, '{}', 'submitted', 40);

	-- Sudah diverifikasi oleh satu tim, tim lain belum
	PERFORM pg_temp.dummy_clone(src, '[DUMMY] PT Selesai Procurement', 3, jasa, ARRAY['procurement'], 'submitted', 12);
	PERFORM pg_temp.dummy_clone(src, '[DUMMY] PT Selesai Tax', 4, sewa, ARRAY['tax'], 'submitted', 9);
	PERFORM pg_temp.dummy_clone(src, '[DUMMY] PT Selesai Treasury', 5, barang, ARRAY['treasury'], 'submitted', 6);

	-- Menunggu supplier: NPWP ditolak Tax
	v := pg_temp.dummy_clone(src, '[DUMMY] PT Ditolak Tax', 6, jasa, semua, 'rejected', 15);
	INSERT INTO vendor_field_reviews (vendor_id, stage, role, field_key, status, note, reviewer, updated_at, columns, locked)
	VALUES (v, 1, 'tax', 'vendor.npwp_16', 'rejected',
	        'Nomor NPWP tidak sama dengan kartu NPWP yang diunggah.', 'jne_tax', now(), '', FALSE)
	ON CONFLICT (vendor_id, stage, field_key) DO UPDATE
		SET status = 'rejected', note = EXCLUDED.note, reviewer = EXCLUDED.reviewer;
	UPDATE vendor_review_signoffs SET has_rejection = TRUE WHERE vendor_id = v AND role = 'tax';

	-- Disetujui, dengan empat keadaan masa berlaku
	PERFORM pg_temp.dummy_clone(src, '[DUMMY] PT Disetujui Belum Diatur', 7, barang, semua, 'approved', 30);
	v := pg_temp.dummy_clone(src, '[DUMMY] PT Disetujui Masih Lama', 8, jasa, semua, 'approved', 35);
	UPDATE vendors SET valid_until = current_date + 365, validity_set_by = 'jne_procurement', validity_set_at = now() WHERE id = v;
	v := pg_temp.dummy_clone(src, '[DUMMY] PT Disetujui Hampir Habis', 9, sewa, semua, 'approved', 38);
	UPDATE vendors SET valid_until = current_date + 14, validity_set_by = 'jne_procurement', validity_set_at = now() WHERE id = v;
	v := pg_temp.dummy_clone(src, '[DUMMY] PT Disetujui Kedaluwarsa', 10, jasa, semua, 'approved', 40);
	UPDATE vendors SET valid_until = current_date - 10, validity_set_by = 'jne_procurement', validity_set_at = now() - interval '1 year' WHERE id = v;

	-- Permintaan ubah dari supplier: pindah alamat (blok "alamat")
	v := pg_temp.dummy_clone(src, '[DUMMY] PT Minta Ubah Alamat', 11, barang, semua, 'approved', 25);
	INSERT INTO vendor_edit_requests (vendor_id, requested_by, reason, status, created_at)
	VALUES (v, NULL, '', 'pending', now() - interval '2 days') RETURNING id INTO req;
	INSERT INTO vendor_edit_request_fields (request_id, field_key, requested, old_value, new_value, reason, group_key)
	SELECT req, f, f = 'vendor.address',
		CASE f WHEN 'vendor.address' THEN x.address WHEN 'vendor.province' THEN x.province
		       WHEN 'vendor.city' THEN x.city WHEN 'vendor.district' THEN x.district
		       WHEN 'vendor.village' THEN x.village ELSE x.postal_code END,
		CASE f WHEN 'vendor.address' THEN 'Jl. Gatot Subroto Kav. 52, Gedung Baru Lt. 8'
		       WHEN 'vendor.province' THEN x.province WHEN 'vendor.city' THEN x.city
		       WHEN 'vendor.district' THEN x.district WHEN 'vendor.village' THEN x.village
		       ELSE x.postal_code END,
		'Kantor pindah ke gedung baru mulai bulan depan.', 'alamat'
	FROM vendors x,
	     unnest(ARRAY['vendor.address', 'vendor.province', 'vendor.city',
	                  'vendor.district', 'vendor.village', 'vendor.postal_code']) f
	WHERE x.id = v;

	-- Edit internal: Procurement mengusulkan alamat baru, menunggu Head
	v := pg_temp.dummy_clone(src, '[DUMMY] PT Edit Internal', 12, sewa, semua, 'approved', 20);
	SELECT address INTO alamat_lama FROM vendors WHERE id = v;
	INSERT INTO vendor_correction_requests
		(vendor_id, kind, fields, before_values, changes, documents, requested_by, requested_role, status, created_at)
	VALUES (v, 'fields',
		jsonb_build_object('vendor.address', 'Jl. M.H. Thamrin No. 1, Jakarta Pusat'),
		jsonb_build_object('vendor.address', alamat_lama),
		jsonb_build_array(jsonb_build_object(
			'label', 'Alamat Lengkap', 'reason', '', 'field_key', 'vendor.address', 'group_key', '',
			'new_value', 'Jl. M.H. Thamrin No. 1, Jakarta Pusat', 'old_value', alamat_lama, 'requested', TRUE)),
		'[]'::jsonb, 'jne_procurement', 'procurement', 'pending', now() - interval '1 day');

	RAISE NOTICE 'Dummy dibuat dari registrasi #% — 12 supplier [DUMMY].', src;
END $$;

COMMIT;
