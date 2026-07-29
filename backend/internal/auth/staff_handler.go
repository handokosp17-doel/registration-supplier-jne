package auth

// Endpoint login untuk staf JNE (admin & reviewer).

import (
	"errors"
	"fmt"
	"log"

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

	ClearFailures(ip, in.Username)
	log.Printf("login staf berhasil: ip=%s user=%q role=%s", ip, in.Username, staff.Role)

	httpx.OK(c, gin.H{
		"token":    IssueStaffToken(in.Username, staff.Role),
		"username": in.Username,
		"role":     staff.Role,
		"stage":    workflow.StageOfRole(staff.Role),
		"stages":   workflow.Stages(),
	})
}

// GET /api/auth/me — identitas staf yang sedang login.
func StaffMe(c *gin.Context) {
	role := Role(c)
	httpx.OK(c, gin.H{
		"username": Username(c),
		"role":     role,
		"stage":    workflow.StageOfRole(role),
		"stages":   workflow.Stages(),
	})
}
