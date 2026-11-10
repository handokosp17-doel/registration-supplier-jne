package importer

import (
	"testing"

	"backend/internal/model"
)

// Nama Sertifikat Khusus dari Masterfile PPh / templat Procurement diterima
// sama seperti nama portalnya.
func TestPilihSertifikatNamaMasterfile(t *testing.T) {
	list := []model.SpecialProvision{
		{ID: 1, Code: "umkm_05", Label: "UMKM dengan omzet ≤ Rp4.800.000.000 / tahun", AppliesTo: "Corporate"},
		{ID: 4, Code: "skb_pph23", Label: "Surat Keterangan Bebas (SKB) Pemotongan PPh Pasal 23"},
	}
	for isi, mau := range map[string]int{
		"Khusus UMKM dengan Omzet ≤ Rp.4, 800,000,000 / Tahun":                              1,
		"khusus umkm dengan omzet ≤ rp.4,  800,000,000 / tahun":                             1,
		"UMKM dengan omzet ≤ Rp4.800.000.000 / tahun":                                       1,
		"Supplier objek PPh 23 dengan Surat Keterangan Bebas (SKB) Pemotongan PPh Pasal 23": 4,
	} {
		if id, salah := pilihSertifikat(list, isi, "Corporate"); id != mau || salah != "" {
			t.Errorf("%q: dapat %d (%s), mau %d", isi, id, salah, mau)
		}
	}
	if _, salah := pilihSertifikat(list, "Khusus UMKM dengan Omzet ≤ Rp.4, 800,000,000 / Tahun", "Individual"); salah == "" {
		t.Error("UMKM badan diterima untuk Individual")
	}
}

// Judul kolom templat lama dan baru sama-sama dikenali.
func TestJudulTaxLamaDanBaru(t *testing.T) {
	for judul, mau := range map[string]string{
		"Kualifikasi/Kondisi":                      KolomKualifikasi,
		"Kualifikasi/Kondisi Kontruksi":            KolomKualifikasi,
		"Sertifikat Khusus":                        KolomSertifikat,
		"Sertifikat Khusus Pajak":                  KolomSertifikat,
		"Kode Pajak dalam BOQ":                     "Kode Pajak BOQ",
		"Kode Bukti Potong Pajak / Kode Pajak BOQ": "Kode Pajak BOQ",
		"Tarif PPh & Kategori PPh ":                "Tarif PPh & Kategori PPh",
	} {
		if got := kanonik(SheetTax, judul); got != mau {
			t.Errorf("%q → %q, mau %q", judul, got, mau)
		}
	}
}
