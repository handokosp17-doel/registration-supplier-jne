package vendor

import (
	"reflect"
	"testing"
)

func TestKodeBoqApplies(t *testing.T) {
	for kategori, mau := range map[string]bool{
		"Jasa":                          true,
		"Tarif SMU Airlines":            true,
		"Pembelian Barang / Material":   false,
		" pembelian barang / material ": false,
	} {
		if got := KodeBoqApplies(kategori); got != mau {
			t.Errorf("%q: dapat %v, mau %v", kategori, got, mau)
		}
	}
}

// Objek pajak ditulis sebelum Kode BOQ-nya, apa pun urutan map.
func TestOrderedFixKeys(t *testing.T) {
	got := OrderedFixKeys(map[string]string{
		"mapping.3.kode_boq":             "x",
		"mapping.3.special_provision_id": "4",
		"mapping.3.pph_reference_id":     "20",
		"bank.7.bank_swift_code":         "CENAIDJA",
	})
	mau := []string{"bank.7.bank_swift_code", "mapping.3.pph_reference_id",
		"mapping.3.special_provision_id", "mapping.3.kode_boq"}
	if !reflect.DeepEqual(got, mau) {
		t.Errorf("dapat %v, mau %v", got, mau)
	}
}

func TestSwiftRule(t *testing.T) {
	for v, sah := range map[string]bool{
		"CENAIDJA": true, "BMRIIDJA001": true, "cenaidja": true,
		"CENAIDJ": false, "CENAIDJA1": false, "1ENAIDJA": false, "": false,
	} {
		if err := ValidateRuleValue("bank.bank_swift_code", v); (err == nil) != sah {
			t.Errorf("%q: sah=%v, err=%v", v, sah, err)
		}
	}
	if got := NormalizeSwift(" cena idja "); got != "CENAIDJA" {
		t.Errorf("NormalizeSwift: %q", got)
	}
}

func TestTanggalTerbitWajib(t *testing.T) {
	for _, jenis := range []string{DocNIB, "Surat PKS", "Surat Penawaran Harga"} {
		if msg := CheckValidity(jenis, "", ""); msg == "" {
			t.Errorf("%s tanpa Tanggal Terbit harus ditolak", jenis)
		}
		if msg := CheckValidity(jenis, "2026-01-05", ""); msg != "" {
			t.Errorf("%s bertanggal terbit tanpa tanggal berakhir harus lolos, dapat %q", jenis, msg)
		}
	}
	for _, jenis := range []string{"Akta Pendirian", "NPWP", DocSPPKP} {
		if msg := CheckValidity(jenis, "", ""); msg != "" {
			t.Errorf("%s tidak mewajibkan tanggal, dapat %q", jenis, msg)
		}
	}
	if msg := CheckValidity(DocSKB, "2026-01-01", ""); msg == "" {
		t.Error("SKB tetap wajib kedua tanggal")
	}
}
