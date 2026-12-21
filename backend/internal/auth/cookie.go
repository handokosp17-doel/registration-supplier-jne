package auth

// Sesi login dibawa cookie HttpOnly, bukan token di localStorage.
//
// Dua alasan. Token di localStorage bisa dibaca skrip apa pun yang sempat
// berjalan di halaman — satu celah XSS dan sesi siapa pun yang membukanya ikut
// terbawa. Cookie HttpOnly tidak terlihat oleh JavaScript sama sekali. Kedua,
// tautan dokumen dan export tidak lagi perlu membawa ?token= di URL, yang
// tercatat di log akses dan riwayat peramban.
//
// Dua cookie terpisah, satu per jenis sesi, dengan kunci tanda tangan yang juga
// terpisah (lihat token.go). Masuk sebagai yang satu menghapus yang lain: satu
// peramban, satu identitas.
//
// CSRF: cookie ber-SameSite=Lax tidak ikut pada POST/PUT/DELETE lintas situs,
// dan setiap permintaan yang mengubah data juga wajib membawa header
// X-Requested-With (lihat router.csrfGuard) — header khusus memaksa preflight
// CORS, yang ditolak untuk origin di luar ALLOWED_ORIGIN.

import (
	"log"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"backend/internal/config"
	"backend/internal/httpx"
)

const (
	StaffCookie  = "jne_staff"
	VendorCookie = "jne_vendor"

	// Semua endpoint yang membaca sesi ada di bawah /api; halaman frontend
	// tidak perlu ikut membawanya.
	cookiePath = "/api"
)

// cookieName = nama cookie untuk satu jenis sesi.
func cookieName(kind string) string {
	if kind == KindStaff {
		return StaffCookie
	}
	return VendorCookie
}

// secureRequest: cookie ditandai Secure bila koneksinya HTTPS — langsung, atau
// di belakang proxy (Vercel/Railway/Nginx) yang mengirim X-Forwarded-Proto.
// Di produksi selalu Secure, apa pun yang dikatakan header.
func secureRequest(c *gin.Context) bool {
	if config.Get().IsProduction() || c.Request.TLS != nil {
		return true
	}
	return strings.EqualFold(c.GetHeader("X-Forwarded-Proto"), "https")
}

// setSession memasang cookie sesi baru dan menghapus sesi jenis lainnya.
//
// Sesi staf berupa session cookie (hilang saat peramban ditutup), sama seperti
// sessionStorage yang dipakai sebelumnya; tokennya sendiri tetap berumur
// STAFF_SESSION_TTL_HOURS. Sesi supplier bertahan SESSION_TTL_HOURS supaya
// formulir panjang bisa dilanjutkan esok hari.
func setSession(c *gin.Context, kind, token string) {
	maxAge := 0
	if kind == KindVendor {
		maxAge = int(ttlFor(kind).Seconds())
	}
	writeCookie(c, cookieName(kind), token, maxAge)

	other := KindVendor
	if kind == KindVendor {
		other = KindStaff
	}
	clearSession(c, other)
}

// clearSession menghapus cookie satu jenis sesi.
func clearSession(c *gin.Context, kind string) {
	writeCookie(c, cookieName(kind), "", -1)
}

func writeCookie(c *gin.Context, name, value string, maxAge int) {
	ac := config.Get().Auth
	sameSite, secure := http.SameSiteLaxMode, secureRequest(c)
	if ac.CookieSameSite == "none" {
		// Peramban menolak SameSite=None yang tidak Secure.
		sameSite, secure = http.SameSiteNoneMode, true
	}
	http.SetCookie(c.Writer, &http.Cookie{
		Name:     name,
		Value:    value,
		Path:     cookiePath,
		Domain:   ac.CookieDomain,
		MaxAge:   maxAge,
		HttpOnly: true,
		Secure:   secure,
		SameSite: sameSite,
	})
}

// tokenFrom membaca token sesi satu jenis dari cookie-nya.
//
// Header Authorization dan ?token= tidak lagi diterima. Menerimanya berarti
// token masih boleh hidup di tempat yang bisa dibaca skrip atau tercatat di
// log — persis yang ingin ditutup oleh perpindahan ke cookie.
func tokenFrom(c *gin.Context, kind string) string {
	v, err := c.Cookie(cookieName(kind))
	if err != nil {
		return ""
	}
	return v
}

// Logout — POST /api/auth/logout. Menghapus kedua cookie sesi, dan mencabut
// sesi akun itu di server.
//
// Token bersifat stateless: membuang cookie dari peramban saja tidak cukup,
// karena salinannya (komputer bersama, cookie yang tercuri) tetap berlaku
// sampai kedaluwarsa — 4 jam staf, 12 jam supplier. Karena itu sessions_valid_after
// akun ini dimajukan. Akibatnya keluar di satu perangkat ikut mengeluarkan
// perangkat lain; untuk portal yang dipakai dari komputer kantor bersama, itu
// harga yang wajar.
//
// Pencabutan hanya dilakukan bila sesinya masih sah menurut akunnya. Token
// lama yang sudah dicabut tidak boleh bisa dipakai untuk mengeluarkan
// pemilik akun dari sesinya yang baru.
func Logout(c *gin.Context) {
	// Siapa yang keluar dicatat audit log; rute ini publik, jadi identitasnya
	// dibaca dari cookie yang sebentar lagi dihapus.
	if cl, ok := Verify(tokenFrom(c, KindStaff), KindStaff); ok {
		httpx.AuditActor(c, cl.Sub)
		httpx.AuditNote(c, "jenis", KindStaff)
		if _, sah, err := staffSessionValid(cl.Sub, cl.Role, cl.Iat); err == nil && sah {
			if err := revokeStaffSessions(cl.Sub); err != nil {
				log.Printf("logout staf: gagal mencabut sesi %q: %v", cl.Sub, err)
			}
		}
	}
	if cl, ok := Verify(tokenFrom(c, KindVendor), KindVendor); ok {
		httpx.AuditActor(c, cl.Sub)
		httpx.AuditNote(c, "jenis", KindVendor)
		if _, sah, err := vendorSessionValid(cl.UID, cl.Iat); err == nil && sah {
			if err := revokeVendorSessions(cl.UID); err != nil {
				log.Printf("logout supplier: gagal mencabut sesi id=%d: %v", cl.UID, err)
			}
		}
	}
	clearSession(c, KindStaff)
	clearSession(c, KindVendor)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}
