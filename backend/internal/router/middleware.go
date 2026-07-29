package router

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"backend/internal/config"
)

// maxRequestBody membatasi ukuran body request. Unggahan multipart terbesar
// sekitar 12 MB, jadi 15 MB memberi ruang untuk boundary dan field lain.
const maxRequestBody = 15 << 20

// cors mengizinkan frontend memanggil API.
// Di produksi, isi ALLOWED_ORIGIN dengan origin frontend, mis. https://vendor.jne.co.id
func cors(cfg config.Config) gin.HandlerFunc {
	origin := cfg.Server.AllowedOrigin

	return func(c *gin.Context) {
		c.Header("Access-Control-Allow-Origin", origin)
		c.Header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		c.Header("Access-Control-Allow-Headers", "Content-Type, Authorization")

		if c.Request.Method == http.MethodOptions {
			c.AbortWithStatus(http.StatusNoContent)
			return
		}
		c.Next()
	}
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
