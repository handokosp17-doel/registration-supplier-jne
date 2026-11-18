package review

import (
	"strings"
	"testing"

	"backend/internal/model"
)

// Sertifikat yang dilampirkan supplier tampil di objek pajak, tetapi tarifnya
// tetap tarif tabel (tim Tax, 2026-11-10).
func TestSertifikatTampilDiObjekPajak(t *testing.T) {
	rate := 0.02
	sampai := "2027-12-31"
	m := model.TaxMapping{ID: 1, TaxCategory: "Badan", ObjectType: "Sewa Kendaraan Bermotor", Rate: &rate, PphCategory: "PPh 23"}
	docs := []model.VendorDocument{
		{DocType: "NIB", DocNumber: "1234567890123"},
		{DocType: "SKET Legalisir KPP", DocNumber: "KET-00435/PP23-CT/KPP/0502/2025", ValidTo: &sampai},
	}
	f := mappingField(m, 0, docs)
	var sert, tarif string
	for _, d := range f.Details {
		switch d.Label {
		case "Sertifikat Khusus":
			sert = d.Value
		case "Tarif PPh":
			tarif = d.Value
		}
	}
	if sert != "SKET Legalisir KPP · KET-00435/PP23-CT/KPP/0502/2025 · s.d. 2027-12-31" {
		t.Fatalf("Sertifikat Khusus = %q", sert)
	}
	if !strings.HasPrefix(tarif, "2") || strings.Contains(tarif, "khusus") {
		t.Fatalf("tarif harus tetap tarif tabel, dapat %q", tarif)
	}

	// Tanpa sertifikat, barisnya tidak muncul.
	for _, d := range mappingField(m, 0, docs[:1]).Details {
		if d.Label == "Sertifikat Khusus" {
			t.Fatalf("tanpa sertifikat tidak boleh ada baris Sertifikat Khusus: %q", d.Value)
		}
	}
}
