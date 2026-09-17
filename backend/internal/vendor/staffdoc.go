package vendor

// Unggah, ganti, dan hapus dokumen oleh tim internal.
//
// SATU-SATUNYA jalur di seluruh aplikasi ini yang membiarkan staf mengubah isi
// registrasi. Aturan yang berlaku di tempat lain — "staf hanya membaca dan
// memverifikasi; datanya adalah pernyataan supplier" — sengaja tidak dicabut,
// melainkan diberi satu pengecualian yang batasnya jelas:
//
//	hanya untuk vendor yang masuk lewat impor massal master data.
//
// Alasannya bukan kepraktisan. Vendor hasil impor tidak punya akun supplier di
// balik namanya: tidak ada siapa pun yang bisa diminta mengunggah NPWP-nya,
// dan tidak ada pernyataan supplier yang bisa dirusak dengan menggantinya.
// Dokumennya ada di lemari Procurement, dan tanpa jalur ini ia tidak akan
// pernah sampai ke sistem.
//
// Untuk registrasi biasa, aturan lama tetap berlaku sepenuhnya: yang mengunggah
// suppliernya sendiri, lewat alur penolakan atau permintaan ubah data. Menolak
// staf di sana bukan formalitas — seluruh alur verifikasi berdiri di atas
// perbedaan antara "yang dinyatakan supplier" dan "yang diperiksa JNE", dan
// perbedaan itu hilang begitu keduanya boleh menulis ke kolom yang sama.

import (
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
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

// requireImportedVendor memastikan pemanggilnya berhak DAN vendornya memang
// hasil impor. Mengembalikan revisi vendor untuk dipakai mencatat riwayat.
func requireImportedVendor(c *gin.Context, vendorID int) (revision int, ok bool) {
	role := auth.Role(c)
	if !CanSetValidity(role) {
		httpx.Forbidden(c, fmt.Sprintf(
			"Hanya %s yang boleh mengunggah dokumen vendor. Role Anda: %s",
			workflow.RoleLabel(RoleProcurement), workflow.RoleLabel(role)))
		return 0, false
	}

	var importedBy string
	err := database.DB.QueryRow(
		`SELECT COALESCE(imported_by, ''), revision FROM vendors WHERE id = $1`, vendorID,
	).Scan(&importedBy, &revision)
	if errors.Is(err, sql.ErrNoRows) {
		httpx.NotFound(c, "Registrasi tidak ditemukan")
		return 0, false
	}
	if err != nil {
		httpx.Internal(c, "vendor.requireImportedVendor", err)
		return 0, false
	}

	if importedBy == "" {
		httpx.Conflict(c,
			"Registrasi ini didaftarkan sendiri oleh suppliernya, jadi dokumennya diunggah supplier — "+
				"lewat perbaikan data atau permintaan ubah data. Unggah oleh tim internal hanya untuk "+
				"vendor yang masuk lewat impor master data.")
		return 0, false
	}
	return revision, true
}

// StaffUploadDocument — POST /api/vendors/:id/staff-documents
//
// Form multipart sama seperti jalur supplier: doc_type, file, doc_number,
// valid_from, valid_to, dan replace_document_id bila mengganti yang sudah ada.
func StaffUploadDocument(c *gin.Context) {
	vendorID, ok := pathID(c)
	if !ok {
		return
	}
	revision, ok := requireImportedVendor(c, vendorID)
	if !ok {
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
	// Dipindai sebelum disimpan, aturan yang sama dengan unggahan supplier.
	// Berkas dari orang dalam bukan berkas yang aman menurut definisi — ia
	// datang dari lampiran email yang sama dengan berkas mana pun.
	if !scanUpload(c, file) {
		return
	}

	storedName := fmt.Sprintf("%d_%d_%s", vendorID, time.Now().UnixNano(), sanitizeFilename(file.Filename))
	if err := c.SaveUploadedFile(file, filepath.Join(config.Get().Server.UploadDir, storedName)); err != nil {
		httpx.Internal(c, "vendor.StaffUploadDocument/save", err)
		return
	}

	staf := auth.Username(c)

	// Mengganti berkas dokumen yang sudah ada memperbarui barisnya, tidak
	// membuat baris baru — nomor dokumen dan masa berlakunya harus tetap.
	if id, lama, ok := staffReplaceDocument(c, vendorID, file.Filename, storedName); !ok {
		return
	} else if id > 0 {
		LogFieldChange(database.DB, vendorID, revision, "document."+strconv.Itoa(id),
			"Dokumen "+docType, lama, file.Filename, staf)
		httpx.Created(c, gin.H{"id": id, "stored_name": storedName, "replaced": true})
		return
	}

	docNumber := strings.TrimSpace(c.PostForm("doc_number"))
	if err := ValidateDocNumber(docType, docNumber); err != nil {
		httpx.BadRequest(c, err.Error())
		return
	}

	var documentID int
	if err := database.DB.QueryRow(`INSERT INTO vendor_documents
		(vendor_id, doc_type, doc_number, file_name, stored_name, valid_from, valid_to)
		VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
		vendorID, docType, docNumber,
		file.Filename, storedName, validFrom, validTo).Scan(&documentID); err != nil {
		httpx.Internal(c, "vendor.StaffUploadDocument/insert", err)
		return
	}

	LogFieldChange(database.DB, vendorID, revision, "document."+strconv.Itoa(documentID),
		"Dokumen "+docType, "", file.Filename, staf)

	httpx.Created(c, gin.H{"id": documentID, "stored_name": storedName})
}

// staffReplaceDocument memperbarui baris dokumen yang ditunjuk
// replace_document_id. Mengembalikan (0, "", true) bila tidak ada yang diganti.
func staffReplaceDocument(c *gin.Context, vendorID int, fileName, storedName string) (int, string, bool) {
	raw := strings.TrimSpace(c.PostForm("replace_document_id"))
	if raw == "" {
		return 0, "", true
	}
	id, err := strconv.Atoi(raw)
	if err != nil || id <= 0 {
		httpx.BadRequest(c, "replace_document_id tidak valid")
		return 0, "", false
	}

	var oldStored, oldName string
	err = database.DB.QueryRow(`
		UPDATE vendor_documents SET file_name = $1, stored_name = $2, uploaded_at = now()
		WHERE id = $3 AND vendor_id = $4
		RETURNING (SELECT stored_name FROM vendor_documents WHERE id = $3),
		          (SELECT file_name   FROM vendor_documents WHERE id = $3)`,
		fileName, storedName, id, vendorID).Scan(&oldStored, &oldName)
	if errors.Is(err, sql.ErrNoRows) {
		httpx.NotFound(c, "Dokumen yang diganti tidak ditemukan")
		return 0, "", false
	}
	if err != nil {
		httpx.Internal(c, "vendor.staffReplaceDocument", err)
		return 0, "", false
	}

	// Berkas lamanya dibuang setelah barisnya menunjuk yang baru. Urutan itu
	// disengaja: kalau prosesnya mati di antara keduanya, yang tertinggal
	// adalah berkas yatim di disk — bukan baris yang menunjuk berkas yang
	// sudah tidak ada.
	if oldStored != "" && oldStored != storedName {
		_ = os.Remove(filepath.Join(config.Get().Server.UploadDir, oldStored))
	}
	return id, oldName, true
}

// StaffDeleteDocument — DELETE /api/vendors/:id/staff-documents/:docId
func StaffDeleteDocument(c *gin.Context) {
	vendorID, ok := pathID(c)
	if !ok {
		return
	}
	revision, ok := requireImportedVendor(c, vendorID)
	if !ok {
		return
	}

	docID, err := strconv.Atoi(c.Param("docId"))
	if err != nil || docID <= 0 {
		httpx.BadRequest(c, "ID dokumen tidak valid")
		return
	}

	var docType, fileName, storedName string
	err = database.DB.QueryRow(`
		DELETE FROM vendor_documents WHERE id = $1 AND vendor_id = $2
		RETURNING doc_type, file_name, stored_name`, docID, vendorID).
		Scan(&docType, &fileName, &storedName)
	if errors.Is(err, sql.ErrNoRows) {
		httpx.NotFound(c, "Dokumen tidak ditemukan")
		return
	}
	if err != nil {
		httpx.Internal(c, "vendor.StaffDeleteDocument", err)
		return
	}

	if storedName != "" {
		_ = os.Remove(filepath.Join(config.Get().Server.UploadDir, storedName))
	}

	LogFieldChange(database.DB, vendorID, revision, "document."+strconv.Itoa(docID),
		"Dokumen "+docType, fileName, "", auth.Username(c))

	httpx.OK(c, gin.H{"message": "Dokumen " + docType + " dihapus."})
}
