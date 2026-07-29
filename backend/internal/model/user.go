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
	CreatedAt     string `json:"created_at"`
}

// StaffUser = akun internal JNE (admin / reviewer).
type StaffUser struct {
	ID       int    `json:"id"`
	Username string `json:"username"`
	Role     string `json:"role"`
}
