package vendor

// Penerapan perbaikan data oleh supplier.
//
// Key perbaikan memakai format yang sama dengan FieldRef.Key supaya frontend bisa
// mengirim balik key yang ditolak reviewer apa adanya:
//
//	vendor.<kolom>          → kolom di tabel vendors
//	contact.<id>.<kolom>    → satu kolom pada satu contact person
//	mapping.<id>.kode_boq   → Kode BOQ satu objek pajak
//	bank.<id>.<kolom>       → satu kolom pada satu rekening bank
//
// Dokumen tidak lewat sini — penggantiannya butuh unggah berkas
// (lihat replace_document_id di document.go).

import (
	"database/sql"
	"errors"
	"fmt"
	"strconv"
	"strings"
)

// vendorEditableColumns membatasi kolom yang boleh diubah supplier.
// Kolom master ERP (vendor_code, payment_terms, dst.) sengaja tidak ada di sini.
var vendorEditableColumns = map[string]bool{
	"vendor_name": true, "record_type": true, "address_type": true, "address": true,
	"country": true, "province": true, "city": true, "district": true, "village": true,
	"postal_code": true, "email": true, "fax": true,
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
	"bank_currency": true, "bank_country": true,
}

// `name` sengaja TIDAK ada di sini: ia turunan dari first_name + last_name,
// dan hanya boleh berubah lewat fixContactColumn yang menghitungnya ulang.
// `email` tidak ada di sini: email supplier tunggal dan disimpan di level
// vendor. Kolom email per kontak tetap ada di tabel tetapi tidak pernah diisi
// maupun diubah dari mana pun.
var contactEditableColumns = map[string]bool{
	"first_name": true, "last_name": true,
	"contact_type": true, "phone": true, "phone2": true,
}

// applyFieldFix menerapkan satu perbaikan. Error yang dikembalikan sudah berupa
// pesan yang layak ditampilkan ke pengguna.
//
// Setelah data berubah, keputusan reviewer atas field tersebut dibatalkan —
// persetujuan lama tidak lagi mewakili isi yang baru. Field yang tidak disentuh
// tetap memegang persetujuannya, sehingga reviewer hanya perlu memeriksa yang
// benar-benar berubah.
func applyFieldFix(tx *sql.Tx, vendorID, revision int, key, value, label string) error {
	// Aturan pengisian dipakai bersama form registrasi, jadi nilai yang lolos di
	// sini pasti juga lolos kalau diketik saat mendaftar (lihat rules.go).
	if err := ValidateFieldValue(key, value); err != nil {
		return err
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

	case len(parts) == 3 && parts[0] == "bank":
		if id, convErr := strconv.Atoi(parts[1]); convErr == nil {
			before = currentFieldValue(tx, "vendor_bank_accounts", parts[2], "id", id, vendorID)
		}
		err = fixBankColumn(tx, vendorID, parts[1], parts[2], value)

	case len(parts) == 3 && parts[0] == "mapping" && parts[2] == "kode_boq":
		if id, convErr := strconv.Atoi(parts[1]); convErr == nil {
			before = currentFieldValue(tx, "vendor_tax_mappings", "kode_boq", "id", id, vendorID)
		}
		err = fixMappingBoq(tx, vendorID, parts[1], value)

	default:
		return fmt.Errorf("Field tidak dikenal: %s", key)
	}
	if err != nil {
		return err
	}

	// Hanya nilai yang benar-benar berubah yang masuk riwayat — menekan
	// "sudah sesuai" tidak menghasilkan baris apa pun.
	LogFieldChange(tx, vendorID, revision, key, label, before, value, ActorSupplier)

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

func fixMappingBoq(tx *sql.Tx, vendorID int, rawID, value string) error {
	mappingID, err := strconv.Atoi(rawID)
	if err != nil {
		return fmt.Errorf("Objek pajak tidak valid: mapping.%s", rawID)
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
