package httpx

// Helper respons JSON supaya handler tidak dipenuhi gin.H{"error": ...}
// dan format error selalu konsisten: {"error": "pesan"}.

import (
	"log"
	"net/http"

	"github.com/gin-gonic/gin"
)

// OK = 200 dengan body apa pun.
func OK(c *gin.Context, body any) { c.JSON(http.StatusOK, body) }

// Created = 201.
func Created(c *gin.Context, body any) { c.JSON(http.StatusCreated, body) }

// Done = 200 {"ok": true}, untuk aksi yang tidak perlu mengembalikan data.
func Done(c *gin.Context) { c.JSON(http.StatusOK, gin.H{"ok": true}) }

// BadRequest = 400, biasanya karena input tidak valid.
func BadRequest(c *gin.Context, msg string) { fail(c, http.StatusBadRequest, msg) }

// Unauthorized = 401, token tidak ada / tidak valid / kedaluwarsa.
func Unauthorized(c *gin.Context, msg string) {
	if msg == "" {
		msg = "Sesi Anda tidak valid atau sudah berakhir. Silakan masuk lagi."
	}
	fail(c, http.StatusUnauthorized, msg)
}

// Forbidden = 403, sudah login tapi tidak berhak.
func Forbidden(c *gin.Context, msg string) { fail(c, http.StatusForbidden, msg) }

// NotFound = 404.
func NotFound(c *gin.Context, msg string) { fail(c, http.StatusNotFound, msg) }

// Conflict = 409, aksi bertentangan dengan status data saat ini.
func Conflict(c *gin.Context, msg string) { fail(c, http.StatusConflict, msg) }

// ConflictWith = 409 dengan keterangan tambahan, mis. saran langkah berikutnya
// yang dipakai frontend untuk menampilkan tombol yang tepat.
func ConflictWith(c *gin.Context, msg string, extra gin.H) {
	body := gin.H{"error": msg}
	for k, v := range extra {
		body[k] = v
	}
	c.JSON(http.StatusConflict, body)
}

// TooManyRequests = 429.
func TooManyRequests(c *gin.Context, msg string) { fail(c, http.StatusTooManyRequests, msg) }

// TooManyRequestsWith = 429 beserta keterangan tambahan.
//
// Dipakai untuk menyertakan sisa waktu tunggu: tanpa angkanya, satu-satunya
// cara klien tahu kapan boleh mencoba lagi adalah menebak, dan tombol yang
// menghitung mundur dengan tebakan sendiri akan menyala lebih cepat daripada
// servernya mengizinkan.
func TooManyRequestsWith(c *gin.Context, msg string, extra gin.H) {
	body := gin.H{"error": msg}
	for k, v := range extra {
		body[k] = v
	}
	c.JSON(http.StatusTooManyRequests, body)
}

// ServiceUnavailable = 503, layanan pendukung sedang tidak bisa dihubungi.
//
// Dibedakan dari 400: tidak ada yang salah dengan permintaan pengguna, dan
// mencoba lagi nanti memang masuk akal — pesan 400 justru membuat orang
// memperbaiki sesuatu yang tidak rusak.
func ServiceUnavailable(c *gin.Context, msg string) { fail(c, http.StatusServiceUnavailable, msg) }

// Internal = 500. Detail error dicatat ke log, pesan ke klien tetap umum
// supaya struktur internal tidak bocor.
func Internal(c *gin.Context, where string, err error) {
	log.Printf("error di %s: %v", where, err)
	fail(c, http.StatusInternalServerError, "Terjadi kesalahan pada server. Silakan coba lagi.")
}

// AbortUnauthorized dipakai di middleware: menghentikan chain sekaligus membalas 401.
func AbortUnauthorized(c *gin.Context) {
	c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{
		"error": "Sesi Anda tidak valid atau sudah berakhir. Silakan masuk lagi.",
	})
}

func fail(c *gin.Context, code int, msg string) {
	c.JSON(code, gin.H{"error": msg})
}
