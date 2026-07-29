package main

import (
	"log"
	"net/http"
	"os"

	"github.com/gin-gonic/gin"
)

var uploadDir string

func corsMiddleware() gin.HandlerFunc {
	// Produksi: set ALLOWED_ORIGIN ke origin frontend (mis. https://vendor.jne.co.id)
	origin := os.Getenv("ALLOWED_ORIGIN")
	if origin == "" {
		origin = "*"
	}
	return func(c *gin.Context) {
		c.Header("Access-Control-Allow-Origin", origin)
		c.Header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		c.Header("Access-Control-Allow-Headers", "Content-Type, Authorization")
		if c.Request.Method == http.MethodOptions {
			c.AbortWithStatus(http.StatusNoContent)
			return
		}
		c.Next()
	}
}

func securityMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		// Batasi ukuran body request (upload multipart terbesar ~12MB)
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 15<<20)

		c.Header("X-Content-Type-Options", "nosniff")
		c.Header("X-Frame-Options", "DENY")
		c.Header("Referrer-Policy", "no-referrer")
		// Respons API jangan di-cache (berisi data vendor / token)
		c.Header("Cache-Control", "no-store")
		c.Next()
	}
}

func main() {
	uploadDir = os.Getenv("UPLOAD_DIR")
	if uploadDir == "" {
		uploadDir = "./uploads"
	}
	if err := os.MkdirAll(uploadDir, 0o755); err != nil {
		log.Fatalf("Cannot create upload dir: %v", err)
	}

	connectDB()
	// migrateUsers dulu: tabel vendor_users direferensikan oleh vendors.owner_user_id.
	migrateUsers()
	migrate()
	seedPphReference()
	initReviewStages()
	seedAdminUser()
	seedReviewerUsers()
	initAuthSecret()

	if !googleConfigured() {
		log.Println("WARNING: GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET belum diset — login supplier lewat Google tidak akan berfungsi")
	}
	if !smtpConfigured() {
		log.Println("INFO: SMTP belum dikonfigurasi — email notifikasi hanya dicetak ke log")
	}

	r := gin.Default()
	// Hanya percaya header X-Forwarded-For dari proxy internal
	// (Next.js rewrite / reverse proxy di jaringan lokal & docker)
	if err := r.SetTrustedProxies([]string{"127.0.0.1", "::1", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"}); err != nil {
		log.Fatalf("SetTrustedProxies failed: %v", err)
	}
	r.Use(corsMiddleware(), securityMiddleware())
	r.MaxMultipartMemory = 12 << 20

	r.GET("/api/ping", func(c *gin.Context) {
		c.JSON(200, gin.H{"message": "Backend Gin berhasil berjalan di Docker!"})
	})

	// Publik
	r.GET("/api/reference/pph", getPphReference)
	r.POST("/api/auth/login", login)                        // login staf JNE
	r.GET("/api/auth/google/status", googleStatus)          // apakah login Google siap dipakai
	r.GET("/api/auth/google/start", googleStart)            // mulai login supplier
	r.GET("/api/auth/google/callback", googleCallback)      // Google mengembalikan user ke sini

	// Supplier (token hasil login Google)
	vendor := r.Group("/api", vendorRequired())
	vendor.GET("/vendor/me", vendorMe)
	vendor.POST("/vendors", createVendor)                              // buat registrasi (status draft)
	vendor.POST("/vendors/:id/documents", uploadDocument)              // upload / ganti dokumen
	vendor.GET("/vendor/registrations", listVendorRegistrations)       // dashboard supplier
	vendor.GET("/vendor/registrations/:id", getVendorRegistration)     // detail + status per field
	vendor.PUT("/vendor/registrations/:id", updateVendorRegistration)  // perbaiki field yang direject
	vendor.POST("/vendor/registrations/:id/submit", submitVendorRegistration)
	vendor.DELETE("/vendor/registrations/:id", deleteVendorRegistration)
	vendor.GET("/vendor/files/:name", getVendorFile)

	// Staf JNE: dashboard, review, edit/hapus, export, dan akses file dokumen
	admin := r.Group("/api", staffRequired())
	admin.GET("/auth/me", me)
	admin.GET("/vendors", listVendors)
	admin.GET("/vendors/:id/review", getVendorReview)
	admin.POST("/vendors/:id/review", postVendorReview)
	admin.PUT("/vendors/:id", updateVendor)
	admin.DELETE("/vendors/:id", deleteVendor)
	admin.StaticFS("/files", http.Dir(uploadDir))
	admin.GET("/export", exportExcel)

	r.Run(":8080") // Listen and serve on 0.0.0.0:8080
}
