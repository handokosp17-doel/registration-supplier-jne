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
	"province": true, "city": true, "postal_code": true, "email": true, "fax": true,
	"npwp_name": true, "npwp_address": true, "npwp_nitku": true, "pkp_status": true,
	"payment_method": true, "bank_group": true, "bank_name": true,
	"bank_account_name": true, "bank_account_number": true, "bank_currency": true,
}

var contactEditableColumns = map[string]bool{
	"name": true, "contact_type": true, "email": true, "phone": true, "phone2": true,
}

// applyFieldFix menerapkan satu perbaikan. Error yang dikembalikan sudah berupa
// pesan yang layak ditampilkan ke pengguna.
//
// Setelah data berubah, keputusan reviewer atas field tersebut dibatalkan —
// persetujuan lama tidak lagi mewakili isi yang baru. Field yang tidak disentuh
// tetap memegang persetujuannya, sehingga reviewer hanya perlu memeriksa yang
// benar-benar berubah.
func applyFieldFix(tx *sql.Tx, vendorID int, key, value string) error {
	parts := strings.Split(key, ".")

	var err error
	switch {
	case len(parts) == 2 && parts[0] == "vendor":
		err = fixVendorColumn(tx, vendorID, parts[1], value)

	case len(parts) == 3 && parts[0] == "contact":
		err = fixContactColumn(tx, vendorID, parts[1], parts[2], value)

	case len(parts) == 3 && parts[0] == "mapping" && parts[2] == "kode_boq":
		err = fixMappingBoq(tx, vendorID, parts[1], value)

	default:
		return fmt.Errorf("Field tidak dikenal: %s", key)
	}
	if err != nil {
		return err
	}

	if err := invalidateFieldReview(tx, vendorID, reviewKeyOf(key)); err != nil {
		return errors.New("Gagal memperbarui status verifikasi data ini")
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

	query := fmt.Sprintf(`UPDATE vendor_contacts SET %s = $1 WHERE id = $2 AND vendor_id = $3`, column)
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
