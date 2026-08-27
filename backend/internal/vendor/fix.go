package vendor

// Penerapan perbaikan data oleh supplier.
//
// Key perbaikan memakai format yang sama dengan FieldRef.Key supaya frontend bisa
// mengirim balik key yang ditolak reviewer apa adanya:
//
//	vendor.<kolom>          → kolom di tabel vendors
//	contact.<id>.<kolom>    → satu kolom pada satu contact person
//	mapping.<id>.kode_boq   → Kode BOQ satu objek pajak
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
	"province": true, "city": true, "district": true, "village": true,
	"postal_code": true, "email": true, "fax": true,
	"npwp_name": true, "npwp_address": true, "npwp_nitku": true, "pkp_status": true,
	"payment_method": true, "bank_group": true, "bank_name": true,
	"bank_account_name": true, "bank_account_number": true, "bank_currency": true,
}

// `name` sengaja TIDAK ada di sini: ia turunan dari first_name + last_name,
// dan hanya boleh berubah lewat fixContactColumn yang menghitungnya ulang.
var contactEditableColumns = map[string]bool{
	"first_name": true, "last_name": true,
	"contact_type": true, "email": true, "phone": true, "phone2": true,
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
	if err := MarkTouched(tx, vendorID, reviewKey); err != nil {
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
