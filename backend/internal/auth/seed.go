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

// Catatan: seeding hanya MEMBUAT akun yang belum ada. Password akun yang sudah
// ada tidak ikut diperbarui saat ADMIN_PASSWORD di .env diubah — hapus barisnya
// dari admin_users lalu restart backend bila ingin mereset.

// SeedStaffAccounts membuat akun admin dan akun reviewer yang belum ada.
func SeedStaffAccounts() {
	cfg := config.Get()

	ensureStaff(cfg.Accounts.AdminUsername, cfg.Accounts.AdminPassword, workflow.RoleAdmin)

	for _, role := range workflow.Roles() {
		if role == workflow.RoleAdmin {
			continue // sudah dibuat di atas
		}
		ensureStaff("jne_"+role, cfg.Accounts.ReviewerPassword, role)
	}

	logStaffAccounts()
}

// logStaffAccounts mencetak seluruh akun staf beserta rolenya saat startup.
//
// Tanpa ini, kondisi "akun reviewer tidak muncul" sulit didiagnosis: ensureStaff
// hanya mencetak akun yang BARU dibuat, jadi kalau akunnya sudah ada (atau
// REVIEW_STAGES tidak terbaca) log-nya sunyi sama sekali.
func logStaffAccounts() {
	rows, err := database.DB.Query(`SELECT username, role FROM admin_users ORDER BY id`)
	if err != nil {
		log.Printf("seed akun: gagal membaca daftar akun: %v", err)
		return
	}
	defer rows.Close()

	type account struct{ username, role string }
	accounts := []account{}
	for rows.Next() {
		var a account
		if err := rows.Scan(&a.username, &a.role); err != nil {
			log.Printf("seed akun: gagal membaca baris: %v", err)
			return
		}
		accounts = append(accounts, a)
	}

	log.Printf("akun staf tersedia (%d):", len(accounts))
	for _, a := range accounts {
		log.Printf("  - %-18s role=%-12s memeriksa: %v", a.username, a.role, workflow.ScopesOf(a.role))
	}

	// Peringatan bila ada role verifikator yang belum punya akun. Penyebab paling
	// sering: REVIEW_STAGES tidak terbaca, atau akun lama masih ada di database
	// sehingga seeding dilewati.
	existing := map[string]bool{}
	for _, a := range accounts {
		existing[a.role] = true
	}
	for _, role := range workflow.Roles() {
		if !existing[role] {
			log.Printf("seed akun: PERINGATAN — role %q belum punya akun di database", role)
		}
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
