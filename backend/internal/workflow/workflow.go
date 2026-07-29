package workflow

// Aturan alur persetujuan registrasi supplier — status, keputusan, dan urutan stage.
//
// Package ini sengaja tidak punya dependency selain config, supaya bisa dipakai
// baik oleh package vendor maupun review tanpa membuat import cycle.

import (
	"fmt"

	"backend/internal/config"
)

// Status registrasi.
const (
	StatusDraft     = "draft"     // dibuat vendor, dokumen masih bisa diubah, belum masuk antrean
	StatusSubmitted = "submitted" // menunggu keputusan reviewer
	StatusApproved  = "approved"  // seluruh stage menyetujui
	StatusRejected  = "rejected"  // ada field ditolak, vendor perlu memperbaiki
)

// Keputusan reviewer terhadap satu field.
const (
	DecisionApproved = "approved"
	DecisionRejected = "rejected"
)

// RoleAdmin adalah superuser: boleh mengisi stage mana pun.
const RoleAdmin = "admin"

// Stages mengembalikan urutan role yang harus menyetujui, sesuai REVIEW_STAGES.
func Stages() []string { return config.Get().Review.Stages }

// StageCount = jumlah tahap persetujuan yang aktif.
func StageCount() int { return len(Stages()) }

// StageOfRole mengembalikan indeks stage milik sebuah role, atau -1 bila role
// tersebut bukan reviewer.
func StageOfRole(role string) int {
	for i, r := range Stages() {
		if r == role {
			return i
		}
	}
	return -1
}

// StageLabel = nama role yang bertugas di stage tersebut.
func StageLabel(stage int) string {
	stages := Stages()
	if stage >= 0 && stage < len(stages) {
		return stages[stage]
	}
	return fmt.Sprintf("stage-%d", stage)
}

// CanReviewStage menjawab: bolehkah role ini memberi keputusan di stage tersebut?
// Role admin selalu boleh — berguna selama konfigurasi masih satu stage.
func CanReviewStage(role string, stage int) bool {
	if role == RoleAdmin {
		return true
	}
	return StageOfRole(role) == stage
}

// IsLastStage menjawab apakah stage ini adalah tahap persetujuan terakhir.
func IsLastStage(stage int) bool { return stage+1 >= StageCount() }

// EditableByVendor: hanya draft dan rejected yang boleh diubah supplier.
func EditableByVendor(status string) bool {
	return status == StatusDraft || status == StatusRejected
}
