package auth

// Aktivasi dan ganti password akun staf JNE.
//
// Akun yang dibuat superadmin lahir dengan password default yang sama untuk
// semua orang (STAFF_DEFAULT_PASSWORD). Karena nilainya diketahui banyak
// orang, dua penjaga dipasang:
//
//   1. Akunnya belum bisa dipakai masuk sebelum tautan aktivasi di emailnya
//      dibuka. Tautan itu hanya ada di inbox pemiliknya, jadi mengetahui
//      username dan password default saja tidak cukup.
//   2. Sesudah masuk pertama kali, seluruh rute staf ditolak sampai password
//      default itu diganti (lihat StaffPasswordGate).

import (
	"database/sql"
	"errors"
	"log"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"golang.org/x/crypto/bcrypt"

	"backend/internal/config"
	"backend/internal/database"
	"backend/internal/httpx"
)

// ErrAlreadyActivated: akunnya sudah aktif, tautan baru tidak diperlukan.
var ErrAlreadyActivated = errors.New("akun sudah diaktivasi")

// IssueStaffActivation menerbitkan tautan aktivasi baru untuk akun staf yang
// belum aktif, dan mengembalikan tokennya. Token lama ikut hangus karena
// kolomnya ditimpa.
func IssueStaffActivation(id int) (string, error) {
	token := randomToken()
	var activated bool
	err := database.DB.QueryRow(`
		UPDATE admin_users
		   SET activation_token = CASE WHEN activated THEN activation_token ELSE $1 END,
		       activation_expires_at = CASE WHEN activated THEN activation_expires_at
		                                    ELSE now() + $2::interval END
		 WHERE id = $3
		RETURNING activated`,
		token, intervalOf(config.Get().Accounts.ActivationTTL), id).Scan(&activated)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrNotFound
	}
	if err != nil {
		return "", err
	}
	if activated {
		return "", ErrAlreadyActivated
	}
	return token, nil
}

type staffActivateInput struct {
	Token string `json:"token" binding:"required"`
}

// POST /api/auth/staff/activate
//
// Token dihanguskan di statement yang sama dengan pengaktifannya, supaya satu
// tautan tidak bisa dipakai dua kali oleh dua permintaan yang datang bersamaan.
func StaffActivate(c *gin.Context) {
	var in staffActivateInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Tautan aktivasi tidak lengkap.")
		return
	}

	var username string
	err := database.DB.QueryRow(`
		UPDATE admin_users
		   SET activated = TRUE, activation_token = NULL, activation_expires_at = NULL
		 WHERE activation_token = $1 AND activation_expires_at > now() AND NOT activated
		RETURNING username`, strings.TrimSpace(in.Token)).Scan(&username)
	if errors.Is(err, sql.ErrNoRows) {
		httpx.BadRequest(c, "Tautan aktivasi tidak berlaku atau sudah kedaluwarsa. "+
			"Minta admin mengirim ulang tautan aktivasi.")
		return
	}
	if err != nil {
		httpx.Internal(c, "auth.StaffActivate", err)
		return
	}

	httpx.AuditActor(c, username)
	log.Printf("akun staf diaktivasi: user=%q", username)
	httpx.OK(c, gin.H{"username": username, "message": "Akun Anda sudah aktif. Silakan masuk."})
}

// staffMustChangePassword dibaca per permintaan, bukan dari token — alasannya
// sama dengan MustChangePassword milik supplier.
func staffMustChangePassword(username string) (bool, error) {
	var wajib bool
	err := database.DB.QueryRow(
		`SELECT must_change_password FROM admin_users WHERE username = $1`, username).Scan(&wajib)
	if errors.Is(err, sql.ErrNoRows) {
		return false, ErrNotFound
	}
	return wajib, err
}

// StaffPasswordGate menahan akun staf yang masih memakai password default.
// Yang tetap lolos hanya membaca identitas sendiri dan mengganti password.
func StaffPasswordGate() gin.HandlerFunc {
	bebas := map[string]bool{
		"/api/auth/me":       true,
		"/api/auth/password": true,
	}

	return func(c *gin.Context) {
		if bebas[c.FullPath()] {
			c.Next()
			return
		}
		wajib, err := staffMustChangePassword(Username(c))
		if err != nil {
			httpx.AbortUnauthorized(c)
			return
		}
		if wajib {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{
				"error":  "Ganti password Anda lebih dulu sebelum melanjutkan.",
				"action": "change_password",
			})
			return
		}
		c.Next()
	}
}

// POST /api/auth/password — staf mengganti passwordnya sendiri.
func StaffChangePassword(c *gin.Context) {
	var in changePasswordInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Password lama dan password baru wajib diisi")
		return
	}
	if err := validatePassword(in.NewPassword); err != nil {
		httpx.BadRequest(c, err.Error())
		return
	}

	username := Username(c)
	staff, err := findStaff(username)
	if errors.Is(err, ErrNotFound) {
		httpx.Unauthorized(c, "Akun tidak ditemukan")
		return
	}
	if err != nil {
		httpx.Internal(c, "auth.StaffChangePassword/find", err)
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(staff.PasswordHash), []byte(in.CurrentPassword)) != nil {
		httpx.BadRequest(c, "Password lama yang Anda masukkan salah.")
		return
	}
	// Password default dikenal semua orang yang pernah dibuatkan akun, jadi
	// "menggantinya" kembali ke nilai itu sama saja tidak mengganti.
	if bcrypt.CompareHashAndPassword([]byte(staff.PasswordHash), []byte(in.NewPassword)) == nil ||
		in.NewPassword == config.Get().Accounts.DefaultPassword {
		httpx.BadRequest(c, "Password baru tidak boleh sama dengan password lama atau password default.")
		return
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(in.NewPassword), bcrypt.DefaultCost)
	if err != nil {
		httpx.Internal(c, "auth.StaffChangePassword/hash", err)
		return
	}
	if _, err := database.DB.Exec(
		`UPDATE admin_users SET password_hash = $1, must_change_password = FALSE WHERE username = $2`,
		string(hash), username); err != nil {
		httpx.Internal(c, "auth.StaffChangePassword", err)
		return
	}

	log.Printf("password staf diganti sendiri: user=%q", username)
	// Sama seperti supplier: sesi diakhiri, lalu masuk lagi dengan password baru.
	clearSession(c, KindStaff)
	httpx.OK(c, gin.H{"message": "Password Anda sudah diganti. Silakan masuk lagi."})
}
