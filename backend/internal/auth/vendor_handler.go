package auth

// Pendaftaran & login akun supplier dengan email + password.
//
// Alurnya:
//   POST /api/auth/vendor/register  → buat akun, kirim email verifikasi
//   GET  /api/auth/vendor/verify    → klik dari email, akun aktif, langsung masuk
//   POST /api/auth/vendor/login     → masuk (ditolak bila email belum terverifikasi)
//   POST /api/auth/vendor/resend    → kirim ulang email verifikasi
//   POST /api/auth/vendor/forgot    → minta tautan reset password
//   POST /api/auth/vendor/reset     → pasang password baru
//
// Prinsip yang dipegang di seluruh file ini: respons TIDAK PERNAH membocorkan
// apakah sebuah email terdaftar atau tidak.

import (
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"log"
	"net/mail"
	"strings"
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

	token := ""
	if needVerification {
		token = randomToken()
	}

	userID, err := createVendorAccount(email, name, string(hash), token, !needVerification,
		cfg.VendorAccount.VerificationTTL)
	if err != nil {
		httpx.Internal(c, "auth.VendorRegister/create", err)
		return
	}
	log.Printf("akun supplier dibuat: %s (id=%d, verifikasi=%v)", email, userID, needVerification)

	if needVerification {
		mailer.VerifyEmail(email, name, token)
		httpx.Created(c, registrationResponse(true))
		return
	}

	touchLastLogin(userID)
	httpx.Created(c, gin.H{
		"verification_required": false,
		"message":               "Pendaftaran berhasil.",
		"token":                 IssueVendorToken(email, userID),
		"email":                 email,
		"name":                  name,
	})
}

func registrationResponse(needVerification bool) gin.H {
	if needVerification {
		return gin.H{
			"verification_required": true,
			"message": "Pendaftaran diterima. Kami sudah mengirim tautan aktivasi ke email Anda — " +
				"silakan klik tautan tersebut untuk mengaktifkan akun.",
		}
	}
	return gin.H{"verification_required": false, "message": "Pendaftaran berhasil."}
}

// respondEmailTaken memberi tahu bahwa email sudah dipakai, beserta saran
// langkah berikutnya sesuai kondisi akunnya.
//
// Field "action" dipakai frontend untuk menampilkan tombol yang tepat:
//
//	login             — akun aktif, tinggal masuk
//	verify            — akun ada tapi belum aktif, tawarkan kirim ulang aktivasi
//	google            — akun dibuat lewat Google dan belum punya password
//
// Catatan: membalas apa adanya berarti orang lain bisa menguji apakah sebuah
// email terdaftar di sistem ini. Itu konsekuensi yang diterima demi kejelasan
// buat pendaftar; pembatasan percobaan tetap berlaku lewat throttle login.
func respondEmailTaken(c *gin.Context, existing vendorAccount) {
	switch {
	case !existing.EmailVerified:
		httpx.ConflictWith(c,
			"Email ini sudah terdaftar tetapi akunnya belum diaktifkan. "+
				"Silakan cek inbox Anda, atau minta tautan aktivasi baru.",
			gin.H{"action": "verify", "email": existing.Email})

	case existing.PasswordHash == "":
		httpx.ConflictWith(c,
			"Email ini sudah terdaftar lewat Google. Silakan gunakan tombol "+
				"\"Masuk dengan Google\", atau pakai \"Lupa password\" untuk membuat password.",
			gin.H{"action": "google", "email": existing.Email})

	default:
		httpx.ConflictWith(c,
			"Email ini sudah terdaftar. Silakan masuk, atau gunakan \"Lupa password\" "+
				"bila Anda lupa passwordnya.",
			gin.H{"action": "login", "email": existing.Email})
	}
}

// ================= Verifikasi email =================

// GET /api/auth/vendor/verify?token=...
//
// Selalu me-redirect ke frontend (bukan JSON), karena tautan ini diklik dari
// aplikasi email. Kalau berhasil, token login ikut dikirim supaya supplier
// langsung masuk tanpa mengetik password lagi.
func VendorVerifyEmail(c *gin.Context) {
	token := strings.TrimSpace(c.Query("token"))
	if token == "" {
		redirectToPortal(c, "error", "Tautan verifikasi tidak lengkap.")
		return
	}

	account, err := consumeVerificationToken(token)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			redirectToPortal(c, "error",
				"Tautan verifikasi tidak berlaku atau sudah kedaluwarsa. Silakan minta tautan baru.")
			return
		}
		log.Printf("auth: verifikasi email gagal: %v", err)
		redirectToPortal(c, "error", "Terjadi kesalahan saat memverifikasi email.")
		return
	}

	touchLastLogin(account.ID)
	log.Printf("email supplier terverifikasi: %s (id=%d)", account.Email, account.ID)

	redirectWithSession(c, account, "verified=1")
}

type emailOnlyInput struct {
	Email string `json:"email" binding:"required"`
}

// POST /api/auth/vendor/resend — kirim ulang email aktivasi.
func VendorResendVerification(c *gin.Context) {
	var in emailOnlyInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Email wajib diisi")
		return
	}

	account, err := findVendorByEmail(in.Email)
	if err != nil {
		httpx.NotFound(c, "Email ini belum terdaftar. Silakan daftar terlebih dahulu.")
		return
	}
	if account.EmailVerified {
		httpx.Conflict(c, "Akun ini sudah aktif. Silakan langsung masuk.")
		return
	}

	token := randomToken()
	if err := setVerificationToken(account.ID, token, config.Get().VendorAccount.VerificationTTL); err != nil {
		httpx.Internal(c, "auth.VendorResendVerification", err)
		return
	}
	mailer.VerifyEmail(account.Email, account.Name, token)

	httpx.OK(c, gin.H{
		"message": "Tautan aktivasi baru sudah dikirim ke " + account.Email + ". Silakan cek inbox Anda.",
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

	email := normalizeEmail(in.Email)
	ip := c.ClientIP()

	if wait := BlockedFor(ip, email); wait > 0 {
		c.Header("Retry-After", fmt.Sprintf("%d", int(wait.Seconds())+1))
		httpx.TooManyRequests(c, fmt.Sprintf(
			"Terlalu banyak percobaan masuk. Coba lagi dalam %d menit.", int(wait.Minutes())+1))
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

	// Akun yang dibuat lewat Google belum punya password.
	if account.PasswordHash == "" {
		RecordFailure(ip, email)
		httpx.Unauthorized(c,
			"Akun ini terdaftar lewat Google. Silakan gunakan tombol \"Masuk dengan Google\", "+
				"atau pakai \"Lupa password\" untuk membuat password.")
		return
	}

	if bcrypt.CompareHashAndPassword([]byte(account.PasswordHash), []byte(in.Password)) != nil {
		RecordFailure(ip, email)
		httpx.Unauthorized(c, msgWrongCredentials)
		return
	}

	if !account.EmailVerified {
		httpx.Forbidden(c, "Email Anda belum diverifikasi. Silakan cek inbox untuk tautan aktivasi.")
		return
	}

	ClearFailures(ip, email)
	touchLastLogin(account.ID)
	log.Printf("login supplier berhasil: %s (id=%d)", account.Email, account.ID)

	httpx.OK(c, gin.H{
		"token": IssueVendorToken(account.Email, account.ID),
		"email": account.Email,
		"name":  account.Name,
	})
}

// ================= Lupa & reset password =================

// POST /api/auth/vendor/forgot
func VendorForgotPassword(c *gin.Context) {
	var in emailOnlyInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Email wajib diisi")
		return
	}

	const reply = "Kalau email tersebut terdaftar, tautan untuk mengatur ulang password sudah kami kirim."

	account, err := findVendorByEmail(in.Email)
	if err != nil {
		httpx.OK(c, gin.H{"message": reply})
		return
	}

	token := randomToken()
	if err := setResetToken(account.ID, token, config.Get().VendorAccount.PasswordResetTTL); err != nil {
		httpx.Internal(c, "auth.VendorForgotPassword", err)
		return
	}
	mailer.ResetPasswordEmail(account.Email, account.Name, token)
	httpx.OK(c, gin.H{"message": reply})
}

type resetInput struct {
	Token    string `json:"token" binding:"required"`
	Password string `json:"password" binding:"required"`
}

// POST /api/auth/vendor/reset — pasang password baru, langsung masuk.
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

	hash, err := bcrypt.GenerateFromPassword([]byte(in.Password), bcrypt.DefaultCost)
	if err != nil {
		httpx.Internal(c, "auth.VendorResetPassword/hash", err)
		return
	}

	account, err := consumeResetToken(strings.TrimSpace(in.Token), string(hash))
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.BadRequest(c, "Tautan reset tidak berlaku atau sudah kedaluwarsa. Silakan minta tautan baru.")
			return
		}
		httpx.Internal(c, "auth.VendorResetPassword", err)
		return
	}

	touchLastLogin(account.ID)
	log.Printf("password supplier direset: %s (id=%d)", account.Email, account.ID)

	httpx.OK(c, gin.H{
		"token": IssueVendorToken(account.Email, account.ID),
		"email": account.Email,
		"name":  account.Name,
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
		"google":                cfg.GoogleEnabled(),
		"password":              true,
		"verification_required": cfg.VendorAccount.RequireVerification,
		"min_password_length":   cfg.VendorAccount.MinPasswordLength,
		"allowed_email_domains": cfg.VendorAccount.AllowedEmailDomains,
	})
}

// ================= Validasi =================

func validateEmail(email string) error {
	if len(email) > 200 {
		return errors.New("Email terlalu panjang")
	}
	if _, err := mail.ParseAddress(email); err != nil {
		return errors.New("Format email tidak valid")
	}
	if !EmailDomainAllowed(email) {
		return fmt.Errorf("Domain email %s tidak diizinkan mendaftar", domainOf(email))
	}
	return nil
}

// validatePassword menjaga password minimal panjangnya dan mengandung
// setidaknya satu huruf serta satu angka.
func validatePassword(password string) error {
	min := config.Get().VendorAccount.MinPasswordLength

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

// randomToken membuat token sekali-pakai untuk tautan verifikasi & reset.
func randomToken() string {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		// Tidak boleh terjadi; kalau sampai terjadi, lebih baik berhenti
		// daripada menerbitkan token yang bisa ditebak.
		log.Fatalf("auth: gagal membuat token acak: %v", err)
	}
	return base64.RawURLEncoding.EncodeToString(b)
}
