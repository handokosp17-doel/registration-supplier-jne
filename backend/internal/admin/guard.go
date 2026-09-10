package admin

// Penjaga seluruh rute /api/admin.
//
// Berbeda dari pembatasan Procurement pada masa berlaku dan keputusan
// permintaan ubah — yang ditulis di dalam masing-masing handler — di sini
// penjaganya dipasang sebagai middleware untuk seluruh grup. Alasannya: di sana
// yang dibatasi adalah SATU tindakan di antara banyak yang boleh dilakukan
// semua staf, jadi pemeriksaannya wajar berada di sebelah tindakan itu. Di sini
// tidak ada satu pun rute yang boleh disentuh selain admin, dan aturan yang
// berlaku untuk semuanya lebih aman dinyatakan sekali daripada diulang di tiap
// handler — pengulangan itulah yang suatu saat terlewat pada handler baru.

import (
	"github.com/gin-gonic/gin"

	"backend/internal/auth"
	"backend/internal/httpx"
	"backend/internal/workflow"
)

// Only meloloskan hanya akun ber-role admin.
func Only() gin.HandlerFunc {
	return func(c *gin.Context) {
		if auth.Role(c) != workflow.RoleAdmin {
			httpx.Forbidden(c, "Halaman ini hanya untuk akun admin.")
			c.Abort()
			return
		}
		c.Next()
	}
}
