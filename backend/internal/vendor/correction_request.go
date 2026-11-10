package vendor

// Persetujuan edit data oleh tim internal.
//
// Edit dari tim verifikator (Procurement, Tax, Treasury) tidak langsung
// mengubah data registrasi. Ia disimpan sebagai USULAN, lalu Head Department
// tim pengusul (atau superadmin) yang memutuskan — satu langkah:
//
//	PIC menekan Edit → Simpan
//	         ↓                         data BELUM berubah
//	usulan menunggu Head Department  →  email ke Head tim itu
//	         ↓
//	Head Setujui  →  diterapkan (correction.go) dan langsung final: field yang
//	                 disentuh tercatat disetujui atas nama Head, registrasi
//	                 tidak kembali ke antrean (correction_approve.go),
//	                 supplier dikabari
//	Head Tolak    →  data tetap, pengusulnya dikabari alasannya
//
// Alasannya sama dengan permintaan ubah data dari supplier: yang mengedit dan
// yang menyetujui harus dua orang. Aturan cek ulang saja tidak cukup — petugas
// yang mengedit masih bisa mencentang ulang editannya sendiri, dan itu berarti
// satu orang yang menulis sekaligus menyatakan benar.
//
// Superadmin sendiri tidak mengajukan ke siapa pun: dialah penyetujunya, jadi
// editnya langsung berlaku seperti dulu.
//
// Usulan menyimpan "isi sebelum" tiap field. Persetujuan atas data yang sudah
// berubah lewat jalur lain sejak diajukan ditolak — yang disetujui superadmin
// adalah "sebelum → sesudah" yang ia baca, bukan nilai baru semata.

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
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

const (
	CorrectionPending  = "pending"
	CorrectionApproved = "approved"
	CorrectionRejected = "rejected"
)

// CorrectionNeedsApproval: edit dari akun ini harus disetujui Head Department
// timnya dulu. Hanya superadmin yang editnya langsung berlaku.
func CorrectionNeedsApproval(role string) bool { return role != workflow.RoleAdmin }

// CanDecideCorrection menjawab apakah akun ber-role ini boleh memutuskan usulan
// yang diajukan akun ber-role requestedRole: ia memegang Approve Edit Internal
// dan satu tim dengan pengusulnya — Head Tax memutuskan edit PIC Tax, bukan
// edit PIC Treasury. Superadmin boleh memutuskan semuanya.
func CanDecideCorrection(role, requestedRole string) bool {
	if !workflow.Can(role, workflow.PermApproveEditInternal) {
		return false
	}
	return role == workflow.RoleAdmin || workflow.DepartmentOf(role) == workflow.DepartmentOf(requestedRole)
}

// CorrectionRequest = satu usulan edit tim internal.
type CorrectionRequest struct {
	ID             int                      `json:"id"`
	VendorID       int                      `json:"vendor_id"`
	RegistrationNo string                   `json:"registration_no"`
	VendorName     string                   `json:"vendor_name"`
	Kind           string                   `json:"kind"`
	Changes        []model.EditRequestField `json:"changes"`
	// StoredName = berkas usulan untuk kind "document", bisa dibuka lewat
	// /api/files/:name sebelum diputuskan.
	StoredName string `json:"stored_name,omitempty"`
	// Documents = berkas pengganti yang wajib ikut edit kolom (kind "fields"),
	// mis. kartu NPWP untuk nama NPWP yang diedit.
	Documents     []docSwap `json:"documents,omitempty"`
	RequestedBy   string    `json:"requested_by"`
	RequestedRole string    `json:"requested_role"`
	RoleLabel     string    `json:"requested_role_label"`
	// CanDecide: akun yang membaca daftar ini boleh memutuskan usulan ini.
	CanDecide    bool       `json:"can_decide"`
	Status       string     `json:"status"`
	DecidedBy    string     `json:"decided_by"`
	DecisionNote string     `json:"decision_note"`
	CreatedAt    time.Time  `json:"created_at"`
	DecidedAt    *time.Time `json:"decided_at"`
}

// proposeCorrection menyimpan edit kolom sebagai usulan.
//
// Nilainya diperiksa SEKARANG dengan penulis yang sama (writeField) di dalam
// transaksi yang lalu dibatalkan. Usulan yang isinya pasti ditolak saat
// diterapkan tidak boleh sampai di meja superadmin — ia akan menyetujui
// sesuatu yang kemudian gagal tanpa ia tahu kenapa.
func proposeCorrection(c *gin.Context, v *model.Vendor, fields map[string]string, docs []docSwap, staf, role string) {
	disimpan := false
	defer func() {
		if !disimpan {
			removeSwapFiles(docs)
		}
	}()
	tx, err := database.DB.Begin()
	if err != nil {
		httpx.Internal(c, "vendor.proposeCorrection/begin", err)
		return
	}
	changes := []model.EditRequestField{}
	before := map[string]string{}
	keys := []string{}
	for _, key := range OrderedFixKeys(fields) {
		value := fields[key]
		label := labelOfFix(v, key)
		lama, err := writeField(tx, v.ID, v.Revision, key, value, label, staf+" ("+ActorStaff+")")
		if err != nil {
			_ = tx.Rollback()
			httpx.BadRequest(c, err.Error())
			return
		}
		before[key] = lama
		keys = append(keys, reviewKeyOf(key))
		if a, b := correctionChange(key, lama, value); a != b {
			changes = append(changes, model.EditRequestField{FieldKey: key, Label: label, OldValue: a, NewValue: b, Requested: true})
		}
	}
	_ = tx.Rollback()
	for _, d := range docs {
		keys = append(keys, d.key())
		changes = append(changes, model.EditRequestField{
			FieldKey: d.key(), Label: d.Label, OldValue: d.OldFileName, NewValue: withMeta(d.FileName, d.Meta), Requested: true,
		})
	}

	if len(changes) == 0 {
		httpx.OK(c, gin.H{"ok": true, "pending": false, "message": "Tidak ada data yang berubah."})
		return
	}
	if bentrok, err := pendingOverlap(v.ID, keys); err != nil {
		httpx.Internal(c, "vendor.proposeCorrection/overlap", err)
		return
	} else if bentrok != "" {
		httpx.Conflict(c, bentrok)
		return
	}

	fieldsJSON, _ := json.Marshal(fields)
	beforeJSON, _ := json.Marshal(before)
	changesJSON, _ := json.Marshal(changes)
	if docs == nil {
		docs = []docSwap{}
	}
	docsJSON, _ := json.Marshal(docs)
	var id int
	if err := database.DB.QueryRow(`INSERT INTO vendor_correction_requests
		(vendor_id, kind, fields, before_values, changes, documents, requested_by, requested_role)
		VALUES ($1, 'fields', $2, $3, $4, $5, $6, $7) RETURNING id`,
		v.ID, fieldsJSON, beforeJSON, changesJSON, docsJSON, staf, role).Scan(&id); err != nil {
		httpx.Internal(c, "vendor.proposeCorrection/insert", err)
		return
	}
	disimpan = true
	notifyApprover(v, changes, staf)
	httpx.OK(c, gin.H{"ok": true, "pending": true, "request_id": id, "message": pendingMessage})
}

// proposeDocumentCorrection menyimpan penggantian berkas sebagai usulan.
// Berkas penggantinya sudah tersimpan di storage dan menunggu di sana sampai
// diputuskan; ditolak berarti dibuang.
//
// Nomor dan masa berlakunya ikut disimpan di kolom documents (satu docSwap
// tanpa berkas — berkasnya di kolom stored_name seperti sebelumnya).
func proposeDocumentCorrection(c *gin.Context, v *model.Vendor, docID int, oldFile, fileName, storedName string,
	meta *docMeta, staf, role string) {
	key := "document." + strconv.Itoa(docID)
	if bentrok, err := pendingOverlap(v.ID, []string{key}); err != nil || bentrok != "" {
		storage.Remove(storedName)
		if err != nil {
			httpx.Internal(c, "vendor.proposeDocumentCorrection/overlap", err)
		} else {
			httpx.Conflict(c, bentrok)
		}
		return
	}
	changes := []model.EditRequestField{{
		FieldKey: key, Label: FieldLabel(v, key), OldValue: oldFile, NewValue: withMeta(fileName, meta), Requested: true,
	}}
	changesJSON, _ := json.Marshal(changes)
	docsJSON := []byte("[]")
	if meta != nil {
		docsJSON, _ = json.Marshal([]docSwap{{Key: key, DocumentID: docID, Meta: meta}})
	}
	var id int
	if err := database.DB.QueryRow(`INSERT INTO vendor_correction_requests
		(vendor_id, kind, changes, documents, document_id, old_file_name, file_name, stored_name, requested_by, requested_role)
		VALUES ($1, 'document', $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
		v.ID, changesJSON, docsJSON, docID, oldFile, fileName, storedName, staf, role).Scan(&id); err != nil {
		storage.Remove(storedName)
		httpx.Internal(c, "vendor.proposeDocumentCorrection/insert", err)
		return
	}
	notifyApprover(v, changes, staf)
	httpx.OK(c, gin.H{"ok": true, "pending": true, "request_id": id, "message": pendingMessage})
}

const pendingMessage = "Perubahan diajukan dan menunggu persetujuan Head Department. Datanya belum berubah sampai disetujui."

// pendingOverlap menahan usulan kedua atas data yang sama selama yang pertama
// belum diputuskan. Dua usulan atas satu field berarti yang disetujui
// belakangan menimpa yang lebih dulu tanpa ada yang melihat keduanya bersisian.
func pendingOverlap(vendorID int, reviewKeys []string) (string, error) {
	rows, err := database.DB.Query(`SELECT fields, documents, COALESCE(document_id, 0), requested_by
		FROM vendor_correction_requests WHERE vendor_id = $1 AND status = $2`, vendorID, CorrectionPending)
	if err != nil {
		return "", err
	}
	defer rows.Close()
	want := map[string]bool{}
	for _, k := range reviewKeys {
		want[k] = true
	}
	for rows.Next() {
		var raw, docsRaw []byte
		var docID int
		var oleh string
		if err := rows.Scan(&raw, &docsRaw, &docID, &oleh); err != nil {
			return "", err
		}
		for _, k := range correctionReviewKeys(raw, docsRaw, docID) {
			if want[k] {
				return fmt.Sprintf("Data ini sudah punya usulan edit dari %s yang menunggu persetujuan Head Department. "+
					"Tunggu keputusannya dulu.", oleh), nil
			}
		}
	}
	return "", rows.Err()
}

func correctionReviewKeys(fieldsJSON, docsJSON []byte, docID int) []string {
	if docID > 0 {
		return []string{"document." + strconv.Itoa(docID)}
	}
	var fields map[string]string
	_ = json.Unmarshal(fieldsJSON, &fields)
	var docs []docSwap
	_ = json.Unmarshal(docsJSON, &docs)
	out := make([]string, 0, len(fields)+len(docs))
	for k := range fields {
		out = append(out, reviewKeyOf(k))
	}
	for _, d := range docs {
		out = append(out, d.key())
	}
	return out
}

// PendingCorrectionKeys = key field verifikasi yang sedang punya usulan edit,
// untuk penanda di panel verifikasi.
func PendingCorrectionKeys(vendorID int) []string {
	rows, err := database.DB.Query(`SELECT fields, documents, COALESCE(document_id, 0)
		FROM vendor_correction_requests WHERE vendor_id = $1 AND status = $2`, vendorID, CorrectionPending)
	if err != nil {
		return []string{}
	}
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var raw, docsRaw []byte
		var docID int
		if rows.Scan(&raw, &docsRaw, &docID) == nil {
			out = append(out, correctionReviewKeys(raw, docsRaw, docID)...)
		}
	}
	return out
}

// GET /api/corrections?status=pending|all&vendor_id=…
//
// Semua staf boleh melihat — pengusul perlu tahu usulannya sampai di mana —
// tetapi hanya superadmin yang memutuskan.
func ListCorrectionRequests(c *gin.Context) {
	q := `SELECT r.id, r.vendor_id, COALESCE(v.registration_no, ''), v.vendor_name, r.kind, r.changes,
	             r.stored_name, r.documents, r.requested_by, r.requested_role, r.status, r.decided_by, r.decision_note,
	             r.created_at, r.decided_at
	        FROM vendor_correction_requests r JOIN vendors v ON v.id = r.vendor_id WHERE TRUE`
	args := []any{}
	if s := strings.TrimSpace(c.Query("status")); s != "all" {
		if s == "" {
			s = CorrectionPending
		}
		args = append(args, s)
		q += fmt.Sprintf(" AND r.status = $%d", len(args))
	}
	if vid, err := strconv.Atoi(c.Query("vendor_id")); err == nil && vid > 0 {
		args = append(args, vid)
		q += fmt.Sprintf(" AND r.vendor_id = $%d", len(args))
	}
	q += " ORDER BY r.created_at DESC LIMIT 200"

	rows, err := database.DB.Query(q, args...)
	if err != nil {
		httpx.Internal(c, "vendor.ListCorrectionRequests", err)
		return
	}
	defer rows.Close()
	out := []CorrectionRequest{}
	for rows.Next() {
		var r CorrectionRequest
		var changes, docs []byte
		if err := rows.Scan(&r.ID, &r.VendorID, &r.RegistrationNo, &r.VendorName, &r.Kind, &changes,
			&r.StoredName, &docs, &r.RequestedBy, &r.RequestedRole, &r.Status, &r.DecidedBy, &r.DecisionNote,
			&r.CreatedAt, &r.DecidedAt); err != nil {
			httpx.Internal(c, "vendor.ListCorrectionRequests/scan", err)
			return
		}
		_ = json.Unmarshal(changes, &r.Changes)
		_ = json.Unmarshal(docs, &r.Documents)
		r.RoleLabel = workflow.AccountRoleLabel(r.RequestedRole)
		r.CanDecide = r.Status == CorrectionPending && CanDecideCorrection(auth.Role(c), r.RequestedRole) &&
			!strings.EqualFold(r.RequestedBy, auth.Username(c))
		// Berkas usulan yang sudah dipasang atau dibuang tidak lagi ada di
		// alamat itu.
		if r.Status != CorrectionPending {
			r.StoredName = ""
			r.Documents = nil
		}
		out = append(out, r)
	}
	httpx.OK(c, gin.H{"requests": out, "can_decide": workflow.Can(auth.Role(c), workflow.PermApproveEditInternal)})
}

type correctionDecisionInput struct {
	Approve bool   `json:"approve"`
	Note    string `json:"note"`
}

// POST /api/corrections/:id/decision — Head Department tim pengusul, atau
// superadmin (lihat CanDecideCorrection). Rute lama /api/admin/... tetap ada.
func DecideCorrectionRequest(c *gin.Context) {
	reqID, err := strconv.Atoi(c.Param("id"))
	if err != nil || reqID <= 0 {
		httpx.BadRequest(c, "Usulan tidak valid")
		return
	}
	var in correctionDecisionInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Keputusan tidak valid")
		return
	}
	in.Note = strings.TrimSpace(in.Note)
	if !in.Approve && in.Note == "" {
		httpx.BadRequest(c, "Alasan penolakan wajib diisi supaya pengusulnya tahu apa yang perlu diperbaiki.")
		return
	}

	var (
		vendorID, docID                               int
		kind, status, oleh, oldFile, fileName, stored string
		requestedRole                                 string
		fieldsJSON, beforeJSON, changesJSON, docsJSON []byte
	)
	err = database.DB.QueryRow(`SELECT vendor_id, kind, status, requested_by, requested_role, fields, before_values, changes,
			documents, COALESCE(document_id, 0), old_file_name, file_name, stored_name
		FROM vendor_correction_requests WHERE id = $1`, reqID).
		Scan(&vendorID, &kind, &status, &oleh, &requestedRole, &fieldsJSON, &beforeJSON, &changesJSON,
			&docsJSON, &docID, &oldFile, &fileName, &stored)
	if errors.Is(err, sql.ErrNoRows) {
		httpx.NotFound(c, "Usulan tidak ditemukan")
		return
	}
	if err != nil {
		httpx.Internal(c, "vendor.DecideCorrectionRequest/load", err)
		return
	}
	if status != CorrectionPending {
		httpx.Conflict(c, "Usulan ini sudah diputuskan.")
		return
	}
	if !CanDecideCorrection(auth.Role(c), requestedRole) {
		httpx.Forbidden(c, fmt.Sprintf("Usulan ini dari tim %s. Yang memutuskannya Head Department tim itu "+
			"(tanggung jawab Approve Edit Internal) atau superadmin.",
			workflow.DepartmentLabel(workflow.DepartmentOf(requestedRole))))
		return
	}
	penyetuju := auth.Username(c)
	// Edit superadmin langsung berlaku, jadi usulan atas namanya sendiri hanya
	// mungkin lahir dari akun yang role-nya berubah setelah mengajukan. Tetap
	// ditolak: yang mengedit tidak menyetujui editannya sendiri.
	if strings.EqualFold(penyetuju, oleh) {
		httpx.Forbidden(c, "Usulan ini Anda ajukan sendiri — keputusannya harus dari akun lain.")
		return
	}

	v, err := LoadByID(vendorID)
	if err != nil || v == nil {
		httpx.NotFound(c, "Registrasi tidak ditemukan")
		return
	}
	var changes []model.EditRequestField
	_ = json.Unmarshal(changesJSON, &changes)
	var docs []docSwap
	_ = json.Unmarshal(docsJSON, &docs)

	// Penanda keputusan ditulis dengan syarat masih pending: dua superadmin
	// yang menekan bersamaan tidak boleh sama-sama "berhasil".
	tandai := func(db execer, hasil string) error {
		res, err := db.Exec(`UPDATE vendor_correction_requests
			SET status = $1, decided_by = $2, decision_note = $3, decided_at = now()
			WHERE id = $4 AND status = $5`, hasil, penyetuju, in.Note, reqID, CorrectionPending)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return &correctionError{http.StatusConflict, "Usulan ini sudah diputuskan."}
		}
		return nil
	}

	if !in.Approve {
		if err := tandai(database.DB, CorrectionRejected); err != nil {
			respondCorrectionError(c, "vendor.DecideCorrectionRequest/reject", err)
			return
		}
		if kind == "document" && stored != "" {
			storage.Remove(stored)
		}
		removeSwapFiles(docs)
		notifyProposer(oleh, v, changes, false, in.Note, penyetuju)
		httpx.OK(c, gin.H{"ok": true, "message": "Usulan ditolak. Data registrasi tidak berubah."})
		return
	}

	// Aturan yang sama dengan saat diajukan: data dikunci selama verifikasi
	// berjalan.
	if v.Status == workflow.StatusSubmitted {
		httpx.Conflict(c, "Registrasi ini sedang dalam proses verifikasi. Usulannya bisa disetujui setelah verifikasinya selesai, atau ditolak sekarang.")
		return
	}
	inTx := func(tx *sql.Tx) error { return tandai(tx, CorrectionApproved) }

	var rolesToRedo []string
	if kind == "document" {
		var meta *docMeta
		if len(docs) > 0 {
			meta = docs[0].Meta
		}
		rolesToRedo, err = applyDocumentCorrection(v, docID, fileName, stored, meta, oleh, penyetuju, oldFile, inTx)
	} else {
		var fields, before map[string]string
		_ = json.Unmarshal(fieldsJSON, &fields)
		_ = json.Unmarshal(beforeJSON, &before)
		rolesToRedo, err = applyCorrection(v, fields, docs, oleh, penyetuju, before, inTx)
	}
	if err != nil {
		respondCorrectionError(c, "vendor.DecideCorrectionRequest/apply", err)
		return
	}
	notifyProposer(oleh, v, changes, true, in.Note, penyetuju)
	httpx.OK(c, gin.H{
		"ok":            true,
		"recheck_roles": rolesToRedo,
		"message":       "Usulan disetujui. " + correctionMessage(len(changes), rolesToRedo),
	})
}

// notifyApprover mengabari Head Department tim pengusul bahwa ada usulan
// yang menunggunya. Bila tim itu belum punya Head yang beralamat email,
// superadmin yang dikabari — usulan tanpa penerima akan menggantung tanpa
// seorang pun tahu.
func notifyApprover(v *model.Vendor, changes []model.EditRequestField, oleh string) {
	accounts, err := auth.StaffAccountsWithEmail()
	if err != nil {
		return
	}
	var proposerRole string
	for _, a := range accounts {
		if strings.EqualFold(a.Username, oleh) {
			proposerRole = a.Role
		}
	}
	sent := map[string]bool{}
	for _, a := range accounts {
		if a.Role == workflow.RoleAdmin || strings.EqualFold(a.Username, oleh) || sent[a.Email] {
			continue
		}
		if CanDecideCorrection(a.Role, proposerRole) {
			sent[a.Email] = true
			mailer.CorrectionApprovalNeeded(a.Email, v, changes, oleh)
		}
	}
	if len(sent) > 0 {
		return
	}
	for _, a := range accounts {
		if a.Role == workflow.RoleAdmin && !sent[a.Email] {
			sent[a.Email] = true
			mailer.CorrectionApprovalNeeded(a.Email, v, changes, oleh)
		}
	}
}

// notifyProposer mengabari pengusul hasil keputusannya.
func notifyProposer(username string, v *model.Vendor, changes []model.EditRequestField, approved bool, note, oleh string) {
	var to string
	if err := database.DB.QueryRow(`SELECT email FROM admin_users WHERE username = $1`, username).Scan(&to); err != nil || to == "" {
		return
	}
	mailer.CorrectionDecided(to, v, changes, approved, note, oleh)
}
