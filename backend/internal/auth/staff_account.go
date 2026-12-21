package auth

// Aktivasi, reset, dan ganti password akun staf JNE.
//
// Akun yang dibuat superadmin lahir tanpa password yang bisa dipakai. Tautan di
// email pemiliknya membuka halaman tempat ia membuat passwordnya sendiri —
// tautan yang sama dipakai untuk aktivasi dan untuk reset password yang
// dikirim superadmin. Tautan itu hanya ada di inbox pemiliknya, jadi rekan
// yang tahu username-nya tidak bisa mendahului.
//
// Dulu akun baru lahir dengan password default bersama (STAFF_DEFAULT_PASSWORD)
// yang wajib diganti saat masuk pertama. Sesudah aktivasi, siapa pun yang tahu
// nilainya bisa masuk lebih dulu dan menggantinya. Tanda must_change_password
// dan StaffPasswordGate tetap ada untuk akun-akun dari masa itu.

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

// ErrAlreadyActivated: akunnya sudah aktif, tautan aktivasi tidak diperlukan.
var ErrAlreadyActivated = errors.New("akun sudah diaktivasi")

// ErrNotActivated: akunnya belum aktif — yang dikirim tautan aktivasi, bukan reset.
var ErrNotActivated = errors.New("akun belum diaktivasi")

// ErrInactive: akunnya dinonaktifkan superadmin.
var ErrInactive = errors.New("akun nonaktif")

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

// IssueStaffPasswordLink menerbitkan tautan reset password untuk akun staf
// yang sudah aktif. Password lamanya tetap berlaku sampai tautan ini dipakai —
// staf yang ternyata ingat passwordnya tidak dirugikan oleh tautan yang tidak
// ia buka.
func IssueStaffPasswordLink(id int) (string, error) {
	token := randomToken()
	var active, activated bool
	err := database.DB.QueryRow(`
		UPDATE admin_users
		   SET activation_token = CASE WHEN activated AND active THEN $1 ELSE activation_token END,
		       activation_expires_at = CASE WHEN activated AND active THEN now() + $2::interval
		                                    ELSE activation_expires_at END
		 WHERE id = $3
		RETURNING active, activated`,
		token, intervalOf(config.Get().Accounts.PasswordLinkTTL), id).Scan(&active, &activated)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrNotFound
	}
	if err != nil {
		return "", err
	}
	if !active {
		return "", ErrInactive
	}
	if !activated {
		return "", ErrNotActivated
	}
	return token, nil
}

const staffLinkInvalid = "Tautan ini tidak berlaku, sudah dipakai, atau sudah kedaluwarsa. " +
	"Minta admin mengirim tautan baru."

// GET /api/auth/staff/activation-info?token=
//
// Dipanggil saat halaman tautan dibuka, supaya tautan yang mati diberitahukan
// sebelum password diketik — dan supaya halamannya tahu ini aktivasi atau
// reset.
func StaffActivationInfo(c *gin.Context) {
	var username string
	var activated bool
	err := database.DB.QueryRow(`
		SELECT username, activated FROM admin_users
		 WHERE activation_token = $1 AND activation_expires_at > now() AND active`,
		strings.TrimSpace(c.Query("token"))).Scan(&username, &activated)
	if errors.Is(err, sql.ErrNoRows) {
		httpx.BadRequest(c, staffLinkInvalid)
		return
	}
	if err != nil {
		httpx.Internal(c, "auth.StaffActivationInfo", err)
		return
	}
	httpx.OK(c, gin.H{"username": username, "purpose": linkPurpose(activated)})
}

func linkPurpose(activated bool) string {
	if activated {
		return "reset"
	}
	return "activate"
}

type staffActivateInput struct {
	Token    string `json:"token"`
	Password string `json:"password"`
}

// POST /api/auth/staff/activate — membuat password lewat tautan dari email,
// untuk aktivasi akun baru maupun reset password.
//
// Token dihanguskan di statement yang sama dengan penyimpanan passwordnya,
// supaya satu tautan tidak bisa dipakai dua kali oleh dua permintaan yang
// datang bersamaan. Sesi lain ikut dicabut: reset biasanya diminta karena
// passwordnya hilang, dan siapa pun yang masih memegang sesi lama tidak boleh
// terus masuk.
func StaffActivate(c *gin.Context) {
	var in staffActivateInput
	if err := c.ShouldBindJSON(&in); err != nil || strings.TrimSpace(in.Token) == "" {
		httpx.BadRequest(c, "Tautan tidak lengkap. Buka tautan langsung dari email Anda.")
		return
	}
	if in.Password == "" {
		httpx.BadRequest(c, "Password baru wajib diisi")
		return
	}
	if err := validatePassword(in.Password); err != nil {
		httpx.BadRequest(c, err.Error())
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(in.Password), bcrypt.DefaultCost)
	if err != nil {
		httpx.Internal(c, "auth.StaffActivate/hash", err)
		return
	}

	var username string
	var wasActivated bool
	err = database.DB.QueryRow(`
		WITH akun AS (
			SELECT id, activated FROM admin_users
			 WHERE activation_token = $1 AND activation_expires_at > now() AND active
			   FOR UPDATE
		)
		UPDATE admin_users a
		   SET password_hash = $2, activated = TRUE, must_change_password = FALSE,
		       activation_token = NULL, activation_expires_at = NULL, sessions_valid_after = now()
		  FROM akun WHERE a.id = akun.id
		RETURNING a.username, akun.activated`, strings.TrimSpace(in.Token), string(hash)).
		Scan(&username, &wasActivated)
	if errors.Is(err, sql.ErrNoRows) {
		httpx.BadRequest(c, staffLinkInvalid)
		return
	}
	if err != nil {
		httpx.Internal(c, "auth.StaffActivate", err)
		return
	}

	httpx.AuditActor(c, username)
	purpose := linkPurpose(wasActivated)
	log.Printf("password staf dibuat lewat tautan (%s): user=%q", purpose, username)
	msg := "Akun Anda sudah aktif. Silakan masuk dengan password yang baru Anda buat."
	if wasActivated {
		msg = "Password baru Anda sudah disimpan. Silakan masuk."
	}
	httpx.OK(c, gin.H{"username": username, "purpose": purpose, "message": msg})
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

// staffSessionValid menjawab apakah sesi staf yang tandatangannya sah masih
// boleh dipakai, menurut akunnya SEKARANG — bukan menurut isi token.
//
// Token staf tidak disimpan di server, jadi tanpa pemeriksaan ini token yang
// sudah terbit tetap berlaku sampai kedaluwarsa walaupun:
//
//	akunnya dinonaktifkan atau dihapus superadmin,
//	role-nya diturunkan (token masih membawa role lama),
//	passwordnya diganti karena dicurigai bocor,
//	username-nya dipakai ulang oleh akun lain.
//
// Semuanya ditutup di satu query per permintaan. sessions_valid_after diisi
// saat password diganti dan saat superadmin mengubah username, role, atau
// status aktif; created_at menutup username yang dipakai ulang. Token yang
// terbit sebelum iat ada (iat 0) selalu ditolak — sekali login ulang sesudah
// versi ini dipasang.
func staffSessionValid(username, role string, iat int64) (mustChange bool, ok bool, err error) {
	var active, activated bool
	var dbRole string
	var validAfter int64
	err = database.DB.QueryRow(`
		SELECT role, active, activated, must_change_password,
		       FLOOR(EXTRACT(EPOCH FROM GREATEST(COALESCE(sessions_valid_after, created_at), created_at)))::bigint
		  FROM admin_users WHERE username = $1`, username).
		Scan(&dbRole, &active, &activated, &mustChange, &validAfter)
	if errors.Is(err, sql.ErrNoRows) {
		return false, false, nil
	}
	if err != nil {
		return false, false, err
	}
	if !active || !activated || dbRole != role || iat < validAfter {
		return false, false, nil
	}
	return mustChange, true, nil
}

// StaffPasswordGate memeriksa ulang akun di balik setiap sesi staf
// (staffSessionValid), lalu menahan akun yang masih memakai password default.
// Yang tetap lolos dari tahanan password default hanya membaca identitas
// sendiri dan mengganti password — pemeriksaan akunnya tetap berlaku untuk
// keduanya.
func StaffPasswordGate() gin.HandlerFunc {
	bebas := map[string]bool{
		"/api/auth/me":       true,
		"/api/auth/password": true,
	}

	return func(c *gin.Context) {
		wajib, ok, err := staffSessionValid(Username(c), Role(c), c.GetInt64(ctxIat))
		if err != nil || !ok {
			// Gagal membaca akunnya diperlakukan sama dengan akun yang tidak
			// sah: yang tidak diketahui tidak diloloskan. Cookie-nya dibuang
			// supaya peramban tidak terus mengirim token yang sudah mati.
			if err != nil {
				log.Printf("periksa sesi staf gagal: user=%q: %v", Username(c), err)
			}
			clearSession(c, KindStaff)
			httpx.AbortUnauthorized(c)
			return
		}
		if bebas[c.FullPath()] {
			c.Next()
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
		httpx.BadRequest(c, "Password saat ini dan password baru wajib diisi")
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
		httpx.BadRequest(c, "Password saat ini yang Anda masukkan salah.")
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(staff.PasswordHash), []byte(in.NewPassword)) == nil {
		httpx.BadRequest(c, "Password baru harus berbeda dari password saat ini.")
		return
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(in.NewPassword), bcrypt.DefaultCost)
	if err != nil {
		httpx.Internal(c, "auth.StaffChangePassword/hash", err)
		return
	}
	if _, err := database.DB.Exec(
		`UPDATE admin_users SET password_hash = $1, must_change_password = FALSE,
		        sessions_valid_after = now() WHERE username = $2`,
		string(hash), username); err != nil {
		httpx.Internal(c, "auth.StaffChangePassword", err)
		return
	}

	log.Printf("password staf diganti sendiri: user=%q", username)
	// Sama seperti supplier: sesi diakhiri, lalu masuk lagi dengan password baru.
	clearSession(c, KindStaff)
	httpx.OK(c, gin.H{"message": "Password Anda sudah diganti. Silakan masuk lagi."})
}
