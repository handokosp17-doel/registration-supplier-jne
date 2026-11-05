package auth

// Token sesi: payload JSON ber-base64 yang ditandatangani HMAC-SHA256.
// Formatnya "<payload>.<signature>" — cukup untuk kebutuhan aplikasi ini dan
// tidak menambah dependency JWT.
//
// Sesi staf dan sesi supplier ditandatangani dengan kunci yang BERBEDA, masing-
// masing diturunkan dari satu secret induk. Sebelumnya keduanya memakai kunci
// yang sama dan hanya dibedakan oleh field "kind" di dalam payload — artinya
// satu-satunya yang memisahkan akun supplier dari dashboard staf adalah satu
// baris perbandingan string. Dengan kunci terpisah, token supplier bahkan tidak
// berbentuk token yang sah di jalur staf: tanda tangannya gagal lebih dulu,
// sebelum isinya sempat dibaca.
//
// Konsekuensinya token yang terbit sebelum perubahan ini tidak lagi berlaku.
// Semua orang perlu masuk sekali lagi — sekali saja, bukan gangguan berulang.

import (
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"strings"
	"time"

	"backend/internal/config"
)

// Jenis pemilik token.
const (
	KindStaff  = "admin"  // akun internal JNE (admin / reviewer)
	KindVendor = "vendor" // akun supplier
)

// Claims adalah isi token.
type Claims struct {
	Sub  string `json:"sub"`  // username staf, atau email supplier
	Kind string `json:"kind"` // KindStaff | KindVendor
	UID  int    `json:"uid"`  // vendor_users.id, hanya untuk KindVendor
	Role string `json:"role"` // role review untuk staf
	Exp  int64  `json:"exp"`
	// Iat = kapan token diterbitkan. Token staf yang terbit sebelum akunnya
	// diubah (password diganti, role atau status aktif berubah) ditolak —
	// lihat staffSessionValid.
	Iat int64 `json:"iat,omitempty"`
}

// Label domain kunci. Ikut ditandatangani agar kunci staf dan kunci supplier
// tidak pernah bisa sama, apa pun isi secret induknya.
const keyDomain = "jne-vendor-portal/session/v1/"

// realmKey menurunkan kunci penandatangan satu jenis sesi dari secret induk.
//
// Turunan, bukan dua secret terpisah di environment: satu nilai yang harus
// dijaga lebih mudah dijaga benar daripada dua, dan pemisahannya tetap kuat
// karena HMAC dengan label berbeda menghasilkan kunci yang tak berhubungan.
func realmKey(kind string) []byte {
	mac := hmac.New(sha256.New, []byte(config.Get().Auth.Secret))
	mac.Write([]byte(keyDomain + kind))
	return mac.Sum(nil)
}

// ttlFor: masa berlaku sesi menurut jenis pemiliknya.
func ttlFor(kind string) time.Duration {
	if kind == KindStaff {
		return config.Get().Auth.StaffSessionTTL
	}
	return config.Get().Auth.SessionTTL
}

// IssueStaffToken membuat token untuk admin/reviewer.
func IssueStaffToken(username, role string) string {
	return sign(Claims{Sub: username, Kind: KindStaff, Role: role})
}

// IssueVendorToken membuat token untuk akun supplier.
func IssueVendorToken(email string, userID int) string {
	return sign(Claims{Sub: strings.ToLower(email), Kind: KindVendor, UID: userID, Role: "vendor"})
}

func sign(c Claims) string {
	now := time.Now()
	c.Iat = now.Unix()
	c.Exp = now.Add(ttlFor(c.Kind)).Unix()

	payload, _ := json.Marshal(c)
	encoded := base64.RawURLEncoding.EncodeToString(payload)

	mac := hmac.New(sha256.New, realmKey(c.Kind))
	mac.Write([]byte(encoded))
	return encoded + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

// Verify memeriksa tanda tangan dan masa berlaku token untuk satu jenis sesi.
//
// Jenisnya wajib disebutkan pemanggil, bukan dibaca dari token: kalau diambil
// dari isi token, penyerang tinggal menulis jenis mana pun yang ia mau, dan
// pemeriksaannya jadi memutar. Di sini token yang lolos memang ditandatangani
// dengan kunci milik jalur yang sedang diminta.
func Verify(token, kind string) (Claims, bool) {
	var c Claims

	encoded, signature, found := strings.Cut(token, ".")
	if !found || encoded == "" || signature == "" {
		return c, false
	}

	mac := hmac.New(sha256.New, realmKey(kind))
	mac.Write([]byte(encoded))
	expected := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	if subtle.ConstantTimeCompare([]byte(expected), []byte(signature)) != 1 {
		return c, false
	}

	raw, err := base64.RawURLEncoding.DecodeString(encoded)
	if err != nil {
		return c, false
	}
	if err := json.Unmarshal(raw, &c); err != nil {
		return c, false
	}
	if time.Now().Unix() > c.Exp {
		return c, false
	}
	// Isi token harus mengaku jenis yang sama dengan kunci yang memvalidasinya.
	// Tanda tangan sudah menjamin ini, tapi murah untuk dinyatakan.
	if c.Kind != kind {
		return c, false
	}
	return c, true
}
