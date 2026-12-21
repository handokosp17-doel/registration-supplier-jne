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

	"golang.org/x/crypto/bcrypt"

	"backend/internal/database"
	"backend/internal/model"
	"backend/internal/workflow"
)

// Error yang dibedakan supaya handler bisa memberi pesan yang tepat.
var (
	ErrNotFound        = errors.New("akun tidak ditemukan")
	ErrCodeInvalid     = errors.New("kode aktivasi salah")
	ErrCodeExpired     = errors.New("kode aktivasi kedaluwarsa")
	ErrTooManyAttempts = errors.New("terlalu banyak percobaan kode")
	ErrAlreadyVerified = errors.New("akun sudah aktif")
	ErrSamePassword    = errors.New("password baru sama dengan yang lama")
	ErrWrongPassword   = errors.New("password lama salah")
)

// maxVerifyAttempts membatasi percobaan kode sebelum kodenya dihanguskan dan
// pengguna harus minta kode baru.
const maxVerifyAttempts = 5

// ================= Akun staf =================

type staffCredentials struct {
	// Username = ejaan yang tersimpan. Login mencocokkannya tanpa membedakan
	// huruf besar-kecil, tetapi token dan pemeriksaan sesi memakai ejaan ini.
	Username           string
	PasswordHash       string
	Role               string
	Active             bool
	Activated          bool
	MustChangePassword bool
}

// StaffEmailsByRole mengembalikan satu alamat email per TIM (procurement,
// tax, treasury) dan untuk admin. Role tanpa alamat tidak masuk hasil —
// pemanggilnya cukup melewatinya.
//
// Kuncinya tim, bukan role akun: ringkasan harian dan pengingat dikirim ke
// tim. Bila tim punya beberapa akun, akun PIC bawaan (role = nama tim)
// didahulukan, lalu akun yang paling lama.
func StaffEmailsByRole() (map[string]string, error) {
	accounts, err := StaffAccountsWithEmail()
	if err != nil {
		return nil, err
	}
	out := map[string]string{}
	for _, a := range accounts {
		key := a.Role
		if d := workflow.DepartmentOf(a.Role); d != "" {
			key = d
		}
		if _, ok := out[key]; !ok || a.Role == key {
			out[key] = a.Email
		}
	}
	return out, nil
}

// PICEmailsByDepartment mengembalikan alamat email SEMUA akun PIC per tim
// (procurement, tax, treasury) — UAT 2026-11-26: ringkasan harian dan kabar
// "dokumen vendor input internal sudah lengkap" dikirim ke setiap PIC, bukan
// satu alamat per tim. Head Department dan superadmin tidak termasuk.
//
// Tim yang belum punya PIC beralamat email jatuh ke alamat tim dari
// StaffEmailsByRole, supaya kabarnya tidak hilang tanpa penerima.
func PICEmailsByDepartment() (map[string][]string, error) {
	accounts, err := StaffAccountsWithEmail()
	if err != nil {
		return nil, err
	}
	out := map[string][]string{}
	seen := map[string]bool{}
	for _, a := range accounts {
		dept := workflow.DepartmentOf(a.Role)
		if dept == "" || !isPICRole(a.Role) {
			continue
		}
		key := dept + "|" + strings.ToLower(a.Email)
		if seen[key] {
			continue
		}
		seen[key] = true
		out[dept] = append(out[dept], a.Email)
	}
	team, err := StaffEmailsByRole()
	if err != nil {
		return nil, err
	}
	for dept, to := range team {
		if len(out[dept]) == 0 && to != "" && workflow.RoleIndex(dept) >= 0 {
			out[dept] = []string{to}
		}
	}
	return out, nil
}

// isPICRole: role bertingkat PIC. Role lama yang tidak terdaftar tetapi
// bernama sama dengan timnya juga dianggap PIC (akun bawaan sebelum tabel
// role ada).
func isPICRole(role string) bool {
	if d, ok := workflow.RoleDefOf(role); ok {
		return d.Level == workflow.LevelPIC
	}
	return workflow.RoleIndex(role) >= 0
}

// StaffAccount = akun staf aktif yang punya alamat email.
type StaffAccount struct {
	Username, Role, Email string
}

// StaffAccountsWithEmail mengembalikan akun staf aktif yang beralamat email,
// urut dari yang paling lama.
func StaffAccountsWithEmail() ([]StaffAccount, error) {
	rows, err := database.DB.Query(
		`SELECT username, role, email FROM admin_users WHERE email <> '' AND active ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []StaffAccount{}
	for rows.Next() {
		var a StaffAccount
		if err := rows.Scan(&a.Username, &a.Role, &a.Email); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

// findStaff mencari akun staf tanpa membedakan huruf besar-kecil. Username
// baru selalu disimpan huruf kecil; akun lama yang ejaannya kebetulan bertabrakan
// mendahulukan yang ejaannya persis sama dengan yang diketik.
func findStaff(username string) (staffCredentials, error) {
	var s staffCredentials
	err := database.DB.QueryRow(
		`SELECT username, password_hash, role, active, activated, must_change_password
		   FROM admin_users WHERE lower(username) = lower($1)
		  ORDER BY username = $1 DESC LIMIT 1`, username,
	).Scan(&s.Username, &s.PasswordHash, &s.Role, &s.Active, &s.Activated, &s.MustChangePassword)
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
	PasswordHash  string
	EmailVerified bool
	// MustChangePassword: passwordnya bukan pilihan pemiliknya — ia dibuatkan
	// acak oleh tim internal dan pernah melewati inbox dalam bentuk terbaca.
	// Selama tanda ini menyala, tokennya hanya berlaku untuk mengganti password.
	MustChangePassword bool
}

const vendorAccountColumns = `id, email, name, password_hash, email_verified, must_change_password`

func scanVendorAccount(row *sql.Row) (vendorAccount, error) {
	var a vendorAccount
	err := row.Scan(&a.ID, &a.Email, &a.Name, &a.PasswordHash, &a.EmailVerified, &a.MustChangePassword)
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
		`SELECT `+vendorAccountColumns+` FROM vendor_users WHERE id = $1`, id))
}

// createVendorAccount mendaftarkan akun email + password baru.
func createVendorAccount(email, name, passwordHash, verifyToken string, verified bool, ttl time.Duration) (int, error) {
	var id int
	// verify_sent_at ikut diisi bila kode dikirim: jeda kirim ulang berlaku
	// sejak kode PERTAMA, bukan baru sejak kode kedua. Tanpa ini, layar
	// menghitung mundur sementara server tetap menerima permintaan kode baru.
	err := database.DB.QueryRow(`
		INSERT INTO vendor_users (email, name, password_hash, email_verified, verify_token, verify_expires_at, verify_sent_at)
		VALUES ($1, $2, $3, $4, NULLIF($5, ''),
		        CASE WHEN $5 = '' THEN NULL ELSE now() + $6::interval END,
		        CASE WHEN $5 = '' THEN NULL ELSE now() END)
		RETURNING id`,
		normalizeEmail(email), name, passwordHash, verified, verifyToken, intervalOf(ttl),
	).Scan(&id)
	return id, err
}

// setVerificationCode menyimpan kode aktivasi baru dan mengulang hitungan
// percobaan dari nol (dipakai saat pendaftaran dan saat kirim ulang kode).
func setVerificationCode(userID int, code string, ttl time.Duration) error {
	_, err := database.DB.Exec(`UPDATE vendor_users
		SET verify_token = $1, verify_expires_at = now() + $2::interval,
		    verify_attempts = 0, verify_sent_at = now()
		WHERE id = $3`, code, intervalOf(ttl), userID)
	return err
}

// resendCooldownLeft menjawab berapa lama lagi sebelum akun ini boleh minta
// kode baru. Nol berarti boleh sekarang.
//
// Jumlah pengiriman TIDAK dibatasi — yang dibatasi hanya jedanya. Kode hanya
// berumur beberapa menit dan hangus setelah lima kali salah, jadi meminta yang
// baru adalah hal yang wajar; yang perlu dicegah cuma satu alamat email
// dibanjiri berkali-kali dalam semenit.
//
// Dihitung dari kolom di database, bukan dari ingatan proses: backend yang
// restart tidak boleh menghapus jeda yang sedang berjalan, dan dua instance
// tidak boleh punya hitungan sendiri-sendiri.
func resendCooldownLeft(userID int, cooldown time.Duration) (time.Duration, error) {
	var sisa sql.NullFloat64
	err := database.DB.QueryRow(`
		SELECT EXTRACT(EPOCH FROM (verify_sent_at + $2::interval - now()))
		FROM vendor_users WHERE id = $1`, userID, intervalOf(cooldown)).Scan(&sisa)
	if err != nil {
		return 0, err
	}
	// NULL = belum pernah dikirim sama sekali (akun lama, atau kolomnya baru
	// ditambahkan). Tidak ada jeda yang perlu ditunggu.
	if !sisa.Valid || sisa.Float64 <= 0 {
		return 0, nil
	}
	return time.Duration(sisa.Float64 * float64(time.Second)), nil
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

	// Setiap jalur gagal di bawah ini mengembalikan AKUN-nya, bukan struct
	// kosong.
	//
	// Pemanggilnya memakai akun itu untuk menyusun pesan — "sisa 4 kesempatan"
	// dibaca dari barisnya. Struct kosong berarti id 0, tidak ada baris dengan
	// id itu, dan hitungannya jatuh ke nol: percobaan salah yang PERTAMA pun
	// mengaku "sisa 0 kesempatan", dan pengguna mengira kodenya sudah hangus
	// padahal masih ada empat kesempatan lagi.
	// Jatah percobaan diperiksa SEBELUM kodenya: kode yang hangus karena salah
	// lima kali juga dikosongkan, dan memeriksa kode lebih dulu membuat orang
	// yang lalu mengetik kode yang benar dibilang "kedaluwarsa", padahal
	// sebabnya salah terlalu banyak kali. Kirim ulang mengembalikan hitungannya
	// ke nol, jadi kode baru tidak ikut tertahan di sini.
	if attempts >= maxVerifyAttempts {
		return account, ErrTooManyAttempts
	}
	if !storedCode.Valid || storedCode.String == "" {
		return account, ErrCodeExpired
	}
	if !expiresAt.Valid || expiresAt.Time.Before(time.Now()) {
		return account, ErrCodeExpired
	}

	if subtle.ConstantTimeCompare([]byte(storedCode.String), []byte(code)) != 1 {
		if _, err := database.DB.Exec(
			`UPDATE vendor_users SET verify_attempts = verify_attempts + 1 WHERE id = $1`,
			account.ID); err != nil {
			return account, err
		}
		if attempts+1 >= maxVerifyAttempts {
			// Hanguskan kodenya sekalian supaya tidak bisa dicoba lagi.
			_, _ = database.DB.Exec(
				`UPDATE vendor_users SET verify_token = NULL, verify_expires_at = NULL WHERE id = $1`,
				account.ID)
			return account, ErrTooManyAttempts
		}
		return account, ErrCodeInvalid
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
// remainingVerifyAttempts menjawab berapa kali lagi kode boleh dicoba.
//
// -1 berarti TIDAK DIKETAHUI, bukan nol. Barisnya gagal dibaca adalah keadaan
// yang berbeda dari jatah yang habis, dan menjawab nol pada keduanya membuat
// kegagalan baca terbaca sebagai "kode Anda sudah hangus" — kalimat yang
// membuat orang berhenti mencoba padahal kodenya masih hidup. Pemanggilnya
// yang memutuskan cara menyebut ketidaktahuan itu.
func remainingVerifyAttempts(userID int) int {
	var attempts int
	if err := database.DB.QueryRow(
		`SELECT verify_attempts FROM vendor_users WHERE id = $1`, userID).Scan(&attempts); err != nil {
		return -1
	}
	remaining := maxVerifyAttempts - attempts
	if remaining < 0 {
		return 0
	}
	return remaining
}

func setResetToken(userID int, token string, ttl time.Duration) error {
	_, err := database.DB.Exec(
		`UPDATE vendor_users
		    SET reset_token = $1, reset_expires_at = now() + $2::interval, reset_sent_at = now()
		  WHERE id = $3`,
		token, intervalOf(ttl), userID)
	return err
}

// resetCooldownLeft menjawab berapa lama lagi sebelum akun ini boleh dikirimi
// tautan reset baru. Nol berarti boleh sekarang.
//
// Dihitung dari database, sama seperti jeda kode aktivasi: restart backend
// tidak boleh menghapus jeda yang sedang berjalan.
func resetCooldownLeft(userID int, cooldown time.Duration) (time.Duration, error) {
	var sisa sql.NullFloat64
	err := database.DB.QueryRow(`
		SELECT EXTRACT(EPOCH FROM (reset_sent_at + $2::interval - now()))
		FROM vendor_users WHERE id = $1`, userID, intervalOf(cooldown)).Scan(&sisa)
	if err != nil {
		return 0, err
	}
	if !sisa.Valid || sisa.Float64 <= 0 {
		return 0, nil
	}
	return time.Duration(sisa.Float64 * float64(time.Second)), nil
}

// vendorSessionValid memeriksa ulang akun di balik sebuah sesi supplier.
//
// Token supplier tidak disimpan di server, jadi tanpa pemeriksaan ini token
// yang sudah terbit tetap berlaku sampai kedaluwarsa (12 jam) walaupun
// passwordnya sudah diganti karena dicurigai bocor, atau akunnya dihapus.
// sessions_valid_after diisi saat password diganti atau direset; token yang
// terbit sebelum itu ditolak.
//
// Sekaligus membaca must_change_password, supaya satu permintaan cukup satu
// query.
func vendorSessionValid(userID int, iat int64) (mustChange bool, ok bool, err error) {
	if userID == 0 {
		return false, false, nil
	}
	var validAfter int64
	err = database.DB.QueryRow(`
		SELECT must_change_password,
		       COALESCE(FLOOR(EXTRACT(EPOCH FROM sessions_valid_after)), 0)::bigint
		  FROM vendor_users WHERE id = $1`, userID).Scan(&mustChange, &validAfter)
	if errors.Is(err, sql.ErrNoRows) {
		return false, false, nil
	}
	if err != nil {
		return false, false, err
	}
	if iat < validAfter {
		return false, false, nil
	}
	return mustChange, true, nil
}

// consumeResetToken mengganti password dan menghanguskan token reset.
// Sekalian menandai email terverifikasi: pemilik token terbukti bisa membuka inbox-nya.
// findByResetToken membaca akun pemilik sebuah tautan reset yang masih berlaku.
//
// Dipakai dua kali: sekali untuk menampilkan email pemiliknya di halaman reset,
// dan sekali lagi saat menyimpan — untuk membandingkan password barunya dengan
// yang lama.
func findByResetToken(token string) (vendorAccount, error) {
	row := database.DB.QueryRow(
		`SELECT `+vendorAccountColumns+` FROM vendor_users
		 WHERE reset_token = $1 AND reset_expires_at > now()`, token)
	return scanVendorAccount(row)
}

// consumeResetToken memasang password baru dan menghanguskan tautannya.
//
// Password barunya dibandingkan dulu dengan yang lama. Mengizinkan keduanya
// sama membuat seluruh alur ini tidak berarti apa-apa: orang yang mereset
// karena curiga passwordnya bocor akan mengetik password yang sama, menerima
// layar "berhasil", dan pulang dengan keyakinan bahwa ia sudah menggantinya.
//
// Perbandingannya memakai bcrypt, bukan menyamakan hash: dua hash dari kata
// yang sama tidak pernah identik karena salt-nya berbeda tiap kali.
func consumeResetToken(token, newPassword string) (vendorAccount, error) {
	account, err := findByResetToken(token)
	if err != nil {
		return vendorAccount{}, err
	}
	if account.PasswordHash != "" &&
		bcrypt.CompareHashAndPassword([]byte(account.PasswordHash), []byte(newPassword)) == nil {
		return vendorAccount{}, ErrSamePassword
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(newPassword), bcrypt.DefaultCost)
	if err != nil {
		return vendorAccount{}, err
	}

	// Tautannya dihanguskan dalam statement yang sama dengan pemasangan
	// passwordnya. Dua statement terpisah membuka celah dua permintaan yang
	// datang bersamaan sama-sama lolos dengan tautan yang sama.
	//
	// Di statement yang sama juga:
	//   - must_change_password padam. Password ini dipilih pemiliknya sendiri,
	//     jadi akun yang dibuatkan tim tidak boleh lagi digiring ke layar
	//     "Password Sementara" untuk password sementara yang sudah tidak ada.
	//   - sessions_valid_after diisi, sehingga semua sesi yang terbit sebelum
	//     reset berakhir. Orang yang mereset karena curiga akunnya dipakai
	//     orang lain harus benar-benar mengeluarkan orang itu.
	var id int
	err = database.DB.QueryRow(`
		UPDATE vendor_users
		SET password_hash = $2, reset_token = NULL, reset_expires_at = NULL, email_verified = TRUE,
		    must_change_password = FALSE, sessions_valid_after = now()
		WHERE reset_token = $1 AND reset_expires_at > now()
		RETURNING id`, token, string(hash)).Scan(&id)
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

// profileOf menyusun bentuk yang aman dikirim ke klien.
func profileOf(a vendorAccount) model.VendorUser {
	return model.VendorUser{
		ID:            a.ID,
		Email:         a.Email,
		Name:          a.Name,
		EmailVerified: a.EmailVerified,
		HasPassword:   a.PasswordHash != "",

		MustChangePassword: a.MustChangePassword,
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

// revokeStaffSessions / revokeVendorSessions mencabut semua sesi yang sudah
// terbit untuk akun itu (dipakai Logout).
func revokeStaffSessions(username string) error {
	_, err := database.DB.Exec(
		`UPDATE admin_users SET sessions_valid_after = now() WHERE username = $1`, username)
	return err
}

func revokeVendorSessions(userID int) error {
	_, err := database.DB.Exec(
		`UPDATE vendor_users SET sessions_valid_after = now() WHERE id = $1`, userID)
	return err
}
