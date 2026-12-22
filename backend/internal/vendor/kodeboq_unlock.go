package vendor

// Kode BOQ yang ditolak pada objek pajak yang tidak punya Kode BOQ.
//
// Pembelian barang/material tidak dipotong PPh, jadi tidak punya bukti potong
// dan kolom Kode BOQ-nya disembunyikan di layar supplier (KodeBoqApplies).
// Dulu verifikator tetap bisa mencentang "Kode BOQ" sebagai bagian yang salah
// pada objek seperti itu. Hasilnya baris objek pajak yang terbuka untuk
// diperbaiki, tetapi satu-satunya kolom yang dibuka justru kolom yang tidak
// pernah tampil: supplier melihat "Perlu diperbaiki" tanpa satu pun kotak yang
// bisa diisi (ditemukan saat uji, 2026-12).
//
// Panel verifikasi sekarang tidak menawarkan Kode BOQ untuk objek seperti itu.
// Yang di sini pengaman server-nya, supaya keadaan itu tidak mungkin terjadi
// lewat jalan mana pun: penolakan Kode BOQ pada objek tanpa Kode BOQ dibaca
// sebagai penolakan seluruh baris objek pajaknya — supplier lalu bisa memilih
// ulang objek pajaknya, satu-satunya perbaikan yang masuk akal.

import (
	"database/sql"
	"fmt"
	"log"
	"strconv"
	"strings"

	"backend/internal/database"
	"backend/internal/model"
)

// noBoqMappingRows = key baris ("mapping.<id>") objek pajak vendor ini yang
// tidak punya Kode BOQ.
func noBoqMappingRows(v *model.Vendor) map[string]bool {
	out := map[string]bool{}
	if v == nil {
		return out
	}
	for _, m := range v.Mappings {
		if !KodeBoqApplies(m.ObjectCategory) {
			out[fmt.Sprintf("mapping.%d", m.ID)] = true
		}
	}
	return out
}

// withoutHiddenKodeBoq mengganti mapping.<id>.kode_boq dengan baris
// mapping.<id> untuk objek pajak tanpa Kode BOQ — kecuali objek pajaknya
// sendiri ikut dibuka (pilihan objeknya bisa berganti ke yang ber-Kode BOQ,
// dan saat itu kolomnya tampil dan memang perlu diisi).
func withoutHiddenKodeBoq(v *model.Vendor, keys []string) []string {
	noBoq := noBoqMappingRows(v)
	if len(noBoq) == 0 {
		return keys
	}
	has := map[string]bool{}
	for _, k := range keys {
		has[k] = true
	}
	out := make([]string, 0, len(keys))
	seen := map[string]bool{}
	for _, k := range keys {
		if strings.HasSuffix(k, ".kode_boq") {
			row := strings.TrimSuffix(k, ".kode_boq")
			if noBoq[row] && !has[row] && !has[row+".pph_reference_id"] {
				k = row
			}
		}
		if !seen[k] {
			seen[k] = true
			out = append(out, k)
		}
	}
	return out
}

// RepairHiddenKodeBoqUnlocks membereskan registrasi yang telanjur ditolak
// dengan Kode BOQ sebagai satu-satunya kolom terbuka pada objek pajak tanpa
// Kode BOQ: barisnya dibuka utuh, dengan asal dan tanda tinjau yang sama.
// Aman dijalankan setiap startup — yang sudah beres tidak cocok lagi.
func RepairHiddenKodeBoqUnlocks() {
	rows, err := database.DB.Query(`
		SELECT u.vendor_id, u.field_key, r.object_category
		FROM vendor_edit_unlocks u
		JOIN vendor_tax_mappings m
		  ON u.field_key = 'mapping.' || m.id || '.kode_boq' AND m.vendor_id = u.vendor_id
		JOIN pph_reference r ON r.id = m.pph_reference_id
		WHERE u.field_key LIKE 'mapping.%.kode_boq'`)
	if err != nil {
		log.Printf("perbaikan Kode BOQ tersembunyi: %v", err)
		return
	}
	type target struct {
		vendorID int
		key      string
	}
	todo := []target{}
	for rows.Next() {
		var t target
		var kategori string
		if rows.Scan(&t.vendorID, &t.key, &kategori) == nil && !KodeBoqApplies(kategori) {
			todo = append(todo, t)
		}
	}
	rows.Close()

	fixed := 0
	for _, t := range todo {
		row := strings.TrimSuffix(t.key, ".kode_boq")
		res, err := database.DB.Exec(`
			UPDATE vendor_edit_unlocks SET field_key = $3
			WHERE vendor_id = $1 AND field_key = $2
			  AND NOT EXISTS (SELECT 1 FROM vendor_edit_unlocks x
			                  WHERE x.vendor_id = $1 AND x.field_key IN ($3, $4))`,
			t.vendorID, t.key, row, row+".pph_reference_id")
		if err != nil {
			log.Printf("perbaikan Kode BOQ tersembunyi vendor=%d: %v", t.vendorID, err)
			continue
		}
		if n, _ := res.RowsAffected(); n > 0 {
			fixed++
		}
	}
	if fixed > 0 {
		log.Printf("Kode BOQ tersembunyi: %d objek pajak yang ditolak kini terbuka seluruh barisnya", fixed)
	}
}

// emptyKodeBoqAllowed: Kode BOQ KOSONG pada objek pajak yang memang tidak
// punya Kode BOQ (pembelian barang) sah, walaupun aturan mapping.kode_boq
// menyebutnya wajib — wajibnya hanya berlaku bagi objek pajak yang punya kode.
//
// Tanpa ini, objek pajak pembelian barang yang ditolak SEBARIS tidak bisa
// disimpan sama sekali: layar perbaikan mengirim seluruh kolom barisnya,
// termasuk kode_boq yang kosong, lalu ditolak "Kode ... BOQ wajib diisi"
// (uji 2026-12-22, bug 3). Isian yang TIDAK kosong tetap ditolak di
// penulis kolomnya (fix.go) — pembelian barang tidak punya bukti potong.
func emptyKodeBoqAllowed(tx *sql.Tx, vendorID int, key, value string) bool {
	p := strings.Split(key, ".")
	if len(p) != 3 || p[0] != "mapping" || p[2] != "kode_boq" || strings.TrimSpace(value) != "" {
		return false
	}
	id, err := strconv.Atoi(p[1])
	if err != nil {
		return false
	}
	var kategori string
	if err := tx.QueryRow(`
		SELECT r.object_category
		FROM vendor_tax_mappings m
		JOIN pph_reference r ON r.id = m.pph_reference_id
		WHERE m.id = $1 AND m.vendor_id = $2`, id, vendorID).Scan(&kategori); err != nil {
		return false
	}
	return !KodeBoqApplies(kategori)
}
