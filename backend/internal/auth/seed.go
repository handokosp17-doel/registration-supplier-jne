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

// Catatan: seeding hanya MEMBUAT akun yang belum pernah dibuat. Password akun
// yang sudah ada tidak ikut diperbarui saat ADMIN_PASSWORD di .env diubah.
//
// Setiap nama yang pernah dibuat dicatat di seeded_staff_accounts dan tidak
// dibuat lagi. Tanpa catatan itu, akun bawaan yang diganti nama atau dihapus
// superadmin lahir kembali di restart berikutnya — aktif, dengan password dari
// .env — sementara superadmin mengira akunnya sudah tidak ada.

// SeedStaffAccounts membuat akun admin dan akun reviewer yang belum pernah dibuat.
func SeedStaffAccounts() {
	cfg := config.Get()

	// Database yang sudah berisi akun tetapi belum punya catatan seeding
	// adalah instalasi lama: akun bawaan yang tidak ada di sana mungkin sudah
	// sengaja diganti nama atau dihapus, jadi tidak dibuat ulang.
	var akun, tercatat int
	if err := database.DB.QueryRow(`SELECT
			(SELECT count(*) FROM admin_users), (SELECT count(*) FROM seeded_staff_accounts)`).
		Scan(&akun, &tercatat); err != nil {
		log.Printf("seed akun: gagal membaca catatan seeding: %v", err)
		return
	}
	instalasiLama := akun > 0 && tercatat == 0

	ensureStaff(cfg.Accounts.AdminUsername, cfg.Accounts.AdminPassword, workflow.RoleAdmin, instalasiLama)

	for _, role := range workflow.Roles() {
		if role == workflow.RoleAdmin {
			continue // sudah dibuat di atas
		}
		ensureStaff("jne_"+role, cfg.Accounts.ReviewerPassword, role, instalasiLama)
	}

	syncStaffEmails(cfg.Accounts.AdminUsername, cfg.Accounts.Emails)
	logStaffAccounts()
}

// syncStaffEmails menyalin alamat dari STAFF_EMAILS ke akun bawaan dengan role
// yang sama (ADMIN_USERNAME dan jne_<role>).
//
// Berbeda dari password, email SELALU diperbarui setiap backend start. Alamatnya
// bukan kredensial, dan tim internal perlu bisa memindahkan tujuan ringkasan
// harian cukup dengan mengubah .env — tanpa menyentuh database.
//
// Akun yang ditambahkan superadmin tidak ikut disentuh: emailnya milik orang
// itu sendiri dan menjadi tujuan tautan aktivasinya. Menimpanya dengan alamat
// tim membuat tautan aktivasi berikutnya terkirim ke inbox orang lain.
func syncStaffEmails(adminUsername string, emails map[string]string) {
	for role, email := range emails {
		seeded := "jne_" + role
		if role == workflow.RoleAdmin {
			seeded = adminUsername
		}
		res, err := database.DB.Exec(
			`UPDATE admin_users SET email = $1 WHERE role = $2 AND username = $3`, email, role, seeded)
		if err != nil {
			log.Printf("seed akun: gagal menyimpan email role %q: %v", role, err)
			continue
		}
		if n, _ := res.RowsAffected(); n == 0 {
			log.Printf("seed akun: PERINGATAN — STAFF_EMAILS berisi role %q, "+
				"tetapi akun bawaan %q dengan role itu tidak ada", role, seeded)
		}
	}

	// Role yang bertugas memverifikasi tetapi tidak punya alamat tidak akan
	// menerima ringkasan harian. Dicatat supaya tidak diam-diam terlewat.
	for _, role := range workflow.Roles() {
		if _, ok := emails[role]; !ok {
			log.Printf("seed akun: role %q belum punya email di STAFF_EMAILS — "+
				"tim ini tidak akan menerima ringkasan harian", role)
		}
	}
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

func ensureStaff(username, password, role string, instalasiLama bool) {
	var pernah, ada bool
	if err := database.DB.QueryRow(`SELECT
			EXISTS (SELECT 1 FROM seeded_staff_accounts WHERE username = $1),
			EXISTS (SELECT 1 FROM admin_users WHERE lower(username) = lower($1))`, username).
		Scan(&pernah, &ada); err != nil {
		log.Printf("seed akun: gagal memeriksa %q: %v", username, err)
		return
	}
	if pernah {
		return
	}
	if ada || instalasiLama {
		if !ada {
			log.Printf("seed akun: %q tidak dibuat ulang — akun bawaan ini tidak ada di database lama "+
				"(mungkin sudah diganti nama atau dihapus)", username)
		}
		recordSeeded(username)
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
	recordSeeded(username)
	log.Printf("seed akun: %q dibuat (role=%s)", username, role)
}

func recordSeeded(username string) {
	if _, err := database.DB.Exec(
		`INSERT INTO seeded_staff_accounts (username) VALUES ($1) ON CONFLICT DO NOTHING`, username); err != nil {
		log.Printf("seed akun: gagal mencatat %q: %v", username, err)
	}
}
