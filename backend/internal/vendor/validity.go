package vendor

// Masa berlaku data vendor.
//
// Registrasi yang disetujui tidak berlaku selamanya. Akta kedaluwarsa, PKS
// habis, susunan direksi berganti, rekening ditutup. Sebelum ini sistem tidak
// punya tempat untuk menyimpan "sampai kapan data ini boleh dipakai", sehingga
// satu-satunya cara mengetahuinya adalah membuka dokumennya satu per satu.
//
// Yang menetapkan adalah Procurement, bukan supplier, dan baru SETELAH
// registrasi disetujui. Alasannya: lamanya ditentukan kontrak dan kebijakan
// pengadaan, bukan oleh pihak yang mendaftar. Menaruhnya di formulir registrasi
// berarti meminta supplier menebak keputusan yang bukan miliknya.
//
// Kosong (NULL) berarti BELUM DITETAPKAN — bukan "berlaku selamanya". Keduanya
// sengaja tidak disamakan: yang pertama adalah pekerjaan Procurement yang belum
// selesai dan pantas terlihat di dashboard, yang kedua adalah keadaan yang
// tidak pernah ada dalam kebijakan pengadaan.

import (
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"backend/internal/auth"
	"backend/internal/database"
	"backend/internal/httpx"
	"backend/internal/model"
	"backend/internal/workflow"
)

// dateLayout adalah satu-satunya bentuk tanggal yang diterima dan disimpan.
const dateLayout = "2006-01-02"

// maxValidityYears membatasi masa berlaku yang boleh ditetapkan.
//
// Bukan aturan pajak, melainkan penjaga salah ketik: "2027" yang tertulis
// "20227" akan lolos sebagai tanggal yang sah dan diam-diam membuat data itu
// tidak pernah ditinjau ulang seumur hidup sistem ini.
const maxValidityYears = 10

// CanSetValidity menjawab apakah sebuah role boleh menetapkan masa berlaku.
//
// Sama dengan hak memutuskan permintaan ubah: keduanya keputusan pengadaan atas
// data yang sudah disetujui, bukan pemeriksaan ulang isinya. Admin penyelia
// ikut berhak lewat workflow.ActingRolesOf.
func CanSetValidity(role string) bool {
	for _, r := range workflow.ActingRolesOf(role) {
		if r == RoleProcurement {
			return true
		}
	}
	return false
}

// parseValidUntil memeriksa tanggal yang dikirim.
//
// Mengembalikan nil bila kosong — itu cara menghapus masa berlaku yang pernah
// ditetapkan, dan sengaja tidak dibedakan dari "belum pernah ditetapkan":
// keduanya sama-sama berarti Procurement belum menentukan.
func parseValidUntil(raw string) (*time.Time, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, nil
	}

	d, err := time.Parse(dateLayout, raw)
	if err != nil {
		return nil, errors.New("Tanggal harus berbentuk YYYY-MM-DD")
	}

	now := time.Now()
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	if d.Before(today) {
		return nil, errors.New("Masa berlaku tidak boleh mundur ke tanggal yang sudah lewat")
	}
	if d.After(today.AddDate(maxValidityYears, 0, 0)) {
		return nil, fmt.Errorf("Masa berlaku paling lama %d tahun dari hari ini", maxValidityYears)
	}
	return &d, nil
}

// SetValidity menetapkan (atau menghapus) masa berlaku satu registrasi.
//
// PUT /api/vendors/:id/validity — body {"valid_until": "2027-09-04"} atau "".
func SetValidity(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}

	role := auth.Role(c)
	if !CanSetValidity(role) {
		httpx.Forbidden(c, fmt.Sprintf(
			"Hanya %s yang boleh menetapkan masa berlaku supplier. Role Anda: %s",
			workflow.RoleLabel(RoleProcurement), workflow.RoleLabel(role)))
		return
	}

	var in model.ValidityInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid: "+err.Error())
		return
	}

	baru, err := parseValidUntil(in.ValidUntil)
	if err != nil {
		httpx.BadRequest(c, err.Error())
		return
	}

	v, err := LoadByID(id)
	if err != nil {
		httpx.Internal(c, "vendor.SetValidity/load", err)
		return
	}
	if v == nil {
		httpx.NotFound(c, "Registrasi tidak ditemukan")
		return
	}

	// Masa berlaku hanya punya arti untuk data yang sudah dinyatakan benar.
	// Menetapkannya pada registrasi yang masih diverifikasi berarti menghitung
	// mundur masa pakai data yang mungkin masih akan berubah.
	if v.Status != workflow.StatusApproved {
		httpx.Conflict(c, "Masa berlaku hanya bisa ditetapkan untuk registrasi yang sudah disetujui")
		return
	}

	lama := ""
	if v.ValidUntil != nil {
		lama = *v.ValidUntil
	}
	nilaiBaru := ""
	if baru != nil {
		nilaiBaru = baru.Format(dateLayout)
	}
	if lama == nilaiBaru {
		httpx.OK(c, gin.H{"valid_until": nilaiBaru, "unchanged": true})
		return
	}

	staf := auth.Username(c)
	if _, err := database.DB.Exec(`
		UPDATE vendors
		SET valid_until = $1, validity_set_by = $2, validity_set_at = now()
		WHERE id = $3`, baru, staf, id); err != nil {
		httpx.Internal(c, "vendor.SetValidity/update", err)
		return
	}

	LogFieldChange(database.DB, id, v.Revision, "vendor.valid_until",
		"Masa Berlaku Supplier", lama, nilaiBaru, staf)

	// Penanda pengingat untuk tanggal LAMA sengaja tidak dihapus. Kunci tabelnya
	// memuat tanggalnya, jadi tanggal baru punya barisnya sendiri dan rangkaian
	// pengingatnya berjalan lagi dari awal. Menghapus yang lama hanya akan
	// menghilangkan jejak bahwa supplier pernah diingatkan.

	httpx.OK(c, gin.H{
		"valid_until":     nilaiBaru,
		"validity_set_by": staf,
	})
}
