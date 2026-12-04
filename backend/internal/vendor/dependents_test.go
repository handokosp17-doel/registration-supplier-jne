package vendor

import (
	"reflect"
	"sort"
	"testing"
	"time"

	"backend/internal/model"
)

func kunci(m map[string]string) []string {
	out := []string{}
	for k := range m {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

// Kota ditolak → kecamatan, kelurahan, kode pos ikut diisi ulang. Uji UAT
// menemukan "Kabupaten Badung, Kecamatan Denpasar Barat" karena hanya kotanya
// yang dibuka.
func TestDependentsWilayah(t *testing.T) {
	got := DependentsOf(&model.Vendor{}, []string{"vendor.city"})
	mau := []string{"vendor.district", "vendor.postal_code", "vendor.village"}
	if !reflect.DeepEqual(kunci(got), mau) {
		t.Fatalf("dapat %v, mau %v", kunci(got), mau)
	}
	if got["vendor.village"] != "vendor.city" {
		t.Errorf("penyebab kelurahan harus kolom yang ditolak (vendor.city), dapat %q", got["vendor.village"])
	}

	// Alamat tambahan: aturan yang sama, per baris.
	got = DependentsOf(&model.Vendor{}, []string{"address.7.province"})
	mau = []string{"address.7.city", "address.7.district", "address.7.postal_code", "address.7.village"}
	if !reflect.DeepEqual(kunci(got), mau) {
		t.Fatalf("alamat #2: dapat %v, mau %v", kunci(got), mau)
	}

	// Yang sudah ditolak sendiri tidak dihitung dua kali.
	got = DependentsOf(&model.Vendor{}, []string{"address.7.city", "address.7.district"})
	if _, ada := got["address.7.district"]; ada {
		t.Error("kecamatan sudah ditolak sendiri, tidak boleh tercatat sebagai dependen")
	}
	// Baris yang ditolak utuh sudah membuka seluruh kolomnya.
	if got := DependentsOf(&model.Vendor{}, []string{"address.7", "address.7.city"}); len(got) != 0 {
		t.Errorf("baris utuh sudah terbuka, dapat %v", got)
	}
}

func TestDependentsLain(t *testing.T) {
	v := &model.Vendor{Mappings: []model.TaxMapping{{ID: 3}, {ID: 4}}}
	kasus := []struct {
		key string
		mau []string
	}{
		{"vendor.npwp_16", []string{"vendor.npwp_nitku"}},
		{"bank.5.bank_group", []string{"bank.5.bank_swift_code"}},
		{"bank.5.bank_country", []string{"bank.5.bank_currency", "bank.5.bank_group", "bank.5.bank_swift_code"}},
		{"mapping.3.pph_reference_id", []string{"mapping.3.kode_boq", "mapping.3.note", "mapping.3.special_provision_id"}},
		{"vendor.record_type", []string{
			"mapping.3.kode_boq", "mapping.3.note", "mapping.3.pph_reference_id", "mapping.3.special_provision_id",
			"mapping.4.kode_boq", "mapping.4.note", "mapping.4.pph_reference_id", "mapping.4.special_provision_id",
		}},
		{"contact.2.phone", []string{}},
		{"vendor.pkp_status", []string{}},
	}
	for _, k := range kasus {
		if got := kunci(DependentsOf(v, []string{k.key})); !reflect.DeepEqual(got, k.mau) {
			t.Errorf("%s: dapat %v, mau %v", k.key, got, k.mau)
		}
	}
}

// Perbaikan Non-PKP → PKP wajib disertai SPPKP; nomor NPWP diganti wajib
// disertai kartu NPWP yang diunggah SETELAH nomornya diganti.
func TestFixDocNeeds(t *testing.T) {
	mulai := time.Date(2026, 12, 1, 8, 0, 0, 0, time.UTC)
	v := vendorUji()
	v.PkpStatus = "PKP"
	v.Npwp16 = "1111222233334444"
	changes := map[string]fixChange{
		"vendor.pkp_status": {old: "Non-PKP", new: "PKP", at: mulai.Add(time.Hour)},
		"vendor.npwp_16":    {old: "9999888877776666", new: "1111222233334444", at: mulai.Add(2 * time.Hour)},
	}
	// Kartu NPWP (dokumen 1) diunggah SEBELUM nomornya diganti.
	uploaded := map[int]time.Time{1: mulai.Add(90 * time.Minute)}

	ns := fixDocNeedsFrom(v, changes, uploaded, mulai, nil, nil)
	got := map[string]FixDocNeed{}
	for _, n := range ns {
		got[n.DocType] = n
	}
	if n, ok := got[DocSPPKP]; !ok || n.Done || n.DocumentID != 0 {
		t.Errorf("SPPKP harus diminta sebagai unggahan baru: %+v", n)
	}
	if n, ok := got[DocNPWP]; !ok || n.Done || n.DocumentID != 1 {
		t.Errorf("kartu NPWP lama (diunggah sebelum nomornya diganti) belum sah: %+v", n)
	}

	// Kartu NPWP diunggah ulang setelah nomornya diganti → selesai.
	uploaded[1] = mulai.Add(3 * time.Hour)
	for _, n := range fixDocNeedsFrom(v, changes, uploaded, mulai, nil, nil) {
		if n.DocType == DocNPWP && !n.Done {
			t.Errorf("kartu NPWP sudah diunggah ulang, harus selesai: %+v", n)
		}
	}
	if pendingFixDocs([]FixDocNeed{{DocType: "X", Done: true}}) != "" {
		t.Error("berkas yang sudah selesai tidak boleh menahan kirim ulang")
	}
}

// Bank Grup ditolak sendirian: kode tiga hurufnya, yang dikirim layar
// berpasangan, ikut boleh ditulis.
func TestKodeBankIkutBankGrup(t *testing.T) {
	open := map[string]string{"bank.1.bank_group": UnlockRejected}
	if !CanEditField(open, false, "bank.1.bank_code3") {
		t.Error("bank_code3 harus boleh ditulis bersama bank_group yang terbuka")
	}
	if CanEditField(map[string]string{"bank.1.bank_swift_code": UnlockDependent}, false, "bank.1.bank_code3") {
		t.Error("bank_code3 tidak boleh terbuka tanpa bank_group")
	}
}
