package auth

// Token sesi: payload JSON ber-base64 yang ditandatangani HMAC-SHA256.
// Formatnya "<payload>.<signature>" — cukup untuk kebutuhan aplikasi ini dan
// tidak menambah dependency JWT.

import (
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"strings"
	"time"

	"backend/internal/config"
	"backend/internal/workflow"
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
}

func secret() []byte { return []byte(config.Get().Auth.Secret) }

// IssueStaffToken membuat token untuk admin/reviewer.
func IssueStaffToken(username, role string) string {
	return sign(Claims{Sub: username, Kind: KindStaff, Role: role})
}

// IssueVendorToken membuat token untuk akun supplier.
func IssueVendorToken(email string, userID int) string {
	return sign(Claims{Sub: strings.ToLower(email), Kind: KindVendor, UID: userID, Role: "vendor"})
}

func sign(c Claims) string {
	c.Exp = time.Now().Add(config.Get().Auth.SessionTTL).Unix()

	payload, _ := json.Marshal(c)
	encoded := base64.RawURLEncoding.EncodeToString(payload)

	mac := hmac.New(sha256.New, secret())
	mac.Write([]byte(encoded))
	return encoded + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

// Verify memeriksa tanda tangan dan masa berlaku token.
func Verify(token string) (Claims, bool) {
	var c Claims

	encoded, signature, found := strings.Cut(token, ".")
	if !found || encoded == "" || signature == "" {
		return c, false
	}

	mac := hmac.New(sha256.New, secret())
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

	// Token lama (sebelum ada multi-role) tidak punya kind/role.
	if c.Kind == "" {
		c.Kind = KindStaff
	}
	if c.Kind == KindStaff && c.Role == "" {
		c.Role = workflow.RoleAdmin
	}
	return c, true
}
