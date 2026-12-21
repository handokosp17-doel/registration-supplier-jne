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
	// Spasi di tepi dibuang (isian otomatis di ponsel sering menambahkannya),
	// dan huruf besar-kecil tidak dibedakan — juga oleh pembatas percobaan,
	// supaya "Budi" dan "budi" berbagi jatah lima kali yang sama.
	in.Username = strings.TrimSpace(in.Username)
	who := strings.ToLower(in.Username)
	httpx.AuditActor(c, in.Username)
	if len(in.Username) > 100 || len(in.Password) > 200 {
		httpx.BadRequest(c, "Input terlalu panjang")
		return
	}

	ip := c.ClientIP()
	if wait := BlockedFor(ip, who); wait > 0 {
		c.Header("Retry-After", fmt.Sprintf("%d", int(wait.Seconds())+1))
		log.Printf("login staf dibatasi: ip=%s user=%q", ip, in.Username)
		httpx.AuditNote(c, "alasan", "terlalu banyak percobaan")
		httpx.TooManyRequests(c, fmt.Sprintf(
			"Terlalu banyak percobaan login. Coba lagi dalam %d menit, atau minta admin mengirim tautan reset password.",
			int(wait.Minutes())+1))
		return
	}

	staff, err := findStaff(in.Username)
	if err != nil {
		if !errors.Is(err, ErrNotFound) {
			httpx.Internal(c, "auth.StaffLogin", err)
			return
		}
		_ = bcrypt.CompareHashAndPassword(dummyHash, []byte(in.Password))
		RecordFailure(ip, who)
		log.Printf("login staf gagal (user tidak dikenal): ip=%s user=%q", ip, in.Username)
		httpx.AuditNote(c, "alasan", "username tidak dikenal")
		httpx.Unauthorized(c, "Username atau password salah")
		return
	}

	if bcrypt.CompareHashAndPassword([]byte(staff.PasswordHash), []byte(in.Password)) != nil {
		RecordFailure(ip, who)
		log.Printf("login staf gagal (password salah): ip=%s user=%q", ip, in.Username)
		httpx.AuditNote(c, "alasan", "password salah")
		httpx.Unauthorized(c, "Username atau password salah")
		return
	}

	// Akun yang dinonaktifkan superadmin ditolak SETELAH passwordnya diperiksa,
	// dan dengan pesan yang sama seperti password salah. Menolaknya lebih awal
	// atau dengan kalimat khusus akan memberi tahu siapa pun yang mencoba bahwa
	// username itu ada — pemiliknya sendiri sudah tahu akunnya dimatikan, dan
	// ia bertanya ke rekannya, bukan ke layar login.
	if !staff.Active {
		RecordFailure(ip, who)
		log.Printf("login staf ditolak (akun nonaktif): ip=%s user=%q", ip, in.Username)
		httpx.AuditNote(c, "alasan", "akun nonaktif")
		httpx.Unauthorized(c, "Username atau password salah")
		return
	}

	// Belum diaktivasi dijawab dengan kalimatnya sendiri, tidak seperti akun
	// nonaktif: yang sampai di sini sudah memegang password yang benar, dan
	// tanpa petunjuk ini pemiliknya hanya akan mengira passwordnya salah.
	if !staff.Activated {
		log.Printf("login staf ditolak (belum aktivasi): ip=%s user=%q", ip, in.Username)
		httpx.AuditNote(c, "alasan", "belum aktivasi")
		httpx.Forbidden(c, "Akun Anda belum diaktivasi. Buka tautan aktivasi yang dikirim ke email Anda, "+
			"atau minta admin mengirim ulang.")
		return
	}

	ClearFailures(ip, who)
	log.Printf("login staf berhasil: ip=%s user=%q role=%s", ip, staff.Username, staff.Role)

	setSession(c, KindStaff, IssueStaffToken(staff.Username, staff.Role))
	body := identity(staff.Username, staff.Role)
	body["must_change_password"] = staff.MustChangePassword
	httpx.OK(c, body)
}

// GET /api/auth/me — identitas staf yang sedang login.
func StaffMe(c *gin.Context) {
	body := identity(Username(c), Role(c))
	wajib, err := staffMustChangePassword(Username(c))
	if err != nil && !errors.Is(err, ErrNotFound) {
		httpx.Internal(c, "auth.StaffMe", err)
		return
	}
	body["must_change_password"] = wajib
	httpx.OK(c, body)
}

// identity menyusun profil staf: role, label, dan bagian data yang jadi
// tanggung jawabnya. Tokennya tidak ikut — ia dibawa cookie HttpOnly.
func identity(username, role string) gin.H {
	scopes := workflow.ScopesOf(role)

	dept := workflow.DepartmentOf(role)
	body := gin.H{
		"username":   username,
		"role":       role,
		"role_label": workflow.AccountRoleLabel(role),
		// Tim akun ini (procurement/tax/treasury); kosong untuk admin. Role
		// akunnya bisa "head_tax", tetapi antrean dan progresnya milik tim.
		"department":       dept,
		"department_label": workflow.DepartmentLabel(dept),
		// Tanggung jawab yang dipegang — layar memakainya untuk menampilkan
		// tombol; server tetap memeriksanya sendiri.
		"permissions": workflow.PermissionsOf(role),
		"role_index":  workflow.RoleIndex(role),
		"roles":       workflow.Roles(),
		"scopes":      scopes,
		"scope_label": scopeSummary(scopes),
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
