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
// Yang diganti hanya berkasnya. Nomor dokumen, masa berlaku, dan keterikatannya
// pada objek pajak atau rekening tetap — sama dengan penggantian berkas lewat
// permintaan ubah data (replaceDocumentFile).

import (
	"fmt"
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
// Form multipart: document_id dan file.
func CorrectDocument(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	if !CanCorrect(auth.Role(c)) {
		httpx.Forbidden(c, "Hanya tim verifikator internal yang boleh mengedit data registrasi.")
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
	var oldFile string
	if err := database.DB.QueryRow(
		`SELECT file_name FROM vendor_documents WHERE id = $1 AND vendor_id = $2`,
		docID, id).Scan(&oldFile); err != nil {
		httpx.NotFound(c, "Dokumen tidak ditemukan pada registrasi ini")
		return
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

	key := "document." + strconv.Itoa(docID)
	label := FieldLabel(v, key)
	staf := auth.Username(c)

	tx, err := database.DB.Begin()
	if err != nil {
		storage.Remove(storedName)
		httpx.Internal(c, "vendor.CorrectDocument/begin", err)
		return
	}
	defer tx.Rollback()

	if err := replaceDocumentFile(tx, id, key, file.Filename, storedName); err != nil {
		storage.Remove(storedName)
		httpx.BadRequest(c, err.Error())
		return
	}
	LogFieldChange(tx, id, v.Revision, key, label, oldFile, file.Filename, staf+" ("+ActorStaff+")")
	if err := tx.Commit(); err != nil {
		httpx.Internal(c, "vendor.CorrectDocument/commit", err)
		return
	}

	fresh, err := LoadByID(id)
	if err != nil || fresh == nil {
		httpx.Internal(c, "vendor.CorrectDocument/reload", err)
		return
	}
	rolesToRedo, err := reopenForCorrection(fresh)
	if err != nil {
		httpx.Internal(c, "vendor.CorrectDocument/reopen", err)
		return
	}

	catatan := label
	if len(rolesToRedo) > 0 {
		catatan += " — perlu dicek ulang."
	}
	LogEvent(database.DB, id, v.Revision, "Data dikoreksi tim internal", catatan, staf)

	berubah := []model.EditRequestField{{
		FieldKey: key, Label: label, OldValue: oldFile, NewValue: file.Filename, Requested: true,
	}}
	notifyReviewers(fresh, rolesToRedo, berubah, staf+" ("+ActorStaff+")")
	mailer.DataCorrectedByStaff(NotifyEmail(fresh), fresh, berubah)

	httpx.OK(c, gin.H{
		"ok":            true,
		"recheck_roles": rolesToRedo,
		"message":       correctionMessage(1, rolesToRedo),
	})
}
