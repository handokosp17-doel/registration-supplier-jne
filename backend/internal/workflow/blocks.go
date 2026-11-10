package workflow

// Blok field: kelompok data yang nilainya saling bergantung.
//
// Alasannya sederhana. Kalau supplier hanya boleh mengubah "Kota" sendirian,
// hasilnya bisa berupa alamat Bandung dengan kota Surabaya dan kode pos 40115 —
// tiap kolom benar sendiri-sendiri, tetapi barisnya menjadi omong kosong.
//
// Jadi begitu satu field dalam sebuah blok dibuka untuk diedit, seluruh anggota
// blok itu ikut dibuka DAN wajib ditinjau ulang sebelum registrasi boleh
// dikirim. Field yang tidak masuk blok mana pun (mis. Nama Supplier) berdiri
// sendiri dan tidak menyeret apa pun.
//
// Key yang dipakai sama persis dengan FieldRef.Key di package review.

import "strings"

// FieldBlock = satu kelompok field yang harus berubah bersama.
type FieldBlock struct {
	ID     string   `json:"id"`
	Label  string   `json:"label"`
	Fields []string `json:"fields"`

	// KeyPrefix mengklaim seluruh key berawalan ini, bukan daftar nama tetap.
	//
	// Dipakai untuk data yang jumlahnya bebas: rekening bank punya key
	// bank.<id> yang barunya tidak bisa ditulis di sini karena id-nya baru ada
	// setelah rekeningnya dibuat. Blok berawalan tidak melebarkan apa pun —
	// satu key sudah mewakili seluruh rekening — tetapi tetap membawa
	// kewajiban dokumennya.
	KeyPrefix string `json:"key_prefix,omitempty"`

	// RequiredDoc = dokumen pendukung blok ini. Ikut ditawarkan saat supplier
	// mengajukan perubahan; kapan berkasnya WAJIB diganti dihitung
	// vendor.DocNeedsForChange dari kolom yang benar-benar berubah. Kosong
	// berarti tidak ada.
	RequiredDoc string `json:"required_doc,omitempty"`

	// DocHint menjelaskan ke supplier kenapa dokumennya diminta.
	DocHint string `json:"doc_hint,omitempty"`
}

// Blocks adalah seluruh blok yang berlaku.
//
// Contact person dan objek pajak tidak perlu blok: satu contact.<id> dan satu
// mapping.<id> sudah mewakili seluruh baris, jadi tidak mungkin sebagian saja
// yang berubah. Rekening bank sama — tetapi ia tetap punya blok, semata karena
// perubahan rekening wajib disertai buku rekening terbarunya.
var Blocks = []FieldBlock{
	{
		ID:    "alamat",
		Label: "Alamat Supplier",
		Fields: []string{
			"vendor.address", "vendor.province", "vendor.city",
			"vendor.district", "vendor.village", "vendor.postal_code",
		},
	},
	{
		ID:    "npwp",
		Label: "Identitas Pajak",
		Fields: []string{
			"vendor.npwp_name", "vendor.npwp_address",
			"vendor.npwp_16", "vendor.npwp_nitku", "vendor.pkp_status",
		},
		RequiredDoc: "NPWP",
		DocHint: "Nomor atau nama yang berubah sebaiknya ada kartunya, " +
			"supaya yang diverifikasi punya bukti.",
	},
	{
		ID:    "bank",
		Label: "Rekening Bank",
		// Tanpa daftar field: satu rekening sudah satu key (bank.<id>), jadi
		// tidak ada anggota lain yang perlu ikut terbuka.
		Fields:      []string{},
		KeyPrefix:   "bank.",
		RequiredDoc: "Buku Rekening / Rekening Koran",
		DocHint: "Buku rekening adalah bukti bahwa rekening tujuan pembayaran benar milik supplier. " +
			"Surat pernyataan rekening dari bank yang bermaterai boleh dilampirkan bila ada.",
	},
}

// blockIndex memetakan field ke bloknya, disusun sekali saat startup.
var blockIndex = func() map[string]*FieldBlock {
	m := map[string]*FieldBlock{}
	for i := range Blocks {
		for _, f := range Blocks[i].Fields {
			m[f] = &Blocks[i]
		}
	}
	return m
}()

// BlockOf mengembalikan blok pemilik sebuah field, atau nil bila field itu
// berdiri sendiri.
func BlockOf(fieldKey string) *FieldBlock {
	if b, ok := blockIndex[fieldKey]; ok {
		return b
	}
	for i := range Blocks {
		p := Blocks[i].KeyPrefix
		if p != "" && strings.HasPrefix(fieldKey, p) {
			return &Blocks[i]
		}
	}
	return nil
}

// ExpandBlocks melengkapi daftar field dengan seluruh anggota blok yang
// tersentuh. Urutan hasilnya stabil: field asli lebih dulu, lalu tambahan dari
// blok mengikuti urutan definisi di atas.
//
// Mengembalikan juga daftar field yang IKUT terbuka karena blok, supaya
// antarmuka bisa menjelaskan "ini bukan yang Anda minta, tapi harus ikut".
func ExpandBlocks(keys []string) (all []string, added []string) {
	seen := map[string]bool{}
	for _, k := range keys {
		seen[k] = true
	}

	touched := map[string]*FieldBlock{}
	for _, k := range keys {
		if b := BlockOf(k); b != nil {
			touched[b.ID] = b
		}
	}

	all = append(all, keys...)
	for i := range Blocks {
		b := touched[Blocks[i].ID]
		if b == nil {
			continue
		}
		for _, f := range b.Fields {
			if !seen[f] {
				seen[f] = true
				all = append(all, f)
				added = append(added, f)
			}
		}
	}
	return all, added
}

// BlocksTouched mengembalikan blok yang tersentuh oleh sekumpulan field.
func BlocksTouched(keys []string) []FieldBlock {
	seen := map[string]bool{}
	out := []FieldBlock{}
	for i := range Blocks {
		for _, k := range keys {
			if BlockOf(k) == &Blocks[i] && !seen[Blocks[i].ID] {
				seen[Blocks[i].ID] = true
				out = append(out, Blocks[i])
				break
			}
		}
	}
	return out
}

// RequiredDocsFor mengembalikan jenis dokumen yang wajib diunggah ulang karena
// sekumpulan field diubah.
func RequiredDocsFor(keys []string) []FieldBlock {
	out := []FieldBlock{}
	for _, b := range BlocksTouched(keys) {
		if strings.TrimSpace(b.RequiredDoc) != "" {
			out = append(out, b)
		}
	}
	return out
}
