package auth

// Akun supplier yang dibuatkan tim internal.
//
// Registrasi bisa masuk tanpa suppliernya pernah menyentuh portal: diketik tim
// internal, atau ditarik dari berkas impor master data. Tetapi datanya tetap
// milik supplier itu — ia berhak melihatnya, mengoreksinya lewat permintaan
// ubah data, dan menerima pemberitahuan hasil verifikasinya. Tanpa akun,
// tidak satu pun dari itu bisa terjadi.
//
// Karena itu email yang ikut di data impor dipakai membuatkan akunnya, dengan
// password acak yang dikirim ke alamat itu.

import (
	"crypto/rand"
	"database/sql"
	"errors"
	"math/big"
	"strings"

	"golang.org/x/crypto/bcrypt"

	"backend/internal/database"
)

// Huruf & angka yang tidak mudah tertukar saat dibaca dari email lalu diketik
// ulang: tanpa 0/O, 1/l/I. Password ini memang dibaca manusia sekali, dan satu
// karakter yang salah baca berakhir sebagai "password saya tidak bisa".
const passwordAlphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789"

// generatedPasswordLength cukup panjang untuk tidak bisa ditebak, cukup pendek
// untuk diketik ulang dari email tanpa salah.
const generatedPasswordLength = 12

// RandomPassword membuat password acak yang pasti lolos aturan pengisian:
// panjangnya di atas batas minimum, dan selalu memuat huruf serta angka.
func RandomPassword() string {
	var sb strings.Builder
	for i := 0; i < generatedPasswordLength; i++ {
		n, err := rand.Int(rand.Reader, big.NewInt(int64(len(passwordAlphabet))))
		if err != nil {
			// Sama seperti randomToken: berhenti lebih baik daripada
			// menerbitkan rahasia yang bisa ditebak.
			panic("auth: gagal membuat password acak: " + err.Error())
		}
		sb.WriteByte(passwordAlphabet[n.Int64()])
	}
	// Dua karakter terakhir dipastikan huruf dan angka. Alfabet di atas memuat
	// keduanya, tetapi "pasti" dan "hampir pasti" berbeda ketika yang bergantung
	// padanya adalah validasi yang akan menolak passwordnya.
	out := []byte(sb.String())
	out[len(out)-2] = 'a' + byte(secureIndex(26))
	out[len(out)-1] = '2' + byte(secureIndex(8))
	return string(out)
}

func secureIndex(max int) int {
	n, err := rand.Int(rand.Reader, big.NewInt(int64(max)))
	if err != nil {
		panic("auth: gagal membuat angka acak: " + err.Error())
	}
	return int(n.Int64())
}

// EnsureVendorAccount memastikan ada akun supplier untuk sebuah email.
//
// Mengembalikan id akunnya dan password barunya. Password kosong berarti
// akunnya memang sudah ada — dan yang sudah ada TIDAK disentuh: menimpa
// passwordnya akan mengunci supplier yang selama ini sudah bisa masuk, hanya
// karena timnya kebetulan mengimpor ulang barisnya.
//
// Email kosong menghasilkan (0, "", nil): sebagian baris impor memang tidak
// membawa alamat, dan itu bukan kegagalan yang pantas menggagalkan impornya.
func EnsureVendorAccount(email, name string) (int, string, error) {
	email = normalizeEmail(email)
	if email == "" {
		return 0, "", nil
	}

	if akun, err := findVendorByEmail(email); err == nil {
		return akun.ID, "", nil
	}

	password := RandomPassword()
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return 0, "", err
	}

	// email_verified langsung TRUE: alamatnya datang dari data master yang
	// sudah dipakai berkorespondensi, bukan dari formulir yang diisi orang tak
	// dikenal. Meminta kode aktivasi untuk alamat itu berarti menambah satu
	// pintu yang tidak menjawab pertanyaan apa pun.
	var id int
	err = database.DB.QueryRow(`
		INSERT INTO vendor_users (email, name, password_hash, email_verified, must_change_password)
		VALUES ($1, $2, $3, TRUE, TRUE)
		RETURNING id`, email, name, string(hash)).Scan(&id)
	if err != nil {
		return 0, "", err
	}
	return id, password, nil
}


// ================= Ganti password sendiri =================

// ChangeOwnPassword mengganti password akun yang sedang masuk.
//
// Password lama tetap diminta sekalipun pemiliknya sudah memegang token yang
// sah: token bisa tertinggal di komputer bersama, dan yang menemukannya di sana
// tidak boleh bisa mengunci pemilik aslinya keluar dari akunnya sendiri.
//
// Mengembalikan ErrSamePassword bila yang baru sama dengan yang lama —
// "menggantinya" dengan nilai yang sama tidak mengubah apa pun, padahal yang
// lama itulah yang pernah melewati inbox dalam bentuk terbaca.
func ChangeOwnPassword(userID int, lama, baru string) error {
	akun, err := findVendorByID(userID)
	if err != nil {
		return err
	}
	if akun.PasswordHash == "" {
		return ErrNotFound
	}
	if bcrypt.CompareHashAndPassword([]byte(akun.PasswordHash), []byte(lama)) != nil {
		return ErrWrongPassword
	}
	if bcrypt.CompareHashAndPassword([]byte(akun.PasswordHash), []byte(baru)) == nil {
		return ErrSamePassword
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(baru), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	// must_change_password ikut padam di query yang sama. Dua perintah terpisah
	// bisa berhenti di tengah, dan akun dengan password baru yang masih ditandai
	// "wajib ganti" akan terus diminta mengganti password yang sudah diganti.
	_, err = database.DB.Exec(`
		UPDATE vendor_users
		   SET password_hash = $1, must_change_password = FALSE, reset_token = NULL, reset_expires_at = NULL
		 WHERE id = $2`, string(hash), userID)
	return err
}

// MustChangePassword menjawab apakah akun ini masih memakai password buatan
// tim internal. Dibaca per permintaan, bukan dititipkan di dalam token: token
// yang terbit sebelum passwordnya diganti akan terus berkata "wajib ganti"
// sampai ia kedaluwarsa, dan pemiliknya terkunci di layar yang sudah ia
// selesaikan.
func MustChangePassword(userID int) (bool, error) {
	if userID == 0 {
		return false, nil
	}
	var wajib bool
	err := database.DB.QueryRow(
		`SELECT must_change_password FROM vendor_users WHERE id = $1`, userID).Scan(&wajib)
	if errors.Is(err, sql.ErrNoRows) {
		return false, ErrNotFound
	}
	return wajib, err
}
