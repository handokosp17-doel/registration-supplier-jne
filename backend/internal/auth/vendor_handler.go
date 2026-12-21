package auth

// Pendaftaran & login akun supplier dengan email + password.
//
// Alurnya:
//   POST /api/auth/vendor/register  → buat akun, kirim kode aktivasi 6 digit
//   POST /api/auth/vendor/verify    → masukkan kode, akun aktif (tanpa token)
//   POST /api/auth/vendor/login     → masuk (ditolak bila akun belum aktif)
//   POST /api/auth/vendor/resend    → kirim ulang kode aktivasi
//   POST /api/auth/vendor/forgot    → minta tautan reset password
//   POST /api/auth/vendor/reset     → pasang password baru
//
// Soal "apakah email ini terdaftar": pendaftaran, aktivasi, dan kirim ulang kode
// SENGAJA menjawabnya terang-terangan. Pendaftar perlu tahu emailnya sudah
// dipakai, dan orang yang salah ketik di layar aktivasi perlu tahu sebabnya.
// Penebakan massal ditahan oleh pembatas percobaan (throttle.go).
//
// Yang tetap netral:
//   - login: email tak terdaftar dan password salah mendapat pesan yang sama,
//     supaya layar masuk tidak bisa dipakai menebak password sekaligus email;
//   - lupa password: jawabannya sama untuk email terdaftar maupun tidak, dan
//     kalimatnya diawali "Jika email ini terdaftar" supaya tidak berbohong
//     kepada yang emailnya memang belum terdaftar.

import (
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"log"
	"math/big"
	"net/mail"
	"strings"
	"time"
	"unicode"

	"github.com/gin-gonic/gin"
	"golang.org/x/crypto/bcrypt"

	"backend/internal/config"
	"backend/internal/httpx"
	"backend/internal/mailer"
)

// pesan netral: dipakai baik saat email tidak terdaftar maupun password salah.
const msgWrongCredentials = "Email atau password salah"

// ================= Pendaftaran =================

type registerInput struct {
	Name     string `json:"name"`
	Email    string `json:"email" binding:"required"`
	Password string `json:"password" binding:"required"`
}

// POST /api/auth/vendor/register
func VendorRegister(c *gin.Context) {
	var in registerInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Email dan password wajib diisi")
		return
	}
	httpx.AuditActor(c, strings.ToLower(strings.TrimSpace(in.Email)))

	email := normalizeEmail(in.Email)
	name := strings.TrimSpace(in.Name)

	if err := validateEmail(email); err != nil {
		httpx.BadRequest(c, err.Error())
		return
	}
	if err := validatePassword(in.Password); err != nil {
		httpx.BadRequest(c, err.Error())
		return
	}
	if len(name) > 120 {
		httpx.BadRequest(c, "Nama terlalu panjang (maksimal 120 karakter)")
		return
	}

	cfg := config.Get()
	needVerification := cfg.VendorAccount.RequireVerification

	// Email sudah terdaftar: beri tahu langsung supaya pendaftar tidak menunggu
	// email yang tidak akan pernah datang.
	if existing, err := findVendorByEmail(email); err == nil {
		respondEmailTaken(c, existing)
		return
	} else if !errors.Is(err, ErrNotFound) {
		httpx.Internal(c, "auth.VendorRegister/find", err)
		return
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(in.Password), bcrypt.DefaultCost)
	if err != nil {
		httpx.Internal(c, "auth.VendorRegister/hash", err)
		return
	}

	code := ""
	if needVerification {
		code = randomCode()
	}

	userID, err := createVendorAccount(email, name, string(hash), code, !needVerification,
		cfg.VendorAccount.VerificationTTL)
	if err != nil {
		httpx.Internal(c, "auth.VendorRegister/create", err)
		return
	}
	log.Printf("akun supplier dibuat: %s (id=%d, verifikasi=%v)", email, userID, needVerification)

	if needVerification {
		mailer.VerifyEmail(email, name, code)
	}

	// Pendaftaran tidak pernah langsung menerbitkan token: setelah akun aktif,
	// pengguna masuk sendiri dengan email dan passwordnya. Alurnya jadi satu
	// arah dan tidak membingungkan.
	httpx.Created(c, registrationResponse(needVerification, email))
}

func registrationResponse(needVerification bool, email string) gin.H {
	if needVerification {
		return gin.H{
			"verification_required": true,
			"email":                 email,
			"message": "Pendaftaran diterima. Kami mengirim kode aktivasi 6 digit ke " + email +
				". Masukkan kodenya untuk mengaktifkan akun.",
		}
	}
	return gin.H{
		"verification_required": false,
		"email":                 email,
		"message":               "Pendaftaran berhasil. Silakan masuk dengan email dan password Anda.",
	}
}

// respondEmailTaken memberi tahu bahwa email sudah dipakai, beserta saran
// langkah berikutnya sesuai kondisi akunnya.
//
// Field "action" dipakai frontend untuk menampilkan tombol yang tepat:
//
//	login             — akun aktif, tinggal masuk
//	verify            — akun ada tapi belum aktif, tawarkan kirim ulang aktivasi
//	reset             — akun belum punya password, arahkan ke "Lupa password"
//
// Catatan: membalas apa adanya berarti orang lain bisa menguji apakah sebuah
// email terdaftar di sistem ini. Itu konsekuensi yang diterima demi kejelasan
// buat pendaftar; pembatasan percobaan tetap berlaku lewat throttle login.
func respondEmailTaken(c *gin.Context, existing vendorAccount) {
	switch {
	case !existing.EmailVerified:
		httpx.ConflictWith(c,
			"Email ini sudah terdaftar tetapi akunnya belum diaktifkan. "+
				"Masukkan kode aktivasi dari email Anda, atau minta kode baru.",
			gin.H{"action": "verify", "email": existing.Email})

	// Akun lama dari login Google (fitur yang sudah dihapus) tidak punya
	// password; pemiliknya membuatnya lewat "Lupa password".
	case existing.PasswordHash == "":
		httpx.ConflictWith(c,
			"Email ini sudah terdaftar tetapi belum punya password. "+
				"Gunakan \"Lupa password\" untuk membuat password.",
			gin.H{"action": "reset", "email": existing.Email})

	default:
		httpx.ConflictWith(c,
			"Email ini sudah terdaftar. Silakan masuk, atau gunakan \"Lupa password\" "+
				"bila Anda lupa passwordnya.",
			gin.H{"action": "login", "email": existing.Email})
	}
}

// ================= Verifikasi akun dengan kode =================

type verifyCodeInput struct {
	Email string `json:"email" binding:"required"`
	Code  string `json:"code" binding:"required"`
}

// POST /api/auth/vendor/verify — aktifkan akun dengan kode 6 digit dari email.
//
// Sengaja TIDAK menerbitkan token: setelah akun aktif, pengguna masuk sendiri
// dengan email dan passwordnya. Jadi tidak ada jalan masuk yang melewati
// halaman login, dan kode di email tidak bisa dipakai orang lain untuk ikut
// masuk seandainya emailnya diteruskan.
func VendorVerifyCode(c *gin.Context) {
	var in verifyCodeInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Email dan kode aktivasi wajib diisi")
		return
	}
	httpx.AuditActor(c, strings.ToLower(strings.TrimSpace(in.Email)))

	email := normalizeEmail(in.Email)
	code := normalizeCode(in.Code)
	ip := c.ClientIP()

	if len(code) != verificationCodeLength {
		httpx.BadRequest(c, fmt.Sprintf("Kode aktivasi terdiri dari %d angka", verificationCodeLength))
		return
	}
	if wait := BlockedFor(ip, "verify:"+email); wait > 0 {
		httpx.TooManyRequests(c, fmt.Sprintf(
			"Terlalu banyak percobaan. Coba lagi dalam %d menit.", int(wait.Minutes())+1))
		return
	}

	account, err := verifyCode(email, code)
	if err != nil {
		handleVerifyError(c, ip, email, account, err)
		return
	}

	ClearFailures(ip, "verify:"+email)
	log.Printf("akun supplier aktif: %s (id=%d)", account.Email, account.ID)

	httpx.OK(c, gin.H{
		"verified": true,
		"email":    account.Email,
		"message":  "Akun Anda sudah aktif. Silakan masuk dengan email dan password Anda.",
	})
}

// handleVerifyError menerjemahkan kegagalan verifikasi menjadi pesan yang jelas,
// termasuk sisa kesempatan supaya pengguna tahu kapan harus minta kode baru.
func handleVerifyError(c *gin.Context, ip, email string, account vendorAccount, err error) {
	switch {
	case errors.Is(err, ErrAlreadyVerified):
		httpx.ConflictWith(c, "Akun ini sudah aktif. Silakan langsung masuk.",
			gin.H{"action": "login", "email": email})

	case errors.Is(err, ErrNotFound):
		RecordFailure(ip, "verify:"+email)
		httpx.NotFound(c, "Email ini belum terdaftar. Silakan daftar terlebih dahulu.")

	case errors.Is(err, ErrTooManyAttempts):
		httpx.ConflictWith(c, fmt.Sprintf(
			"Kode ini sudah tidak berlaku karena salah %d kali. Silakan minta kode baru.", maxVerifyAttempts),
			gin.H{"action": "resend", "email": email})

	case errors.Is(err, ErrCodeExpired):
		httpx.ConflictWith(c,
			"Kode aktivasi sudah kedaluwarsa. Silakan minta kode baru.",
			gin.H{"action": "resend", "email": email})

	case errors.Is(err, ErrCodeInvalid):
		RecordFailure(ip, "verify:"+email)
		// Sisa kesempatan hanya disebut bila memang terbaca. -1 berarti tidak
		// diketahui, dan menuliskannya sebagai angka akan mengarang.
		if remaining := remainingVerifyAttempts(account.ID); remaining >= 0 {
			httpx.BadRequest(c, fmt.Sprintf(
				"Kode aktivasi salah. Sisa %d kesempatan sebelum kode dihanguskan.", remaining))
			return
		}
		httpx.BadRequest(c, "Kode aktivasi salah. Silakan periksa kembali kode di email Anda.")

	default:
		httpx.Internal(c, "auth.VendorVerifyCode", err)
	}
}

type emailOnlyInput struct {
	Email string `json:"email" binding:"required"`
}

// POST /api/auth/vendor/resend — kirim ulang kode aktivasi.
func VendorResendVerification(c *gin.Context) {
	var in emailOnlyInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Email wajib diisi")
		return
	}
	httpx.AuditActor(c, strings.ToLower(strings.TrimSpace(in.Email)))

	account, err := findVendorByEmail(in.Email)
	if err != nil {
		httpx.NotFound(c, "Email ini belum terdaftar. Silakan daftar terlebih dahulu.")
		return
	}
	if account.EmailVerified {
		httpx.Conflict(c, "Akun ini sudah aktif. Silakan langsung masuk.")
		return
	}

	// Jeda antar pengiriman, ditegakkan di sini dan bukan hanya oleh tombol
	// yang dimatikan di layar.
	//
	// Endpoint ini tidak memerlukan sesi — cukup tahu sebuah alamat terdaftar —
	// jadi tombol yang mati tidak menghentikan siapa pun yang memanggilnya
	// langsung. Yang dibatasi hanya jedanya, bukan jumlahnya: kode hanya
	// berumur beberapa menit dan hangus setelah lima kali salah, jadi meminta
	// yang baru memang hal yang wajar.
	cfg := config.Get().VendorAccount
	sisa, err := resendCooldownLeft(account.ID, cfg.ResendCooldown)
	if err != nil {
		httpx.Internal(c, "auth.VendorResendVerification/cooldown", err)
		return
	}
	if sisa > 0 {
		detik := int(sisa.Seconds()) + 1
		httpx.TooManyRequestsWith(c, fmt.Sprintf(
			"Kode baru bisa diminta lagi dalam %d detik.", detik),
			gin.H{"retry_after": detik, "email": account.Email})
		return
	}

	code := randomCode()
	if err := setVerificationCode(account.ID, code, cfg.VerificationTTL); err != nil {
		httpx.Internal(c, "auth.VendorResendVerification", err)
		return
	}
	mailer.VerifyEmail(account.Email, account.Name, code)

	httpx.OK(c, gin.H{
		"email":       account.Email,
		"retry_after": int(cfg.ResendCooldown.Seconds()),
		"message":     "Kode aktivasi baru sudah dikirim ke " + account.Email + ". Silakan cek inbox Anda.",
	})
}

// ================= Login =================

type loginInput struct {
	Email    string `json:"email" binding:"required"`
	Password string `json:"password" binding:"required"`
}

// POST /api/auth/vendor/login
func VendorLogin(c *gin.Context) {
	var in loginInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Email dan password wajib diisi")
		return
	}
	httpx.AuditActor(c, strings.ToLower(strings.TrimSpace(in.Email)))

	email := normalizeEmail(in.Email)
	ip := c.ClientIP()

	if wait := BlockedFor(ip, email); wait > 0 {
		c.Header("Retry-After", fmt.Sprintf("%d", int(wait.Seconds())+1))
		httpx.TooManyRequests(c, fmt.Sprintf(
			"Terlalu banyak percobaan masuk. Coba lagi dalam %d menit, atau atur ulang password lewat \"Lupa password\".",
			int(wait.Minutes())+1))
		return
	}

	account, err := findVendorByEmail(email)
	if err != nil {
		if !errors.Is(err, ErrNotFound) {
			httpx.Internal(c, "auth.VendorLogin", err)
			return
		}
		_ = bcrypt.CompareHashAndPassword(dummyHash, []byte(in.Password))
		RecordFailure(ip, email)
		httpx.Unauthorized(c, msgWrongCredentials)
		return
	}

	// Akun lama dari login Google (fitur yang sudah dihapus) belum punya password.
	if account.PasswordHash == "" {
		RecordFailure(ip, email)
		httpx.Unauthorized(c,
			"Akun ini belum punya password. Gunakan \"Lupa password\" untuk membuat password.")
		return
	}

	if bcrypt.CompareHashAndPassword([]byte(account.PasswordHash), []byte(in.Password)) != nil {
		RecordFailure(ip, email)
		httpx.Unauthorized(c, msgWrongCredentials)
		return
	}

	if !account.EmailVerified {
		httpx.ConflictWith(c,
			"Akun Anda belum aktif. Masukkan kode aktivasi yang kami kirim ke email Anda.",
			gin.H{"action": "verify", "email": account.Email})
		return
	}

	ClearFailures(ip, email)
	touchLastLogin(account.ID)
	log.Printf("login supplier berhasil: %s (id=%d)", account.Email, account.ID)

	// Sesinya tetap diberikan — tanpa itu layar ganti password tidak punya
	// cara memanggil endpointnya. Yang dibatasi adalah apa yang boleh
	// dilakukan dengan sesi itu (lihat VendorPasswordGate), bukan apakah ia
	// terbit.
	setSession(c, KindVendor, IssueVendorToken(account.Email, account.ID))
	httpx.OK(c, gin.H{
		"email":                account.Email,
		"name":                 account.Name,
		"must_change_password": account.MustChangePassword,
	})
}

// ================= Ganti password sendiri =================

type changePasswordInput struct {
	CurrentPassword string `json:"current_password" binding:"required"`
	NewPassword     string `json:"new_password" binding:"required"`
}

// POST /api/vendor/password
func VendorChangePassword(c *gin.Context) {
	var in changePasswordInput
	// "Password saat ini", bukan "password lama": layar yang sama dipakai
	// akun buatan tim (labelnya "Password Sementara") dan akun biasa (labelnya
	// "Password Saat Ini"), dan pesannya harus cocok dengan keduanya.
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Password saat ini dan password baru wajib diisi")
		return
	}
	if err := validatePassword(in.NewPassword); err != nil {
		httpx.BadRequest(c, err.Error())
		return
	}

	err := ChangeOwnPassword(VendorID(c), in.CurrentPassword, in.NewPassword)
	switch {
	case errors.Is(err, ErrWrongPassword):
		httpx.BadRequest(c, "Password saat ini yang Anda masukkan salah.")
		return
	case errors.Is(err, ErrSamePassword):
		httpx.BadRequest(c, "Password baru harus berbeda dari password saat ini.")
		return
	case errors.Is(err, ErrNotFound):
		httpx.Unauthorized(c, "Akun tidak ditemukan")
		return
	case err != nil:
		httpx.Internal(c, "auth.VendorChangePassword", err)
		return
	}

	log.Printf("password supplier diganti sendiri: id=%d", VendorID(c))
	// Sesinya diakhiri: supplier masuk lagi dengan password barunya, sekaligus
	// membuktikan ia mengingatnya.
	clearSession(c, KindVendor)
	httpx.OK(c, gin.H{"message": "Password Anda sudah diganti."})
}

// ================= Lupa & reset password =================

// POST /api/auth/vendor/forgot
func VendorForgotPassword(c *gin.Context) {
	var in emailOnlyInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Email wajib diisi")
		return
	}
	httpx.AuditActor(c, strings.ToLower(strings.TrimSpace(in.Email)))

	// Format email diperiksa dulu. Menolak "bukan-email" tidak membocorkan
	// apa pun, dan menjawabnya dengan "tautan sudah dikirim" membuat orang
	// menunggu email yang tidak akan pernah datang.
	email := normalizeEmail(in.Email)
	if err := validateEmailFormat(email); err != nil {
		httpx.BadRequest(c, err.Error())
		return
	}

	cfg := config.Get().VendorAccount
	// Jawabannya sama untuk email terdaftar maupun tidak, dan untuk permintaan
	// yang sedang tertahan jeda. Karena itu kalimatnya bersyarat: kepada yang
	// emailnya memang belum terdaftar, "sudah dikirim" adalah kebohongan.
	// Jedanya ikut dikirim supaya layar bisa menahan tombolnya tanpa
	// membedakan email terdaftar atau tidak.
	reply := gin.H{
		"message": "Jika email ini terdaftar, kami sudah mengirim tautan untuk membuat password baru. " +
			"Cek juga folder spam. Tautan berlaku " + durationText(cfg.PasswordResetTTL) + ".",
		"retry_after": int(cfg.ResetCooldown.Seconds()),
	}

	account, err := findVendorByEmail(email)
	if err != nil {
		if !errors.Is(err, ErrNotFound) {
			httpx.Internal(c, "auth.VendorForgotPassword/find", err)
			return
		}
		httpx.OK(c, reply)
		return
	}

	// Selama jedanya berjalan tidak ada email baru dan tidak ada tautan baru.
	// Tautan baru mematikan tautan di email sebelumnya, jadi tanpa jeda ini
	// orang yang menekan tombolnya dua kali lalu membuka email pertama
	// mendapati tautannya sudah tidak berlaku, dan siapa pun bisa membanjiri
	// inbox orang lain.
	sisa, err := resetCooldownLeft(account.ID, cfg.ResetCooldown)
	if err != nil {
		httpx.Internal(c, "auth.VendorForgotPassword/cooldown", err)
		return
	}
	if sisa > 0 {
		httpx.OK(c, reply)
		return
	}

	token := randomToken()
	if err := setResetToken(account.ID, token, cfg.PasswordResetTTL); err != nil {
		httpx.Internal(c, "auth.VendorForgotPassword", err)
		return
	}
	mailer.ResetPasswordEmail(account.Email, account.Name, token)
	httpx.OK(c, reply)
}

// durationText menulis masa berlaku untuk dibaca orang: "2 jam" atau
// "30 menit".
func durationText(d time.Duration) string {
	if d >= time.Hour && d%time.Hour == 0 {
		return fmt.Sprintf("%d jam", int(d.Hours()))
	}
	return fmt.Sprintf("%d menit", int(d.Minutes()))
}

type resetInput struct {
	Token    string `json:"token" binding:"required"`
	Password string `json:"password" binding:"required"`
}

// GET /api/auth/vendor/reset-info?token=… — akun mana yang sedang direset.
//
// Halaman reset perlu menyebut emailnya. Tanpa itu, orang yang punya dua akun —
// atau yang tautannya sudah lama tergeletak di inbox — mengetik password baru
// tanpa tahu akun mana yang akan berubah, dan baru menyadarinya saat gagal
// masuk.
//
// Tidak membocorkan apa pun yang belum dimiliki pemanggilnya: token acak ini
// hanya ada di satu email, dan siapa pun yang memegangnya sudah bisa mengganti
// password akun itu — jauh lebih besar daripada mengetahui alamatnya.
func VendorResetTokenInfo(c *gin.Context) {
	account, err := findByResetToken(strings.TrimSpace(c.Query("token")))
	if err != nil {
		httpx.BadRequest(c, "Tautan reset tidak berlaku atau sudah kedaluwarsa. Silakan minta tautan baru.")
		return
	}
	httpx.OK(c, gin.H{"email": account.Email, "name": account.Name})
}

// POST /api/auth/vendor/reset — pasang password baru.
//
// TIDAK menerbitkan sesi. Reset password adalah tindakan yang berhasil
// dilakukan siapa pun yang bisa membuka inbox itu — termasuk perangkat yang
// bukan milik pemiliknya, dan tautan yang diteruskan. Menyerahkan sesi di situ
// membuat "berhasil membuka email" setara dengan "berhasil masuk", padahal
// password barunya sendiri belum pernah dibuktikan diketik ulang oleh siapa
// pun. Pengguna masuk sendiri sesudahnya, dengan password yang baru saja ia
// buat.
func VendorResetPassword(c *gin.Context) {
	var in resetInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Tautan dan password baru wajib diisi")
		return
	}
	if err := validatePassword(in.Password); err != nil {
		httpx.BadRequest(c, err.Error())
		return
	}

	account, err := consumeResetToken(strings.TrimSpace(in.Token), in.Password)
	switch {
	case errors.Is(err, ErrSamePassword):
		httpx.BadRequest(c, "Password baru tidak boleh sama dengan password lama Anda. "+
			"Pilih password yang berbeda.")
		return
	case errors.Is(err, ErrNotFound):
		httpx.BadRequest(c, "Tautan reset tidak berlaku atau sudah kedaluwarsa. Silakan minta tautan baru.")
		return
	case err != nil:
		httpx.Internal(c, "auth.VendorResetPassword", err)
		return
	}

	log.Printf("password supplier direset: %s (id=%d)", account.Email, account.ID)

	httpx.OK(c, gin.H{
		"email":   account.Email,
		"name":    account.Name,
		"message": "Password Anda sudah diganti. Silakan masuk memakai password yang baru.",
	})
}

// ================= Profil =================

// GET /api/vendor/me
func VendorMe(c *gin.Context) {
	account, err := findVendorByID(VendorID(c))
	if err != nil {
		httpx.Unauthorized(c, "Akun tidak ditemukan")
		return
	}
	httpx.OK(c, profileOf(account))
}

// GET /api/auth/vendor/options — cara masuk apa saja yang aktif di server ini.
func VendorAuthOptions(c *gin.Context) {
	cfg := config.Get()
	httpx.OK(c, gin.H{
		"password":              true,
		"verification_required": cfg.VendorAccount.RequireVerification,
		"min_password_length":   cfg.VendorAccount.MinPasswordLength,
		"allowed_email_domains": cfg.VendorAccount.AllowedEmailDomains,
		// Umur kode dan jeda kirim ulang ikut dikirim supaya layar aktivasi
		// menyebut angka yang benar-benar berlaku. Menuliskannya sebagai teks
		// tetap di frontend membuat kalimatnya berbohong pada hari pertama
		// angkanya diubah di sini.
		"verification_ttl_minutes": int(cfg.VendorAccount.VerificationTTL.Minutes()),
		"resend_cooldown_seconds":  int(cfg.VendorAccount.ResendCooldown.Seconds()),
		"reset_cooldown_seconds":   int(cfg.VendorAccount.ResetCooldown.Seconds()),
	})
}

// ================= Validasi =================

func validateEmail(email string) error {
	if err := validateEmailFormat(email); err != nil {
		return err
	}
	if !EmailDomainAllowed(email) {
		return fmt.Errorf("Domain email %s tidak diizinkan mendaftar", domainOf(email))
	}
	return nil
}

// validateEmailFormat memastikan yang diketik adalah SATU alamat email polos.
//
// mail.ParseAddress saja tidak cukup: ia juga menerima bentuk berlabel seperti
// "Budi <budi@contoh.co.id>". Bentuk itu sempat lolos, tersimpan apa adanya,
// tidak bisa dikirimi email (server email menolaknya), dan melewati
// pemeriksaan "email sudah terdaftar" karena teksnya berbeda dari alamat
// aslinya. Jadi hasil uraiannya harus sama persis dengan yang diketik.
//
// Domainnya juga harus punya titik ("a@b" bukan alamat yang bisa dikirimi).
// ValidateEmailFormat = validateEmailFormat untuk paket lain (akun staf di
// layar superadmin), supaya kedua jenis akun memakai aturan alamat yang sama.
func ValidateEmailFormat(email string) error { return validateEmailFormat(email) }

func validateEmailFormat(email string) error {
	if len(email) > 200 {
		return errors.New("Email terlalu panjang")
	}
	addr, err := mail.ParseAddress(email)
	if err != nil || addr.Name != "" || addr.Address != email {
		return errors.New("Format email tidak valid")
	}
	host := domainOf(email)
	if !strings.Contains(host, ".") || strings.HasPrefix(host, ".") || strings.HasSuffix(host, ".") {
		return errors.New("Format email tidak valid")
	}
	return nil
}

// validatePassword menjaga password minimal panjangnya dan mengandung
// setidaknya satu huruf serta satu angka.
//
// Spasi di awal dan akhir ditolak. Sebagian besar terbawa saat menempel dari
// catatan, dan tanpa aturan ini "a1" diikuti enam spasi lolos sebagai password
// delapan karakter.
func validatePassword(password string) error {
	min := config.Get().VendorAccount.MinPasswordLength

	if strings.TrimSpace(password) != password {
		return errors.New("Password tidak boleh diawali atau diakhiri spasi")
	}
	if len(password) < min {
		return fmt.Errorf("Password minimal %d karakter", min)
	}
	if len(password) > 200 {
		return errors.New("Password terlalu panjang (maksimal 200 karakter)")
	}

	var hasLetter, hasDigit bool
	for _, r := range password {
		switch {
		case unicode.IsLetter(r):
			hasLetter = true
		case unicode.IsDigit(r):
			hasDigit = true
		}
	}
	if !hasLetter || !hasDigit {
		return errors.New("Password harus mengandung huruf dan angka")
	}
	return nil
}

// EmailDomainAllowed memeriksa email terhadap ALLOWED_EMAIL_DOMAINS.
// Daftar kosong berarti semua domain diizinkan.
func EmailDomainAllowed(email string) bool {
	domains := config.Get().VendorAccount.AllowedEmailDomains
	if len(domains) == 0 {
		return true
	}
	host := domainOf(email)
	for _, d := range domains {
		if host == strings.TrimPrefix(d, "@") {
			return true
		}
	}
	return false
}

func domainOf(email string) string {
	if _, host, found := strings.Cut(strings.ToLower(email), "@"); found {
		return host
	}
	return ""
}

// randomToken membuat token sekali-pakai untuk tautan reset password.
//
// Tautan reset tetap memakai token panjang, bukan kode 6 digit: tautannya
// mengantar pengguna ke halaman pembuatan password baru, dan token panjang tidak
// perlu dibatasi percobaannya.
func randomToken() string {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		// Tidak boleh terjadi; kalau sampai terjadi, lebih baik berhenti
		// daripada menerbitkan token yang bisa ditebak.
		log.Fatalf("auth: gagal membuat token acak: %v", err)
	}
	return base64.RawURLEncoding.EncodeToString(b)
}

// verificationCodeLength — panjang kode aktivasi yang dikirim lewat email.
const verificationCodeLength = 6

// randomCode membuat kode aktivasi 6 angka.
//
// Memakai crypto/rand.Int agar sebarannya rata (tanpa bias modulo), dan angka
// depan boleh nol — kodenya selalu ditampilkan sebagai 6 karakter.
func randomCode() string {
	max := big.NewInt(1)
	for i := 0; i < verificationCodeLength; i++ {
		max.Mul(max, big.NewInt(10))
	}

	n, err := rand.Int(rand.Reader, max)
	if err != nil {
		log.Fatalf("auth: gagal membuat kode acak: %v", err)
	}
	return fmt.Sprintf("%0*d", verificationCodeLength, n)
}

// normalizeCode membuang spasi dan tanda pisah yang sering ikut tersalin
// saat pengguna menempel kode dari email (mis. "123 456" atau "123-456").
func normalizeCode(code string) string {
	var digits strings.Builder
	for _, r := range code {
		if r >= '0' && r <= '9' {
			digits.WriteRune(r)
		}
	}
	return digits.String()
}
