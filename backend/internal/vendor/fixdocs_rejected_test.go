package vendor

import (
	"strings"
	"testing"
	"time"

	"backend/internal/model"
)

// Nomor NPWP ditolak lalu dibiarkan sama: kartu NPWP tetap wajib diunggah
// ulang — atau dinyatakan sesuai oleh supplier.
func TestPenolakanMenuntutBerkas(t *testing.T) {
	v := vendorUji()
	ditolak := time.Date(2026, 12, 1, 8, 0, 0, 0, time.UTC)
	rejected := map[string]time.Time{
		"vendor.npwp_16":             ditolak,
		"bank.7.bank_account_number": ditolak,
		"contact.2":                  ditolak, // tidak tercetak di berkas apa pun
	}
	uploaded := map[int]time.Time{1: ditolak.Add(-time.Hour), 5: ditolak.Add(-time.Hour)}

	ns := withRejectionNeeds(v, nil, rejected, uploaded, nil)
	got := map[string]FixDocNeed{}
	for _, n := range ns {
		got[n.DocType] = n
	}
	if len(ns) != 2 {
		t.Fatalf("harus dua berkas (NPWP, buku rekening), dapat %+v", ns)
	}
	if n := got[DocNPWP]; n.Done || !n.Rejected || n.Changed || !n.Confirmable || n.DocumentID != 1 {
		t.Errorf("kartu NPWP: %+v", n)
	}
	if n := got[DocPassbook]; n.Done || n.BankAccountID == nil || *n.BankAccountID != 7 || n.DocumentID != 5 {
		t.Errorf("buku rekening: %+v", n)
	}

	// Diunggah ulang sesudah ditolak → selesai.
	uploaded[1] = ditolak.Add(time.Hour)
	// Buku rekening dinyatakan sesuai → selesai juga, ditandai Confirmed.
	confirmed := map[int]time.Time{5: ditolak.Add(time.Hour)}
	for _, n := range withRejectionNeeds(v, nil, rejected, uploaded, confirmed) {
		if !n.Done {
			t.Errorf("%s harus selesai: %+v", n.DocType, n)
		}
		if n.DocType == DocPassbook && !n.Confirmed {
			t.Errorf("buku rekening harus tercatat dinyatakan sesuai: %+v", n)
		}
	}

	// Pernyataan dari putaran SEBELUMNYA tidak berlaku.
	old := map[int]time.Time{5: ditolak.Add(-time.Hour)}
	for _, n := range withRejectionNeeds(v, nil, rejected, uploaded, old) {
		if n.DocType == DocPassbook && n.Done {
			t.Errorf("pernyataan lama tidak boleh dihitung: %+v", n)
		}
	}
}

// Nomor NPWP ditolak DAN diubah: tidak bisa dinyatakan sesuai.
func TestPenolakanDiubahTidakBisaDinyatakanSesuai(t *testing.T) {
	v := vendorUji()
	ditolak := time.Date(2026, 12, 1, 8, 0, 0, 0, time.UTC)
	out := []FixDocNeed{{DocType: DocNPWP, DocumentID: 1, Because: []string{"vendor.npwp_16"}, Changed: true}}
	ns := withRejectionNeeds(v, out, map[string]time.Time{"vendor.npwp_16": ditolak}, nil,
		map[int]time.Time{1: ditolak.Add(time.Hour)})
	if len(ns) != 1 {
		t.Fatalf("tidak boleh dobel: %+v", ns)
	}
	if n := ns[0]; n.Confirmable || n.Done || !n.Rejected || !n.Changed {
		t.Errorf("berkas untuk data yang diubah: %+v", n)
	}
}

// Vendor luar negeri tidak dituntut kartu NPWP yang memang tidak ia punya.
func TestPenolakanTanpaBerkasDituntut(t *testing.T) {
	v := vendorUji()
	v.Country = "SG"
	v.Documents = nil
	ns := withRejectionNeeds(v, nil, map[string]time.Time{"vendor.npwp_name": time.Now()}, nil, nil)
	for _, n := range ns {
		if n.DocType == DocNPWP {
			t.Errorf("vendor luar negeri tidak dituntut kartu NPWP: %+v", n)
		}
	}
}

func TestJangkarDokumen(t *testing.T) {
	v := vendorUji()
	annotateDocDates(v)
	mau := map[string]string{DocNPWP: "vendor.npwp_address", DocNonPKP: "vendor.pkp_status", DocPassbook: "bank.7", DocKTP: ""}
	for _, d := range v.Documents {
		if want, ok := mau[d.DocType]; ok && d.AnchorKey != want {
			t.Errorf("%s: jangkar %q, harap %q", d.DocType, d.AnchorKey, want)
		}
	}
}

// vendorBoq = vendorUji dengan objek pajak jasa ber-Kode BOQ dan Surat PKS-nya.
func vendorBoq(kategori string) *model.Vendor {
	v := vendorUji()
	v.Mappings[0].RequiredDoc = ""
	v.Mappings[0].ObjectCategory = kategori
	v.Mappings[0].KodeBoq = "BOQ-7"
	m := 3
	v.Documents = append(v.Documents, model.VendorDocument{ID: 9, DocType: "Surat PKS", MappingID: &m, StoredName: "pks"})
	return v
}

// Kode BOQ ditolak: Surat PKS objek pajak itu wajib diunggah ulang, atau
// dinyatakan sesuai.
func TestKodeBoqDitolakMenuntutSuratPKS(t *testing.T) {
	v := vendorBoq("Jasa")
	ditolak := time.Date(2026, 12, 1, 8, 0, 0, 0, time.UTC)
	for _, key := range []string{"mapping.3.kode_boq", "mapping.3"} {
		ns := withRejectionNeeds(v, nil, map[string]time.Time{key: ditolak}, nil, nil)
		if len(ns) != 1 || ns[0].DocumentID != 9 || !ns[0].Confirmable || ns[0].Done {
			t.Fatalf("%s: harus menuntut Surat PKS #9 yang bisa dinyatakan sesuai, dapat %+v", key, ns)
		}
		if !strings.Contains(ns[0].BankLabel, "BOQ-7") {
			t.Errorf("%s: dokumennya harus menyebut objek pajaknya: %q", key, ns[0].BankLabel)
		}
	}
	// Pembelian barang tidak punya Kode BOQ: penolakan sebaris tidak menuntut PKS.
	if ns := withRejectionNeeds(vendorBoq("Pembelian Barang / Material"), nil,
		map[string]time.Time{"mapping.3": ditolak}, nil, nil); len(ns) != 0 {
		t.Errorf("pembelian barang tidak dituntut Surat PKS: %+v", ns)
	}
}

// Kode BOQ DIUBAH: Surat PKS wajib diunggah ulang tanpa pilihan "sudah sesuai".
func TestKodeBoqDiubahMenuntutSuratPKS(t *testing.T) {
	v := vendorBoq("Jasa")
	mulai := time.Date(2026, 12, 1, 8, 0, 0, 0, time.UTC)
	ubah := mulai.Add(time.Hour)
	changes := map[string]fixChange{"mapping.3.kode_boq": {old: "BOQ-1", new: "BOQ-7", at: ubah}}
	out := fixDocNeedsFrom(v, changes, map[int]time.Time{9: mulai}, mulai, nil, nil)
	ns := withRejectionNeeds(v, out, map[string]time.Time{"mapping.3.kode_boq": mulai}, map[int]time.Time{9: mulai},
		map[int]time.Time{9: ubah.Add(time.Minute)})
	if len(ns) != 1 || ns[0].DocumentID != 9 || ns[0].Confirmable || ns[0].Done || !ns[0].Changed {
		t.Fatalf("Kode BOQ diubah: Surat PKS wajib diunggah, tidak bisa dinyatakan sesuai: %+v", ns)
	}
	out = fixDocNeedsFrom(v, changes, map[int]time.Time{9: ubah.Add(time.Minute)}, mulai, nil, nil)
	if len(out) != 1 || !out[0].Done {
		t.Errorf("diunggah sesudah diubah → selesai: %+v", out)
	}
}

func TestNomorKartuNpwp(t *testing.T) {
	id := &model.Vendor{Country: "ID"}
	kasus := []struct {
		npwp, nomor string
		lolos       bool
	}{
		{"9911223344556688", "9911223344556688", true},
		{"9911223344556688", "99.112.233.4455.6688", true}, // tanda baca tidak dihitung
		{"0123456789012345", "12.345.678.9-012.345", true}, // NPWP 15 digit lama
		{"9911223344556688", "9911223344556677", false},    // nomor lama setelah NPWP diganti
		{"9911223344556688", "", true},                     // kosong: diurus RequireDocNumber
	}
	for _, k := range kasus {
		if err := NpwpCardMismatch(id, k.npwp, DocNPWP, k.nomor); (err == nil) != k.lolos {
			t.Errorf("%s vs %s: lolos=%v, err=%v", k.npwp, k.nomor, k.lolos, err)
		}
	}
	if err := NpwpCardMismatch(id, "9911223344556688", DocKTP, "1"); err != nil {
		t.Errorf("selain kartu NPWP tidak diperiksa: %v", err)
	}
	if err := NpwpCardMismatch(&model.Vendor{Country: "SG"}, "T12345", DocNPWP, "999"); err != nil {
		t.Errorf("vendor luar negeri tidak diperiksa: %v", err)
	}
}
