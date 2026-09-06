package main

// Titik masuk aplikasi: memuat konfigurasi, menyiapkan database, lalu
// menjalankan HTTP server. Logika bisnisnya ada di backend/internal/*.

import (
	"log"
	"os"

	"github.com/gin-gonic/gin"

	"backend/internal/auth"
	"backend/internal/config"
	"backend/internal/database"
	"backend/internal/digest"
	"backend/internal/mailer"
	"backend/internal/router"
	"backend/internal/scanner"
	"backend/internal/validity"
	"backend/internal/vendor"
	"backend/internal/workflow"
)

func main() {
	cfg := config.Load()

	if err := os.MkdirAll(cfg.Server.UploadDir, 0o755); err != nil {
		log.Fatalf("tidak bisa membuat folder upload %q: %v", cfg.Server.UploadDir, err)
	}

	database.Connect(cfg.Database.URL)
	defer database.Close()

	database.Migrate()
	database.SeedPphReference()
	database.SeedSpecialProvisions()

	// Periksa pembagian tugas verifikator dan catat peringatan bila ada bagian
	// tanpa pemeriksa atau role yang tidak dikenal.
	workflow.ValidateRoles()
	auth.SeedStaffAccounts()

	// Package vendor perlu daftar field yang bisa direview, tetapi package review
	// sendiri bergantung pada package vendor. Ketergantungannya disambung di sini
	// supaya tidak terjadi import cycle.
	vendor.SetFieldLister(router.ReviewFields)
	vendor.SetSupplierFieldLister(router.SupplierFields)

	// Keadaan pemindai virus dicatat sekali di awal, supaya salah konfigurasi
	// ketahuan dari log startup — bukan dari supplier yang gagal mengunggah.
	scanner.CheckAtStartup()

	// Pengosong antrean email. Dijalankan SEBELUM server menerima request,
	// supaya email yang tertinggal dari proses sebelumnya — termasuk kode
	// aktivasi yang sudah telanjur dijanjikan ke supplier — langsung menyusul
	// begitu backend menyala lagi.
	mailer.StartWorker()

	// Ringkasan harian ke tiap tim internal. Berjalan di latar belakang dan
	// tidak menghalangi server menyala.
	digest.Start()

	// Pengingat masa berlaku data vendor. Saklarnya sendiri (lihat
	// config.Validity) supaya mematikan ringkasan harian tidak ikut mematikan
	// satu-satunya peringatan bahwa sebuah data akan berhenti berlaku.
	validity.Start()

	if cfg.IsProduction() {
		gin.SetMode(gin.ReleaseMode)
	}

	engine := router.New(cfg)
	log.Printf("backend berjalan di :%s (env=%s)", cfg.Server.Port, cfg.Server.Env)
	if err := engine.Run(":" + cfg.Server.Port); err != nil {
		log.Fatalf("server berhenti: %v", err)
	}
}
