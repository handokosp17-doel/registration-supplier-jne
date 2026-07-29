package auth

// Middleware dan helper untuk membaca identitas pemanggil dari gin.Context.
//
// Handler tidak pernah membaca token sendiri — cukup panggil auth.Username(c),
// auth.Role(c), atau auth.VendorID(c).

import (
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

func requireKind(kind string) gin.HandlerFunc {
	return func(c *gin.Context) {
		claims, ok := Verify(tokenFrom(c))
		if !ok || claims.Kind != kind {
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
func tokenFrom(c *gin.Context) string {
	if h := c.GetHeader("Authorization"); strings.HasPrefix(h, "Bearer ") {
		return strings.TrimPrefix(h, "Bearer ")
	}
	return c.Query("token")
}

// Username = username staf, atau email supplier.
func Username(c *gin.Context) string { return c.GetString(ctxUser) }

// Role = role review untuk staf ("admin", "tax", dst.).
func Role(c *gin.Context) string { return c.GetString(ctxRole) }

// VendorID = vendor_users.id pemanggil, 0 bila bukan akun supplier.
func VendorID(c *gin.Context) int { return c.GetInt(ctxUID) }
