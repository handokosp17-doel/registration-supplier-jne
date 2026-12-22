package vendor

// Unggah dan ganti dokumen oleh tim internal.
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
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"backend/internal/auth"
	"backend/internal/database"
	"backend/internal/httpx"
	"backend/internal/storage"
	"backend/internal/workflow"
)

// requireImportedVendor memastikan pemanggilnya berhak DAN vendornya memang
// hasil impor. Mengembalikan revisi vendor untuk dipakai mencatat riwayat.
func requireImportedVendor(c *gin.Context, vendorID int) (revision int, ok bool) {
	if !requirePermission(c, workflow.PermInternalCreate, "mengunggah dokumen vendor hasil input internal") {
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
// valid_from, valid_to, mapping_id, bank_account_id, dan replace_document_id
// bila mengganti yang sudah ada.
//
// Nomor dan masa berlaku dokumen vendor impor diisi DI SINI, bersamaan dengan
// berkasnya — berkas impor tidak lagi membawa sheet dokumen. Daftar dokumen
// yang harus diunggah dihitung dari data vendornya (RequiredDocSlots).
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
	if len([]rune(docType)) > maxDocTypeLen {
		httpx.BadRequest(c, fmt.Sprintf("Nama dokumen maksimal %d karakter", maxDocTypeLen))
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

	// Penggantian berkas yang tidak mengirim doc_number sama sekali hanya
	// mengganti berkasnya; nomor dan masa berlakunya tetap. Yang mengirimnya —
	// kartu Dokumen Vendor selalu mengirim, terisi nilai lama — ikut
	// memperbarui keduanya, dan diperiksa dengan aturan yang sama dengan
	// unggahan baru.
	replaceRaw := strings.TrimSpace(c.PostForm("replace_document_id"))
	_, isiDikirim := c.GetPostForm("doc_number")
	periksaIsian := replaceRaw == "" || isiDikirim

	docNumber := strings.TrimSpace(c.PostForm("doc_number"))
	if periksaIsian {
		if err := RequireDocNumber(docType, docNumber); err != nil {
			httpx.BadRequest(c, err.Error())
			return
		}
		if err := checkNpwpCardOf(vendorID, docType, docNumber); err != nil {
			httpx.BadRequest(c, err.Error())
			return
		}
		if msg := CheckValidity(docType, c.PostForm("valid_from"), c.PostForm("valid_to")); msg != "" {
			httpx.BadRequest(c, msg)
			return
		}
		if validTo == nil {
			v, err := LoadByID(vendorID)
			if err != nil {
				httpx.Internal(c, "vendor.StaffUploadDocument/load", err)
				return
			}
			if v != nil && ValidToRequired(v, docType) {
				httpx.BadRequest(c, fmt.Sprintf(
					"Tanggal berakhir wajib diisi untuk %s — objek pajaknya mensyaratkan masa berlaku", docType))
				return
			}
		}
	}

	mappingID, ok := resolveMappingID(c, vendorID)
	if !ok {
		return
	}
	bankAccountID, ok := resolveBankAccountID(c, vendorID)
	if !ok {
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
	if err := storage.SaveUpload(file, storedName); err != nil {
		httpx.Internal(c, "vendor.StaffUploadDocument/save", err)
		return
	}

	staf := auth.Username(c)

	// Unggahan yang melengkapi dokumen wajib mengabari tim lain (poin a UAT
	// 2026-11-26). Dihitung sebelum menyimpan supaya hanya PERALIHAN dari
	// belum lengkap ke lengkap yang memicu kabar — mengganti berkas vendor
	// yang sudah lengkap tidak.
	sudahLengkap := docsComplete(vendorID)

	// Mengganti berkas dokumen yang sudah ada memperbarui barisnya, tidak
	// membuat baris baru.
	var isian *isianDokumen
	if isiDikirim {
		isian = &isianDokumen{nomor: docNumber, dari: validFrom, sampai: validTo, rekening: bankAccountID}
	}
	if id, lama, ok := staffReplaceDocument(c, vendorID, replaceRaw, file.Filename, storedName, isian); !ok {
		storage.Remove(storedName)
		return
	} else if id > 0 {
		LogFieldChange(database.DB, vendorID, revision, "document."+strconv.Itoa(id),
			"Dokumen "+docType, lama, file.Filename, staf)
		if !sudahLengkap {
			NotifyDocsReady(vendorID)
		}
		httpx.Created(c, gin.H{"id": id, "stored_name": storedName, "replaced": true})
		return
	}

	var documentID int
	if err := database.DB.QueryRow(`INSERT INTO vendor_documents
		(vendor_id, doc_type, doc_number, file_name, stored_name, valid_from, valid_to, mapping_id, bank_account_id)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
		vendorID, docType, docNumber,
		file.Filename, storedName, validFrom, validTo, mappingID, bankAccountID).Scan(&documentID); err != nil {
		storage.Remove(storedName)
		httpx.Internal(c, "vendor.StaffUploadDocument/insert", err)
		return
	}

	LogFieldChange(database.DB, vendorID, revision, "document."+strconv.Itoa(documentID),
		"Dokumen "+docType, "", file.Filename, staf)
	if !sudahLengkap {
		NotifyDocsReady(vendorID)
	}

	httpx.Created(c, gin.H{"id": documentID, "stored_name": storedName})
}

// isianDokumen = nomor dan masa berlaku yang ikut dikirim bersama berkas
// pengganti.
type isianDokumen struct {
	nomor        string
	dari, sampai any
	// rekening nil = keterikatan rekeningnya tidak diubah. Baris lama dari
	// impor sheet dokumen kerap belum terikat ke rekening mana pun.
	rekening any
}

// staffReplaceDocument memperbarui baris dokumen yang ditunjuk
// replace_document_id. Mengembalikan (0, "", true) bila tidak ada yang diganti.
// isian nil = hanya berkasnya yang diganti.
func staffReplaceDocument(c *gin.Context, vendorID int, raw, fileName, storedName string,
	isian *isianDokumen) (int, string, bool) {
	if raw == "" {
		return 0, "", true
	}
	id, err := strconv.Atoi(raw)
	if err != nil || id <= 0 {
		httpx.BadRequest(c, "replace_document_id tidak valid")
		return 0, "", false
	}

	// Subquery di RETURNING membaca baris SEBELUM diperbarui — itulah berkas
	// lama yang harus dibuang.
	var oldStored, oldName string
	if isian == nil {
		err = database.DB.QueryRow(`
			UPDATE vendor_documents SET file_name = $1, stored_name = $2, uploaded_at = now()
			WHERE id = $3 AND vendor_id = $4
			RETURNING (SELECT stored_name FROM vendor_documents WHERE id = $3),
			          (SELECT file_name   FROM vendor_documents WHERE id = $3)`,
			fileName, storedName, id, vendorID).Scan(&oldStored, &oldName)
	} else {
		err = database.DB.QueryRow(`
			UPDATE vendor_documents SET file_name = $1, stored_name = $2, uploaded_at = now(),
				doc_number = $5, valid_from = $6, valid_to = $7,
				bank_account_id = COALESCE($8, bank_account_id)
			WHERE id = $3 AND vendor_id = $4
			RETURNING (SELECT stored_name FROM vendor_documents WHERE id = $3),
			          (SELECT file_name   FROM vendor_documents WHERE id = $3)`,
			fileName, storedName, id, vendorID, isian.nomor, isian.dari, isian.sampai,
			isian.rekening).Scan(&oldStored, &oldName)
	}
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
		storage.Remove(oldStored)
	}
	return id, oldName, true
}
