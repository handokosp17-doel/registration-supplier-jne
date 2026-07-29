package auth

// Seluruh query yang menyentuh tabel admin_users & vendor_users.
// Handler tidak menulis SQL sendiri supaya bentuk datanya konsisten.

import (
	"database/sql"
	"errors"
	"strconv"
	"strings"
	"time"

	"backend/internal/database"
	"backend/internal/model"
)

// ErrNotFound dipakai untuk membedakan "akun tidak ada" dari error database.
var ErrNotFound = errors.New("akun tidak ditemukan")

// ================= Akun staf =================

type staffCredentials struct {
	PasswordHash string
	Role         string
}

func findStaff(username string) (staffCredentials, error) {
	var s staffCredentials
	err := database.DB.QueryRow(
		`SELECT password_hash, role FROM admin_users WHERE username = $1`, username,
	).Scan(&s.PasswordHash, &s.Role)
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

// setVerificationToken memperbarui token verifikasi (dipakai saat kirim ulang).
func setVerificationToken(userID int, token string, ttl time.Duration) error {
	_, err := database.DB.Exec(
		`UPDATE vendor_users SET verify_token = $1, verify_expires_at = now() + $2::interval WHERE id = $3`,
		token, intervalOf(ttl), userID)
	return err
}

// consumeVerificationToken menandai email terverifikasi dan menghanguskan token.
// Mengembalikan akun yang bersangkutan.
func consumeVerificationToken(token string) (vendorAccount, error) {
	var id int
	err := database.DB.QueryRow(`
		UPDATE vendor_users
		SET email_verified = TRUE, verify_token = NULL, verify_expires_at = NULL
		WHERE verify_token = $1 AND verify_expires_at > now()
		RETURNING id`, token).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return vendorAccount{}, ErrNotFound
	}
	if err != nil {
		return vendorAccount{}, err
	}
	return findVendorByID(id)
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
