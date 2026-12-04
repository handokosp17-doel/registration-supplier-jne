package vendor

import (
	"strings"
	"testing"

	"backend/internal/model"
)

// Alamat tambahan memakai jalur baris majemuk yang sama dengan kontak dan
// rekening: key address.<id>.<kolom> harus dikenali aturan, label, dan
// penambah baris baru.
func TestAlamatTambahanDikenaliSebagaiBaris(t *testing.T) {
	if got := ruleKeyOf("address.12.postal_code"); got != "address.postal_code" {
		t.Fatalf("ruleKeyOf = %q", got)
	}
	if !IsNewRowKey("address.baru1.address") {
		t.Fatal("address.baru1.address harus dikenali sebagai alamat baru")
	}
	if got := NewRowLabel("address.baru1"); got != "Alamat Baru" {
		t.Fatalf("NewRowLabel = %q", got)
	}
	if !addressEditableColumns["address_purpose"] || !vendorEditableColumns["address_purpose"] {
		t.Fatal("Peruntukan Alamat harus bisa diperbaiki, baik di Alamat Utama maupun alamat tambahan")
	}
}

func TestAturanAlamatTambahan(t *testing.T) {
	cases := []struct {
		key, value string
		ok         bool
	}{
		{"address.1.address", "Jl. Gatot Subroto No. 88", true},
		{"address.1.address", "", false},            // wajib
		{"address.1.postal_code", "12930", true},    // Indonesia
		{"address.1.postal_code", "SW1A 1AA", true}, // luar negeri
		{"address.1.postal_code", "12#30", false},
		{"address.1.address_purpose", "", true}, // opsional
		{"contact.1.email", "budi@supplier.co.id", true},
		{"contact.1.email", "budi.supplier.co.id", false},
		{"contact.1.email", "", false}, // Email CP wajib
	}
	for _, c := range cases {
		err := ValidateFieldValue(c.key, c.value)
		if (err == nil) != c.ok {
			t.Errorf("%s = %q: err %v, mau ok=%v", c.key, c.value, err, c.ok)
		}
	}
}

// Kartu alamat tambahan yang kosong seluruhnya dilewati; yang terisi
// sebagian ditolak dengan menyebut nomornya (Alamat Utama = #1).
func TestAlamatTambahanKosongDilewati(t *testing.T) {
	if err := insertAddresses(nil, 1, nil); err != nil {
		t.Fatal(err)
	}
}

// Riwayat koreksi menyebut satu baris majemuk sekali saja, walau beberapa
// kolomnya diedit bersamaan.
func TestLabelListTanpaDuplikat(t *testing.T) {
	v := &model.Vendor{Addresses: []model.VendorAddress{{ID: 7}}}
	got := labelList(v, map[string]string{
		"address.7.city": "a", "address.7.district": "b", "address.7.village": "c",
	})
	if strings.Count(got, ",") != 0 {
		t.Errorf("label berulang: %q", got)
	}
}
