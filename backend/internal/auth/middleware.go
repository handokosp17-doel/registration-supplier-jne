package auth

// Middleware dan helper untuk membaca identitas pemanggil dari gin.Context.
//
// Handler tidak pernah membaca token sendiri — cukup panggil auth.Username(c),
// auth.Role(c), atau auth.VendorID(c).

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"backend/internal/httpx"
)

// Kunci penyimpanan di gin.Context.
const (
	ctxUser = "auth_user"
	ctxKind = "auth_kind"
	ctxRole = "auth_role"
	ctxUID  = "auth_uid"
)

// StaffOnly hanya meloloskan akun internal JNE (admin & reviewer).
func StaffOnly() gin.HandlerFunc {
	return requireKind(KindStaff)
}

// VendorOnly hanya meloloskan akun supplier.
func VendorOnly() gin.HandlerFunc {
	return requireKind(KindVendor)
}

// VendorPasswordGate menahan akun yang passwordnya dibuatkan tim internal.
//
// Password acak itu pernah melewati inbox dalam bentuk terbaca, jadi selama ia
// masih berlaku, siapa pun yang membaca email itu adalah pemilik akun ini.
// Membiarkannya mengirim registrasi atau mengajukan ubah data berarti
// menandatangani pernyataan supplier dengan kunci yang bocor sejak lahir.
//
// Yang tetap lolos hanya dua: membaca profil sendiri (layar ganti password
// perlu tahu siapa yang masuk) dan mengganti passwordnya. Begitu diganti,
// tandanya padam dan permintaan berikutnya lewat seperti biasa.
func VendorPasswordGate() gin.HandlerFunc {
	// Dibandingkan dengan path penuh, bukan akhiran: "/api/vendor/password"
	// harus lolos, tetapi "/api/vendors/7/documents/vendor/password" — bila
	// suatu hari ada rute yang berakhir begitu — tidak.
	bebas := map[string]bool{
		"/api/vendor/me":       true,
		"/api/vendor/password": true,
	}

	return func(c *gin.Context) {
		if bebas[c.FullPath()] {
			c.Next()
			return
		}
		wajib, err := MustChangePassword(VendorID(c))
		if err != nil {
			// Gagal membaca tandanya berarti kita tidak tahu. Yang tidak
			// diketahui diperlakukan sebagai "belum boleh", bukan "boleh":
			// menahan akun yang sebenarnya sudah beres hanya merepotkan,
			// meloloskan yang belum beres membuka pintu yang sengaja dikunci.
			httpx.AbortUnauthorized(c)
			return
		}
		if wajib {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{
				"error":  "Ganti password Anda lebih dulu sebelum melanjutkan.",
				"action": "change_password",
			})
			return
		}
		c.Next()
	}
}

func requireKind(kind string) gin.HandlerFunc {
	return func(c *gin.Context) {
		// Kunci penandatangan berbeda per jenis sesi, jadi token supplier
		// ditolak di jalur staf pada tahap tanda tangan — bukan setelahnya.
		claims, ok := Verify(tokenFrom(c), kind)
		if !ok {
			httpx.AbortUnauthorized(c)
			return
		}
		if kind == KindVendor && claims.UID == 0 {
			httpx.AbortUnauthorized(c)
			return
		}
		c.Set(ctxUser, claims.Sub)
		c.Set(ctxKind, claims.Kind)
		c.Set(ctxRole, claims.Role)
		c.Set(ctxUID, claims.UID)
		c.Next()
	}
}

// tokenFrom mengambil token dari header Authorization, atau dari query ?token=
// untuk tautan langsung (export Excel & pratinjau dokumen).
//
// Jalur query dibatasi ke GET. Token di URL ikut tercatat di log akses dan
// riwayat peramban, jadi ia hanya boleh dipakai untuk hal yang memang harus
// berupa navigasi biasa — mengunduh berkas — bukan untuk perintah yang mengubah
// data, yang selalu bisa mengirim header.
func tokenFrom(c *gin.Context) string {
	if h := c.GetHeader("Authorization"); strings.HasPrefix(h, "Bearer ") {
		return strings.TrimPrefix(h, "Bearer ")
	}
	if c.Request.Method == http.MethodGet {
		return c.Query("token")
	}
	return ""
}

// Username = username staf, atau email supplier.
func Username(c *gin.Context) string { return c.GetString(ctxUser) }

// Role = role review untuk staf ("admin", "tax", dst.).
func Role(c *gin.Context) string { return c.GetString(ctxRole) }

// VendorID = vendor_users.id pemanggil, 0 bila bukan akun supplier.
func VendorID(c *gin.Context) int { return c.GetInt(ctxUID) }
