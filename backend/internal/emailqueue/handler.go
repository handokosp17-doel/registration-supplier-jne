package emailqueue

// Endpoint antrean email untuk dashboard staf.
//
// Antrean yang tidak terlihat sama saja dengan tidak ada. Selama satu-satunya
// jejak email gagal adalah baris log di dalam container, kegagalannya baru
// ketahuan saat supplier menelepon — dan yang menelepon hanya sebagian kecil;
// sisanya diam dan mengira proses registrasinya memang selambat itu.
//
// Package terpisah dari mailer, bukan di dalamnya: package auth sudah
// mengimpor mailer untuk mengirim kode aktivasi, jadi mailer yang balik
// mengimpor auth akan membentuk lingkaran. Susunannya meniru package digest,
// yang menghadapi persoalan yang sama.
//
// Hanya admin yang boleh membukanya. Alamat email supplier bukan rahasia besar,
// tetapi daftar "siapa saja yang sedang mereset password" bukan hal yang perlu
// terbaca seluruh tim verifikator.

import (
	"strconv"

	"github.com/gin-gonic/gin"

	"backend/internal/auth"
	"backend/internal/httpx"
	"backend/internal/mailer"
	"backend/internal/workflow"
)

func requireAdmin(c *gin.Context) bool {
	if auth.Role(c) != workflow.RoleAdmin {
		httpx.Forbidden(c, "Hanya admin yang dapat membuka antrean email")
		return false
	}
	return true
}

// GET /api/email-queue — ringkasan + email yang belum sampai.
func Get(c *gin.Context) {
	if !requireAdmin(c) {
		return
	}

	summary, err := mailer.Summary()
	if err != nil {
		httpx.Internal(c, "emailqueue.Get/summary", err)
		return
	}
	entries, err := mailer.ListStuck(50)
	if err != nil {
		httpx.Internal(c, "emailqueue.Get/list", err)
		return
	}

	httpx.OK(c, gin.H{"summary": summary, "entries": entries})
}

// POST /api/email-queue/retry — kirim ulang.
//
//	{"id": 12}  satu email
//	{}          seluruh email yang sudah menyerah
func Retry(c *gin.Context) {
	if !requireAdmin(c) {
		return
	}

	var in struct {
		ID int `json:"id"`
	}
	// Body kosong berarti "semuanya"; itu bukan permintaan yang salah bentuk.
	_ = c.ShouldBindJSON(&in)

	if in.ID > 0 {
		if err := mailer.RetryNow(in.ID); err != nil {
			httpx.NotFound(c, "Email tidak ditemukan atau sudah terkirim")
			return
		}
		httpx.OK(c, gin.H{"message": "Email dimasukkan kembali ke antrean.", "count": 1})
		return
	}

	n, err := mailer.RetryAllFailed()
	if err != nil {
		httpx.Internal(c, "emailqueue.Retry/all", err)
		return
	}
	if n == 0 {
		httpx.OK(c, gin.H{"message": "Tidak ada email gagal yang perlu dikirim ulang.", "count": 0})
		return
	}
	httpx.OK(c, gin.H{
		"message": strconv.FormatInt(n, 10) + " email dimasukkan kembali ke antrean.",
		"count":   n,
	})
}
