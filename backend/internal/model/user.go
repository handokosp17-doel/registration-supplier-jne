package model

// VendorUser = akun supplier. Ada dua cara membuatnya:
//   - Daftar sendiri dengan email + password (PasswordHash terisi)
//   - Masuk dengan Google (GoogleSub terisi)
//
// Satu akun bisa memiliki keduanya: supplier yang daftar via email lalu masuk
// dengan Google memakai alamat yang sama akan tertaut ke akun yang sama.
type VendorUser struct {
	ID            int    `json:"id"`
	Email         string `json:"email"`
	Name          string `json:"name"`
	Picture       string `json:"picture"`
	EmailVerified bool   `json:"email_verified"`
	HasPassword   bool   `json:"has_password"`
	HasGoogle     bool   `json:"has_google"`
	// MustChangePassword: akun yang passwordnya dibuatkan tim internal. Portal
	// menahannya di layar ganti password sampai pemiliknya memilih sendiri.
	MustChangePassword bool   `json:"must_change_password"`
	CreatedAt          string `json:"created_at"`
}

// StaffUser = akun internal JNE (admin / reviewer).
//
// Active dikelola superadmin. Akun yang nonaktif tidak bisa login, tetapi
// barisnya tetap ada supaya keputusan verifikasi yang pernah dicatat atas
// namanya tidak kehilangan pemiliknya.
type StaffUser struct {
	ID        int    `json:"id"`
	Username  string `json:"username"`
	Role      string `json:"role"`
	RoleLabel string `json:"role_label"`
	Email     string `json:"email"`
	Active    bool   `json:"active"`
	// Activated: pemiliknya sudah membuka tautan aktivasi di emailnya. Akun
	// buatan superadmin baru bisa dipakai masuk setelah ini.
	Activated bool   `json:"activated"`
	CreatedAt string `json:"created_at"`
}
