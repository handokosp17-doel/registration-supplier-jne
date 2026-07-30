package vendor

// Endpoint portal supplier: melihat registrasi sendiri, memperbaiki data yang
// ditolak, dan mengirim (ulang) registrasi untuk diverifikasi.

import (
	"strings"

	"github.com/gin-gonic/gin"

	"backend/internal/auth"
	"backend/internal/database"
	"backend/internal/httpx"
	"backend/internal/mailer"
	"backend/internal/model"
	"backend/internal/workflow"
)

// RequireOwnership memastikan registrasi ini milik akun yang sedang login.
// Bila tidak, respons error sudah ditulis dan pemanggil cukup return.
func RequireOwnership(c *gin.Context, vendorID int) bool {
	userID := auth.VendorID(c)
	if userID == 0 {
		httpx.Unauthorized(c, "")
		return false
	}

	owner, err := OwnerOf(vendorID)
	if err != nil {
		httpx.NotFound(c, "Registrasi tidak ditemukan")
		return false
	}
	if owner == nil || *owner != userID {
		httpx.Forbidden(c, "Registrasi ini bukan milik akun Anda")
		return false
	}
	return true
}

// loadOwned memuat registrasi lengkap milik pemanggil.
func loadOwned(c *gin.Context, vendorID int) *model.Vendor {
	if !RequireOwnership(c, vendorID) {
		return nil
	}
	v, err := LoadByID(vendorID)
	if err != nil {
		httpx.Internal(c, "vendor.loadOwned", err)
		return nil
	}
	if v == nil {
		httpx.NotFound(c, "Registrasi tidak ditemukan")
		return nil
	}
	return v
}

// GET /api/vendor/registrations — daftar registrasi milik supplier.
func ListMine(c *gin.Context) {
	mine, err := LoadOwnedBy(auth.VendorID(c))
	if err != nil {
		httpx.Internal(c, "vendor.ListMine", err)
		return
	}

	// RejectedCount dipakai dashboard untuk menampilkan badge "n data perlu diperbaiki".
	type listItem struct {
		model.Vendor
		RejectedCount int `json:"rejected_count"`
	}

	items := make([]listItem, 0, len(mine))
	for i := range mine {
		count := 0
		if mine[i].Status == workflow.StatusRejected {
			_ = database.DB.QueryRow(`SELECT COUNT(*) FROM vendor_field_reviews
				WHERE vendor_id = $1 AND status = $2`,
				mine[i].ID, workflow.DecisionRejected).Scan(&count)
		}
		items = append(items, listItem{Vendor: mine[i], RejectedCount: count})
	}
	httpx.OK(c, items)
}

// FieldLister disuntikkan dari main untuk menghindari import cycle:
// daftar field yang bisa direview didefinisikan di package review,
// sementara package review sendiri membutuhkan package vendor.
type FieldLister func(*model.Vendor) []model.FieldRef

var listFields FieldLister = func(*model.Vendor) []model.FieldRef { return nil }

// SetFieldLister dipanggil sekali saat startup.
func SetFieldLister(f FieldLister) { listFields = f }

// GET /api/vendor/registrations/:id — detail registrasi + status tiap field.
func GetMine(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	v := loadOwned(c, id)
	if v == nil {
		return
	}

	reviews, err := latestFieldReviews(id)
	if err != nil {
		httpx.Internal(c, "vendor.GetMine/reviews", err)
		return
	}

	httpx.OK(c, gin.H{
		"vendor":   v,
		"fields":   listFields(v),
		"reviews":  reviews,
		"editable": workflow.EditableByVendor(v.Status),
		// Verifikasi berjalan paralel oleh beberapa bagian; angka ini dipakai
		// portal supplier untuk menampilkan "n dari m bagian selesai".
		"total_parts":     workflow.RoleCount(),
		"completed_parts": v.ReviewStage,
	})
}

// latestFieldReviews mengambil keputusan TERAKHIR per field. Supplier tidak perlu
// melihat riwayat tiap stage, dan nama reviewer internal tidak dibagikan.
func latestFieldReviews(vendorID int) ([]model.FieldReview, error) {
	rows, err := database.DB.Query(`
		SELECT DISTINCT ON (field_key) field_key, stage, status, note,
		       to_char(updated_at, 'YYYY-MM-DD HH24:MI')
		FROM vendor_field_reviews
		WHERE vendor_id = $1
		ORDER BY field_key, stage DESC`, vendorID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.FieldReview{}
	for rows.Next() {
		var r model.FieldReview
		if err := rows.Scan(&r.FieldKey, &r.Stage, &r.Status, &r.Note, &r.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// POST /api/vendor/registrations/:id/submit — kirim atau kirim ulang untuk diverifikasi.
func SubmitMine(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	v := loadOwned(c, id)
	if v == nil {
		return
	}

	switch v.Status {
	case workflow.StatusSubmitted:
		httpx.Conflict(c, "Registrasi ini sedang dalam proses verifikasi")
		return
	case workflow.StatusApproved:
		httpx.Conflict(c, "Registrasi ini sudah disetujui")
		return
	}
	if len(v.Mappings) == 0 {
		httpx.BadRequest(c, "Minimal satu objek pajak wajib diisi")
		return
	}

	// Kirim ulang setelah perbaikan: hanya keputusan yang sudah tidak berlaku
	// yang dibuang. Bagian yang sudah disetujui dan tidak disentuh tetap sah,
	// jadi reviewer tidak memeriksa ulang data yang sama (lihat resubmit.go).
	isResubmission := v.Status == workflow.StatusRejected
	signoffsKept, rolesToRedo := 0, []string{}
	if isResubmission {
		var err error
		signoffsKept, rolesToRedo, err = resetReviewForResubmission(v)
		if err != nil {
			httpx.Internal(c, "vendor.SubmitMine/reset", err)
			return
		}
	}

	revisionStep := 0
	if isResubmission {
		revisionStep = 1
	}
	if _, err := database.DB.Exec(`UPDATE vendors
		SET status = $1, review_stage = $2, revision = revision + $3,
		    submitted_at = now(), reviewed_at = NULL
		WHERE id = $4`,
		workflow.StatusSubmitted, signoffsKept, revisionStep, id); err != nil {
		httpx.Internal(c, "vendor.SubmitMine/update", err)
		return
	}

	v.Status = workflow.StatusSubmitted
	mailer.RegistrationSubmitted(NotifyEmail(v), v)

	response := gin.H{"ok": true, "status": workflow.StatusSubmitted}
	if isResubmission {
		response["revision"] = v.Revision + 1
		response["roles_to_recheck"] = rolesToRedo
		response["message"] = resubmitMessage(rolesToRedo)
	}
	httpx.OK(c, response)
}

// resubmitMessage menjelaskan ke supplier bagian mana saja yang akan diperiksa
// lagi — sisanya sudah lolos dan tidak diulang.
func resubmitMessage(rolesToRedo []string) string {
	if len(rolesToRedo) == 0 {
		return "Registrasi terkirim. Seluruh data sudah pernah disetujui sebelumnya."
	}
	labels := make([]string, 0, len(rolesToRedo))
	for _, r := range rolesToRedo {
		labels = append(labels, workflow.RoleLabel(r))
	}
	return "Registrasi terkirim. Yang akan diperiksa ulang hanya bagian " +
		strings.Join(labels, " dan ") + " — data yang sudah disetujui tidak diulang."
}

// PUT /api/vendor/registrations/:id — perbaiki field yang ditolak.
//
// Body: { "fields": { "vendor.address": "...", "contact.7.phone": "...",
//
//	"mapping.3.kode_boq": "..." } }
func UpdateMine(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}

	var in model.VendorFixInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid: "+err.Error())
		return
	}

	v := loadOwned(c, id)
	if v == nil {
		return
	}
	if !workflow.EditableByVendor(v.Status) {
		httpx.Conflict(c, "Registrasi hanya bisa diubah saat berstatus draft atau perlu perbaikan")
		return
	}

	tx, err := database.DB.Begin()
	if err != nil {
		httpx.Internal(c, "vendor.UpdateMine/begin", err)
		return
	}
	defer tx.Rollback()

	updated := 0
	for key, value := range in.Fields {
		if err := applyFieldFix(tx, id, key, value); err != nil {
			httpx.BadRequest(c, err.Error())
			return
		}
		updated++
	}

	if err := syncPrimaryContactFromContacts(tx, id); err != nil {
		httpx.Internal(c, "vendor.UpdateMine/sync", err)
		return
	}
	if err := tx.Commit(); err != nil {
		httpx.Internal(c, "vendor.UpdateMine/commit", err)
		return
	}

	httpx.OK(c, gin.H{"ok": true, "updated": updated})
}

// DELETE /api/vendor/registrations/:id — hapus registrasi yang masih draft.
func DeleteMine(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	v := loadOwned(c, id)
	if v == nil {
		return
	}
	if v.Status != workflow.StatusDraft {
		httpx.Conflict(c, "Hanya registrasi berstatus draft yang bisa dihapus")
		return
	}
	if _, err := database.DB.Exec(`DELETE FROM vendors WHERE id = $1`, id); err != nil {
		httpx.Internal(c, "vendor.DeleteMine", err)
		return
	}
	httpx.Done(c)
}

// NotifyEmail memilih alamat tujuan notifikasi: email akun pemilik registrasi,
// lalu email di form, lalu email contact person.
func NotifyEmail(v *model.Vendor) string {
	for _, candidate := range []string{v.OwnerEmail, v.Email} {
		if strings.TrimSpace(candidate) != "" {
			return candidate
		}
	}
	for _, ct := range v.Contacts {
		if strings.TrimSpace(ct.Email) != "" {
			return ct.Email
		}
	}
	return ""
}
