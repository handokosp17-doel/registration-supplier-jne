package auth

// Pembuatan akun internal JNE saat backend start.
//
// Satu akun admin (superuser) selalu ada. Selain itu, tiap role di REVIEW_STAGES
// mendapat akunnya sendiri dengan username jne_<role>, supaya alur 3 role bisa
// langsung dites begitu REVIEW_STAGES diperluas — tanpa membuat akun manual.

import (
	"log"

	"golang.org/x/crypto/bcrypt"

	"backend/internal/config"
	"backend/internal/database"
	"backend/internal/workflow"
)

// SeedStaffAccounts membuat akun admin dan akun reviewer yang belum ada.
func SeedStaffAccounts() {
	cfg := config.Get()

	ensureStaff(cfg.Accounts.AdminUsername, cfg.Accounts.AdminPassword, workflow.RoleAdmin)

	for _, role := range workflow.Stages() {
		if role == workflow.RoleAdmin {
			continue // sudah dibuat di atas
		}
		ensureStaff("jne_"+role, cfg.Accounts.ReviewerPassword, role)
	}
}

func ensureStaff(username, password, role string) {
	var count int
	if err := database.DB.QueryRow(
		`SELECT COUNT(*) FROM admin_users WHERE username = $1`, username).Scan(&count); err != nil {
		log.Printf("seed akun: gagal memeriksa %q: %v", username, err)
		return
	}
	if count > 0 {
		return
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		log.Printf("seed akun: gagal hash password %q: %v", username, err)
		return
	}
	if _, err := database.DB.Exec(
		`INSERT INTO admin_users (username, password_hash, role) VALUES ($1, $2, $3)`,
		username, string(hash), role); err != nil {
		log.Printf("seed akun: gagal membuat %q: %v", username, err)
		return
	}
	log.Printf("seed akun: %q dibuat (role=%s)", username, role)
}
