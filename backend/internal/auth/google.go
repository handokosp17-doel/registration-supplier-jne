package auth

// Login supplier lewat Google OAuth 2.0 (Authorization Code flow).
//
// Ditulis dengan net/http dari stdlib, tanpa golang.org/x/oauth2, supaya go.mod
// tidak bertambah dan build tetap ringan.
//
// Konfigurasi ada di config.Google — lihat .env.example untuk cara mengisinya.

import (
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"time"

	"github.com/gin-gonic/gin"

	"backend/internal/config"
	"backend/internal/httpx"
)

const (
	googleAuthURL     = "https://accounts.google.com/o/oauth2/v2/auth"
	googleTokenURL    = "https://oauth2.googleapis.com/token"
	googleUserInfoURL = "https://www.googleapis.com/oauth2/v3/userinfo"

	stateCookie    = "jne_oauth_state"
	stateCookieTTL = 600 // detik
)

var googleClient = &http.Client{Timeout: 15 * time.Second}

// GET /api/auth/google/start — arahkan user ke halaman izin Google.
func GoogleStart(c *gin.Context) {
	cfg := config.Get()
	if !cfg.GoogleEnabled() {
		httpx.Conflict(c, "Login Google belum dikonfigurasi di server ini.")
		return
	}

	// State acak disimpan di cookie dan dicocokkan saat callback (anti-CSRF).
	// SameSite=Lax cukup karena callback Google adalah navigasi top-level GET.
	state := randomState()
	c.SetSameSite(http.SameSiteLaxMode)
	c.SetCookie(stateCookie, state, stateCookieTTL, "/", "", c.Request.TLS != nil, true)

	params := url.Values{}
	params.Set("client_id", cfg.Google.ClientID)
	params.Set("redirect_uri", cfg.Google.RedirectURL)
	params.Set("response_type", "code")
	params.Set("scope", "openid email profile")
	params.Set("state", state)
	params.Set("access_type", "online")
	params.Set("prompt", "select_account")

	c.Redirect(http.StatusFound, googleAuthURL+"?"+params.Encode())
}

// GET /api/auth/google/callback — Google mengembalikan user ke sini.
func GoogleCallback(c *gin.Context) {
	fail := func(msg string) {
		log.Printf("google oauth gagal: %s", msg)
		redirectToPortal(c, "error", msg)
	}

	if reason := c.Query("error"); reason != "" {
		fail("Login Google dibatalkan (" + reason + ")")
		return
	}
	if !verifyState(c) {
		fail("Sesi login tidak valid atau sudah kedaluwarsa. Silakan coba lagi.")
		return
	}

	code := c.Query("code")
	if code == "" {
		fail("Kode otorisasi tidak diterima dari Google")
		return
	}

	profile, err := fetchGoogleProfile(code)
	if err != nil {
		fail(err.Error())
		return
	}
	if !profile.EmailVerified {
		fail("Email Google Anda belum terverifikasi")
		return
	}
	if !EmailDomainAllowed(profile.Email) {
		fail("Domain email " + profile.Email + " tidak diizinkan mendaftar")
		return
	}

	userID, err := linkGoogleAccount(profile.Sub, profile.Email, profile.Name, profile.Picture)
	if err != nil {
		log.Printf("auth: gagal menyimpan akun Google: %v", err)
		fail("Gagal menyimpan akun supplier")
		return
	}

	account, err := findVendorByID(userID)
	if err != nil {
		fail("Gagal memuat akun supplier")
		return
	}

	log.Printf("login Google berhasil: %s (id=%d)", account.Email, account.ID)
	httpx.AuditActor(c, account.Email)
	redirectWithSession(c, account)
}

// GET /api/auth/google/status — dipakai frontend untuk menampilkan/menyembunyikan tombol.
func GoogleStatus(c *gin.Context) {
	httpx.OK(c, gin.H{"configured": config.Get().GoogleEnabled()})
}

// ================= Internal =================

// verifyState mencocokkan state di query dengan cookie, lalu menghapus cookienya
// (sekali pakai) apa pun hasilnya.
func verifyState(c *gin.Context) bool {
	fromQuery := c.Query("state")
	fromCookie, err := c.Cookie(stateCookie)

	c.SetSameSite(http.SameSiteLaxMode)
	c.SetCookie(stateCookie, "", -1, "/", "", c.Request.TLS != nil, true)

	return err == nil && fromQuery != "" && fromQuery == fromCookie
}

type googleProfile struct {
	Sub           string `json:"sub"`
	Email         string `json:"email"`
	EmailVerified bool   `json:"email_verified"`
	Name          string `json:"name"`
	Picture       string `json:"picture"`
}

type googleTokenResponse struct {
	AccessToken string `json:"access_token"`
	Error       string `json:"error"`
}

// fetchGoogleProfile menukar authorization code dengan access token,
// lalu mengambil profil pengguna.
func fetchGoogleProfile(code string) (*googleProfile, error) {
	cfg := config.Get()

	form := url.Values{}
	form.Set("code", code)
	form.Set("client_id", cfg.Google.ClientID)
	form.Set("client_secret", cfg.Google.ClientSecret)
	form.Set("redirect_uri", cfg.Google.RedirectURL)
	form.Set("grant_type", "authorization_code")

	var tokenRes googleTokenResponse
	if err := postJSON(googleTokenURL, form, &tokenRes); err != nil {
		return nil, fmt.Errorf("gagal menghubungi Google: %w", err)
	}
	if tokenRes.Error != "" {
		return nil, fmt.Errorf("Google menolak login: %s", tokenRes.Error)
	}
	if tokenRes.AccessToken == "" {
		return nil, errors.New("Google tidak mengembalikan access token")
	}

	var profile googleProfile
	if err := getJSON(googleUserInfoURL, tokenRes.AccessToken, &profile); err != nil {
		return nil, fmt.Errorf("gagal mengambil profil Google: %w", err)
	}
	if profile.Sub == "" || profile.Email == "" {
		return nil, errors.New("profil Google tidak lengkap")
	}
	return &profile, nil
}

func postJSON(endpoint string, form url.Values, out any) error {
	res, err := googleClient.PostForm(endpoint, form)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	return decodeJSON(res.Body, out)
}

func getJSON(endpoint, bearer string, out any) error {
	req, err := http.NewRequest(http.MethodGet, endpoint, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+bearer)

	res, err := googleClient.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	return decodeJSON(res.Body, out)
}

// decodeJSON membaca respons dengan batas 1 MB supaya tidak bisa dibanjiri.
func decodeJSON(body io.Reader, out any) error {
	raw, err := io.ReadAll(io.LimitReader(body, 1<<20))
	if err != nil {
		return err
	}
	return json.Unmarshal(raw, out)
}

func randomState() string {
	b := make([]byte, 24)
	if _, err := rand.Read(b); err != nil {
		return fmt.Sprintf("%d", time.Now().UnixNano())
	}
	return base64.RawURLEncoding.EncodeToString(b)
}
