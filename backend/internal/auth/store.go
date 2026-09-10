package auth

// Seluruh query yang menyentuh tabel admin_users & vendor_users.
// Handler tidak menulis SQL sendiri supaya bentuk datanya konsisten.

import (
	"crypto/subtle"
	"database/sql"
	"errors"
	"strconv"
	"strings"
	"time"

	"backend/internal/database"
	"backend/internal/model"
)

// Error yang dibedakan supaya handler bisa memberi pesan yang tepat.
var (
	ErrNotFound         = errors.New("akun tidak ditemukan")
	ErrCodeInvalid      = errors.New("kode aktivasi salah")
	ErrCodeExpired      = errors.New("kode aktivasi kedaluwarsa")
	ErrTooManyAttempts  = errors.New("terlalu banyak percobaan kode")
	ErrAlreadyVerified  = errors.New("akun sudah aktif")
)

// maxVerifyAttempts membatasi percobaan kode sebelum kodenya dihanguskan dan
// pengguna harus minta kode baru.
const maxVerifyAttempts = 5

// ================= Akun staf =================

type staffCredentials struct {
	PasswordHash string
	Role         string
	Active       bool
}

// StaffEmailsByRole mengembalikan alamat email tiap role yang punya akun.
// Role tanpa alamat tidak masuk hasil — pemanggilnya cukup melewatinya.
func StaffEmailsByRole() (map[string]string, error) {
	rows, err := database.DB.Query(
		`SELECT role, email FROM admin_users WHERE email <> '' ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := map[string]string{}
	for rows.Next() {
		var role, email string
		if err := rows.Scan(&role, &email); err != nil {
			return nil, err
		}
		out[role] = email
	}
	return out, rows.Err()
}

func findStaff(username string) (staffCredentials, error) {
	var s staffCredentials
	err := database.DB.QueryRow(
		`SELECT password_hash, role, active FROM admin_users WHERE username = $1`, username,
	).Scan(&s.PasswordHash, &s.Role, &s.Active)
	if errors.Is(err, sql.ErrNoRows) {
		return s, ErrNotFound
	}
	return s, err
}

// ================= Akun supplier =================

// vendorAccount adalah bentuk internal (berisi hash & token) — tidak pernah
// dikirim ke klien. Yang dikirim adalah model.VendorUser.
type vendorAccount struct {
	ID            int
	Email         string
	Name          string
	Picture       string
	PasswordHash  string
	EmailVerified bool
	GoogleSub     sql.NullString
}

const vendorAccountColumns = `id, email, name, picture, password_hash, email_verified, google_sub`

func scanVendorAccount(row *sql.Row) (vendorAccount, error) {
	var a vendorAccount
	err := row.Scan(&a.ID, &a.Email, &a.Name, &a.Picture, &a.PasswordHash, &a.EmailVerified, &a.GoogleSub)
	if errors.Is(err, sql.ErrNoRows) {
		return a, ErrNotFound
	}
	return a, err
}

func findVendorByEmail(email string) (vendorAccount, error) {
	return scanVendorAccount(database.DB.QueryRow(
		`SELECT `+vendorAccountColumns+` FROM vendor_users WHERE email = $1`, normalizeEmail(email)))
}

func findVendorByID(id int) (vendorAccount, error) {
	return scanVendorAccount(database.DB.QueryRow(
		`SELECT ` + vendorAccountColumns + ` FROM vendor_users WHERE id = $1`, id))
}

// createVendorAccount mendaftarkan akun email + password baru.
func createVendorAccount(email, name, passwordHash, verifyToken string, verified bool, ttl time.Duration) (int, error) {
	var id int
	err := database.DB.QueryRow(`
		INSERT INTO vendor_users (email, name, password_hash, email_verified, verify_token, verify_expires_at)
		VALUES ($1, $2, $3, $4, NULLIF($5, ''), CASE WHEN $5 = '' THEN NULL ELSE now() + $6::interval END)
		RETURNING id`,
		normalizeEmail(email), name, passwordHash, verified, verifyToken, intervalOf(ttl),
	).Scan(&id)
	return id, err
}

// setVerificationCode menyimpan kode aktivasi baru dan mengulang hitungan
// percobaan dari nol (dipakai saat pendaftaran dan saat kirim ulang kode).
func setVerificationCode(userID int, code string, ttl time.Duration) error {
	_, err := database.DB.Exec(`UPDATE vendor_users
		SET verify_token = $1, verify_expires_at = now() + $2::interval, verify_attempts = 0
		WHERE id = $3`, code, intervalOf(ttl), userID)
	return err
}

// verifyCode memeriksa kode aktivasi milik sebuah email.
//
// Kode yang salah menaikkan hitungan percobaan; setelah maxVerifyAttempts kali,
// kodenya dihanguskan sehingga pengguna wajib minta kode baru. Ini yang menjaga
// kode 6 digit tetap aman dari penebakan.
func verifyCode(email, code string) (vendorAccount, error) {
	account, err := findVendorByEmail(email)
	if err != nil {
		return vendorAccount{}, err
	}
	if account.EmailVerified {
		return account, ErrAlreadyVerified
	}

	var storedCode sql.NullString
	var expiresAt sql.NullTime
	var attempts int
	if err := database.DB.QueryRow(
		`SELECT verify_token, verify_expires_at, verify_attempts FROM vendor_users WHERE id = $1`,
		account.ID).Scan(&storedCode, &expiresAt, &attempts); err != nil {
		return vendorAccount{}, err
	}

	if !storedCode.Valid || storedCode.String == "" {
		return vendorAccount{}, ErrCodeExpired
	}
	if attempts >= maxVerifyAttempts {
		return vendorAccount{}, ErrTooManyAttempts
	}
	if !expiresAt.Valid || expiresAt.Time.Before(time.Now()) {
		return vendorAccount{}, ErrCodeExpired
	}

	if subtle.ConstantTimeCompare([]byte(storedCode.String), []byte(code)) != 1 {
		if _, err := database.DB.Exec(
			`UPDATE vendor_users SET verify_attempts = verify_attempts + 1 WHERE id = $1`,
			account.ID); err != nil {
			return vendorAccount{}, err
		}
		if attempts+1 >= maxVerifyAttempts {
			// Hanguskan kodenya sekalian supaya tidak bisa dicoba lagi.
			_, _ = database.DB.Exec(
				`UPDATE vendor_users SET verify_token = NULL, verify_expires_at = NULL WHERE id = $1`,
				account.ID)
			return vendorAccount{}, ErrTooManyAttempts
		}
		return vendorAccount{}, ErrCodeInvalid
	}

	if _, err := database.DB.Exec(`UPDATE vendor_users
		SET email_verified = TRUE, verify_token = NULL, verify_expires_at = NULL, verify_attempts = 0
		WHERE id = $1`, account.ID); err != nil {
		return vendorAccount{}, err
	}

	account.EmailVerified = true
	return account, nil
}

// remainingVerifyAttempts dipakai untuk memberi tahu sisa kesempatan pada pesan error.
func remainingVerifyAttempts(userID int) int {
	var attempts int
	if err := database.DB.QueryRow(
		`SELECT verify_attempts FROM vendor_users WHERE id = $1`, userID).Scan(&attempts); err != nil {
		return 0
	}
	remaining := maxVerifyAttempts - attempts
	if remaining < 0 {
		return 0
	}
	return remaining
}

func setResetToken(userID int, token string, ttl time.Duration) error {
	_, err := database.DB.Exec(
		`UPDATE vendor_users SET reset_token = $1, reset_expires_at = now() + $2::interval WHERE id = $3`,
		token, intervalOf(ttl), userID)
	return err
}

// consumeResetToken mengganti password dan menghanguskan token reset.
// Sekalian menandai email terverifikasi: pemilik token terbukti bisa membuka inbox-nya.
func consumeResetToken(token, passwordHash string) (vendorAccount, error) {
	var id int
	err := database.DB.QueryRow(`
		UPDATE vendor_users
		SET password_hash = $2, reset_token = NULL, reset_expires_at = NULL, email_verified = TRUE
		WHERE reset_token = $1 AND reset_expires_at > now()
		RETURNING id`, token, passwordHash).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return vendorAccount{}, ErrNotFound
	}
	if err != nil {
		return vendorAccount{}, err
	}
	return findVendorByID(id)
}

func touchLastLogin(userID int) {
	_, _ = database.DB.Exec(`UPDATE vendor_users SET last_login_at = now() WHERE id = $1`, userID)
}

// linkGoogleAccount menautkan (atau membuat) akun supplier dari profil Google.
//
// Pencocokan dilakukan berdasarkan google_sub — identitas permanen dari Google —
// dengan fallback ke email supaya supplier yang sudah punya akun email+password
// tidak berakhir dengan dua akun terpisah. Login lewat Google sekaligus
// menandai email terverifikasi.
func linkGoogleAccount(googleSub, email, name, picture string) (int, error) {
	email = normalizeEmail(email)

	var id int
	err := database.DB.QueryRow(`
		INSERT INTO vendor_users (google_sub, email, name, picture, email_verified, last_login_at)
		VALUES ($1, $2, $3, $4, TRUE, now())
		ON CONFLICT (google_sub) DO UPDATE
			SET email = EXCLUDED.email,
			    name = COALESCE(NULLIF(EXCLUDED.name, ''), vendor_users.name),
			    picture = EXCLUDED.picture,
			    email_verified = TRUE,
			    last_login_at = now()
		RETURNING id`, googleSub, email, name, picture).Scan(&id)
	if err == nil {
		return id, nil
	}

	// Email sudah terdaftar dengan google_sub berbeda (atau tanpa google_sub):
	// tautkan identitas Google ke akun yang sudah ada.
	if e := database.DB.QueryRow(`
		UPDATE vendor_users
		SET google_sub = $1,
		    name = COALESCE(NULLIF(name, ''), $2),
		    picture = $3,
		    email_verified = TRUE,
		    last_login_at = now()
		WHERE email = $4
		RETURNING id`, googleSub, name, picture, email).Scan(&id); e == nil {
		return id, nil
	}
	return 0, err
}

// profileOf menyusun bentuk yang aman dikirim ke klien.
func profileOf(a vendorAccount) model.VendorUser {
	return model.VendorUser{
		ID:            a.ID,
		Email:         a.Email,
		Name:          a.Name,
		Picture:       a.Picture,
		EmailVerified: a.EmailVerified,
		HasPassword:   a.PasswordHash != "",
		HasGoogle:     a.GoogleSub.Valid && a.GoogleSub.String != "",
	}
}

func normalizeEmail(email string) string {
	return strings.ToLower(strings.TrimSpace(email))
}

// intervalOf memformat durasi menjadi interval Postgres, mis. "1440 minutes".
// Dipakai lewat parameter ($n::interval), bukan string concat, jadi aman dari injeksi.
func intervalOf(d time.Duration) string {
	minutes := int(d.Minutes())
	if minutes < 1 {
		minutes = 1
	}
	return strconv.Itoa(minutes) + " minutes"
}
