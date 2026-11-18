package vendor

// Payment Terms vendor: berapa hari setelah tagihan diterima JNE membayar.
//
// Vendor tidak mengisinya. Setiap vendor mulai dari D030 (30 hari), lalu tim
// internal — Procurement atau Treasury — boleh menimpanya untuk vendor
// tertentu, persis seperti Hubungan Bisnis.
//
// Formatnya "D" + tiga digit jumlah hari: D014 = 14 hari, D030 = 30 hari,
// D000 = dibayar di muka/tunai. Nilainya statis — ini syarat pembayaran, bukan
// hitung mundur; tidak ada yang berkurang setiap hari.

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"

	"backend/internal/auth"
	"backend/internal/database"
	"backend/internal/httpx"
	"backend/internal/workflow"
)

// DefaultPaymentTerms = nilai awal setiap vendor. Sama dengan DEFAULT kolom
// vendors.payment_terms di migrate.go.
const DefaultPaymentTerms = "D030"

var rePaymentTerms = regexp.MustCompile(`^D\d{3}$`)

// NormalizePaymentTerms menerima "D014", "d14", "14", atau "014" dan
// mengembalikan bentuk bakunya ("D014"). Kosong tetap kosong — pemanggil yang
// memutuskan apakah kosong berarti default. ok=false bila bukan jumlah hari.
func NormalizePaymentTerms(s string) (string, bool) {
	s = strings.ToUpper(strings.TrimSpace(s))
	if s == "" {
		return "", true
	}
	angka := strings.TrimPrefix(s, "D")
	if angka == "" || len(angka) > 3 {
		return "", false
	}
	n, err := strconv.Atoi(angka)
	if err != nil || n < 0 || strings.ContainsAny(angka, "+-") {
		return "", false
	}
	out := fmt.Sprintf("D%03d", n)
	return out, rePaymentTerms.MatchString(out)
}

// PaymentTermsOrDefault dipakai jalur yang membuat vendor (impor): kosong
// berarti D030.
func PaymentTermsOrDefault(s string) (string, bool) {
	v, ok := NormalizePaymentTerms(s)
	if ok && v == "" {
		return DefaultPaymentTerms, true
	}
	return v, ok
}

// PaymentTermsDays = jumlah hari dari nilai baku, untuk teks penjelas.
func PaymentTermsDays(v string) int {
	n, _ := strconv.Atoi(strings.TrimPrefix(v, "D"))
	return n
}

type paymentTermsInput struct {
	PaymentTerms string `json:"payment_terms"`
}

// SetPaymentTerms — PUT /api/vendors/:id/payment-terms
//
// Sama dengan Hubungan Bisnis, hanya untuk registrasi yang sudah disetujui
// penuh (sudah jadi master data). Selama masih diperiksa nilainya tetap D030.
func SetPaymentTerms(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}

	if !requirePermission(c, workflow.PermSetupPaymentTerms, "mengubah Payment Terms vendor") {
		return
	}

	var in paymentTermsInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid: "+err.Error())
		return
	}
	// Mengosongkan = kembali ke default, bukan "tanpa syarat bayar".
	baru, valid := PaymentTermsOrDefault(in.PaymentTerms)
	if !valid {
		httpx.BadRequest(c, "Payment Terms harus berformat D + 3 digit jumlah hari, mis. D014 untuk 14 hari.")
		return
	}

	v, err := LoadByID(id)
	if err != nil {
		httpx.Internal(c, "vendor.SetPaymentTerms/load", err)
		return
	}
	if v == nil {
		httpx.NotFound(c, "Registrasi tidak ditemukan")
		return
	}

	if v.Status != workflow.StatusApproved {
		httpx.Conflict(c, "Payment Terms hanya bisa diubah setelah registrasi disetujui penuh (sudah jadi master data)")
		return
	}

	if v.PaymentTerms == baru {
		httpx.OK(c, gin.H{"payment_terms": baru, "unchanged": true})
		return
	}

	staf := auth.Username(c)
	if _, err := database.DB.Exec(
		`UPDATE vendors SET payment_terms = $1 WHERE id = $2`, baru, id); err != nil {
		httpx.Internal(c, "vendor.SetPaymentTerms/update", err)
		return
	}

	LogFieldChange(database.DB, id, v.Revision, "vendor.payment_terms",
		"Payment Terms", v.PaymentTerms, baru, staf)

	httpx.OK(c, gin.H{"payment_terms": baru})
}
