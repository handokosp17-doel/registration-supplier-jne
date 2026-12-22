package vendor

// Kolom yang ikut dibuka karena kolom yang ditolak.
//
// Perbaikan setelah penolakan membuka persis yang ditunjuk verifikator (lihat
// catatan di unlock.go). Itu benar untuk kolom yang berdiri sendiri, tetapi
// keliru untuk kolom yang isinya BERGANTUNG pada kolom lain: menolak Kota saja
// membuat supplier mengganti kotanya sementara kecamatan, kelurahan, dan kode
// posnya terkunci — dan yang tersimpan adalah "Kabupaten Badung, Kecamatan
// Denpasar Barat", alamat yang tidak ada (ditemukan saat uji UAT).
//
// Aturannya: bila sebuah kolom ditolak, kolom yang isinya diturunkan dari
// kolom itu ikut dibuka dan wajib ditinjau ulang. Asal pembukaannya
// UnlockDependent, supaya layar bisa membedakan "yang ditolak" dari "yang ikut
// diisi ulang karenanya".

import (
	"fmt"
	"sort"
	"strings"

	"backend/internal/model"
)

// UnlockDependent = ikut terbuka karena kolom yang menjadi dasarnya ditolak.
const UnlockDependent = "dependent"

// regionChain = tingkatan wilayah, dari atas ke bawah. Mengganti satu tingkat
// membuat semua tingkat di bawahnya (dan kode posnya) tidak berlaku lagi.
var regionChain = []string{"country", "province", "city", "district", "village", "postal_code"}

// columnDependents = kolom → kolom yang isinya bergantung padanya, untuk satu
// jenis baris ("vendor" = data utama). Hanya ketergantungan LANGSUNG; rantainya
// ditelusuri dependentsOf.
var columnDependents = map[string]map[string][]string{
	"vendor": withRegion(map[string][]string{
		// NITKU diawali 16 digit NPWP-nya.
		"npwp_16": {"npwp_nitku"},
		// Negara menentukan apakah supplier punya NPWP sama sekali.
		"country": {"npwp_16"},
	}),
	"address": withRegion(nil),
	"bank": {
		// Negara bank menentukan daftar bank, mata uang, dan perlu tidaknya Swift.
		"bank_country": {"bank_group", "bank_currency", "bank_swift_code"},
		"bank_group":   {"bank_swift_code"},
	},
	"mapping": {
		// Sertifikat Khusus, Kode BOQ, dan keterangannya berlaku untuk objek
		// pajak tertentu; mengganti objeknya membuat ketiganya tidak berlaku.
		"pph_reference_id": {"special_provision_id", "kode_boq", "note"},
	},
}

// withRegion menambahkan rantai wilayah ke aturan sebuah jenis baris.
func withRegion(m map[string][]string) map[string][]string {
	out := map[string][]string{}
	for k, v := range m {
		out[k] = append(out[k], v...)
	}
	for i := 0; i < len(regionChain)-1; i++ {
		out[regionChain[i]] = append(out[regionChain[i]], regionChain[i+1])
	}
	return out
}

// DependentsOf mengembalikan kolom yang ikut dibuka karena keys ditolak,
// sebagai key dependen → key yang menyebabkannya (key yang ditolak, bukan
// perantara di tengah rantai).
//
// Key yang sudah ada di keys tidak dikembalikan, begitu pula kolom yang
// barisnya sudah ditolak utuh (address.7 membuka seluruh kolomnya sendiri).
// Tipe Supplier juga membuka objek pajak setiap baris: Corporate dan
// Individual memakai daftar objek pajak yang berbeda (Badan vs Orang Pribadi).
func DependentsOf(v *model.Vendor, keys []string) map[string]string {
	ada := map[string]bool{}
	for _, k := range keys {
		ada[k] = true
	}
	covered := func(k string) bool {
		return ada[k] || ada[rowKeyOf(k)]
	}

	out := map[string]string{}
	var walk func(key, root string)
	walk = func(key, root string) {
		for _, dep := range directDependents(v, key) {
			if covered(dep) {
				continue
			}
			if _, sudah := out[dep]; sudah {
				continue
			}
			out[dep] = root
			walk(dep, root)
		}
	}

	sorted := append([]string(nil), keys...)
	sort.Strings(sorted)
	for _, k := range sorted {
		walk(k, k)
	}
	return out
}

// directDependents = kolom yang langsung bergantung pada key.
func directDependents(v *model.Vendor, key string) []string {
	p := strings.Split(key, ".")
	switch {
	case len(p) == 2 && p[0] == "vendor":
		out := []string{}
		for _, col := range columnDependents["vendor"][p[1]] {
			out = append(out, "vendor."+col)
		}
		if p[1] == "record_type" && v != nil {
			for _, m := range v.Mappings {
				out = append(out, fmt.Sprintf("mapping.%d.pph_reference_id", m.ID))
			}
		}
		return out
	case len(p) == 3 && IsRowKind(p[0]):
		out := []string{}
		for _, col := range columnDependents[p[0]][p[2]] {
			out = append(out, p[0]+"."+p[1]+"."+col)
		}
		return out
	}
	return nil
}

// UnlockForRejection membuka field yang ditolak beserta kolom yang bergantung
// padanya. Dipanggil saat hasil verifikasi menolak registrasi.
func UnlockForRejection(db execer, v *model.Vendor, keys []string) ([]string, error) {
	// Kode BOQ pada objek pajak tanpa Kode BOQ tidak pernah tampil di layar
	// supplier — yang dibuka seluruh barisnya (lihat kodeboq_unlock.go).
	keys = withoutHiddenKodeBoq(v, keys)
	opened, err := Unlock(db, v.ID, keys, UnlockRejected, nil)
	if err != nil {
		return nil, err
	}
	deps := DependentsOf(v, keys)
	if len(deps) == 0 {
		return opened, nil
	}
	depKeys := make([]string, 0, len(deps))
	for k := range deps {
		depKeys = append(depKeys, k)
	}
	sort.Strings(depKeys)
	more, err := Unlock(db, v.ID, depKeys, UnlockDependent, nil)
	if err != nil {
		return nil, err
	}
	return append(opened, more...), nil
}

// DependentReasons menjawab, untuk setiap field yang terbuka sebagai
// dependen, kolom ditolak mana yang menyebabkannya — sebagai label yang bisa
// dibaca supplier.
func DependentReasons(v *model.Vendor, unlocked map[string]string) map[string]string {
	rejected := []string{}
	for k, r := range unlocked {
		if r == UnlockRejected {
			rejected = append(rejected, k)
		}
	}
	out := map[string]string{}
	for dep, root := range DependentsOf(v, rejected) {
		if unlocked[dep] == UnlockDependent {
			out[dep] = FieldLabel(v, root)
		}
	}
	return out
}

// DependentRef = satu kolom yang ikut dibuka, untuk ditampilkan di panel staf.
type DependentRef struct {
	Key   string `json:"key"`
	Label string `json:"label"`
}

// DependentsPreview menjawab, untuk setiap field (dan setiap kolom baris
// majemuk) yang punya turunan, kolom apa saja yang ikut dibuka bila ia
// ditolak. Panel verifikasi menyebutnya saat verifikator mencentang
// penolakan, supaya ia tahu supplier akan diminta mengisi ulang juga.
func DependentsPreview(v *model.Vendor, fields []model.FieldRef) map[string][]DependentRef {
	out := map[string][]DependentRef{}
	tambah := func(key string) {
		deps := DependentsOf(v, []string{key})
		if len(deps) == 0 {
			return
		}
		keys := kunciUrut(deps)
		for _, k := range keys {
			label := FieldLabel(v, k)
			if r, ok := RuleFor(k); ok && strings.Count(k, ".") == 2 && strings.HasPrefix(k, rowKeyOf(key)+".") {
				// Kolom di baris yang sama cukup disebut nama kolomnya.
				label = r.Label
			}
			out[key] = append(out[key], DependentRef{Key: k, Label: label})
		}
	}
	for _, f := range fields {
		p := strings.Split(f.Key, ".")
		switch {
		case len(p) == 2 && p[0] == "vendor":
			tambah(f.Key)
		case len(p) == 2 && IsRowKind(p[0]):
			for col := range columnDependents[p[0]] {
				tambah(f.Key + "." + col)
			}
		}
	}
	return out
}

// kunciUrut = key map, terurut menurut letaknya di rantai wilayah lalu abjad,
// supaya "Kecamatan, Kelurahan/Desa, Kode Pos" terbaca berurutan.
func kunciUrut(m map[string]string) []string {
	urutan := map[string]int{}
	for i, c := range regionChain {
		urutan[c] = i + 1
	}
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	// Kolom di luar rantai wilayah (NPWP, NITKU) disebut sesudahnya.
	peringkat := func(key string) int {
		if r, ok := urutan[key[strings.LastIndex(key, ".")+1:]]; ok {
			return r
		}
		return len(regionChain) + 1
	}
	sort.Slice(out, func(i, j int) bool {
		if pi, pj := peringkat(out[i]), peringkat(out[j]); pi != pj {
			return pi < pj
		}
		return out[i] < out[j]
	})
	return out
}
