package auth

// Redirect balik ke frontend setelah alur yang dimulai dari browser
// (klik tautan verifikasi email, atau kembali dari Google).
//
// Token dikirim lewat fragment URL (#) — bukan query string — supaya tidak ikut
// tercatat di access log server maupun header Referer.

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

// redirectWithSession mengirim token login beserta profil singkat.
//
// Hanya dipakai oleh alur Google. Pendaftaran email+password tidak pernah lewat
// sini: setelah akunnya aktif, pengguna masuk sendiri lewat halaman login.
func redirectWithSession(c *gin.Context, account vendorAccount) {
	params := url.Values{}
	params.Set("token", IssueVendorToken(account.Email, account.ID))
	params.Set("email", account.Email)
	params.Set("name", account.Name)

	redirectFragment(c, params.Encode())
}

func redirectFragment(c *gin.Context, fragment string) {
	c.Redirect(http.StatusFound, config.Get().Server.FrontendURL+callbackPath+"#"+fragment)
}
