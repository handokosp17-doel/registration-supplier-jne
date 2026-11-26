package review

import (
	"testing"

	"backend/internal/vendor"
)

// UAT 2026-11-26: dokumen Procurement cukup NPWP yang wajib bernomor;
// dokumen Tax dan Treasury tetap wajib.
func TestNomorDokumenWajibMenurutPemilik(t *testing.T) {
	for doc, mau := range map[string]bool{
		"NPWP": true, "SKB PPh 23 (Legalisir KPP)": true, "Surat Pengukuhan PKP (SPPKP)": true,
		"Buku Rekening / Rekening Koran": true, "Surat Pernyataan Rekening dari Bank (Bermaterai)": true,
		"KTP": false, "NIB": false, "Akta Pendirian": false, "Surat PKS": false, "Surat Penawaran Harga": false,
		"Sertifikat Badan Usaha / Kompetensi Kerja (SBU)": false, "Company Profile": false,
	} {
		if got := vendor.DocNumberRequired(doc); got != mau {
			t.Errorf("DocNumberRequired(%q) = %v, mau %v", doc, got, mau)
		}
	}
	// KTP tetap 16 angka bila diisi, dan boleh kosong.
	if err := vendor.RequireDocNumber("KTP", ""); err != nil {
		t.Errorf("KTP tanpa nomor ditolak: %v", err)
	}
	if err := vendor.RequireDocNumber("KTP", "123"); err == nil {
		t.Error("NIK 3 angka diterima")
	}
	if err := vendor.RequireDocNumber("NPWP", ""); err == nil {
		t.Error("NPWP tanpa nomor diterima")
	}
}
