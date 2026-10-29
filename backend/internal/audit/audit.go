// Package audit mencatat siapa melakukan apa, kapan, dari mana.
//
// Satu tabel, audit_log, yang dikunci trigger Postgres: UPDATE, DELETE, dan
// TRUNCATE ditolak — termasuk dari backend ini sendiri. Satu-satunya jalan
// keluar sebuah baris adalah pembersihan masa simpan (Purge), yang membuka
// kuncinya hanya di dalam transaksinya sendiri.
//
// Pencatatnya satu middleware untuk seluruh API (Middleware): setiap
// permintaan yang MENGUBAH data, ditambah GET yang membuka data sensitif
// (dokumen, export, templat), tercatat otomatis lengkap dengan statusnya. Tidak
// ada handler yang harus ingat memanggil apa pun; yang perlu menambah konteks
// — mis. username yang dicoba saat login gagal — memakai httpx.AuditActor dan
// httpx.AuditNote.
//
// Isi body permintaan TIDAK pernah dicatat: di sana ada password, NPWP, dan
// nomor rekening. Nilai lama → baru atas data vendor sudah tercatat terpisah
// di vendor_change_log.
package audit

import (
	"encoding/json"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"backend/internal/auth"
	"backend/internal/database"
	"backend/internal/httpx"
)

// Entry = satu baris audit_log.
type Entry struct {
	At         time.Time         `json:"at"`
	Actor      string            `json:"actor"`
	ActorKind  string            `json:"actor_kind"` // staff | vendor | anon | system
	Role       string            `json:"role"`
	IP         string            `json:"ip"`
	UserAgent  string            `json:"user_agent"`
	Action     string            `json:"action"`
	Label      string            `json:"label"`
	Method     string            `json:"method"`
	Route      string            `json:"route"`
	TargetType string            `json:"target_type"`
	TargetID   string            `json:"target_id"`
	Status     int               `json:"status"`
	Outcome    string            `json:"outcome"` // ok | fail
	Detail     map[string]string `json:"detail"`
}

// Write menyimpan satu catatan. Kegagalannya tidak membatalkan aksi yang
// dicatat — aksinya sudah terjadi — tetapi ditulis ke log container supaya
// lubang di audit log sendiri tetap meninggalkan jejak.
func Write(e Entry) {
	if e.Detail == nil {
		e.Detail = map[string]string{}
	}
	detail, _ := json.Marshal(e.Detail)
	if _, err := database.DB.Exec(`
		INSERT INTO audit_log (actor, actor_kind, role, ip, user_agent, action, method, route,
			target_type, target_id, status, outcome, detail)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
		e.Actor, e.ActorKind, e.Role, e.IP, e.UserAgent, e.Action, e.Method, e.Route,
		e.TargetType, e.TargetID, e.Status, e.Outcome, string(detail)); err != nil {
		log.Printf("audit: GAGAL mencatat %s oleh %q (%s %s, status %d): %v",
			e.Action, e.Actor, e.Method, e.Route, e.Status, err)
	}
}

// Middleware mencatat permintaan setelah handler-nya selesai.
func Middleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Next()

		method, route := c.Request.Method, c.FullPath()
		if route == "" || !strings.HasPrefix(route, "/api/") {
			return // 404: tidak ada rute, tidak ada aksi
		}
		switch method {
		case http.MethodOptions, http.MethodHead:
			return
		case http.MethodGet:
			if !watchedGET(route) {
				return
			}
		case http.MethodPost:
			if readOnlyPOST[route] {
				return
			}
		}

		e := entryFrom(c, method, route)
		// Dicatat di goroutine terpisah supaya jawaban ke pengguna tidak
		// menunggu INSERT. Seluruh nilainya sudah disalin dari gin.Context di
		// atas — context itu dipakai ulang gin setelah fungsi ini kembali.
		go Write(e)
	}
}

func entryFrom(c *gin.Context, method, route string) Entry {
	a := actionFor(method, route)
	e := Entry{
		Actor:     auth.Username(c),
		Role:      auth.Role(c),
		IP:        c.ClientIP(),
		UserAgent: truncate(c.Request.UserAgent(), 300),
		Action:    a.Name,
		Method:    method,
		Route:     route,
		Status:    c.Writer.Status(),
		Detail:    map[string]string{},
	}
	switch auth.Kind(c) {
	case auth.KindStaff:
		e.ActorKind = "staff"
	case auth.KindVendor:
		e.ActorKind = "vendor"
	default:
		e.ActorKind = "anon"
	}
	if e.Actor == "" {
		if v, ok := c.Get(httpx.AuditActorKey); ok {
			e.Actor, _ = v.(string)
		}
	}
	if e.Status >= 400 {
		e.Outcome = "fail"
	} else {
		e.Outcome = "ok"
	}
	e.TargetType, e.TargetID = targetOf(route, c.Param)

	// Parameter rute & query (tanpa token apa pun) — cukup untuk tahu objek
	// mana yang disentuh tanpa menyalin isi permintaan.
	for _, p := range c.Params {
		e.Detail["param."+p.Key] = truncate(p.Value, 200)
	}
	for k, v := range c.Request.URL.Query() {
		if strings.Contains(strings.ToLower(k), "token") || len(v) == 0 {
			continue
		}
		e.Detail["query."+k] = truncate(v[0], 200)
	}
	if v, ok := c.Get(httpx.AuditNoteKey); ok {
		if m, ok := v.(map[string]string); ok {
			for k, val := range m {
				e.Detail[k] = truncate(val, 500)
			}
		}
	}
	if len(c.Errors) > 0 {
		e.Detail["error"] = truncate(c.Errors.Last().Error(), 300)
	}
	return e
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "…"
}
