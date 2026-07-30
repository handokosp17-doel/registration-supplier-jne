package vendor

// Unggah, ganti, dan akses dokumen registrasi.

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"backend/internal/auth"
	"backend/internal/config"
	"backend/internal/database"
	"backend/internal/httpx"
	"backend/internal/workflow"
)

const maxDocumentSize = 10 << 20 // 10 MB

// allowedExtensions harus selalu sama dengan atribut accept= di form frontend.
var allowedExtensions = map[string]bool{
	".pdf": true, ".doc": true, ".docx": true,
	".jpg": true, ".jpeg": true, ".png": true,
}

// POST /api/vendors/:id/documents
//
// Form multipart:
//
//	doc_type            (wajib)  jenis dokumen, mis. "NPWP"
//	file                (wajib)  berkasnya
//	doc_number          (opsional) nomor dokumen
//	valid_from/valid_to (opsional) masa berlaku, format YYYY-MM-DD
//	mapping_id          (opsional) mengikat dokumen ke satu objek pajak/BOQ
//	replace_document_id (opsional) mengganti dokumen lama yang ditolak reviewer
func UploadDocument(c *gin.Context) {
	vendorID, ok := pathID(c)
	if !ok {
		return
	}
	if !RequireOwnership(c, vendorID) {
		return
	}

	// Dokumen hanya boleh berubah selama registrasi belum dikunci untuk review.
	status, err := StatusOf(vendorID)
	if err != nil {
		httpx.NotFound(c, "Registrasi tidak ditemukan")
		return
	}
	if !workflow.EditableByVendor(status) {
		httpx.Conflict(c, "Dokumen tidak bisa diubah saat registrasi berstatus "+status)
		return
	}

	docType := strings.TrimSpace(c.PostForm("doc_type"))
	if docType == "" {
		httpx.BadRequest(c, "Jenis dokumen wajib diisi")
		return
	}

	validFrom, err := parseDate(c.PostForm("valid_from"))
	if err != nil {
		httpx.BadRequest(c, "Format tanggal mulai berlaku salah (YYYY-MM-DD)")
		return
	}
	validTo, err := parseDate(c.PostForm("valid_to"))
	if err != nil {
		httpx.BadRequest(c, "Format tanggal berakhir salah (YYYY-MM-DD)")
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

	mappingID, ok := resolveMappingID(c, vendorID)
	if !ok {
		return
	}

	storedName := fmt.Sprintf("%d_%d_%s", vendorID, time.Now().UnixNano(), sanitizeFilename(file.Filename))
	if err := c.SaveUploadedFile(file, filepath.Join(config.Get().Server.UploadDir, storedName)); err != nil {
		httpx.Internal(c, "vendor.UploadDocument/save", err)
		return
	}

	if !removeReplacedDocument(c, vendorID) {
		return
	}

	var documentID int
	if err := database.DB.QueryRow(`INSERT INTO vendor_documents
		(vendor_id, doc_type, doc_number, file_name, stored_name, valid_from, valid_to, mapping_id)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
		vendorID, docType, strings.TrimSpace(c.PostForm("doc_number")),
		file.Filename, storedName, validFrom, validTo, mappingID).Scan(&documentID); err != nil {
		httpx.Internal(c, "vendor.UploadDocument/insert", err)
		return
	}

	httpx.Created(c, gin.H{"id": documentID, "stored_name": storedName})
}

// resolveMappingID memvalidasi mapping_id (bila diisi) memang milik vendor ini.
func resolveMappingID(c *gin.Context, vendorID int) (any, bool) {
	raw := c.PostForm("mapping_id")
	if raw == "" {
		return nil, true
	}

	mappingID, err := strconv.Atoi(raw)
	if err != nil {
		httpx.BadRequest(c, "Objek pajak yang dirujuk tidak valid")
		return nil, false
	}

	var count int
	if err := database.DB.QueryRow(
		`SELECT COUNT(*) FROM vendor_tax_mappings WHERE id=$1 AND vendor_id=$2`,
		mappingID, vendorID).Scan(&count); err != nil || count == 0 {
		httpx.BadRequest(c, "Objek pajak yang dirujuk tidak ditemukan pada registrasi ini")
		return nil, false
	}
	return mappingID, true
}

// removeReplacedDocument menghapus dokumen lama saat supplier menggantinya,
// supaya reviewer tidak melihat dua versi dokumen yang sama.
func removeReplacedDocument(c *gin.Context, vendorID int) bool {
	raw := c.PostForm("replace_document_id")
	if raw == "" {
		return true
	}

	documentID, err := strconv.Atoi(raw)
	if err != nil {
		httpx.BadRequest(c, "Dokumen yang diganti tidak valid")
		return false
	}

	var oldStoredName string
	if err := database.DB.QueryRow(
		`DELETE FROM vendor_documents WHERE id=$1 AND vendor_id=$2 RETURNING stored_name`,
		documentID, vendorID).Scan(&oldStoredName); err != nil {
		httpx.BadRequest(c, "Dokumen yang diganti tidak ditemukan")
		return false
	}
	if oldStoredName != "" {
		_ = os.Remove(filepath.Join(config.Get().Server.UploadDir, oldStoredName))
	}

	// Dokumen pengganti mendapat id baru, jadi keputusan atas dokumen lama
	// dibuang agar tidak menggantung tanpa field pemilik.
	if err := invalidateDocumentReview(vendorID, documentID); err != nil {
		httpx.Internal(c, "vendor.UploadDocument/invalidate", err)
		return false
	}
	return true
}

// GET /api/vendor/files/:name — supplier membuka dokumennya sendiri.
// Berbeda dari /api/files (khusus staf), kepemilikan diperiksa lebih dulu.
func ServeOwnedFile(c *gin.Context) {
	userID := auth.VendorID(c)
	name := filepath.Base(c.Param("name"))

	var count int
	err := database.DB.QueryRow(`SELECT COUNT(*) FROM vendor_documents d
		JOIN vendors v ON v.id = d.vendor_id
		WHERE d.stored_name = $1 AND v.owner_user_id = $2`, name, userID).Scan(&count)
	if err != nil || count == 0 {
		httpx.Forbidden(c, "Dokumen tidak ditemukan atau bukan milik Anda")
		return
	}
	c.File(filepath.Join(config.Get().Server.UploadDir, name))
}

// ================= Helper =================

var unsafeFilenameChars = regexp.MustCompile(`[^a-zA-Z0-9._-]+`)

func sanitizeFilename(name string) string {
	name = unsafeFilenameChars.ReplaceAllString(filepath.Base(name), "_")
	if len(name) > 100 {
		name = name[len(name)-100:]
	}
	return name
}

// parseDate mengembalikan nil untuk string kosong, supaya kolom DATE terisi NULL.
func parseDate(s string) (any, error) {
	if strings.TrimSpace(s) == "" {
		return nil, nil
	}
	t, err := time.Parse("2006-01-02", s)
	if err != nil {
		return nil, err
	}
	return t, nil
}
