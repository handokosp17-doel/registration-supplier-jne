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
const callbackPath = "/vendor/callback"

// redirectToPortal mengirim satu pasangan key/value ke halaman callback,
// mis. redirectToPortal(c, "error", "Tautan sudah kedaluwarsa").
func redirectToPortal(c *gin.Context, key, value string) {
	params := url.Values{}
	params.Set(key, value)
	redirectFragment(c, params.Encode())
}

// redirectWithSession mengirim token login beserta profil singkat.
// extra diisi penanda tambahan bila perlu, mis. "verified=1".
func redirectWithSession(c *gin.Context, account vendorAccount, extra string) {
	params := url.Values{}
	params.Set("token", IssueVendorToken(account.Email, account.ID))
	params.Set("email", account.Email)
	params.Set("name", account.Name)

	fragment := params.Encode()
	if extra != "" {
		fragment += "&" + extra
	}
	redirectFragment(c, fragment)
}

func redirectFragment(c *gin.Context, fragment string) {
	c.Redirect(http.StatusFound, config.Get().Server.FrontendURL+callbackPath+"#"+fragment)
}
