package main

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"log"
	"net/http"
	"fmt"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"golang.org/x/crypto/bcrypt"
)

// ================= Secret & token (HMAC-SHA256, stdlib) =================

var authSecret []byte

func initAuthSecret() {
	if s := os.Getenv("AUTH_SECRET"); s != "" {
		authSecret = []byte(s)
		return
	}
	// Fallback: random secret per boot (token hangus saat restart).
	// Set AUTH_SECRET di environment untuk produksi.
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		log.Fatalf("Cannot generate auth secret: %v", err)
	}
	authSecret = []byte(hex.EncodeToString(b))
	log.Println("WARNING: AUTH_SECRET not set, using random secret (tokens invalidated on restart)")
}

// tokenClaims dipakai untuk dua jenis akun:
//   - Kind "admin"  : staf JNE (admin / reviewer). Sub = username, Role = peran review.
//   - Kind "vendor" : supplier yang login lewat Google. Sub = email, UID = vendor_users.id.
type tokenClaims struct {
	Sub  string `json:"sub"`
	Kind string `json:"kind"`
	UID  int    `json:"uid"`
	Role string `json:"role"`
	Exp  int64  `json:"exp"`
}

func signClaims(c tokenClaims, ttl time.Duration) string {
	c.Exp = time.Now().Add(ttl).Unix()
	payload, _ := json.Marshal(c)
	p := base64.RawURLEncoding.EncodeToString(payload)
	mac := hmac.New(sha256.New, authSecret)
	mac.Write([]byte(p))
	sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return p + "." + sig
}

func signToken(username, role string, ttl time.Duration) string {
	return signClaims(tokenClaims{Sub: username, Kind: kindAdmin, Role: role}, ttl)
}

func signVendorToken(email string, uid int, ttl time.Duration) string {
	return signClaims(tokenClaims{Sub: email, Kind: kindVendor, UID: uid, Role: "vendor"}, ttl)
}

func verifyToken(token string) (tokenClaims, bool) {
	var c tokenClaims
	parts := strings.Split(token, ".")
	if len(parts) != 2 {
		return c, false
	}
	mac := hmac.New(sha256.New, authSecret)
	mac.Write([]byte(parts[0]))
	expected := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	if subtle.ConstantTimeCompare([]byte(expected), []byte(parts[1])) != 1 {
		return c, false
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return c, false
	}
	if err := json.Unmarshal(raw, &c); err != nil {
		return c, false
	}
	if time.Now().Unix() > c.Exp {
		return c, false
	}
	// Token lama (sebelum ada multi-role) tidak punya "kind" — perlakukan sebagai admin.
	if c.Kind == "" {
		c.Kind = kindAdmin
	}
	if c.Kind == kindAdmin && c.Role == "" {
		c.Role = roleAdmin
	}
	return c, true
}

// ================= Migration & seed =================

func migrateUsers() {
	schema := `
	CREATE TABLE IF NOT EXISTS admin_users (
		id SERIAL PRIMARY KEY,
		username TEXT UNIQUE NOT NULL,
		password_hash TEXT NOT NULL,
		role TEXT NOT NULL DEFAULT 'admin',
		created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	);

	-- Akun supplier. Login-nya lewat Google OAuth, jadi tidak ada kolom password.
	CREATE TABLE IF NOT EXISTS vendor_users (
		id SERIAL PRIMARY KEY,
		google_sub TEXT UNIQUE NOT NULL,
		email TEXT UNIQUE NOT NULL,
		name TEXT NOT NULL DEFAULT '',
		picture TEXT NOT NULL DEFAULT '',
		created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
		last_login_at TIMESTAMPTZ
	);`
	if _, err := db.Exec(schema); err != nil {
		log.Fatalf("Users migration failed: %v", err)
	}
}

// seedReviewerUsers membuat satu akun staf per stage review yang belum ada,
// supaya alur 3 role bisa langsung dites saat REVIEW_STAGES diperluas.
// Password diambil dari REVIEWER_PASSWORD (default sama dengan ADMIN_PASSWORD).
func seedReviewerUsers() {
	password := os.Getenv("REVIEWER_PASSWORD")
	if password == "" {
		password = os.Getenv("ADMIN_PASSWORD")
	}
	if password == "" {
		password = "Jn3@2026!"
	}
	for _, role := range reviewStages {
		if role == roleAdmin {
			continue // sudah dibuat oleh seedAdminUser
		}
		username := "jne_" + role
		var count int
		if err := db.QueryRow("SELECT COUNT(*) FROM admin_users WHERE username = $1", username).Scan(&count); err != nil {
			log.Printf("Reviewer seed check failed (%s): %v", username, err)
			continue
		}
		if count > 0 {
			continue
		}
		hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
		if err != nil {
			log.Printf("Hash reviewer password failed: %v", err)
			continue
		}
		if _, err := db.Exec(`INSERT INTO admin_users (username, password_hash, role) VALUES ($1, $2, $3)`,
			username, string(hash), role); err != nil {
			log.Printf("Reviewer seed insert failed (%s): %v", username, err)
			continue
		}
		log.Printf("Seeded reviewer user %q (role=%s)", username, role)
	}
}

func seedAdminUser() {
	username := os.Getenv("ADMIN_USERNAME")
	if username == "" {
		username = "jne_admin"
	}
	password := os.Getenv("ADMIN_PASSWORD")
	if password == "" {
		password = "Jn3@2026!"
	}

	var count int
	if err := db.QueryRow("SELECT COUNT(*) FROM admin_users WHERE username = $1", username).Scan(&count); err != nil {
		log.Fatalf("Admin seed check failed: %v", err)
	}
	if count > 0 {
		log.Printf("Admin user %q already exists", username)
		return
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		log.Fatalf("Hash admin password failed: %v", err)
	}
	if _, err := db.Exec(`INSERT INTO admin_users (username, password_hash, role) VALUES ($1, $2, 'admin')`,
		username, string(hash)); err != nil {
		log.Fatalf("Admin seed insert failed: %v", err)
	}
	log.Printf("Seeded admin user %q", username)
}

// ================= Rate limiting login =================
//
// Sliding window sederhana in-memory:
// - per IP           : maks 20 percobaan gagal / 15 menit
// - per IP+username  : maks 5 percobaan gagal / 15 menit
// Saat limit tercapai, login diblokir sampai window berakhir (HTTP 429 + Retry-After).

const (
	loginWindow     = 15 * time.Minute
	maxFailPerIP    = 20
	maxFailPerCombo = 5
)

type failEntry struct {
	count   int
	firstAt time.Time
}

var (
	loginFailMu sync.Mutex
	loginFails  = map[string]*failEntry{}
)

// loginBlocked mengembalikan sisa waktu blokir (>0 jika masih diblokir).
func loginBlocked(ip, username string) time.Duration {
	loginFailMu.Lock()
	defer loginFailMu.Unlock()
	now := time.Now()

	check := func(key string, max int) time.Duration {
		e, ok := loginFails[key]
		if !ok {
			return 0
		}
		if now.Sub(e.firstAt) > loginWindow {
			delete(loginFails, key)
			return 0
		}
		if e.count >= max {
			return loginWindow - now.Sub(e.firstAt)
		}
		return 0
	}

	if d := check("ip:"+ip, maxFailPerIP); d > 0 {
		return d
	}
	return check("cb:"+ip+"|"+username, maxFailPerCombo)
}

func recordLoginFail(ip, username string) {
	loginFailMu.Lock()
	defer loginFailMu.Unlock()
	now := time.Now()

	// Pembersihan entry kadaluarsa agar map tidak tumbuh tanpa batas
	if len(loginFails) > 10000 {
		for k, e := range loginFails {
			if now.Sub(e.firstAt) > loginWindow {
				delete(loginFails, k)
			}
		}
	}

	bump := func(key string) {
		e, ok := loginFails[key]
		if !ok || now.Sub(e.firstAt) > loginWindow {
			loginFails[key] = &failEntry{count: 1, firstAt: now}
			return
		}
		e.count++
	}
	bump("ip:" + ip)
	bump("cb:" + ip + "|" + username)
}

func clearLoginFails(ip, username string) {
	loginFailMu.Lock()
	defer loginFailMu.Unlock()
	delete(loginFails, "cb:"+ip+"|"+username)
}

// dummyHash dipakai saat username tidak ditemukan, supaya durasi respons
// mirip dengan username valid (mencegah user enumeration via timing).
var dummyHash, _ = bcrypt.GenerateFromPassword([]byte("dummy-password-for-timing"), bcrypt.DefaultCost)

// ================= Handlers & middleware =================

type loginInput struct {
	Username string `json:"username" binding:"required"`
	Password string `json:"password" binding:"required"`
}

func login(c *gin.Context) {
	var in loginInput
	if err := c.ShouldBindJSON(&in); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Username dan password wajib diisi"})
		return
	}
	if len(in.Username) > 100 || len(in.Password) > 200 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Input terlalu panjang"})
		return
	}

	ip := c.ClientIP()
	if wait := loginBlocked(ip, in.Username); wait > 0 {
		c.Header("Retry-After", fmt.Sprintf("%d", int(wait.Seconds())+1))
		log.Printf("login rate-limited: ip=%s user=%q", ip, in.Username)
		c.JSON(http.StatusTooManyRequests, gin.H{
			"error": fmt.Sprintf("Terlalu banyak percobaan login. Coba lagi dalam %d menit.", int(wait.Minutes())+1),
		})
		return
	}

	var hash, role string
	err := db.QueryRow("SELECT password_hash, role FROM admin_users WHERE username = $1", in.Username).Scan(&hash, &role)
	if err != nil {
		// Samakan durasi respons dengan username valid (anti user-enumeration)
		_ = bcrypt.CompareHashAndPassword(dummyHash, []byte(in.Password))
		recordLoginFail(ip, in.Username)
		log.Printf("login failed (unknown user): ip=%s user=%q", ip, in.Username)
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Username atau password salah"})
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(hash), []byte(in.Password)) != nil {
		recordLoginFail(ip, in.Username)
		log.Printf("login failed (wrong password): ip=%s user=%q", ip, in.Username)
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Username atau password salah"})
		return
	}

	clearLoginFails(ip, in.Username)
	log.Printf("login success: ip=%s user=%q role=%s", ip, in.Username, role)
	c.JSON(http.StatusOK, gin.H{
		"token":    signToken(in.Username, role, 12*time.Hour),
		"username": in.Username,
		"role":     role,
		"stage":    stageOfRole(role),
		"stages":   reviewStages,
	})
}

func me(c *gin.Context) {
	role := c.GetString("auth_role")
	c.JSON(http.StatusOK, gin.H{
		"username": c.GetString("auth_user"),
		"role":     role,
		"stage":    stageOfRole(role),
		"stages":   reviewStages,
	})
}

// bearerToken mengambil token dari header "Authorization: Bearer <token>"
// atau query param ?token=<token> (untuk link langsung: export Excel & file dokumen).
func bearerToken(c *gin.Context) string {
	if h := c.GetHeader("Authorization"); strings.HasPrefix(h, "Bearer ") {
		return strings.TrimPrefix(h, "Bearer ")
	}
	return c.Query("token")
}

// staffRequired = khusus akun JNE (admin & reviewer), bukan akun vendor.
func staffRequired() gin.HandlerFunc {
	return func(c *gin.Context) {
		claims, ok := verifyToken(bearerToken(c))
		if !ok || claims.Kind != kindAdmin {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized"})
			return
		}
		c.Set("auth_user", claims.Sub)
		c.Set("auth_kind", claims.Kind)
		c.Set("auth_role", claims.Role)
		c.Next()
	}
}

// vendorRequired = khusus akun supplier hasil login Google.
func vendorRequired() gin.HandlerFunc {
	return func(c *gin.Context) {
		claims, ok := verifyToken(bearerToken(c))
		if !ok || claims.Kind != kindVendor || claims.UID == 0 {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized"})
			return
		}
		c.Set("auth_user", claims.Sub)
		c.Set("auth_kind", claims.Kind)
		c.Set("auth_role", claims.Role)
		c.Set("auth_uid", claims.UID)
		c.Next()
	}
}
