package vendor

// Berkas yang wajib diunggah ulang karena PERBAIKAN setelah penolakan.
//
// DocNeedsForChange sudah menjawab "berkas apa yang wajib ikut bila data ini
// diubah" — tetapi hanya dipakai saat supplier MENGAJUKAN perubahan atas data
// yang sudah disetujui. Perbaikan setelah penolakan berjalan tanpa itu:
// supplier bisa mengganti Status PKP dari Non-PKP menjadi PKP, atau nomor
// NPWP-nya, lalu mengirim ulang tanpa SPPKP atau kartu NPWP yang baru. Yang
// diverifikasi kemudian adalah isian yang tidak dibuktikan berkas apa pun.
//
// Di sini aturan yang sama dipakai untuk perbaikan. Bedanya hanya dari mana
// "sebelum" dan "sesudah" dibaca: perbaikan langsung tersimpan setiap kali
// supplier menekan Simpan, jadi nilai lamanya diambil dari riwayat perubahan
// (vendor_change_log) sejak putaran perbaikan ini dibuka.

import (
	"database/sql"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	"backend/internal/database"
	"backend/internal/model"
	"backend/internal/workflow"
)

// FixDocNeed = satu berkas yang wajib diunggah sebelum perbaikan dikirim ulang.
type FixDocNeed struct {
	DocType string `json:"doc_type"`
	// DocumentID = baris dokumen yang berkasnya diganti; 0 = unggah baru.
	DocumentID int `json:"document_id"`
	// BankAccountID terisi untuk buku rekening milik satu rekening.
	BankAccountID *int   `json:"bank_account_id,omitempty"`
	BankLabel     string `json:"bank_label,omitempty"`
	// Because = key perbaikan yang melahirkan kebutuhan ini; BecauseLabels
	// namanya untuk dibaca supplier.
	Because       []string `json:"because"`
	BecauseLabels []string `json:"because_labels"`
	// Done = berkasnya sudah diunggah SETELAH data penyebabnya diubah atau
	// ditolak — atau, untuk yang Confirmable, supplier sudah menyatakan berkas
	// lamanya sesuai (Confirmed).
	Done bool `json:"done"`
	// Changed / Rejected = sebabnya: data yang diubah supplier, data yang
	// ditolak verifikator, atau keduanya.
	Changed  bool `json:"changed"`
	Rejected bool `json:"rejected"`
	// Confirmable = boleh dijawab "berkas lama sudah sesuai" tanpa unggah ulang:
	// berkasnya sudah ada dan sebabnya HANYA penolakan. Data yang benar-benar
	// diubah supplier pasti tidak lagi cocok dengan berkas lamanya.
	Confirmable bool `json:"confirmable"`
	Confirmed   bool `json:"confirmed"`
	// Aturan tanggal berkasnya menurut data SESUDAH perbaikan.
	ValidFromRequired bool `json:"valid_from_required,omitempty"`
	ValidToRequired   bool `json:"valid_to_required,omitempty"`
}

// Name = nama berkas untuk pesan, lengkap dengan rekeningnya.
func (n FixDocNeed) Name() string {
	if n.BankLabel == "" {
		return n.DocType
	}
	return n.DocType + " (rekening " + n.BankLabel + ")"
}

// fixChange = satu kolom yang berubah selama putaran perbaikan.
type fixChange struct {
	old, new string
	at       time.Time
}

// FixDocNeeds menghitung berkas yang wajib diunggah karena perbaikan yang
// sudah disimpan supplier pada putaran ini. Nil bila registrasinya tidak
// sedang diperbaiki.
func FixDocNeeds(v *model.Vendor) ([]FixDocNeed, error) {
	if v == nil || v.Status != workflow.StatusRejected {
		return nil, nil
	}
	var mulai sql.NullTime
	if err := database.DB.QueryRow(
		`SELECT MIN(created_at) FROM vendor_edit_unlocks WHERE vendor_id = $1`, v.ID).Scan(&mulai); err != nil {
		return nil, err
	}
	if !mulai.Valid {
		return nil, nil
	}
	changes, err := fixChanges(v.ID, mulai.Time)
	if err != nil {
		return nil, err
	}
	rejected, err := rejectedUnlockTimes(v.ID)
	if err != nil {
		return nil, err
	}
	if len(changes) == 0 && len(rejected) == 0 {
		return nil, nil
	}
	uploaded, err := uploadTimes(v.ID)
	if err != nil {
		return nil, err
	}
	confirmed, err := docConfirmTimes(v.ID)
	if err != nil {
		return nil, err
	}

	usul := map[string]string{}
	for k, c := range changes {
		usul[k] = c.new
	}
	var refs []model.PphReference
	var provs []model.SpecialProvision
	if TouchesTaxObjects(usul) {
		if refs, err = PphReferences(false); err != nil {
			return nil, err
		}
		if provs, err = SpecialProvisions(false); err != nil {
			return nil, err
		}
	}
	out := fixDocNeedsFrom(v, changes, uploaded, mulai.Time, refs, provs)
	return withRejectionNeeds(v, out, rejected, uploaded, confirmed), nil
}

// fixDocNeedsFrom = inti FixDocNeeds tanpa basis data, supaya bisa diuji.
func fixDocNeedsFrom(v *model.Vendor, changes map[string]fixChange, uploaded map[int]time.Time,
	mulai time.Time, refs []model.PphReference, provs []model.SpecialProvision) []FixDocNeed {
	usul := map[string]string{}
	for k, c := range changes {
		usul[k] = c.new
	}
	before := vendorBefore(v, changes, refs, provs)

	out := []FixDocNeed{}
	for _, n := range DocNeedsForChange(before, usul, refs, provs) {
		need := FixDocNeed{DocType: n.DocType, DocumentID: n.ReplaceDocID, BankLabel: n.BankLabel, Because: n.Because, Changed: true,
			ValidFromRequired: n.ValidFromRequired, ValidToRequired: n.ValidToRequired}
		if strings.HasPrefix(n.Owner, "bank.") {
			if id, err := strconv.Atoi(strings.TrimPrefix(n.Owner, "bank.")); err == nil {
				need.BankAccountID = &id
			}
		}

		// Sejak kapan berkasnya harus baru: perubahan TERAKHIR pada data
		// penyebabnya. Berkas yang diunggah sebelum itu memuat isi lama.
		sejak := mulai
		sudah := map[string]bool{}
		for _, k := range n.Because {
			if c, ok := changes[k]; ok && c.at.After(sejak) {
				sejak = c.at
			}
			l := FieldLabel(v, k)
			if !sudah[l] {
				sudah[l] = true
				need.BecauseLabels = append(need.BecauseLabels, l)
			}
		}

		d := findDoc(v, n.DocType, need.BankAccountID)
		if n.ReplaceDocID != 0 {
			for i := range v.Documents {
				if v.Documents[i].ID == n.ReplaceDocID {
					d = &v.Documents[i]
				}
			}
		}
		if d != nil {
			need.DocumentID = d.ID
			if t, ok := uploaded[d.ID]; ok && d.StoredName != "" && !t.Before(sejak) {
				need.Done = true
			}
		}
		out = append(out, need)
	}

	// Kode BOQ yang DIUBAH: Surat PKS / Penawaran Harga objek pajak itu memuat
	// kode lama, jadi wajib diunggah ulang — tanpa pilihan "sudah sesuai".
	// Hanya di putaran perbaikan; permintaan ubah data & edit tim internal
	// memakai DocNeedsForChange apa adanya.
	ids := make([]int, 0)
	for k := range changes {
		p := strings.Split(k, ".")
		if len(p) == 3 && p[0] == "mapping" && p[2] == "kode_boq" {
			if id, err := strconv.Atoi(p[1]); err == nil {
				ids = append(ids, id)
			}
		}
	}
	sort.Ints(ids)
	for _, id := range ids {
		key := fmt.Sprintf("mapping.%d.kode_boq", id)
		c := changes[key]
		for _, r := range mappingDocRefs(v, id) {
			dup := false
			for _, n := range out {
				dup = dup || n.DocumentID == r.docID
			}
			if dup {
				continue
			}
			need := FixDocNeed{DocType: r.docType, DocumentID: r.docID, BankLabel: r.label,
				Because: []string{key}, BecauseLabels: []string{FieldLabel(v, key)}, Changed: true,
				ValidFromRequired: ValidFromRequired(r.docType)}
			if t, ok := uploaded[r.docID]; ok && !t.Before(c.at) {
				need.Done = true
			}
			out = append(out, need)
		}
	}
	return out
}

// vendorBefore menyusun keadaan vendor SEBELUM perbaikan, cukup untuk kolom
// yang menentukan dokumen wajib.
func vendorBefore(v *model.Vendor, changes map[string]fixChange,
	refs []model.PphReference, provs []model.SpecialProvision) *model.Vendor {
	b := *v
	b.Mappings = append([]model.TaxMapping(nil), v.Mappings...)
	b.BankAccounts = append([]model.BankAccount(nil), v.BankAccounts...)

	lama := func(key string, cur *string) {
		if c, ok := changes[key]; ok {
			*cur = c.old
		}
	}
	lama("vendor.country", &b.Country)
	lama("vendor.record_type", &b.RecordType)
	lama("vendor.vendor_tax_category", &b.VendorTaxCategory)
	lama("vendor.pkp_status", &b.PkpStatus)
	lama("vendor.npwp_name", &b.NpwpName)
	lama("vendor.npwp_address", &b.NpwpAddress)
	lama("vendor.npwp_16", &b.Npwp16)
	lama("vendor.npwp_nitku", &b.NpwpNitku)

	for i := range b.BankAccounts {
		a := &b.BankAccounts[i]
		lama(fmt.Sprintf("bank.%d.bank_account_number", a.ID), &a.AccountNo)
		lama(fmt.Sprintf("bank.%d.bank_group", a.ID), &a.BankGroup)
		lama(fmt.Sprintf("bank.%d.bank_account_name", a.ID), &a.AccountName)
	}
	for i := range b.Mappings {
		m := &b.Mappings[i]
		if c, ok := changes[fmt.Sprintf("mapping.%d.pph_reference_id", m.ID)]; ok {
			m.RequiredDoc, m.RequiresValidity = "", false
			for _, r := range refs {
				if strconv.Itoa(r.ID) == strings.TrimSpace(c.old) {
					m.RequiredDoc, m.RequiresValidity = r.RequiredDoc, r.RequiresValidity
				}
			}
		}
		if c, ok := changes[fmt.Sprintf("mapping.%d.special_provision_id", m.ID)]; ok {
			m.ProvisionDoc, m.ProvisionValidity = "", false
			for _, sp := range provs {
				if strconv.Itoa(sp.ID) == strings.TrimSpace(c.old) {
					m.ProvisionDoc, m.ProvisionValidity = sp.RequiredDoc, sp.RequiresValidity
				}
			}
		}
	}
	return &b
}

// fixChanges = kolom yang isinya benar-benar berbeda dari sebelum putaran
// perbaikan: nilai LAMA dari catatan pertamanya, nilai BARU dari yang
// terakhir. Kolom yang diubah lalu dikembalikan ke isi semula tidak dihitung.
func fixChanges(vendorID int, sejak time.Time) (map[string]fixChange, error) {
	rows, err := database.DB.Query(`
		SELECT field_key, old_value, new_value, created_at FROM vendor_change_log
		WHERE vendor_id = $1 AND kind = 'field' AND created_at >= $2
		  AND field_key NOT LIKE 'document.%'
		ORDER BY id`, vendorID, sejak)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	all := map[string]fixChange{}
	for rows.Next() {
		var key, oldV, newV string
		var at time.Time
		if err := rows.Scan(&key, &oldV, &newV, &at); err != nil {
			return nil, err
		}
		c, ada := all[key]
		if !ada {
			c.old = oldV
		}
		c.new, c.at = newV, at
		all[key] = c
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for k, c := range all {
		if strings.TrimSpace(c.old) == strings.TrimSpace(c.new) {
			delete(all, k)
		}
	}
	return all, nil
}

// uploadTimes = waktu unggah setiap dokumen vendor.
func uploadTimes(vendorID int) (map[int]time.Time, error) {
	rows, err := database.DB.Query(
		`SELECT id, uploaded_at FROM vendor_documents WHERE vendor_id = $1`, vendorID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[int]time.Time{}
	for rows.Next() {
		var id int
		var at time.Time
		if err := rows.Scan(&id, &at); err != nil {
			return nil, err
		}
		out[id] = at
	}
	return out, rows.Err()
}

// pendingFixDocs = berkas yang masih ditunggu, sebagai satu kalimat untuk
// pesan penolakan kirim ulang. Kosong bila tidak ada.
func pendingFixDocs(needs []FixDocNeed) string {
	out := []string{}
	for _, n := range needs {
		if n.Done {
			continue
		}
		sebab := "diubah"
		if !n.Changed {
			sebab = "ditolak verifikator"
		}
		out = append(out, fmt.Sprintf("%s (karena %s %s)", n.Name(), strings.Join(n.BecauseLabels, ", "), sebab))
	}
	sort.Strings(out)
	return strings.Join(out, "; ")
}
