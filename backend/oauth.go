package main

// Login supplier lewat Google OAuth 2.0 (Authorization Code flow).
//
// Sengaja memakai net/http + encoding/json dari stdlib, tanpa menambah dependency
// golang.org/x/oauth2, supaya go.mod tidak berubah dan build tetap ringan.
//
// Environment yang dibutuhkan:
//   GOOGLE_CLIENT_ID      — Client ID dari Google Cloud Console (OAuth 2.0 Client, tipe Web)
//   GOOGLE_CLIENT_SECRET  — Client Secret-nya
//   GOOGLE_REDIRECT_URL   — mis. http://localhost:3000/api/auth/google/callback
//                           (harus persis sama dengan yang didaftarkan di Google Console)
//   FRONTEND_URL          — base URL frontend untuk redirect balik, mis. http://localhost:3000
//   ALLOWED_EMAIL_DOMAINS — opsional, daftar domain email yang boleh mendaftar (dipisah koma)

import (
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

const (
	googleAuthURL     = "https://accounts.google.com/o/oauth2/v2/auth"
	googleTokenURL    = "https://oauth2.googleapis.com/token"
	googleUserInfoURL = "https://www.googleapis.com/oauth2/v3/userinfo"
	oauthStateCookie  = "jne_oauth_state"
)

var httpClient = &http.Client{Timeout: 15 * time.Second}

func googleClientID() string     { return os.Getenv("GOOGLE_CLIENT_ID") }
func googleClientSecret() string { return os.Getenv("GOOGLE_CLIENT_SECRET") }

func googleRedirectURL() string {
	if v := os.Getenv("GOOGLE_REDIRECT_URL"); v != "" {
		return v
	}
	return strings.TrimRight(frontendURL(), "/") + "/api/auth/google/callback"
}

func frontendURL() string {
	if v := os.Getenv("FRONTEND_URL"); v != "" {
		return v
	}
	return "http://localhost:3000"
}

func googleConfigured() bool { return googleClientID() != "" && googleClientSecret() != "" }

// allowedEmailDomains membatasi domain email supplier yang boleh mendaftar.
// Kosong = semua domain diizinkan.
func allowedEmailDomains() []string {
	raw := os.Getenv("ALLOWED_EMAIL_DOMAINS")
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	out := []string{}
	for _, d := range strings.Split(raw, ",") {
		if d = strings.ToLower(strings.TrimSpace(d)); d != "" {
			out = append(out, strings.TrimPrefix(d, "@"))
		}
	}
	return out
}

func emailDomainAllowed(email string) bool {
	domains := allowedEmailDomains()
	if len(domains) == 0 {
		return true
	}
	at := strings.LastIndex(email, "@")
	if at < 0 {
		return false
	}
	host := strings.ToLower(email[at+1:])
	for _, d := range domains {
		if host == d {
			return true
		}
	}
	return false
}

func randomState() string {
	b := make([]byte, 24)
	if _, err := rand.Read(b); err != nil {
		return fmt.Sprintf("%d", time.Now().UnixNano())
	}
	return base64.RawURLEncoding.EncodeToString(b)
}

// redirectToVendorApp mengembalikan user ke frontend. Token dikirim lewat fragment (#)
// supaya tidak ikut tercatat di access log server / Referer header.
func redirectToVendorApp(c *gin.Context, fragment string) {
	c.Redirect(http.StatusFound, strings.TrimRight(frontendURL(), "/")+"/vendor/callback#"+fragment)
}

// GET /api/auth/google/start — mulai alur login Google.
func googleStart(c *gin.Context) {
	if !googleConfigured() {
		c.JSON(http.StatusServiceUnavailable, gin.H{
			"error": "Login Google belum dikonfigurasi. Set GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET di server.",
		})
		return
	}

	state := randomState()
	// SameSite=Lax cukup: callback Google adalah navigasi top-level GET.
	c.SetSameSite(http.SameSiteLaxMode)
	c.SetCookie(oauthStateCookie, state, 600, "/", "", c.Request.TLS != nil, true)

	q := url.Values{}
	q.Set("client_id", googleClientID())
	q.Set("redirect_uri", googleRedirectURL())
	q.Set("response_type", "code")
	q.Set("scope", "openid email profile")
	q.Set("state", state)
	q.Set("access_type", "online")
	q.Set("prompt", "select_account")
	c.Redirect(http.StatusFound, googleAuthURL+"?"+q.Encode())
}

type googleTokenResponse struct {
	AccessToken string `json:"access_token"`
	TokenType   string `json:"token_type"`
	IDToken     string `json:"id_token"`
	Error       string `json:"error"`
	ErrorDesc   string `json:"error_description"`
}

type googleUserInfo struct {
	Sub           string `json:"sub"`
	Email         string `json:"email"`
	EmailVerified bool   `json:"email_verified"`
	Name          string `json:"name"`
	Picture       string `json:"picture"`
}

func exchangeGoogleCode(code string) (*googleUserInfo, error) {
	form := url.Values{}
	form.Set("code", code)
	form.Set("client_id", googleClientID())
	form.Set("client_secret", googleClientSecret())
	form.Set("redirect_uri", googleRedirectURL())
	form.Set("grant_type", "authorization_code")

	res, err := httpClient.PostForm(googleTokenURL, form)
	if err != nil {
		return nil, fmt.Errorf("gagal menghubungi Google: %w", err)
	}
	defer res.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(res.Body, 1<<20))

	var tok googleTokenResponse
	if err := json.Unmarshal(body, &tok); err != nil {
		return nil, fmt.Errorf("respons token Google tidak valid")
	}
	if tok.Error != "" {
		return nil, fmt.Errorf("Google menolak login: %s", tok.Error)
	}
	if tok.AccessToken == "" {
		return nil, fmt.Errorf("Google tidak mengembalikan access token")
	}

	req, _ := http.NewRequest(http.MethodGet, googleUserInfoURL, nil)
	req.Header.Set("Authorization", "Bearer "+tok.AccessToken)
	ures, err := httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("gagal mengambil profil Google: %w", err)
	}
	defer ures.Body.Close()
	ubody, _ := io.ReadAll(io.LimitReader(ures.Body, 1<<20))

	var info googleUserInfo
	if err := json.Unmarshal(ubody, &info); err != nil {
		return nil, fmt.Errorf("profil Google tidak valid")
	}
	if info.Sub == "" || info.Email == "" {
		return nil, fmt.Errorf("profil Google tidak lengkap")
	}
	return &info, nil
}

// upsertVendorUser mencocokkan akun berdasarkan google_sub (identitas permanen),
// dengan fallback ke email untuk akun yang sudah pernah dibuat manual.
func upsertVendorUser(info *googleUserInfo) (int, error) {
	email := strings.ToLower(strings.TrimSpace(info.Email))
	var id int
	err := db.QueryRow(`
		INSERT INTO vendor_users (google_sub, email, name, picture, last_login_at)
		VALUES ($1, $2, $3, $4, now())
		ON CONFLICT (google_sub) DO UPDATE
			SET email = EXCLUDED.email,
			    name = EXCLUDED.name,
			    picture = EXCLUDED.picture,
			    last_login_at = now()
		RETURNING id`,
		info.Sub, email, info.Name, info.Picture).Scan(&id)
	if err == nil {
		return id, nil
	}

	// Email sudah dipakai google_sub lain (mis. akun dibuat manual sebelum ada OAuth).
	if qerr := db.QueryRow(`UPDATE vendor_users
		SET google_sub = $1, name = $2, picture = $3, last_login_at = now()
		WHERE email = $4 RETURNING id`,
		info.Sub, info.Name, info.Picture, email).Scan(&id); qerr == nil {
		return id, nil
	}
	return 0, err
}

// GET /api/auth/google/callback — Google mengembalikan user ke sini.
func googleCallback(c *gin.Context) {
	fail := func(msg string) {
		log.Printf("google oauth failed: %s", msg)
		redirectToVendorApp(c, "error="+url.QueryEscape(msg))
	}

	if errParam := c.Query("error"); errParam != "" {
		fail("Login dibatalkan (" + errParam + ")")
		return
	}
	state := c.Query("state")
	cookieState, err := c.Cookie(oauthStateCookie)
	// Hapus state cookie apa pun hasilnya (sekali pakai).
	c.SetSameSite(http.SameSiteLaxMode)
	c.SetCookie(oauthStateCookie, "", -1, "/", "", c.Request.TLS != nil, true)
	if err != nil || state == "" || state != cookieState {
		fail("Sesi login tidak valid atau kedaluwarsa. Silakan coba lagi.")
		return
	}

	code := c.Query("code")
	if code == "" {
		fail("Kode otorisasi tidak diterima dari Google")
		return
	}

	info, err := exchangeGoogleCode(code)
	if err != nil {
		fail(err.Error())
		return
	}
	if !info.EmailVerified {
		fail("Email Google Anda belum terverifikasi")
		return
	}
	if !emailDomainAllowed(info.Email) {
		fail("Domain email " + info.Email + " tidak diizinkan mendaftar")
		return
	}

	uid, err := upsertVendorUser(info)
	if err != nil {
		log.Printf("upsert vendor user failed: %v", err)
		fail("Gagal menyimpan akun supplier")
		return
	}

	token := signVendorToken(strings.ToLower(info.Email), uid, 12*time.Hour)
	log.Printf("vendor login success: email=%s uid=%d", info.Email, uid)

	frag := url.Values{}
	frag.Set("token", token)
	frag.Set("email", info.Email)
	frag.Set("name", info.Name)
	redirectToVendorApp(c, frag.Encode())
}

// GET /api/auth/google/status — dipakai frontend untuk tahu apakah tombol login
// Google bisa ditampilkan atau harus menampilkan pesan "belum dikonfigurasi".
func googleStatus(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{"configured": googleConfigured()})
}

// GET /api/vendor/me — profil supplier yang sedang login.
func vendorMe(c *gin.Context) {
	uid := c.GetInt("auth_uid")
	var u VendorUser
	err := db.QueryRow(`SELECT id, email, name, picture, to_char(created_at, 'YYYY-MM-DD HH24:MI')
		FROM vendor_users WHERE id = $1`, uid).Scan(&u.ID, &u.Email, &u.Name, &u.Picture, &u.CreatedAt)
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Akun tidak ditemukan"})
		return
	}
	c.JSON(http.StatusOK, u)
}
