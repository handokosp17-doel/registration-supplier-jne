package vendor

// Berkas pengganti yang WAJIB ikut sebuah edit kolom oleh tim internal.
//
// Aturannya sama dengan permintaan ubah data dari supplier (DocNeedsForChange):
// nama, alamat, atau nomor NPWP yang diedit menuntut kartu NPWP terbaru, nomor
// rekening yang diedit menuntut buku rekening yang baru (surat pernyataan
// bank opsional, jadi tidak dituntut), dan Status PKP yang menjadi PKP menuntut SPPKP. Tanpa ini tim internal
// bisa mengganti nama NPWP sementara kartu yang tersimpan masih memuat nama
// lama — dan tim yang mencentang ulang menyetujui isi yang tidak pernah punya
// bukti.
//
// Berkasnya dikirim BERSAMA kolomnya (multipart, satu permintaan) dan
// diterapkan dalam satu transaksi. Dua langkah terpisah ("simpan dulu, unggah
// nanti") meninggalkan jendela tempat datanya sudah berubah tetapi berkasnya
// belum — persis keadaan yang mau ditutup. Untuk usulan yang menunggu Head
// Department, berkasnya ikut disimpan di usulannya dan baru dipasang saat
// disetujui.
//
// Dua macam berkas:
//
//	pengganti   — dokumennya sudah ada, berkasnya diunggah ulang (document.<id>)
//	dokumen baru — dokumennya baru menjadi wajib karena edit ini, mis. SPPKP
//	               saat Non-PKP → PKP (document.new:<pemilik>:<jenis>)
//
// Key itu juga nama kolom berkasnya di form multipart, jadi layar dan server
// menunjuk berkas yang sama tanpa terjemahan.

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"mime/multipart"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"backend/internal/httpx"
	"backend/internal/model"
	"backend/internal/storage"
	"backend/internal/workflow"
)

// docSwap = satu berkas yang ikut sebuah edit kolom. DocumentID 0 = dokumen
// baru berjenis DocType, milik rekening BankAccountID bila terisi.
type docSwap struct {
	Key           string `json:"key"`
	DocumentID    int    `json:"document_id"`
	DocType       string `json:"doc_type,omitempty"`
	BankAccountID *int   `json:"bank_account_id,omitempty"`
	Label         string `json:"label"`
	OldFileName   string `json:"old_file_name"`
	FileName      string `json:"file_name"`
	StoredName    string `json:"stored_name"`
	// Meta = nomor & masa berlaku berkas ini (docmeta.go). nil pada usulan
	// lama: dokumen yang diganti mempertahankan isian lamanya.
	Meta *docMeta `json:"meta,omitempty"`
}

func (d docSwap) key() string {
	if d.Key != "" {
		return d.Key
	}
	return docNeedKey(d.DocumentID, d.BankAccountID, d.DocType)
}

// docNeedKey = key berkas yang ikut edit: document.<id> untuk dokumen yang
// sudah ada, document.new:<pemilik>:<jenis> untuk dokumen baru.
func docNeedKey(documentID int, bank *int, docType string) string {
	if documentID > 0 {
		return "document." + strconv.Itoa(documentID)
	}
	owner := ""
	if bank != nil {
		owner = "bank." + strconv.Itoa(*bank)
	}
	return "document.new:" + owner + ":" + docType
}

// removeSwapFiles membuang berkas pengganti yang sudah terlanjur disimpan.
func removeSwapFiles(docs []docSwap) {
	for _, d := range docs {
		if d.StoredName != "" {
			storage.Remove(d.StoredName)
		}
	}
}

// CorrectionDocNeed = berkas yang wajib ikut, dalam bentuk yang dibaca kotak
// edit staf. DocumentID 0 = dokumen baru (New).
type CorrectionDocNeed struct {
	Key           string   `json:"key"`
	DocumentID    int      `json:"document_id"`
	DocType       string   `json:"doc_type"`
	BankAccountID *int     `json:"bank_account_id,omitempty"`
	New           bool     `json:"new"`
	Label         string   `json:"label"`
	FileName      string   `json:"file_name"`
	Because       []string `json:"because"`
	// Isian tersimpan, untuk diisikan lebih dulu di kotak unggahnya.
	DocNumber         string `json:"doc_number"`
	ValidFrom         string `json:"valid_from"`
	ValidTo           string `json:"valid_to"`
	ValidFromRequired bool   `json:"valid_from_required"`
	ValidToRequired   bool   `json:"valid_to_required"`
}

// correctionDocNeeds = berkas yang wajib ikut bila edit ini diterapkan:
// pengganti dokumen tersimpan dan dokumen yang baru menjadi wajib.
func correctionDocNeeds(v *model.Vendor, fields map[string]string) ([]CorrectionDocNeed, error) {
	usul := map[string]string{}
	for k, x := range fields {
		if !strings.HasPrefix(k, "document.") && strings.TrimSpace(x) != "" {
			usul[k] = strings.TrimSpace(x)
		}
	}
	needs, err := docNeedsOf(v, usul)
	if err != nil {
		return nil, err
	}
	out := []CorrectionDocNeed{}
	seen := map[string]bool{}
	for _, n := range needs {
		// Rekening baru tidak bisa ditambahkan dari kotak edit satu kolom.
		if IsNewRowReviewKey(n.Owner) {
			continue
		}
		var bank *int
		if id, err := strconv.Atoi(strings.TrimPrefix(n.Owner, "bank.")); err == nil && n.Owner != "" {
			bank = &id
		}
		key := docNeedKey(n.ReplaceDocID, bank, n.DocType)
		if seen[key] {
			continue
		}
		seen[key] = true
		cn := CorrectionDocNeed{
			Key:               key,
			DocumentID:        n.ReplaceDocID,
			DocType:           n.DocType,
			BankAccountID:     bank,
			New:               n.ReplaceDocID <= 0,
			Label:             n.Name(),
			Because:           n.Because,
			ValidFromRequired: n.ValidFromRequired || ValidFromRequired(n.DocType),
			ValidToRequired: n.ValidToRequired || ValidFromRequired(n.DocType) ||
				ValidToRequired(v, n.DocType),
		}
		for _, d := range v.Documents {
			if d.ID == n.ReplaceDocID {
				cn.FileName = d.FileName
				cn.DocNumber = d.DocNumber
				cn.ValidFrom = dateText(d.ValidFrom)
				cn.ValidTo = dateText(d.ValidTo)
			}
		}
		out = append(out, cn)
	}
	return out, nil
}

// POST /api/vendors/:id/correction/doc-needs — berkas apa yang wajib ikut bila
// kolom-kolom ini diedit. Tidak menyimpan apa pun.
func PreviewCorrectionDocNeeds(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	if !requirePermission(c, workflow.PermEditInternal, "mengedit data registrasi") {
		return
	}
	var in correctionInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid")
		return
	}
	v, err := LoadByID(id)
	if err != nil || v == nil {
		httpx.NotFound(c, "Registrasi tidak ditemukan")
		return
	}
	needs, err := correctionDocNeeds(v, in.Fields)
	if err != nil {
		httpx.Internal(c, "vendor.PreviewCorrectionDocNeeds", err)
		return
	}
	c.JSON(http.StatusOK, needs)
}

// readCorrectionInput membaca edit kolom: JSON {"fields": {...}}, atau
// multipart dengan kolom "fields" (JSON yang sama) dan satu berkas per berkas
// yang wajib ikut, dinamai dengan key-nya (lihat docNeedKey).
func readCorrectionInput(c *gin.Context) (map[string]string, map[string]*multipart.FileHeader, bool) {
	files := map[string]*multipart.FileHeader{}
	if !strings.HasPrefix(c.ContentType(), "multipart/") {
		var in correctionInput
		if err := c.ShouldBindJSON(&in); err != nil || len(in.Fields) == 0 {
			httpx.BadRequest(c, "Tidak ada data yang dikirim untuk diubah")
			return nil, nil, false
		}
		return in.Fields, files, true
	}

	var fields map[string]string
	if err := json.Unmarshal([]byte(c.PostForm("fields")), &fields); err != nil || len(fields) == 0 {
		httpx.BadRequest(c, "Tidak ada data yang dikirim untuk diubah")
		return nil, nil, false
	}
	form, err := c.MultipartForm()
	if err != nil {
		httpx.BadRequest(c, "Berkas tidak terbaca")
		return nil, nil, false
	}
	for name, list := range form.File {
		if !strings.HasPrefix(name, "document.") || len(list) == 0 {
			httpx.BadRequest(c, "Berkas yang dikirim tidak dikenali")
			return nil, nil, false
		}
		files[name] = list[0]
	}
	return fields, files, true
}

// checkStaffUpload memeriksa satu berkas unggahan tim internal. false = sudah
// dijawab dengan pesan galatnya.
func checkStaffUpload(c *gin.Context, file *multipart.FileHeader, label string) bool {
	if file.Size > maxDocumentSize {
		httpx.BadRequest(c, label+": ukuran berkas maksimal 10 MB")
		return false
	}
	if !allowedExtensions[strings.ToLower(filepath.Ext(file.Filename))] {
		httpx.BadRequest(c, label+": tipe berkas tidak diizinkan (hanya PDF, DOC, DOCX, JPG, PNG)")
		return false
	}
	return scanUpload(c, file)
}

// saveCorrectionSwaps mencocokkan berkas kiriman dengan berkas yang wajib
// ikut, lalu menyimpannya ke storage. Kurang satu saja ditolak, begitu pula
// berkas yang tidak diminta.
func saveCorrectionSwaps(c *gin.Context, v *model.Vendor, needs []CorrectionDocNeed,
	files map[string]*multipart.FileHeader) ([]docSwap, bool) {
	diminta := map[string]bool{}
	kurang := []string{}
	for _, n := range needs {
		diminta[n.Key] = true
		if files[n.Key] == nil {
			kurang = append(kurang, n.Label)
		}
	}
	if len(kurang) > 0 {
		httpx.BadRequest(c, fmt.Sprintf("Edit ini wajib disertai berkas %s. "+
			"Unggah berkasnya di kotak edit ini — dokumen yang sudah ada diunggah ulang juga bila "+
			"isinya sama, supaya yang memverifikasi melihat berkas yang memuat data baru.",
			strings.Join(kurang, ", ")))
		return nil, false
	}
	// Isian nomor & masa berlaku diperiksa sebelum satu berkas pun disimpan.
	metas := map[string]*docMeta{}
	for _, n := range needs {
		m, err := readDocMeta(c, n.Key)
		if err != nil {
			httpx.BadRequest(c, err.Error())
			return nil, false
		}
		// Dokumen baru tanpa isian tetap diperiksa: tanggal yang diwajibkan
		// tidak boleh lolos hanya karena isiannya tidak dikirim.
		if m == nil && n.New {
			m = &docMeta{}
		}
		if m != nil {
			if err := m.check(v, n.DocType, n.ValidToRequired); err != nil {
				httpx.BadRequest(c, err.Error())
				return nil, false
			}
		}
		metas[n.Key] = m
	}
	for key := range files {
		if !diminta[key] {
			httpx.BadRequest(c, "Ada berkas yang tidak diminta oleh edit ini. Muat ulang halamannya lalu coba lagi.")
			return nil, false
		}
	}

	out := []docSwap{}
	for _, n := range needs {
		file := files[n.Key]
		if !checkStaffUpload(c, file, n.Label) {
			removeSwapFiles(out)
			return nil, false
		}
		stored := fmt.Sprintf("%d_%d_%s", v.ID, time.Now().UnixNano(), sanitizeFilename(file.Filename))
		if err := storage.SaveUpload(file, stored); err != nil {
			removeSwapFiles(out)
			httpx.Internal(c, "vendor.saveCorrectionSwaps", err)
			return nil, false
		}
		label := n.Label
		if n.New {
			label = "Dokumen Baru — " + n.Label
		}
		out = append(out, docSwap{
			Key: n.Key, DocumentID: n.DocumentID, DocType: n.DocType, BankAccountID: n.BankAccountID,
			Label: label, OldFileName: n.FileName, FileName: file.Filename, StoredName: stored,
			Meta: metas[n.Key],
		})
	}
	return out, true
}

// insertCorrectionDocument membuat baris dokumen baru yang lahir dari edit
// (mis. SPPKP saat Non-PKP → PKP), di transaksi edit itu sendiri, lengkap
// dengan nomor dan masa berlaku yang diisi bersama berkasnya.
//
// Tidak ada isi sebelumnya untuk disimpan bagi pembatalan oleh verifikasi
// ulang: dokumennya memang belum pernah ada.
func insertCorrectionDocument(tx *sql.Tx, v *model.Vendor, d docSwap, editor string) (model.EditRequestField, error) {
	var ada int
	if err := tx.QueryRow(`SELECT COUNT(*) FROM vendor_documents
		WHERE vendor_id = $1 AND lower(trim(doc_type)) = lower(trim($2))
		  AND bank_account_id IS NOT DISTINCT FROM $3 AND stored_name <> ''`,
		v.ID, d.DocType, d.BankAccountID).Scan(&ada); err != nil {
		return model.EditRequestField{}, err
	}
	if ada > 0 {
		return model.EditRequestField{}, &correctionError{http.StatusConflict, fmt.Sprintf(
			"%s sudah ada pada registrasi ini sejak edit ini disiapkan. Muat ulang halamannya lalu coba lagi.",
			d.DocType)}
	}
	m := docMeta{}
	if d.Meta != nil {
		m = *d.Meta
	}
	from, to := m.dates()
	var docID int
	if err := tx.QueryRow(`INSERT INTO vendor_documents
		(vendor_id, doc_type, doc_number, file_name, stored_name, valid_from, valid_to, bank_account_id)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
		v.ID, d.DocType, m.Number, d.FileName, d.StoredName, from, to, d.BankAccountID).Scan(&docID); err != nil {
		return model.EditRequestField{}, err
	}
	key := "document." + strconv.Itoa(docID)
	baru := withMeta(d.FileName, d.Meta)
	LogFieldChange(tx, v.ID, v.Revision, key, d.Label, "", baru, editor+" ("+ActorStaff+")")
	return model.EditRequestField{FieldKey: key, Label: d.Label, NewValue: baru, Requested: true}, nil
}
