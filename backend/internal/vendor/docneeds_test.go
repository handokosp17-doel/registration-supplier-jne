package vendor

import (
	"strings"
	"testing"

	"backend/internal/model"
)

// vendorUji = badan usaha Non-PKP yang dokumennya sudah lengkap.
func vendorUji() *model.Vendor {
	bank := 7
	return &model.Vendor{
		Country: "ID", RecordType: "Corporate", VendorTaxCategory: "Badan", PkpStatus: "Non-PKP",
		Mappings:     []model.TaxMapping{{ID: 3, PphReferenceID: 10, RequiredDoc: "Surat PKS"}},
		BankAccounts: []model.BankAccount{{ID: bank, BankGroup: "BCA", AccountNo: "123456"}},
		Documents: []model.VendorDocument{
			{ID: 1, DocType: DocNPWP, StoredName: "a"},
			{ID: 2, DocType: DocKTP, StoredName: "b"},
			{ID: 3, DocType: DocNIB, StoredName: "c"},
			{ID: 4, DocType: DocNonPKP, StoredName: "d"},
			{ID: 5, DocType: DocPassbook, StoredName: "e", BankAccountID: &bank},
			{ID: 6, DocType: DocBankStatement, StoredName: "f", BankAccountID: &bank},
		},
	}
}

func namaKebutuhan(ns []DocNeed) string {
	out := []string{}
	for _, n := range ns {
		out = append(out, n.DocType+"|"+n.Owner)
	}
	return strings.Join(out, ", ")
}

func TestDocNeedsForChange(t *testing.T) {
	refs := []model.PphReference{{ID: 20, RequiredDoc: "SKET"}}
	provs := []model.SpecialProvision{{ID: 4, RequiredDoc: "SKB", RequiresValidity: true}}

	kasus := []struct {
		nama string
		usul map[string]string
		mau  string
	}{
		{"alamat saja", map[string]string{"vendor.address": "Jl. Baru"}, ""},
		{"Non-PKP ke PKP", map[string]string{"vendor.pkp_status": "PKP"}, DocSPPKP + "|"},
		{"Individual tidak menuntut NIB baru bila sudah badan", map[string]string{"vendor.record_type": "Individual"}, ""},
		{"objek pajak diganti", map[string]string{"mapping.3.pph_reference_id": "20"}, "SKET Legalisir KPP|"},
		{"Sertifikat Khusus dipasang", map[string]string{"mapping.3.special_provision_id": "4"}, DocSKB + "|"},
		{"Sertifikat Khusus dilepas", map[string]string{"mapping.3.special_provision_id": ""}, ""},
		{"rekening baru", map[string]string{
			"bank.baru1.bank_group": "BRI", "bank.baru1.bank_account_number": "999",
		}, DocPassbook + "|bank.baru1"},
		{"nomor rekening diganti", map[string]string{"bank.7.bank_account_number": "654321"},
			DocPassbook + "|bank.7"},
		// Nama pemilik tercetak di buku rekening (UAT 2026-12).
		{"nama pemilik rekening diganti", map[string]string{"bank.7.bank_account_name": "PT Lain"},
			DocPassbook + "|bank.7"},
	}
	for _, k := range kasus {
		got := namaKebutuhan(DocNeedsForChange(vendorUji(), k.usul, refs, provs))
		if got != k.mau {
			t.Errorf("%s: dapat %q, mau %q", k.nama, got, k.mau)
		}
	}
}

func TestDocNeedsForeignToIndonesia(t *testing.T) {
	v := &model.Vendor{Country: "SG", RecordType: "Corporate", VendorTaxCategory: "Badan", PkpStatus: "Non-PKP"}
	got := namaKebutuhan(DocNeedsForChange(v, map[string]string{"vendor.country": "ID"}, nil, nil))
	for _, jenis := range []string{DocNPWP, DocKTP, DocNIB, DocNonPKP} {
		if !strings.Contains(got, jenis+"|") {
			t.Errorf("%s tidak dituntut: %q", jenis, got)
		}
	}
}

// Nomor rekening diganti: buku rekening LAMA yang harus diganti berkasnya,
// bukan dokumen baru di sampingnya.
func TestDocNeedReplacesExistingBankDoc(t *testing.T) {
	ns := DocNeedsForChange(vendorUji(), map[string]string{"bank.7.bank_account_number": "654321"}, nil, nil)
	// Surat pernyataan bank (dokumen 6) opsional: tidak ikut dituntut.
	if len(ns) != 1 || ns[0].ReplaceDocID != 5 {
		t.Fatalf("dapat %+v", ns)
	}
	if docNeedMet(ns[0], []proposal{{Key: "document.5", StoredName: "x"}}) == nil {
		t.Error("berkas pengganti document.5 tidak dianggap memenuhi")
	}
	if docNeedMet(ns[0], []proposal{{Key: "document.5"}}) != nil {
		t.Error("document.5 tanpa berkas dianggap memenuhi")
	}
}

func TestDocNeedMetByNewDocForNewBank(t *testing.T) {
	n := DocNeed{DocType: DocPassbook, Owner: "bank.baru1"}
	ok := []proposal{{Key: "document.baru2", NewValue: DocPassbook, Owner: "bank.baru1", StoredName: "x"}}
	if docNeedMet(n, ok) == nil {
		t.Error("buku rekening rekening baru tidak dianggap memenuhi")
	}
	salahPemilik := []proposal{{Key: "document.baru2", NewValue: DocPassbook, Owner: "bank.baru2", StoredName: "x"}}
	if docNeedMet(n, salahPemilik) != nil {
		t.Error("buku rekening rekening lain dianggap memenuhi")
	}
}

// Nama/nomor NPWP yang berganti: kartu NPWP LAMA yang harus diganti berkasnya.
// Isi yang sama dengan sekarang, atau Status PKP, tidak menuntut kartu baru.
func TestDocNeedNpwpCard(t *testing.T) {
	v := vendorUji()
	v.NpwpName, v.Npwp16 = "PT Lama", "0912345678901234"

	ns := DocNeedsForChange(v, map[string]string{"vendor.npwp_name": "PT Baru"}, nil, nil)
	if len(ns) != 1 || ns[0].ReplaceDocID != 1 || len(ns[0].Because) != 1 || ns[0].Because[0] != "vendor.npwp_name" {
		t.Fatalf("nama NPWP diganti: dapat %+v", ns)
	}
	if ns := DocNeedsForChange(v, map[string]string{"vendor.npwp_name": " PT Lama "}, nil, nil); len(ns) != 0 {
		t.Errorf("nama NPWP sama: dapat %+v", ns)
	}
	if got := namaKebutuhan(DocNeedsForChange(v, map[string]string{"vendor.pkp_status": "PKP"}, nil, nil)); got != DocSPPKP+"|" {
		t.Errorf("Status PKP: dapat %q", got)
	}

	// Vendor yang belum punya kartu NPWP tidak dituntut mengganti apa pun.
	v.Documents = v.Documents[1:]
	if ns := DocNeedsForChange(v, map[string]string{"vendor.npwp_16": "0999000111222333"}, nil, nil); len(ns) != 0 {
		t.Errorf("tanpa kartu NPWP: dapat %+v", ns)
	}
}

// Edit internal menuntut dokumen yang BARU menjadi wajib, bukan hanya
// pengganti berkas yang sudah ada — Non-PKP → PKP meminta SPPKP.
func TestCorrectionDocNeedsNewDoc(t *testing.T) {
	v := vendorUji()
	v.NpwpName = "PT Lama"

	ns, err := correctionDocNeeds(v, map[string]string{"vendor.pkp_status": "PKP"})
	if err != nil {
		t.Fatal(err)
	}
	if len(ns) != 1 || !ns[0].New || ns[0].DocumentID != 0 || ns[0].DocType != DocSPPKP ||
		ns[0].Key != "document.new::"+DocSPPKP || len(ns[0].Because) != 1 || ns[0].Because[0] != "vendor.pkp_status" {
		t.Fatalf("Non-PKP → PKP: dapat %+v", ns)
	}

	ns, err = correctionDocNeeds(v, map[string]string{"vendor.npwp_name": "PT Baru"})
	if err != nil {
		t.Fatal(err)
	}
	if len(ns) != 1 || ns[0].New || ns[0].Key != "document.1" {
		t.Fatalf("nama NPWP diganti: dapat %+v", ns)
	}
}

// Status PKP berganti ke status yang berkasnya PERNAH ada: berkas lama itu
// membuktikan keadaan dulu, jadi wajib diganti — bukan dianggap sudah beres.
func TestDocNeedPkpStatusMenuntutBerkasBaru(t *testing.T) {
	v := vendorUji()
	v.PkpStatus = "PKP"
	v.Documents = append(v.Documents, model.VendorDocument{ID: 9, DocType: DocSPPKP, StoredName: "g"})

	ns := DocNeedsForChange(v, map[string]string{"vendor.pkp_status": "Non-PKP"}, nil, nil)
	if len(ns) != 1 || ns[0].DocType != DocNonPKP || ns[0].ReplaceDocID != 4 {
		t.Fatalf("mau Surat Keterangan Non PKP mengganti dokumen 4, dapat %+v", ns)
	}

	// Sebaliknya: Non-PKP ke PKP tanpa SPPKP sama sekali → slot baru.
	ns = DocNeedsForChange(vendorUji(), map[string]string{"vendor.pkp_status": "PKP"}, nil, nil)
	if len(ns) != 1 || ns[0].DocType != DocSPPKP || ns[0].ReplaceDocID != 0 {
		t.Fatalf("mau SPPKP baru, dapat %+v", ns)
	}
}

// Buku rekening lama yang belum terikat rekening (data impor) diganti, bukan
// ditambah berkas kedua — selama vendornya hanya punya satu rekening.
func TestBukuRekeningLepasDiganti(t *testing.T) {
	v := vendorUji()
	v.Documents[4].BankAccountID = nil // buku rekening #5 tanpa pemilik
	ns := DocNeedsForChange(v, map[string]string{"bank.7.bank_group": "MANDIRI"}, nil, nil)
	if len(ns) != 1 || ns[0].ReplaceDocID != 5 {
		t.Fatalf("buku rekening lama (5) harus diganti, dapat %+v", ns)
	}

	// Dua rekening: pemilik berkas lepas tidak pasti, jadi tidak diganti.
	v.BankAccounts = append(v.BankAccounts, model.BankAccount{ID: 8, BankGroup: "BRI", AccountNo: "1"})
	ns = DocNeedsForChange(v, map[string]string{"bank.7.bank_group": "MANDIRI"}, nil, nil)
	for _, n := range ns {
		if n.ReplaceDocID == 5 {
			t.Fatalf("dengan dua rekening berkas lepas tidak boleh diganti: %+v", n)
		}
	}
}
