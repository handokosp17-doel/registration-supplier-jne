package httpx

// Penanda untuk audit log, dipasang handler dan dibaca audit.Middleware.
//
// Tinggal di httpx, bukan di package audit, karena handler login (package auth)
// perlu memasangnya — sedangkan audit membaca identitas lewat package auth.
// httpx dipakai keduanya dan tidak mengimpor siapa pun, jadi tidak ada siklus.

import "github.com/gin-gonic/gin"

const (
	// AuditActorKey = siapa pelakunya bila sesi belum ada, mis. username yang
	// dicoba di layar login.
	AuditActorKey = "audit_actor"
	// AuditNoteKey = keterangan tambahan (map[string]string), mis. alasan login
	// ditolak. Bukan isi body permintaan — itu bisa berisi password.
	AuditNoteKey = "audit_note"
)

// AuditActor menyebut pelaku untuk permintaan yang belum punya sesi.
func AuditActor(c *gin.Context, actor string) { c.Set(AuditActorKey, actor) }

// AuditNote menambah satu keterangan ke catatan audit permintaan ini.
func AuditNote(c *gin.Context, key, value string) {
	notes, _ := c.Get(AuditNoteKey)
	m, ok := notes.(map[string]string)
	if !ok {
		m = map[string]string{}
	}
	m[key] = value
	c.Set(AuditNoteKey, m)
}
