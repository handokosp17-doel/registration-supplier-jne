package auth

// Endpoint login untuk staf JNE (admin & reviewer).

import (
	"errors"
	"fmt"
	"log"
	"strings"

	"github.com/gin-gonic/gin"
	"golang.org/x/crypto/bcrypt"

	"backend/internal/httpx"
	"backend/internal/workflow"
)

// dummyHash dipakai saat username tidak ditemukan supaya durasi respons mirip
// dengan username yang valid — mencegah penebakan username lewat selisih waktu.
var dummyHash, _ = bcrypt.GenerateFromPassword([]byte("dummy-password-for-timing"), bcrypt.DefaultCost)

type staffLoginInput struct {
	Username string `json:"username" binding:"required"`
	Password string `json:"password" binding:"required"`
}

// POST /api/auth/login
func StaffLogin(c *gin.Context) {
	var in staffLoginInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Username dan password wajib diisi")
		return
	}
	if len(in.Username) > 100 || len(in.Password) > 200 {
		httpx.BadRequest(c, "Input terlalu panjang")
		return
	}

	ip := c.ClientIP()
	if wait := BlockedFor(ip, in.Username); wait > 0 {
		c.Header("Retry-After", fmt.Sprintf("%d", int(wait.Seconds())+1))
		log.Printf("login staf dibatasi: ip=%s user=%q", ip, in.Username)
		httpx.TooManyRequests(c, fmt.Sprintf(
			"Terlalu banyak percobaan login. Coba lagi dalam %d menit.", int(wait.Minutes())+1))
		return
	}

	staff, err := findStaff(in.Username)
	if err != nil {
		if !errors.Is(err, ErrNotFound) {
			httpx.Internal(c, "auth.StaffLogin", err)
			return
		}
		_ = bcrypt.CompareHashAndPassword(dummyHash, []byte(in.Password))
		RecordFailure(ip, in.Username)
		log.Printf("login staf gagal (user tidak dikenal): ip=%s user=%q", ip, in.Username)
		httpx.Unauthorized(c, "Username atau password salah")
		return
	}

	if bcrypt.CompareHashAndPassword([]byte(staff.PasswordHash), []byte(in.Password)) != nil {
		RecordFailure(ip, in.Username)
		log.Printf("login staf gagal (password salah): ip=%s user=%q", ip, in.Username)
		httpx.Unauthorized(c, "Username atau password salah")
		return
	}

	// Akun yang dinonaktifkan superadmin ditolak SETELAH passwordnya diperiksa,
	// dan dengan pesan yang sama seperti password salah. Menolaknya lebih awal
	// atau dengan kalimat khusus akan memberi tahu siapa pun yang mencoba bahwa
	// username itu ada — pemiliknya sendiri sudah tahu akunnya dimatikan, dan
	// ia bertanya ke rekannya, bukan ke layar login.
	if !staff.Active {
		RecordFailure(ip, in.Username)
		log.Printf("login staf ditolak (akun nonaktif): ip=%s user=%q", ip, in.Username)
		httpx.Unauthorized(c, "Username atau password salah")
		return
	}

	ClearFailures(ip, in.Username)
	log.Printf("login staf berhasil: ip=%s user=%q role=%s", ip, in.Username, staff.Role)

	httpx.OK(c, identity(in.Username, staff.Role, IssueStaffToken(in.Username, staff.Role)))
}

// GET /api/auth/me — identitas staf yang sedang login.
func StaffMe(c *gin.Context) {
	httpx.OK(c, identity(Username(c), Role(c), ""))
}

// identity menyusun profil staf: role, label, dan bagian data yang jadi
// tanggung jawabnya. Token hanya disertakan saat login.
func identity(username, role, token string) gin.H {
	scopes := workflow.ScopesOf(role)

	body := gin.H{
		"username":    username,
		"role":        role,
		"role_label":  workflow.RoleLabel(role),
		"role_index":  workflow.RoleIndex(role),
		"roles":       workflow.Roles(),
		"scopes":      scopes,
		"scope_label": scopeSummary(scopes),
	}
	if token != "" {
		body["token"] = token
	}
	return body
}

// scopeSummary mengubah daftar scope menjadi kalimat pendek untuk ditampilkan,
// mis. "Identitas & Dokumen" atau "Perpajakan, Pembayaran & Bank".
func scopeSummary(scopes []string) string {
	labels := make([]string, 0, len(scopes))
	for _, s := range scopes {
		if label, ok := workflow.ScopeLabel[s]; ok {
			labels = append(labels, label)
		}
	}
	return strings.Join(labels, ", ")
}
