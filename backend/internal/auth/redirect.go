package auth

// Redirect balik ke frontend setelah alur yang dimulai dari browser
// (klik tautan verifikasi email, atau kembali dari Google).
//
// Pesan & profil dikirim lewat fragment URL (#) — bukan query string — supaya
// tidak ikut tercatat di access log server maupun header Referer. Token sesi
// tidak pernah lewat URL: ia dibawa cookie (lihat cookie.go).

import (
	"net/http"
	"net/url"

	"github.com/gin-gonic/gin"

	"backend/internal/config"
)

// callbackPath adalah halaman transit di frontend yang membaca fragment,
// menyimpan sesi, lalu mengarahkan user ke portal supplier.
const callbackPath = "/supplier/callback"

// redirectToPortal mengirim satu pasangan key/value ke halaman callback,
// mis. redirectToPortal(c, "error", "Tautan sudah kedaluwarsa").
func redirectToPortal(c *gin.Context, key, value string) {
	params := url.Values{}
	params.Set(key, value)
	redirectFragment(c, params.Encode())
}

// redirectWithSession memasang cookie sesi lalu mengirim profil singkat.
//
// Hanya dipakai oleh alur Google. Tokennya TIDAK ikut di URL: cookie dipasang
// pada respons callback ini, yang sampai ke peramban lewat domain frontend
// (GOOGLE_REDIRECT_URL = FRONTEND_URL/api/auth/google/callback, diteruskan
// rewrite Next.js), jadi cookie-nya tercatat untuk domain frontend.
func redirectWithSession(c *gin.Context, account vendorAccount) {
	setSession(c, KindVendor, IssueVendorToken(account.Email, account.ID))
	params := url.Values{}
	params.Set("session", "1")
	params.Set("email", account.Email)
	params.Set("name", account.Name)

	redirectFragment(c, params.Encode())
}

func redirectFragment(c *gin.Context, fragment string) {
	c.Redirect(http.StatusFound, config.Get().Server.FrontendURL+callbackPath+"#"+fragment)
}
