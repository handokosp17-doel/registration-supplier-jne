package router

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"backend/internal/config"
)

// maxRequestBody membatasi ukuran body request. Unggahan multipart terbesar
// sekitar 12 MB, jadi 15 MB memberi ruang untuk boundary dan field lain.
const maxRequestBody = 15 << 20

// cors mengizinkan frontend memanggil API.
//
// Relevan hanya bila frontend dan backend berbeda origin — mis. frontend di
// Vercel, backend di Railway. Pada penempatan satu asal (Docker Compose, atau
// satu server di belakang satu proxy), browser tidak pernah melihat permintaan
// lintas origin dan header di bawah tidak dipakai siapa pun.
//
// ALLOWED_ORIGIN boleh berisi beberapa origin dipisah koma:
//
//	ALLOWED_ORIGIN=https://vendor.jne.co.id,https://vendor-jne.vercel.app
//
// Yang dikirim balik adalah origin PEMINTA yang cocok, bukan seluruh daftar.
// Spesifikasi CORS hanya mengizinkan satu nilai pada Access-Control-Allow-Origin;
// mengirim daftar dipisah koma membuat browser menolak semuanya.
func cors(cfg config.Config) gin.HandlerFunc {
	allowed := parseOrigins(cfg.Server.AllowedOrigin)
	semua := allowed["*"] != nil

	return func(c *gin.Context) {
		origin := c.GetHeader("Origin")

		switch {
		case semua:
			c.Header("Access-Control-Allow-Origin", "*")
		case origin != "" && allowed[origin] != nil:
			c.Header("Access-Control-Allow-Origin", origin)
			// Jawabannya bergantung pada Origin yang diminta, jadi cache mana
			// pun di depan backend harus menyimpannya per-origin. Tanpa Vary,
			// satu jawaban untuk origin A bisa disajikan ulang kepada origin B
			// dan browser B menolaknya — kegagalan yang muncul acak dan sulit
			// dilacak justru karena tergantung isi cache.
			c.Header("Vary", "Origin")
		default:
			c.Header("Vary", "Origin")
		}

		c.Header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		c.Header("Access-Control-Allow-Headers", "Content-Type, Authorization")
		// Tanpa ini browser melakukan preflight untuk SETIAP permintaan
		// ber-Authorization — dua perjalanan bolak-balik untuk satu panggilan,
		// dan pada koneksi seluler itu terasa.
		c.Header("Access-Control-Max-Age", "600")

		if c.Request.Method == http.MethodOptions {
			c.AbortWithStatus(http.StatusNoContent)
			return
		}
		c.Next()
	}
}

// parseOrigins memecah ALLOWED_ORIGIN menjadi himpunan yang bisa dicari cepat.
//
// Nilainya map[string]any dan bukan map[string]bool supaya pemeriksaannya
// ditulis `allowed[origin] != nil` — sengaja tidak memakai bentuk dua-nilai
// yang mudah tertulis terbalik saat diubah nanti.
func parseOrigins(raw string) map[string]any {
	out := map[string]any{}
	for _, part := range strings.Split(raw, ",") {
		// Garis miring di ujung dibuang: browser mengirim Origin tanpa itu,
		// jadi "https://app.vercel.app/" yang tersalin dari address bar tidak
		// akan pernah cocok, dan sebabnya tidak terlihat dari mana pun.
		if p := strings.TrimRight(strings.TrimSpace(part), "/"); p != "" {
			out[p] = struct{}{}
		}
	}
	if len(out) == 0 {
		out["*"] = struct{}{}
	}
	return out
}

// securityHeaders memasang header pengaman dasar dan membatasi ukuran body.
func securityHeaders() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxRequestBody)

		c.Header("X-Content-Type-Options", "nosniff")
		c.Header("X-Frame-Options", "DENY")
		c.Header("Referrer-Policy", "no-referrer")
		// Respons API berisi data vendor & token — jangan pernah di-cache.
		c.Header("Cache-Control", "no-store")

		c.Next()
	}
}
