package vendor

import (
	"fmt"

	"github.com/gin-gonic/gin"

	"backend/internal/auth"
	"backend/internal/httpx"
	"backend/internal/workflow"
)

// requirePermission menolak permintaan dari akun yang role-nya tidak memegang
// sebuah tanggung jawab (lihat workflow.Perm*). apa = tindakan yang ditolak,
// mis. "menetapkan masa berlaku supplier".
func requirePermission(c *gin.Context, perm, apa string) bool {
	role := auth.Role(c)
	if workflow.Can(role, perm) {
		return true
	}
	httpx.Forbidden(c, fmt.Sprintf("Role Anda (%s) tidak memegang tanggung jawab %s, jadi tidak boleh %s. "+
		"Tanggung jawab tiap role diatur superadmin di Pengaturan → Role & Akses.",
		workflow.AccountRoleLabel(role), permissionLabel(perm), apa))
	return false
}

func permissionLabel(perm string) string {
	for _, p := range workflow.Permissions {
		if p.Key == perm {
			return p.Label
		}
	}
	return perm
}
