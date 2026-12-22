package vendor

// Berkas yang wajib diunggah ulang karena data yang tercetak di dalamnya
// DITOLAK verifikator (uji 2026-12).
//
// fixdocs.go menuntut berkas baru hanya bila supplier benar-benar MENGUBAH
// datanya. Nomor NPWP yang ditolak lalu dibiarkan sama ("Tandai sudah
// sesuai") tidak menuntut apa pun — padahal penolakan itu sering justru berarti
// "isian dan berkasnya tidak cocok", dan yang salah bisa berkasnya.
// requireSupportingDocuments di registration.go dulu sengaja membebaskan data
// yang ditolak dari kewajiban unggah ulang; keputusan itu dibalik atas
// permintaan tim: data yang ditolak dan tercetak di sebuah berkas mewajibkan
// berkasnya diunggah ulang.
//
// Jalan keluarnya satu: supplier boleh menyatakan "berkas lama sudah sesuai"
// (ConfirmFixDocument). Pernyataan itu dicatat dan ditampilkan ke verifikator
// di baris dokumennya, jadi ia bisa menolak lagi bila tidak setuju. Pilihan itu
// hanya ada bila sebabnya MURNI penolakan — data yang diubah supplier pasti
// tidak cocok lagi dengan berkas lamanya.
//
//	ditolak                         berkas yang wajib baru
//	nama / alamat / nomor NPWP      kartu NPWP
//	Status PKP                      SPPKP atau Surat Keterangan Non PKP
//	rekening (nomor/bank/nama)      buku rekening rekening itu
//	objek pajak                     dokumen objek pajaknya
//	Sertifikat Khusus               dokumen sertifikatnya

import (
	"database/sql"
	"fmt"
	"log"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"backend/internal/database"
	"backend/internal/httpx"
	"backend/internal/model"
	"backend/internal/workflow"
)

type docRef struct {
	docType string
	bank    *int
	// docID menunjuk SATU baris dokumen tertentu — Surat PKS / Penawaran
	// Harga yang terikat ke satu objek pajak (mapping_id). Jenisnya sama di
	// banyak objek pajak, jadi jenis saja tidak cukup untuk menemukannya.
	docID int
	label string
}

// mappingDocRefs = dokumen yang terikat ke objek pajak id (Surat PKS / Surat
// Penawaran Harga per Kode BOQ).
func mappingDocRefs(v *model.Vendor, id int) []docRef {
	out := []docRef{}
	label := mappingLabelOf(v, id)
	for _, d := range v.Documents {
		if d.MappingID != nil && *d.MappingID == id {
			out = append(out, docRef{docType: d.DocType, docID: d.ID, label: label})
		}
	}
	return out
}

// mappingLabelOf = "Objek Pajak #1 · <Kode BOQ>" untuk menyebut dokumennya.
func mappingLabelOf(v *model.Vendor, id int) string {
	label := FieldLabel(v, fmt.Sprintf("mapping.%d", id))
	for _, m := range v.Mappings {
		if m.ID == id && strings.TrimSpace(m.KodeBoq) != "" && !strings.Contains(label, strings.TrimSpace(m.KodeBoq)) {
			label += " · " + strings.TrimSpace(m.KodeBoq)
		}
	}
	return label
}

// rejectionDocs = berkas yang memuat data berkey key.
func rejectionDocs(v *model.Vendor, key string) []docRef {
	for _, k := range npwpCardCols {
		if key == k {
			return []docRef{{docType: DocNPWP}}
		}
	}
	if key == "vendor.pkp_status" {
		for _, s := range RequiredDocSlots(v) {
			if s.DocType == DocSPPKP || s.DocType == DocNonPKP {
				return []docRef{{docType: s.DocType}}
			}
		}
		return nil
	}
	p := strings.Split(key, ".")
	if len(p) < 2 {
		return nil
	}
	id, err := strconv.Atoi(p[1])
	if err != nil {
		return nil
	}
	switch p[0] {
	case "bank":
		if len(p) == 3 && !containsString(bankChangeCols, p[2]) {
			return nil
		}
		out := []docRef{}
		for _, jenis := range BankDocTypes {
			bank := id
			out = append(out, docRef{docType: jenis, bank: &bank})
		}
		return out
	case "mapping":
		for _, m := range v.Mappings {
			if m.ID != id {
				continue
			}
			jenis := []string{}
			if len(p) == 2 || p[2] == "pph_reference_id" {
				jenis = append(jenis, DocTypesFromRequiredDoc(m.RequiredDoc)...)
			}
			if len(p) == 2 || p[2] == "special_provision_id" {
				jenis = append(jenis, DocTypesFromRequiredDoc(m.ProvisionDoc)...)
			}
			out := []docRef{}
			for _, j := range jenis {
				out = append(out, docRef{docType: j})
			}
			// Kode BOQ tercetak di Surat PKS / Penawaran Harga objek pajak
			// itu: ditolak → berkasnya wajib diunggah ulang, atau dinyatakan
			// sesuai (uji 2026-12-22). Penolakan sebaris ikut menuntutnya bila
			// objek pajaknya memang punya Kode BOQ.
			if (len(p) == 3 && p[2] == "kode_boq") || (len(p) == 2 && KodeBoqApplies(m.ObjectCategory)) {
				out = append(out, mappingDocRefs(v, id)...)
			}
			return out
		}
	}
	return nil
}

func containsString(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}

// bankLabelOf = "Bank Grup · nomor", sama dengan RequiredDocSlots.
func bankLabelOf(v *model.Vendor, bank *int) string {
	if bank == nil {
		return ""
	}
	for _, b := range v.BankAccounts {
		if b.ID == *bank {
			return strings.TrimSpace(b.BankGroup + " · " + b.AccountNo)
		}
	}
	return ""
}

// expectedDoc = berkas ini memang dituntut vendornya (atau sudah ada). Vendor
// luar negeri tidak dituntut kartu NPWP hanya karena kolom NPWP-nya ditolak.
func expectedDoc(v *model.Vendor, r docRef) bool {
	if r.docID != 0 {
		return true
	}
	if findDoc(v, r.docType, r.bank) != nil {
		return true
	}
	for _, s := range RequiredDocSlots(v) {
		if !s.Optional && strings.EqualFold(s.DocType, r.docType) && (r.bank == nil || sameAccount(s.BankAccountID, r.bank)) {
			return true
		}
	}
	return false
}

// withRejectionNeeds menambahkan berkas yang dituntut penolakan ke kebutuhan
// karena perubahan (out). Kebutuhan yang sama digabung, bukan diulang.
//
// rejected = key yang ditolak → kapan ditolak (saat kolomnya dibuka); berkas
// sah bila diunggah sesudahnya. confirmed = dokumen → kapan supplier
// menyatakan berkas lamanya sesuai.
func withRejectionNeeds(v *model.Vendor, out []FixDocNeed, rejected map[string]time.Time,
	uploaded map[int]time.Time, confirmed map[int]time.Time) []FixDocNeed {
	if len(rejected) == 0 {
		return out
	}
	keys := make([]string, 0, len(rejected))
	for k := range rejected {
		keys = append(keys, k)
	}
	sort.Strings(keys)

	sejak := map[int]time.Time{}
	for _, key := range keys {
		at := rejected[key]
		for _, r := range rejectionDocs(v, key) {
			if !expectedDoc(v, r) {
				continue
			}
			idx := -1
			for i := range out {
				sama := strings.EqualFold(out[i].DocType, r.docType) && sameAccount(out[i].BankAccountID, r.bank)
				if r.docID != 0 {
					sama = out[i].DocumentID == r.docID
				}
				if sama {
					idx = i
					break
				}
			}
			if idx < 0 {
				need := FixDocNeed{DocType: r.docType, BankAccountID: r.bank, BankLabel: bankLabelOf(v, r.bank),
					ValidFromRequired: ValidFromRequired(r.docType),
					ValidToRequired:   ValidToRequired(v, r.docType) || ExpiryRequired(r.docType)}
				if r.docID != 0 {
					need.DocumentID, need.BankLabel = r.docID, r.label
				} else if d := findDoc(v, r.docType, r.bank); d != nil {
					need.DocumentID = d.ID
				}
				out = append(out, need)
				idx = len(out) - 1
			}
			n := &out[idx]
			n.Rejected = true
			if s, ok := sejak[idx]; !ok || at.After(s) {
				sejak[idx] = at
			}
			if !containsString(n.Because, key) {
				n.Because = append(n.Because, key)
				if l := FieldLabel(v, key); !containsString(n.BecauseLabels, l) {
					n.BecauseLabels = append(n.BecauseLabels, l)
				}
			}
		}
	}

	for idx, s := range sejak {
		n := &out[idx]
		if n.Changed {
			// Data yang diubah sesudah ditolak: berkasnya sudah dituntut
			// sejak perubahan terakhir — saat yang selalu sesudah penolakan.
			continue
		}
		n.Confirmable = n.DocumentID != 0
		n.Done = false
		for i := range v.Documents {
			d := v.Documents[i]
			if d.ID != n.DocumentID {
				continue
			}
			if t, ok := uploaded[d.ID]; ok && d.StoredName != "" && !t.Before(s) {
				n.Done = true
			}
			if t, ok := confirmed[d.ID]; ok && !t.Before(s) {
				n.Confirmed, n.Done = true, true
			}
		}
	}
	return out
}

// rejectedUnlockTimes = kolom yang sedang terbuka karena DITOLAK → kapan.
func rejectedUnlockTimes(vendorID int) (map[string]time.Time, error) {
	rows, err := database.DB.Query(
		`SELECT field_key, created_at FROM vendor_edit_unlocks WHERE vendor_id = $1 AND reason = $2`,
		vendorID, UnlockRejected)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]time.Time{}
	for rows.Next() {
		var k string
		var at time.Time
		if err := rows.Scan(&k, &at); err != nil {
			return nil, err
		}
		out[k] = at
	}
	return out, rows.Err()
}

// docConfirmTimes = dokumen → kapan supplier menyatakan berkas lamanya sesuai.
func docConfirmTimes(vendorID int) (map[int]time.Time, error) {
	rows, err := database.DB.Query(
		`SELECT document_id, confirmed_at FROM vendor_doc_confirmations WHERE vendor_id = $1`, vendorID)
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

// POST /api/vendor/registrations/:id/documents/:docId/confirm
//
// Supplier menyatakan berkas lama sudah sesuai, tanpa mengunggah ulang. Hanya
// untuk berkas yang dituntut karena PENOLAKAN (FixDocNeed.Confirmable).
func ConfirmFixDocument(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	docID, err := strconv.Atoi(c.Param("docId"))
	if err != nil || docID <= 0 {
		httpx.BadRequest(c, "Dokumen tidak valid")
		return
	}
	v := loadOwned(c, id)
	if v == nil {
		return
	}
	if v.Status != workflow.StatusRejected {
		httpx.Conflict(c, "Registrasi ini tidak sedang diperbaiki.")
		return
	}
	needs, err := FixDocNeeds(v)
	if err != nil {
		httpx.Internal(c, "vendor.ConfirmFixDocument/needs", err)
		return
	}
	var need *FixDocNeed
	for i := range needs {
		if needs[i].DocumentID == docID {
			need = &needs[i]
		}
	}
	if need == nil || !need.Confirmable {
		httpx.BadRequest(c, "Berkas ini wajib diunggah ulang — datanya Anda ubah, jadi berkas lamanya tidak lagi sesuai.")
		return
	}
	if _, err := database.DB.Exec(`
		INSERT INTO vendor_doc_confirmations (vendor_id, document_id, confirmed_at)
		VALUES ($1, $2, now())
		ON CONFLICT (vendor_id, document_id) DO UPDATE SET confirmed_at = now()`, id, docID); err != nil {
		httpx.Internal(c, "vendor.ConfirmFixDocument/save", err)
		return
	}
	httpx.OK(c, gin.H{
		"ok": true,
		"message": fmt.Sprintf("Dicatat: %s lama dinyatakan sudah sesuai. Verifikator akan melihat pernyataan ini saat memeriksa ulang.",
			need.Name()),
	})
}

// DocConfirmations = dokumen yang berkas lamanya dinyatakan sesuai oleh
// supplier dan belum diganti sesudahnya: "document.<id>" → tanggalnya. Untuk
// panel verifikasi.
func DocConfirmations(vendorID int) map[string]string {
	out := map[string]string{}
	rows, err := database.DB.Query(`
		SELECT c.document_id, to_char(c.confirmed_at, 'YYYY-MM-DD HH24:MI')
		FROM vendor_doc_confirmations c
		JOIN vendor_documents d ON d.id = c.document_id AND d.vendor_id = c.vendor_id
		WHERE c.vendor_id = $1 AND c.confirmed_at > d.uploaded_at`, vendorID)
	if err != nil {
		log.Printf("konfirmasi berkas vendor=%d: %v", vendorID, err)
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var id int
		var at string
		if rows.Scan(&id, &at) == nil {
			out[fmt.Sprintf("document.%d", id)] = at
		}
	}
	return out
}

// ConsumeDocConfirmations menghapus pernyataan "berkas lama sudah sesuai"
// atas dokumen yang baru diputuskan tim (keys berisi key field kiriman
// verifikasi; selain document.<id> diabaikan).
func ConsumeDocConfirmations(tx *sql.Tx, vendorID int, keys []string) error {
	for _, k := range keys {
		if !strings.HasPrefix(k, "document.") {
			continue
		}
		id, err := strconv.Atoi(strings.TrimPrefix(k, "document."))
		if err != nil {
			continue
		}
		if _, err := tx.Exec(`DELETE FROM vendor_doc_confirmations WHERE vendor_id = $1 AND document_id = $2`,
			vendorID, id); err != nil {
			return err
		}
	}
	return nil
}
