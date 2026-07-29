package review

// Endpoint verifikasi untuk staf JNE.
//
// Reviewer memberi keputusan approve/reject PER FIELD. Setelah semua field
// diputuskan, stage bisa dikunci:
//
//	ada yang ditolak       → status "rejected", supplier dapat email berisi
//	                         daftar perbaikan
//	semua disetujui        → lanjut ke stage berikutnya
//	semua disetujui &
//	stage terakhir         → status "approved", supplier dapat email
//
// Email hanya dikirim pada keputusan final, bukan saat pindah antar-stage.

import (
	"fmt"
	"log"
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"

	"backend/internal/auth"
	"backend/internal/database"
	"backend/internal/httpx"
	"backend/internal/mailer"
	"backend/internal/model"
	"backend/internal/vendor"
	"backend/internal/workflow"
)

// GET /api/vendors/:id/review — daftar field yang harus dicek beserta keputusan
// yang sudah tersimpan.
func Get(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}

	v, err := vendor.LoadByID(id)
	if err != nil {
		httpx.Internal(c, "review.Get", err)
		return
	}
	if v == nil {
		httpx.NotFound(c, "Registrasi tidak ditemukan")
		return
	}

	reviews, err := LoadAll(id)
	if err != nil {
		httpx.Internal(c, "review.Get/reviews", err)
		return
	}

	role := auth.Role(c)
	httpx.OK(c, gin.H{
		"vendor":      v,
		"fields":      Fields(v),
		"reviews":     reviews,
		"stages":      workflow.Stages(),
		"stage":       v.ReviewStage,
		"stage_label": workflow.StageLabel(v.ReviewStage),
		"my_role":     role,
		"status":      v.Status,
		"can_review":  v.Status == workflow.StatusSubmitted && workflow.CanReviewStage(role, v.ReviewStage),
	})
}

// POST /api/vendors/:id/review
//
// Body: { "action": "save" | "submit", "decisions": [{field_key, status, note}] }
//
//	save   — simpan keputusan sementara (boleh sebagian), status tidak berubah
//	submit — kunci stage ini; semua field wajib sudah diputuskan
func Submit(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}

	var in model.ReviewSubmitInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid: "+err.Error())
		return
	}

	v, err := vendor.LoadByID(id)
	if err != nil {
		httpx.Internal(c, "review.Submit/load", err)
		return
	}
	if v == nil {
		httpx.NotFound(c, "Registrasi tidak ditemukan")
		return
	}
	if v.Status != workflow.StatusSubmitted {
		httpx.Conflict(c, "Registrasi ini tidak sedang menunggu verifikasi (status: "+v.Status+")")
		return
	}

	role := auth.Role(c)
	reviewer := auth.Username(c)
	stage := v.ReviewStage

	if !workflow.CanReviewStage(role, stage) {
		httpx.Forbidden(c, fmt.Sprintf(
			"Giliran verifikasi saat ini ada di role %q, bukan %q", workflow.StageLabel(stage), role))
		return
	}

	fields := Fields(v)
	if err := validateDecisions(in.Decisions, fields); err != nil {
		httpx.BadRequest(c, err.Error())
		return
	}

	tx, err := database.DB.Begin()
	if err != nil {
		httpx.Internal(c, "review.Submit/begin", err)
		return
	}
	defer tx.Rollback()

	for _, d := range in.Decisions {
		if err := saveDecision(tx, id, stage, workflow.StageLabel(stage),
			d.FieldKey, d.Status, strings.TrimSpace(d.Note), reviewer); err != nil {
			httpx.Internal(c, "review.Submit/save", err)
			return
		}
	}

	// Aksi "save": cukup simpan, status registrasi tidak berubah.
	if in.Action != "submit" {
		if err := tx.Commit(); err != nil {
			httpx.Internal(c, "review.Submit/commit", err)
			return
		}
		httpx.OK(c, gin.H{"ok": true, "saved": len(in.Decisions), "status": v.Status})
		return
	}

	decisions, err := loadStageDecisions(tx, id, stage)
	if err != nil {
		httpx.Internal(c, "review.Submit/decisions", err)
		return
	}

	missing, rejected := summarize(fields, decisions)
	if len(missing) > 0 {
		// Daftar field yang tertinggal ikut dikirim supaya panel review bisa
		// menyorotnya, jadi tidak memakai httpx.BadRequest yang hanya berisi pesan.
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   fmt.Sprintf("Masih ada %d field yang belum diputuskan", len(missing)),
			"missing": missing,
		})
		return
	}

	nextStatus, nextStage := advance(stage, len(rejected) > 0)
	if err := updateRegistrationStatus(tx, id, nextStatus, nextStage); err != nil {
		httpx.Internal(c, "review.Submit/status", err)
		return
	}
	if err := tx.Commit(); err != nil {
		httpx.Internal(c, "review.Submit/commit", err)
		return
	}

	log.Printf("verifikasi dikunci: vendor=%d stage=%d oleh=%s → status=%s stage=%d",
		id, stage, reviewer, nextStatus, nextStage)

	notify(v, nextStatus, rejected)

	httpx.OK(c, gin.H{
		"ok":       true,
		"status":   nextStatus,
		"stage":    nextStage,
		"rejected": rejected,
		"final":    isFinal(nextStatus),
	})
}

// validateDecisions memastikan setiap keputusan menunjuk field yang memang ada,
// memakai status yang dikenal, dan menyertakan alasan bila menolak.
func validateDecisions(decisions []model.ReviewDecisionInput, fields []model.FieldRef) error {
	known := make(map[string]bool, len(fields))
	for _, f := range fields {
		known[f.Key] = true
	}

	for _, d := range decisions {
		if !known[d.FieldKey] {
			return fmt.Errorf("Field tidak dikenal: %s", d.FieldKey)
		}
		if d.Status != workflow.DecisionApproved && d.Status != workflow.DecisionRejected {
			return fmt.Errorf("Status keputusan harus 'approved' atau 'rejected'")
		}
		if d.Status == workflow.DecisionRejected && strings.TrimSpace(d.Note) == "" {
			return fmt.Errorf("Alasan wajib diisi untuk field yang ditolak: %s", d.FieldKey)
		}
	}
	return nil
}

// summarize memisahkan field yang belum diputuskan dari yang ditolak.
func summarize(fields []model.FieldRef, decisions map[string]decision) (missing []string, rejected []model.RejectedField) {
	for _, f := range fields {
		d, decided := decisions[f.Key]
		if !decided {
			missing = append(missing, f.Label)
			continue
		}
		if d.Status == workflow.DecisionRejected {
			rejected = append(rejected, model.RejectedField{
				Group: f.Group,
				Label: f.Label,
				Note:  d.Note,
			})
		}
	}
	return missing, rejected
}

// advance menentukan status & stage berikutnya setelah satu stage dikunci.
func advance(stage int, hasRejection bool) (status string, nextStage int) {
	switch {
	case hasRejection:
		return workflow.StatusRejected, stage
	case workflow.IsLastStage(stage):
		return workflow.StatusApproved, workflow.StageCount()
	default:
		return workflow.StatusSubmitted, stage + 1
	}
}

func isFinal(status string) bool {
	return status == workflow.StatusApproved || status == workflow.StatusRejected
}

// notify mengirim email hanya untuk keputusan final.
func notify(v *model.Vendor, status string, rejected []model.RejectedField) {
	to := vendor.NotifyEmail(v)
	if to == "" {
		log.Printf("notifikasi dilewati: registrasi %s tidak punya alamat email", v.RegistrationNo)
		return
	}
	switch status {
	case workflow.StatusApproved:
		mailer.RegistrationApproved(to, v)
	case workflow.StatusRejected:
		mailer.RegistrationRejected(to, v, rejected)
	}
}

func pathID(c *gin.Context) (int, bool) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		httpx.BadRequest(c, "ID registrasi tidak valid")
		return 0, false
	}
	return id, true
}
