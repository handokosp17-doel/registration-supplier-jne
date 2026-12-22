package vendor

// Unggah, ganti, dan akses dokumen registrasi.

import (
	"errors"
	"fmt"
	"log"
	"mime/multipart"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"backend/internal/auth"
	"backend/internal/database"
	"backend/internal/httpx"
	"backend/internal/scanner"
	"backend/internal/storage"
	"backend/internal/workflow"
)

const maxDocumentSize = 10 << 20 // 10 MB

// maxDocTypeLen = batas panjang jenis dokumen. Jenisnya biasanya dari daftar
// sistem, tetapi "Dokumen Pendukung Lainnya" di formulir membiarkan supplier
// mengetik namanya sendiri. Sama dengan OTHER_DOC_NAME_MAX di formulir.
const maxDocTypeLen = 120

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
//	doc_number          nomor dokumen (wajib — lihat DocNumberRequired)
//	valid_from/valid_to (opsional) masa berlaku, format YYYY-MM-DD
//	mapping_id          (opsional) mengikat dokumen ke satu objek pajak/BOQ
//	bank_account_id     (opsional) mengikat dokumen ke satu rekening bank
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
	//
	// Pengecualiannya: registrasi yang sudah disetujui tetapi punya field terbuka
	// karena permintaan ubah data yang disetujui Procurement. Perubahan NPWP dan
	// rekening justru mewajibkan dokumen barunya diunggah, jadi jalur ini harus
	// terbuka — lihat requireSupportingDocuments di registration.go.
	status, err := StatusOf(vendorID)
	if err != nil {
		httpx.NotFound(c, "Registrasi tidak ditemukan")
		return
	}
	if !workflow.EditableByVendor(status) {
		unlocked, err := UnlockedKeys(vendorID)
		if err != nil {
			httpx.Internal(c, "vendor.UploadDocument/unlocked", err)
			return
		}
		if len(unlocked) == 0 {
			httpx.Conflict(c, "Dokumen tidak bisa diubah saat registrasi berstatus "+status)
			return
		}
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
	// Penggantian berkas memeriksa isiannya sendiri (replaceExistingDocument):
	// yang tidak mengirim isian mempertahankan masa berlaku lamanya.
	if strings.TrimSpace(c.PostForm("replace_document_id")) == "" {
		if msg := CheckValidity(docType, c.PostForm("valid_from"), c.PostForm("valid_to")); msg != "" {
			httpx.BadRequest(c, msg)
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
	// Dipindai SEBELUM disimpan. Menyimpan lalu memindai berarti ada jendela —
	// sekecil apa pun — ketika berkas berbahaya sudah ada di disk yang sama
	// dengan seluruh dokumen supplier lain.
	if !scanUpload(c, file) {
		return
	}

	mappingID, ok := resolveMappingID(c, vendorID)
	if !ok {
		return
	}
	bankAccountID, ok := resolveBankAccountID(c, vendorID)
	if !ok {
		return
	}

	storedName := fmt.Sprintf("%d_%d_%s", vendorID, time.Now().UnixNano(), sanitizeFilename(file.Filename))
	if err := storage.SaveUpload(file, storedName); err != nil {
		httpx.Internal(c, "vendor.UploadDocument/save", err)
		return
	}

	// Mengganti berkas dokumen yang sudah ada TIDAK membuat baris baru.
	//
	// Cara lama menghapus baris lalu menyisipkan yang baru, sehingga nomor
	// dokumen, masa berlaku, dan keterikatannya pada objek pajak ikut hilang
	// bila form penggantinya tidak mengirim ulang ketiganya — dan form
	// penggantian memang hanya mengirim berkas. Sekarang barisnya diperbarui,
	// jadi apa pun yang tidak dikirim tetap seperti semula.
	if replaced, ok := replaceExistingDocument(c, vendorID, file.Filename, storedName); ok {
		if replaced > 0 {
			httpx.Created(c, gin.H{"id": replaced, "stored_name": storedName, "replaced": true})
			return
		}
	} else {
		return
	}

	docNumber := strings.TrimSpace(c.PostForm("doc_number"))
	if err := RequireDocNumber(docType, docNumber); err != nil {
		storage.Remove(storedName)
		httpx.BadRequest(c, err.Error())
		return
	}
	if err := checkNpwpCardOf(vendorID, docType, docNumber); err != nil {
		storage.Remove(storedName)
		httpx.BadRequest(c, err.Error())
		return
	}

	var documentID int
	if err := database.DB.QueryRow(`INSERT INTO vendor_documents
		(vendor_id, doc_type, doc_number, file_name, stored_name, valid_from, valid_to, mapping_id, bank_account_id)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
		vendorID, docType, docNumber,
		file.Filename, storedName, validFrom, validTo, mappingID, bankAccountID).Scan(&documentID); err != nil {
		httpx.Internal(c, "vendor.UploadDocument/insert", err)
		return
	}

	httpx.Created(c, gin.H{"id": documentID, "stored_name": storedName})
}

// scanUpload memindai satu berkas unggahan dan menulis sendiri respons
// penolakannya. Mengembalikan true bila berkas boleh dilanjutkan.
//
// Kebijakannya menolak saat ragu. Kalau pemindai tidak bisa dihubungi,
// unggahan ditolak — bukan diterima dengan catatan. Menerima berkas yang belum
// diperiksa memberi rasa aman yang tidak berdasar, dan berkas itu akan dibuka
// staf yang mengira semuanya sudah disaring.
func scanUpload(c *gin.Context, file *multipart.FileHeader) bool {
	if !scanner.Enabled() {
		return true
	}

	src, err := file.Open()
	if err != nil {
		httpx.Internal(c, "vendor.scanUpload/open", err)
		return false
	}
	defer src.Close()

	result, err := scanner.Scan(src)
	if err != nil {
		if errors.Is(err, scanner.ErrUnavailable) {
			log.Printf("scanner: unggahan %q ditolak karena pemindai tidak siap: %v", file.Filename, err)
			httpx.ServiceUnavailable(c,
				"Pemindai virus sedang tidak dapat dihubungi, jadi berkas belum bisa diterima. "+
					"Coba lagi beberapa menit lagi.")
			return false
		}
		httpx.Internal(c, "vendor.scanUpload", err)
		return false
	}

	if !result.Clean {
		// Nama signature-nya ikut dicatat di log — dibutuhkan kalau ternyata
		// deteksinya keliru — tetapi tidak disebutkan ke supplier. Bagi yang
		// berniat buruk, nama signature adalah umpan balik untuk mencoba lagi
		// sampai lolos.
		log.Printf("scanner: berkas %q dari vendor ditolak, terdeteksi %s", file.Filename, result.Signature)
		httpx.BadRequest(c,
			"Berkas terdeteksi mengandung program berbahaya dan tidak dapat diunggah. "+
				"Pindai perangkat Anda, lalu unggah ulang berkas aslinya.")
		return false
	}
	return true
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

// resolveBankAccountID memvalidasi bank_account_id (bila diisi) memang milik
// vendor ini.
//
// Buku rekening membuktikan satu rekening tertentu. Menerima id rekening milik
// vendor lain berarti membiarkan satu registrasi menunjuk bukti milik orang
// lain, jadi kepemilikannya diperiksa, bukan dipercaya.
func resolveBankAccountID(c *gin.Context, vendorID int) (any, bool) {
	raw := c.PostForm("bank_account_id")
	if raw == "" {
		return nil, true
	}

	accountID, err := strconv.Atoi(raw)
	if err != nil {
		httpx.BadRequest(c, "Rekening yang dirujuk tidak valid")
		return nil, false
	}

	var count int
	if err := database.DB.QueryRow(
		`SELECT COUNT(*) FROM vendor_bank_accounts WHERE id=$1 AND vendor_id=$2`,
		accountID, vendorID).Scan(&count); err != nil || count == 0 {
		httpx.BadRequest(c, "Rekening yang dirujuk tidak ditemukan pada registrasi ini")
		return nil, false
	}
	return accountID, true
}

// replaceExistingDocument memperbarui berkas satu dokumen yang sudah ada.
//
// Mengembalikan id dokumen yang diganti, atau 0 bila permintaannya memang
// unggahan baru. ok=false berarti responsnya sudah ditulis dan pemanggil cukup
// return.
//
// Nomor dokumen, masa berlaku, mapping_id, dan bank_account_id sengaja tidak
// disentuh: form
// penggantian hanya mengirim berkas, dan menimpanya dengan nilai kosong akan
// menghapus data yang masih benar.
func replaceExistingDocument(c *gin.Context, vendorID int, fileName, storedName string) (int, bool) {
	raw := c.PostForm("replace_document_id")
	if raw == "" {
		return 0, true
	}

	documentID, err := strconv.Atoi(raw)
	if err != nil {
		httpx.BadRequest(c, "Dokumen yang diganti tidak valid")
		return 0, false
	}

	var oldStored, oldFile, docType string
	if err := database.DB.QueryRow(
		`SELECT stored_name, file_name, doc_type FROM vendor_documents
		 WHERE id = $1 AND vendor_id = $2`,
		documentID, vendorID).Scan(&oldStored, &oldFile, &docType); err != nil {
		httpx.BadRequest(c, "Dokumen yang diganti tidak ditemukan")
		return 0, false
	}

	// Nomor & masa berlaku ikut diganti bila dikirim (docmeta.go); tanpa itu
	// isian lamanya dipertahankan.
	meta := readPlainDocMeta(c)
	var lama docMeta
	if meta != nil {
		v, err := LoadByID(vendorID)
		if err == nil {
			err = meta.check(v, docType, false)
		}
		if err != nil {
			storage.Remove(storedName)
			httpx.BadRequest(c, err.Error())
			return 0, false
		}
		lama, _ = currentDocMeta(database.DB, vendorID, documentID)
	}

	if meta == nil {
		_, err = database.DB.Exec(
			`UPDATE vendor_documents SET file_name = $1, stored_name = $2, uploaded_at = now()
			 WHERE id = $3 AND vendor_id = $4`,
			fileName, storedName, documentID, vendorID)
	} else {
		from, to := meta.dates()
		_, err = database.DB.Exec(
			`UPDATE vendor_documents SET file_name = $1, stored_name = $2, uploaded_at = now(),
			        doc_number = $5, valid_from = $6, valid_to = $7
			 WHERE id = $3 AND vendor_id = $4`,
			fileName, storedName, documentID, vendorID, meta.Number, from, to)
	}
	if err != nil {
		httpx.Internal(c, "vendor.UploadDocument/replace", err)
		return 0, false
	}

	key := fmt.Sprintf("document.%d", documentID)

	// Keputusan lama tidak lagi mewakili berkas barunya.
	if err := invalidateDocumentReview(vendorID, documentID); err != nil {
		httpx.Internal(c, "vendor.UploadDocument/invalidate", err)
		return 0, false
	}
	// Mengunggah berkas pengganti adalah cara supplier "meninjau" dokumen.
	if err := MarkTouched(database.DB, vendorID, key); err != nil {
		httpx.Internal(c, "vendor.UploadDocument/touch", err)
		return 0, false
	}

	var revision int
	_ = database.DB.QueryRow(`SELECT revision FROM vendors WHERE id = $1`, vendorID).Scan(&revision)
	LogFieldChange(database.DB, vendorID, revision, key, docType, oldFile, fileName, ActorSupplier)
	if meta != nil && lama != *meta {
		LogFieldChange(database.DB, vendorID, revision, key, docType+" — nomor & masa berlaku",
			lama.summary(), meta.summary(), ActorSupplier)
	}

	if oldStored != "" && oldStored != storedName {
		storage.Remove(oldStored)
	}
	return documentID, true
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
	storage.Serve(c, name)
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
