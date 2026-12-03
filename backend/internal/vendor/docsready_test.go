package vendor

import (
	"testing"

	"backend/internal/model"
)

// Vendor input internal dianggap "dokumen lengkap" (poin a UAT 2026-11-26)
// hanya bila setiap dokumen wajib sudah berberkas — termasuk buku rekening
// untuk SETIAP rekening. Surat pernyataan bank yang opsional tidak menahan.
func TestDokumenWajibLengkap(t *testing.T) {
	id1, id2 := 11, 12
	v := &model.Vendor{Country: "ID", RecordType: "Individual", VendorTaxCategory: "Orang Pribadi", PkpStatus: "Non PKP"}
	v.BankAccounts = []model.BankAccount{{ID: id1, AccountNo: "1"}, {ID: id2, AccountNo: "2"}}

	if got := len(MissingRequiredDocs(v)); got != 4 { // NPWP, KTP, 2× buku rekening
		t.Fatalf("vendor tanpa berkas: %d kurang, mau 4 (%v)", got, MissingRequiredDocs(v))
	}

	v.Documents = []model.VendorDocument{
		{ID: 1, DocType: DocNPWP, StoredName: "a"},
		{ID: 2, DocType: "ktp", StoredName: "b"}, // huruf besar-kecil tidak berpengaruh
		{ID: 3, DocType: DocPassbook, StoredName: "c", BankAccountID: &id1},
	}
	if m := MissingRequiredDocs(v); len(m) != 1 || m[0].BankAccountID == nil || *m[0].BankAccountID != id2 {
		t.Fatalf("buku rekening kedua belum ada: dapat %v", m)
	}

	// Baris tanpa berkas (mis. sisa impor lama) belum dihitung.
	v.Documents = append(v.Documents, model.VendorDocument{ID: 4, DocType: DocPassbook, BankAccountID: &id2})
	if len(MissingRequiredDocs(v)) != 1 {
		t.Fatal("baris dokumen tanpa berkas dianggap lengkap")
	}

	v.Documents[3].StoredName = "d"
	if m := MissingRequiredDocs(v); len(m) != 0 {
		t.Fatalf("semua dokumen wajib ada, masih kurang %v", m)
	}
}
