package vendor

// Edit berkas dokumen oleh tim internal — pasangan correction.go untuk dokumen.
//
// Edit data biasa (correction.go) hanya menyentuh kolom yang bisa diketik, jadi
// dokumen registrasi yang sudah disetujui tidak bisa diganti dari dalam: satu-
// satunya jalan adalah supplier mengajukan permintaan ubah data. Jalur ini
// menutup lubang itu dengan aturan yang SAMA dengan edit data — tercatat di
// riwayat atas nama petugasnya, keputusan ketiga tim atas dokumen itu
// dibatalkan, registrasi yang sudah disetujui kembali ke antrean, dan supplier
// dikabari.
//
// Berkas pengganti datang bersama nomor dan masa berlakunya (docmeta.go) —
// kartu NPWP baru bisa bernomor lain, SKB baru bertanggal lain. Keterikatannya
// pada objek pajak atau rekening tetap.

import (
	"database/sql"
	"fmt"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"backend/internal/auth"
	"backend/internal/database"
	"backend/internal/httpx"
	"backend/internal/mailer"
	"backend/internal/model"
	"backend/internal/storage"
	"backend/internal/workflow"
)

// POST /api/vendors/:id/correction/document — ganti berkas satu dokumen.
//
// Form multipart: document_id, file, serta doc_number, valid_from, valid_to.
// Tanpa doc_number nomor dan masa berlaku lamanya dipertahankan.
func CorrectDocument(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	if !requirePermission(c, workflow.PermEditInternal, "mengedit data registrasi") {
		return
	}

	v, err := LoadByID(id)
	if err != nil || v == nil {
		httpx.NotFound(c, "Registrasi tidak ditemukan")
		return
	}
	// Alasannya sama dengan Correct: berkas yang berganti di tengah pemeriksaan
	// membuat tim yang sedang mencentang menilai sesuatu yang sudah tidak ada.
	if v.Status == workflow.StatusSubmitted {
		httpx.Conflict(c, "Registrasi ini sedang dalam proses verifikasi, jadi dokumennya tidak bisa diedit sekarang.")
		return
	}

	docID, err := strconv.Atoi(strings.TrimSpace(c.PostForm("document_id")))
	if err != nil || docID <= 0 {
		httpx.BadRequest(c, "Dokumen yang diedit tidak valid")
		return
	}
	var oldFile, docType string
	if err := database.DB.QueryRow(
		`SELECT file_name, doc_type FROM vendor_documents WHERE id = $1 AND vendor_id = $2`,
		docID, id).Scan(&oldFile, &docType); err != nil {
		httpx.NotFound(c, "Dokumen tidak ditemukan pada registrasi ini")
		return
	}

	if k := outsideScope(v, auth.Role(c), []string{fmt.Sprintf("document.%d", docID)}); k != "" {
		httpx.Forbidden(c, outsideScopeMessage(v, k))
		return
	}

	meta := readPlainDocMeta(c)
	if meta != nil {
		if err := meta.check(v, docType, false); err != nil {
			httpx.BadRequest(c, err.Error())
			return
		}
	}

	file, err := c.FormFile("file")
	if err != nil {
		httpx.BadRequest(c, "Berkas tidak ditemukan")
		return
	}
	if file.Size > maxDocumentSize {
		httpx.BadRequest(c, "Ukuran berkas maksimal 10 MB")
		return
	}
	if !allowedExtensions[strings.ToLower(filepath.Ext(file.Filename))] {
		httpx.BadRequest(c, "Tipe berkas tidak diizinkan (hanya PDF, DOC, DOCX, JPG, PNG)")
		return
	}
	if !scanUpload(c, file) {
		return
	}

	storedName := fmt.Sprintf("%d_%d_%s", id, time.Now().UnixNano(), sanitizeFilename(file.Filename))
	if err := storage.SaveUpload(file, storedName); err != nil {
		httpx.Internal(c, "vendor.CorrectDocument/save", err)
		return
	}

	staf := auth.Username(c)
	if CorrectionNeedsApproval(auth.Role(c)) {
		proposeDocumentCorrection(c, v, docID, oldFile, file.Filename, storedName, meta, staf, auth.Role(c))
		return
	}
	rolesToRedo, err := applyDocumentCorrection(v, docID, file.Filename, storedName, meta, staf, "", nil)
	if err != nil {
		respondCorrectionError(c, "vendor.CorrectDocument", err)
		return
	}
	httpx.OK(c, gin.H{
		"ok":            true,
		"recheck_roles": rolesToRedo,
		"message":       correctionMessage(1, rolesToRedo),
	})
}

// applyDocumentCorrection memasang berkas pengganti pada dokumen registrasi,
// dengan akibat yang sama dengan applyCorrection. Berkas penggantinya sudah
// tersimpan di storage; bila pemasangannya gagal sebelum commit, berkas itu
// dibuang di sini.
//
// expectOld (boleh "") = nama berkas lama saat penggantiannya diajukan.
// meta nil = nomor dan masa berlaku lama dipertahankan.
func applyDocumentCorrection(v *model.Vendor, docID int, fileName, storedName string, meta *docMeta,
	editor, expectOld string, inTx func(*sql.Tx) error) ([]string, error) {
	id := v.ID
	key := "document." + strconv.Itoa(docID)
	label := FieldLabel(v, key)

	committed := false
	defer func() {
		if !committed {
			storage.Remove(storedName)
		}
	}()

	tx, err := database.DB.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var oldFile string
	if err := tx.QueryRow(
		`SELECT file_name FROM vendor_documents WHERE id = $1 AND vendor_id = $2`,
		docID, id).Scan(&oldFile); err != nil {
		return nil, &correctionError{http.StatusNotFound, "Dokumen tidak ditemukan pada registrasi ini"}
	}
	if expectOld != "" && oldFile != expectOld {
		return nil, &correctionError{http.StatusConflict, fmt.Sprintf(
			"Berkas %s sudah diganti sejak usulan ini diajukan (sekarang: %s). "+
				"Tolak usulan ini dan minta pengusulnya mengajukan ulang.", label, oldFile)}
	}
	// inTx lebih dulu: replaceDocumentFile langsung membuang berkas lama dari
	// storage, jadi tidak boleh ada lagi langkah yang bisa gagal sesudahnya.
	if inTx != nil {
		if err := inTx(tx); err != nil {
			return nil, err
		}
	}
	// Sama dengan edit data (applyCorrection): registrasi yang sudah disetujui
	// menahan berkas lamanya sampai verifikasi ulang memutuskan berkas baru.
	simpan := v.Status == workflow.StatusApproved
	if simpan {
		if err := rememberStaffEdit(tx, id, key, editor); err != nil {
			return nil, err
		}
	}
	LogFieldChange(tx, id, v.Revision, key, label, oldFile, fileName, editor+" ("+ActorStaff+")")
	if err := replaceDocumentFile(tx, id, key, fileName, storedName, !simpan); err != nil {
		return nil, &correctionError{http.StatusBadRequest, err.Error()}
	}
	if err := applyDocMeta(tx, id, v.Revision, docID, label, editor+" ("+ActorStaff+")", meta); err != nil {
		return nil, err
	}
	berubah := []model.EditRequestField{{
		FieldKey: key, Label: label, OldValue: oldFile, NewValue: withMeta(fileName, meta), Requested: true,
	}}
	if simpan {
		if err := recordStaffEditChanges(tx, id, berubah); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	committed = true

	fresh, err := LoadByID(id)
	if err != nil || fresh == nil {
		return nil, fmt.Errorf("baca ulang vendor %d: %v", id, err)
	}
	rolesToRedo, err := reopenForCorrection(fresh)
	if err != nil {
		return nil, err
	}

	catatan := label
	if len(rolesToRedo) > 0 {
		catatan += " — perlu dicek ulang."
	}
	LogEvent(database.DB, id, v.Revision, "Data dikoreksi tim internal", catatan, editor)

	notifyReviewers(fresh, rolesToRedo, berubah, editor+" ("+ActorStaff+")")
	mailer.DataCorrectedByStaff(NotifyEmail(fresh), fresh, berubah)
	return rolesToRedo, nil
}
