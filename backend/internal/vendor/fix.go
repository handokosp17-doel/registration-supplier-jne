package vendor

// Penerapan perbaikan data oleh supplier.
//
// Key perbaikan memakai format yang sama dengan FieldRef.Key supaya frontend bisa
// mengirim balik key yang ditolak reviewer apa adanya:
//
//	vendor.<kolom>          → kolom di tabel vendors
//	contact.<id>.<kolom>    → satu kolom pada satu contact person
//	mapping.<id>.<kolom>    → satu kolom pada satu objek pajak
//	bank.<id>.<kolom>       → satu kolom pada satu rekening bank
//
// Dokumen tidak lewat sini — penggantiannya butuh unggah berkas
// (lihat replace_document_id di document.go).

import (
	"database/sql"
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"
)

// vendorEditableColumns membatasi kolom yang boleh diubah supplier.
// Kolom master ERP (vendor_code, payment_terms, dst.) sengaja tidak ada di sini.
var vendorEditableColumns = map[string]bool{
	"vendor_name": true, "record_type": true, "address_type": true, "address_purpose": true, "address": true,
	"country": true, "province": true, "city": true, "district": true, "village": true,
	"postal_code": true, "email": true, "fax": true,
	"business_category": true, "web_url": true,
	"npwp_name": true, "npwp_address": true, "npwp_16": true, "npwp_nitku": true, "pkp_status": true,
	// Kolom bank_* di tabel vendors tidak ada di sini. Sejak rekening pindah ke
	// tabelnya sendiri, kolom itu hanya salinan rekening utama — menulisinya
	// langsung akan tertimpa syncPrimaryBankFromAccounts pada sinkron berikutnya,
	// jadi perbaikannya tampak berhasil lalu diam-diam hilang.
	"payment_method": true,
}

// `bank_name` sengaja TIDAK ada di sini: ia turunan dari bank_code3 + nomor
// rekening, dan hanya boleh berubah lewat fixBankColumn yang menghitungnya
// ulang. `bank_code3` ada karena ia pasangan bank_group — mengganti bank tanpa
// mengganti singkatannya menghasilkan Nama Bank yang menunjuk bank lama.
var bankEditableColumns = map[string]bool{
	"bank_group": true, "bank_code3": true,
	"bank_account_name": true, "bank_account_number": true,
	"bank_currency": true, "bank_country": true, "bank_swift_code": true, "bank_branch": true,
}

// `name` sengaja TIDAK ada di sini: ia turunan dari first_name + last_name,
// dan hanya boleh berubah lewat fixContactColumn yang menghitungnya ulang.
// `email` tidak ada di sini: email supplier tunggal dan disimpan di level
// vendor. Kolom email per kontak tetap ada di tabel tetapi tidak pernah diisi
// maupun diubah dari mana pun.
// Kolom alamat tambahan yang boleh diubah — seluruh isinya.
var addressEditableColumns = map[string]bool{
	"address_type": true, "address_purpose": true, "country": true, "province": true,
	"city": true, "district": true, "village": true, "postal_code": true, "address": true,
}

var contactEditableColumns = map[string]bool{
	"first_name": true, "last_name": true,
	"contact_type": true, "department": true, "job_title": true, "phone": true, "phone2": true, "email": true,
}

// applyFieldFix menerapkan satu perbaikan. Error yang dikembalikan sudah berupa
// pesan yang layak ditampilkan ke pengguna.
//
// Setelah data berubah, keputusan reviewer atas field tersebut dibatalkan —
// persetujuan lama tidak lagi mewakili isi yang baru. Field yang tidak disentuh
// tetap memegang persetujuannya, sehingga reviewer hanya perlu memeriksa yang
// benar-benar berubah.
func applyFieldFix(tx *sql.Tx, vendorID, revision int, key, value, label string) error {
	if _, err := writeField(tx, vendorID, revision, key, value, label, ActorSupplier); err != nil {
		return err
	}

	reviewKey := reviewKeyOf(key)
	if err := invalidateFieldReview(tx, vendorID, reviewKey); err != nil {
		return errors.New("Gagal memperbarui status verifikasi data ini")
	}
	// Field ini dihitung sudah ditinjau supplier. Penandanya bertahan sampai
	// registrasi dikirim, jadi menyimpan berkali-kali tidak mengunci apa pun.
	//
	// Yang dikirim key PERBAIKAN (bank.4.bank_account_number), bukan key
	// review-nya. Baris terbuka bisa tercatat dalam bentuk kolom maupun baris,
	// dan MarkTouched menandai keduanya — mengirim key review saja akan meleset
	// setiap kali yang terbuka hanya satu kolom.
	if err := MarkTouched(tx, vendorID, key); err != nil {
		return errors.New("Gagal mencatat peninjauan data ini")
	}
	return nil
}

// writeField menulis satu kolom dan mencatatnya di riwayat — tanpa menyentuh
// pembukuan verifikasi sama sekali.
//
// Dipisahkan dari applyFieldFix karena pemakai keduanya — koreksi tim internal
// (lihat correction.go) — membukukan hal yang BERBEDA. Keduanya sama-sama
// membatalkan keputusan tim atas field yang disentuh, tetapi hanya supplier
// yang punya daftar field terbuka untuk ditandai sudah ditinjau. Memanggil
// MarkTouched untuk koreksi tim internal akan menaburkan baris yang tidak
// pernah dibaca siapa pun, dan membuat EditableFields mengira ada yang sedang
// terbuka untuk supplier.
//
// Yang TETAP sama untuk keduanya: aturan pengisian, penulis kolomnya, dan
// pencatatan riwayat. Itu yang membuat satu nilai tidak bisa sah lewat satu
// pintu dan ditolak lewat pintu lainnya.
//
// Mengembalikan isi SEBELUMNYA, dalam bentuk yang sama dengan yang tercatat di
// riwayat. Koreksi tim internal memakainya untuk memberi tahu supplier apa yang
// berubah pada datanya — "sebelum → sesudah", bukan cuma "ada yang diubah".
func writeField(tx *sql.Tx, vendorID, revision int, key, value, label, actor string) (string, error) {
	// Aturan pengisian dipakai bersama form registrasi, jadi nilai yang lolos di
	// sini pasti juga lolos kalau diketik saat mendaftar (lihat rules.go).
	if !emptyKodeBoqAllowed(tx, vendorID, key, value) {
		if err := ValidateFieldValue(key, value); err != nil {
			return "", err
		}
	}
	// Tarif & kategori PPh khusus hanya boleh ditulis tim internal. Penjaganya
	// di sini, di satu-satunya penulis kolom, supaya jalur mana pun yang
	// bertindak atas nama supplier — perbaikan data, permintaan ubah data —
	// ditolak di tempat yang sama.
	if actor == ActorSupplier && IsStaffOnlyField(key) {
		return "", fmt.Errorf("Kolom ini hanya bisa diubah tim JNE")
	}
	value = strings.TrimSpace(value)

	parts := strings.Split(key, ".")

	// Nilai lama dibaca lebih dulu supaya bisa masuk riwayat. Bila terjadi
	// kegagalan baca, riwayatnya kehilangan "isi sebelumnya" — tidak ideal, tapi
	// jauh lebih baik daripada menggagalkan perbaikan datanya.
	var before string

	var err error
	switch {
	case len(parts) == 2 && parts[0] == "vendor":
		before = currentFieldValue(tx, "vendors", parts[1], "id", vendorID, vendorID)
		err = fixVendorColumn(tx, vendorID, parts[1], value)

	case len(parts) == 3 && parts[0] == "contact":
		if id, convErr := strconv.Atoi(parts[1]); convErr == nil {
			before = currentFieldValue(tx, "vendor_contacts", parts[2], "id", id, vendorID)
		}
		err = fixContactColumn(tx, vendorID, parts[1], parts[2], value)

	case len(parts) == 3 && parts[0] == "address":
		if id, convErr := strconv.Atoi(parts[1]); convErr == nil {
			before = currentFieldValue(tx, "vendor_addresses", parts[2], "id", id, vendorID)
		}
		err = fixAddressColumn(tx, vendorID, parts[1], parts[2], value)

	case len(parts) == 3 && parts[0] == "bank":
		if id, convErr := strconv.Atoi(parts[1]); convErr == nil {
			before = currentFieldValue(tx, "vendor_bank_accounts", parts[2], "id", id, vendorID)
		}
		err = fixBankColumn(tx, vendorID, parts[1], parts[2], value)

	case len(parts) == 3 && parts[0] == "mapping" && mappingEditableColumns[parts[2]]:
		if id, convErr := strconv.Atoi(parts[1]); convErr == nil {
			before = mappingFieldBefore(tx, parts[2], id, vendorID)
		}
		err = fixMappingColumn(tx, vendorID, parts[1], parts[2], value)

	default:
		return "", fmt.Errorf("Field tidak dikenal: %s", key)
	}
	if err != nil {
		return "", err
	}

	// Hanya nilai yang benar-benar berubah yang masuk riwayat — menekan
	// "sudah sesuai" tidak menghasilkan baris apa pun.
	//
	// Yang dicatat kalimatnya, bukan id-nya: riwayat berisi "Objek Pajak
	// Supplier: 41 → 58" tidak bisa dibaca siapa pun setahun dari sekarang,
	// dan riwayat memang dibuat untuk dibaca belakangan.
	LogFieldChange(tx, vendorID, revision, key, label, before,
		describeProposedValue(key, value), actor)
	return before, nil
}

func fixVendorColumn(tx *sql.Tx, vendorID int, column, value string) error {
	if !vendorEditableColumns[column] {
		return fmt.Errorf("Field tidak bisa diubah sendiri: vendor.%s", column)
	}
	// Nama kolom berasal dari whitelist di atas, jadi aman diinterpolasi;
	// nilainya tetap lewat parameter.
	query := fmt.Sprintf(`UPDATE vendors SET %s = $1 WHERE id = $2`, column)
	if _, err := tx.Exec(query, value, vendorID); err != nil {
		return errors.New("Gagal menyimpan perubahan data supplier")
	}
	return nil
}

func fixContactColumn(tx *sql.Tx, vendorID int, rawID, column, value string) error {
	contactID, err := strconv.Atoi(rawID)
	if err != nil {
		return fmt.Errorf("Kontak tidak valid: contact.%s", rawID)
	}
	if !contactEditableColumns[column] {
		return fmt.Errorf("Field kontak tidak bisa diubah: %s", column)
	}

	// Mengubah nama depan atau belakang sekaligus menyusun ulang `name`.
	//
	// Dikerjakan dalam satu statement, bukan dua: kalau yang kedua gagal,
	// nama lengkapnya akan bertahan dalam bentuk lama sementara bagiannya sudah
	// baru — persis keadaan tidak sinkron yang ingin dihindari.
	query := fmt.Sprintf(`UPDATE vendor_contacts SET %s = $1 WHERE id = $2 AND vendor_id = $3`, column)
	if column == "first_name" || column == "last_name" {
		query = fmt.Sprintf(`UPDATE vendor_contacts
			SET %s = $1,
			    name = btrim(
			        CASE WHEN '%s' = 'first_name' THEN $1 ELSE first_name END || ' ' ||
			        CASE WHEN '%s' = 'last_name'  THEN $1 ELSE last_name  END)
			WHERE id = $2 AND vendor_id = $3`, column, column, column)
	}

	res, err := tx.Exec(query, value, contactID, vendorID)
	if err != nil {
		return errors.New("Gagal menyimpan perubahan kontak")
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errors.New("Kontak tidak ditemukan pada registrasi ini")
	}
	return nil
}

func fixAddressColumn(tx *sql.Tx, vendorID int, rawID, column, value string) error {
	addressID, err := strconv.Atoi(rawID)
	if err != nil {
		return fmt.Errorf("Alamat tidak valid: address.%s", rawID)
	}
	if !addressEditableColumns[column] {
		return fmt.Errorf("Field alamat tidak bisa diubah: %s", column)
	}
	if column == "country" {
		value = countryOr(value)
	}
	// Nama kolom berasal dari whitelist di atas, jadi aman diinterpolasi.
	query := fmt.Sprintf(`UPDATE vendor_addresses SET %s = $1 WHERE id = $2 AND vendor_id = $3`, column)
	res, err := tx.Exec(query, value, addressID, vendorID)
	if err != nil {
		return errors.New("Gagal menyimpan perubahan alamat")
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errors.New("Alamat tidak ditemukan pada registrasi ini")
	}
	return nil
}

func fixBankColumn(tx *sql.Tx, vendorID int, rawID, column, value string) error {
	accountID, err := strconv.Atoi(rawID)
	if err != nil {
		return fmt.Errorf("Rekening tidak valid: bank.%s", rawID)
	}
	if !bankEditableColumns[column] {
		return fmt.Errorf("Field rekening tidak bisa diubah: %s", column)
	}
	if column == "bank_country" {
		value = countryOr(value)
	}
	if column == "bank_swift_code" {
		value = NormalizeSwift(value)
	}

	// Nama kolom berasal dari whitelist di atas, jadi aman diinterpolasi.
	query := fmt.Sprintf(`UPDATE vendor_bank_accounts SET %s = $1 WHERE id = $2 AND vendor_id = $3`, column)
	res, err := tx.Exec(query, value, accountID, vendorID)
	if err != nil {
		return errors.New("Gagal menyimpan perubahan rekening")
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errors.New("Rekening tidak ditemukan pada registrasi ini")
	}

	// Nama Bank dirakit ulang dari nilai yang baru tersimpan, bukan dari nilai
	// yang masuk: perbaikan bisa menyentuh singkatan atau nomor rekening, dan
	// membacanya kembali membuat kedua jalur itu tidak perlu dibedakan.
	if column == "bank_code3" || column == "bank_account_number" {
		var code3, accountNo string
		if err := tx.QueryRow(`SELECT bank_code3, bank_account_number
			FROM vendor_bank_accounts WHERE id = $1`, accountID).Scan(&code3, &accountNo); err != nil {
			return errors.New("Gagal menyusun ulang Nama Bank")
		}
		if _, err := tx.Exec(`UPDATE vendor_bank_accounts SET bank_name = $1 WHERE id = $2`,
			BankDisplayName(code3, accountNo), accountID); err != nil {
			return errors.New("Gagal menyusun ulang Nama Bank")
		}
	}
	return nil
}

// Kolom objek pajak yang boleh diubah supplier.
//
// Hanya tiga, karena tabel vendor_tax_mappings memang hanya menyimpan tiga hal:
// baris mana di tabel referensi pajak yang dipilih, Sertifikat Khusus mana yang
// menyertainya, dan nomor BOQ-nya. Jenis Transaksi, Objek Pajak, Kualifikasi,
// Tarif, Kategori PPh, dan Dokumen Wajib semuanya dibaca lewat JOIN ke
// pph_reference — jadi mengubah pph_reference_id mengubah keenamnya sekaligus,
// dan tidak ada jalan bagi keenamnya untuk saling bertentangan.
//
// tax_category sengaja TIDAK ada di sini: Subjek Pajak dikunci satu untuk
// seluruh registrasi, dan menggantinya pada satu baris saja akan membuat satu
// registrasi punya dua subjek pajak. Penjaganya ada di fixMappingReference.
var mappingEditableColumns = map[string]bool{
	"pph_reference_id": true, "special_provision_id": true, "kode_boq": true, "note": true,
	// Khusus tim internal — gerbangnya di writeField (IsStaffOnlyField).
	"rate_override": true, "pph_category_override": true,
}

// mappingFieldBefore membaca nilai lama untuk riwayat.
//
// Untuk kolom id, yang dicatat bukan angkanya melainkan kalimat yang dibaca
// orang. Riwayat berisi "pph_reference_id: 41 → 58" tidak memberi tahu siapa
// pun apa yang sebenarnya berubah.
func mappingFieldBefore(tx *sql.Tx, column string, mappingID, vendorID int) string {
	switch column {
	case "pph_reference_id":
		var s string
		err := tx.QueryRow(`
			SELECT btrim(concat_ws(' · ', r.object_category, r.object_type, r.qualification))
			FROM vendor_tax_mappings m
			JOIN pph_reference r ON r.id = m.pph_reference_id
			WHERE m.id = $1 AND m.vendor_id = $2`, mappingID, vendorID).Scan(&s)
		if err != nil {
			return ""
		}
		return s
	case "special_provision_id":
		var s string
		err := tx.QueryRow(`
			SELECT COALESCE(sp.label, '')
			FROM vendor_tax_mappings m
			LEFT JOIN special_provisions sp ON sp.id = m.special_provision_id
			WHERE m.id = $1 AND m.vendor_id = $2`, mappingID, vendorID).Scan(&s)
		if err != nil {
			return ""
		}
		return s
	case "note":
		return currentFieldValue(tx, "vendor_tax_mappings", "note", "id", mappingID, vendorID)
	case "rate_override":
		var r *float64
		if err := tx.QueryRow(`SELECT rate_override FROM vendor_tax_mappings WHERE id = $1 AND vendor_id = $2`,
			mappingID, vendorID).Scan(&r); err != nil || r == nil {
			return ""
		}
		return formatPercent(*r)
	case "pph_category_override":
		return currentFieldValue(tx, "vendor_tax_mappings", "pph_category_override", "id", mappingID, vendorID)
	default:
		return currentFieldValue(tx, "vendor_tax_mappings", "kode_boq", "id", mappingID, vendorID)
	}
}

func fixMappingColumn(tx *sql.Tx, vendorID int, rawID, column, value string) error {
	mappingID, err := strconv.Atoi(rawID)
	if err != nil {
		return fmt.Errorf("Objek pajak tidak valid: mapping.%s", rawID)
	}
	if !mappingEditableColumns[column] {
		return fmt.Errorf("Field objek pajak tidak bisa diubah: %s", column)
	}

	switch column {
	case "pph_reference_id":
		return fixMappingReference(tx, vendorID, mappingID, value)
	case "special_provision_id":
		return fixMappingProvision(tx, vendorID, mappingID, value)
	case "rate_override":
		return fixMappingRate(tx, vendorID, mappingID, value)
	case "pph_category_override":
		return fixMappingCategory(tx, vendorID, mappingID, value)
	case "note":
		res, err := tx.Exec(`UPDATE vendor_tax_mappings SET note = $1 WHERE id = $2 AND vendor_id = $3`,
			value, mappingID, vendorID)
		if err != nil {
			return errors.New("Gagal menyimpan keterangan objek pajak")
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return errors.New("Objek pajak tidak ditemukan pada registrasi ini")
		}
		return nil
	}

	// Pembelian barang tidak punya Kode BOQ (KodeBoqApplies): yang mengisinya
	// ditolak, bukan disimpan diam-diam lalu tidak pernah dipakai. Key
	// perbaikan diurutkan OrderedFixKeys, jadi objek pajak yang diganti
	// bersamaan sudah tersimpan saat baris ini berjalan.
	var objectCategory string
	if err := tx.QueryRow(`
		SELECT r.object_category
		FROM vendor_tax_mappings m
		JOIN pph_reference r ON r.id = m.pph_reference_id
		WHERE m.id = $1 AND m.vendor_id = $2`, mappingID, vendorID).Scan(&objectCategory); err == nil &&
		!KodeBoqApplies(objectCategory) && strings.TrimSpace(value) != "" {
		return errors.New("Kode Bukti Potong Pajak / Kode Pajak BOQ tidak diisi untuk Pembelian Barang / " +
			"Material — pembelian barang tidak dipotong PPh, jadi tidak ada kode bukti potongnya")
	}

	res, err := tx.Exec(`UPDATE vendor_tax_mappings SET kode_boq = $1 WHERE id = $2 AND vendor_id = $3`,
		value, mappingID, vendorID)
	if err != nil {
		return errors.New("Gagal menyimpan perubahan objek pajak")
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errors.New("Objek pajak tidak ditemukan pada registrasi ini")
	}
	return nil
}

// fixMappingReference memindahkan satu baris objek pajak ke baris referensi
// lain — inilah yang mengubah Jenis Transaksi, Objek Pajak, Kualifikasi, Tarif,
// Kategori PPh, dan Dokumen Wajib sekaligus.
//
// Dua penjaga, keduanya ditegakkan di sini dan bukan hanya di layar:
//
//  1. Subjek Pajak harus tetap sama. Ia milik seluruh registrasi, bukan milik
//     satu baris; membiarkannya berubah di satu baris akan membuat
//     vendor_tax_category dan seluruh perlakuan pajaknya bergantung pada baris
//     mana yang kebetulan dibaca lebih dulu.
//  2. Barisnya harus masih aktif. Yang dinonaktifkan superadmin tidak lagi
//     ditawarkan ke siapa pun — registrasi lama tetap menunjuk baris lamanya,
//     tetapi tidak boleh ada yang PINDAH ke sana sekarang.
func fixMappingReference(tx *sql.Tx, vendorID, mappingID int, value string) error {
	refID, err := strconv.Atoi(strings.TrimSpace(value))
	if err != nil || refID <= 0 {
		return errors.New("Objek pajak yang dipilih tidak dikenali")
	}

	var lama string
	err = tx.QueryRow(`
		SELECT r.tax_category
		FROM vendor_tax_mappings m
		JOIN pph_reference r ON r.id = m.pph_reference_id
		WHERE m.id = $1 AND m.vendor_id = $2`, mappingID, vendorID).Scan(&lama)
	if errors.Is(err, sql.ErrNoRows) {
		return errors.New("Objek pajak tidak ditemukan pada registrasi ini")
	}
	if err != nil {
		return errors.New("Gagal membaca objek pajak yang sekarang")
	}

	var baru, kategoriObjek string
	var aktif bool
	err = tx.QueryRow(`SELECT tax_category, object_category, active FROM pph_reference WHERE id = $1`, refID).
		Scan(&baru, &kategoriObjek, &aktif)
	if errors.Is(err, sql.ErrNoRows) {
		return errors.New("Objek pajak yang dipilih tidak ada di daftar")
	}
	if err != nil {
		return errors.New("Gagal membaca daftar objek pajak")
	}
	if !aktif {
		return errors.New("Objek pajak yang dipilih sudah tidak dipakai lagi. Pilih yang lain dari daftar.")
	}
	if baru != lama {
		return fmt.Errorf("Subjek Pajak Supplier tetap %s untuk seluruh objek pajak pada registrasi ini, "+
			"jadi objek pajak dari subjek %s tidak bisa dipilih di sini.", lama, baru)
	}

	// Sertifikat Khusus ikut dilepas: ia dipilih untuk objek pajak yang lama,
	// dan tarif penggantinya belum tentu berlaku untuk yang baru. Dibiarkan
	// menempel, tarif efektifnya akan diam-diam datang dari sertifikat yang
	// tidak ada hubungannya dengan objek pajak yang sekarang.
	//
	// Tarif & kategori khusus ikut dilepas dengan alasan yang sama: keduanya
	// ditetapkan untuk objek pajak yang lama. Tarif 1,5% yang disepakati untuk
	// Jasa Teknik tidak otomatis berlaku untuk Sewa Kendaraan.
	//
	// Pindah ke pembelian barang ikut mengosongkan Kode BOQ: kode bukti potong
	// objek yang lama tidak berarti apa-apa untuk objek yang tidak dipotong PPh.
	res, err := tx.Exec(`
		UPDATE vendor_tax_mappings
		SET pph_reference_id = $1, special_provision_id = NULL,
		    rate_override = NULL, pph_category_override = '',
		    kode_boq = CASE WHEN $4 THEN kode_boq ELSE '' END
		WHERE id = $2 AND vendor_id = $3`, refID, mappingID, vendorID, KodeBoqApplies(kategoriObjek))
	if err != nil {
		return errors.New("Gagal menyimpan perubahan objek pajak")
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errors.New("Objek pajak tidak ditemukan pada registrasi ini")
	}
	return nil
}

// fixMappingProvision mengganti (atau melepas) Sertifikat Khusus satu objek
// pajak. Nilai kosong berarti tidak memakai sertifikat apa pun.
func fixMappingProvision(tx *sql.Tx, vendorID, mappingID int, value string) error {
	value = strings.TrimSpace(value)
	if value == "" {
		if _, err := tx.Exec(`
			UPDATE vendor_tax_mappings SET special_provision_id = NULL
			WHERE id = $1 AND vendor_id = $2`, mappingID, vendorID); err != nil {
			return errors.New("Gagal melepas Sertifikat Khusus")
		}
		return nil
	}

	provID, err := strconv.Atoi(value)
	if err != nil || provID <= 0 {
		return errors.New("Sertifikat Khusus yang dipilih tidak dikenali")
	}

	var aktif bool
	err = tx.QueryRow(`SELECT active FROM special_provisions WHERE id = $1`, provID).Scan(&aktif)
	if errors.Is(err, sql.ErrNoRows) {
		return errors.New("Sertifikat Khusus yang dipilih tidak ada di daftar")
	}
	if err != nil {
		return errors.New("Gagal membaca daftar Sertifikat Khusus")
	}
	if !aktif {
		return errors.New("Sertifikat Khusus yang dipilih sudah tidak dipakai lagi. Pilih yang lain dari daftar.")
	}

	res, err := tx.Exec(`
		UPDATE vendor_tax_mappings SET special_provision_id = $1
		WHERE id = $2 AND vendor_id = $3`, provID, mappingID, vendorID)
	if err != nil {
		return errors.New("Gagal menyimpan Sertifikat Khusus")
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errors.New("Objek pajak tidak ditemukan pada registrasi ini")
	}
	return nil
}

// syncPrimaryBankFromAccounts menyalin rekening pertama ke kolom bank_* di tabel
// vendors.
//
// Kolom-kolom itu tetap ada setelah rekening dipindah ke tabel sendiri: staging
// ke ERP, sheet Vendor Master, dan seluruh kode lama membacanya. Menghapusnya
// berarti mengubah semua itu sekaligus; menyalinnya berarti keduanya selalu
// sama tanpa ada yang perlu tahu.
//
// Vendor tanpa rekening (pembayaran tunai, atau rekening terakhirnya dihapus)
// mengosongkan kolomnya — bukan membiarkan rekening lama tertinggal di sana.
func syncPrimaryBankFromAccounts(tx *sql.Tx, vendorID int) error {
	_, err := tx.Exec(`UPDATE vendors v SET
			bank_group          = COALESCE(b.bank_group, ''),
			bank_name           = COALESCE(b.bank_name, ''),
			bank_account_name   = COALESCE(b.bank_account_name, ''),
			bank_account_number = COALESCE(b.bank_account_number, ''),
			bank_currency       = COALESCE(b.bank_currency, ''),
			bank_country        = COALESCE(b.bank_country, $2)
		FROM (SELECT $1::int AS id) x
		LEFT JOIN vendor_bank_accounts b
		  ON b.id = (SELECT id FROM vendor_bank_accounts
		             WHERE vendor_id = $1 ORDER BY sort_order, id LIMIT 1)
		WHERE v.id = x.id`, vendorID, DefaultCountry)
	return err
}

// syncPrimaryContactFromContacts menyalin kontak pertama ke kolom kontak di tabel
// vendors, kebalikan dari syncPrimaryContactFromVendor di handler.go.
func syncPrimaryContactFromContacts(tx *sql.Tx, vendorID int) error {
	_, err := tx.Exec(`UPDATE vendors v SET
			contact_name = c.name,
			contact_type = c.contact_type,
			phone = c.phone,
			mobile = c.phone2,
			primary_contact = c.phone
		FROM vendor_contacts c
		WHERE c.vendor_id = v.id AND v.id = $1
		  AND c.id = (SELECT id FROM vendor_contacts WHERE vendor_id = $1 ORDER BY sort_order, id LIMIT 1)`,
		vendorID)
	return err
}

// fixMappingRate menetapkan (atau mencabut) tarif PPh khusus satu objek pajak.
//
// Nilai yang SAMA dengan tarif tabel disimpan sebagai NULL. "Tarif khusus" di
// layar harus selalu berarti ada yang berbeda; menyimpan tarif tabel sebagai
// tarif khusus membuat penandanya menyala untuk hal yang tidak menyimpang, dan
// tanda yang menyala tanpa alasan adalah tanda yang berhenti dibaca.
func fixMappingRate(tx *sql.Tx, vendorID, mappingID int, value string) error {
	rate, err := ParseRatePercent(value)
	if err != nil {
		return err
	}
	var tabel *float64
	if err := tx.QueryRow(`
		SELECT r.rate FROM vendor_tax_mappings m
		JOIN pph_reference r ON r.id = m.pph_reference_id
		WHERE m.id = $1 AND m.vendor_id = $2`, mappingID, vendorID).Scan(&tabel); err != nil {
		return errors.New("Objek pajak tidak ditemukan pada registrasi ini")
	}
	if SameRate(rate, tabel) {
		rate = nil
	}
	if _, err := tx.Exec(`UPDATE vendor_tax_mappings SET rate_override = $1 WHERE id = $2 AND vendor_id = $3`,
		rate, mappingID, vendorID); err != nil {
		return errors.New("Gagal menyimpan tarif PPh khusus")
	}
	return nil
}

// fixMappingCategory menetapkan (atau mencabut) kategori PPh khusus.
//
// Nilainya harus kategori yang SUDAH dikenal — yang dipakai tabel objek pajak
// atau Sertifikat Khusus. Kategori PPh adalah istilah pajak yang dibaca ERP
// dan laporan potong-pungut; salah ketik "PPh23" tanpa spasi akan terlihat
// benar di layar dan tidak cocok dengan apa pun di laporan.
func fixMappingCategory(tx *sql.Tx, vendorID, mappingID int, value string) error {
	value = strings.TrimSpace(value)
	var tabel string
	if err := tx.QueryRow(`
		SELECT r.pph_category FROM vendor_tax_mappings m
		JOIN pph_reference r ON r.id = m.pph_reference_id
		WHERE m.id = $1 AND m.vendor_id = $2`, mappingID, vendorID).Scan(&tabel); err != nil {
		return errors.New("Objek pajak tidak ditemukan pada registrasi ini")
	}
	if value != "" && value != tabel {
		var dikenal bool
		if err := tx.QueryRow(`
			SELECT EXISTS (SELECT 1 FROM pph_reference WHERE pph_category = $1)
			    OR EXISTS (SELECT 1 FROM special_provisions WHERE pph_category = $1)`,
			value).Scan(&dikenal); err != nil || !dikenal {
			return fmt.Errorf("Kategori PPh %q tidak dikenal — pakai kategori yang ada di tabel Data Pajak", value)
		}
	}
	if value == tabel {
		value = ""
	}
	if _, err := tx.Exec(`UPDATE vendor_tax_mappings SET pph_category_override = $1 WHERE id = $2 AND vendor_id = $3`,
		value, mappingID, vendorID); err != nil {
		return errors.New("Gagal menyimpan kategori PPh khusus")
	}
	return nil
}

// formatPercent menulis tarif pecahan sebagai persen yang dibaca orang.
func formatPercent(r float64) string {
	return strconv.FormatFloat(math.Round(r*100*10000)/10000, 'f', -1, 64) + "%"
}
