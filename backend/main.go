package main

// Titik masuk aplikasi: memuat konfigurasi, menyiapkan database, lalu
// menjalankan HTTP server. Logika bisnisnya ada di backend/internal/*.

import (
	"log"

	"github.com/gin-gonic/gin"

	"backend/internal/audit"
	"backend/internal/auth"
	"backend/internal/config"
	"backend/internal/database"
	"backend/internal/digest"
	"backend/internal/mailer"
	"backend/internal/options"
	"backend/internal/review"
	"backend/internal/roles"
	"backend/internal/router"
	"backend/internal/scanner"
	"backend/internal/storage"
	"backend/internal/validity"
	"backend/internal/vendor"
	"backend/internal/workflow"
)

func main() {
	cfg := config.Load()

	// Tempat berkas dokumen: folder lokal atau S3/MinIO. Berkas lama di
	// UPLOAD_DIR ikut dipindah ke S3 di sini, sebelum server menerima
	// permintaan, supaya tidak ada tautan dokumen yang sempat menunjuk kosong.
	storage.Init(cfg)

	database.Connect(cfg.Database.URL)
	defer database.Close()

	database.Migrate()
	database.SeedPphReference()
	database.SeedSpecialProvisions()
	options.Seed()

	// Periksa pembagian tugas verifikator dan catat peringatan bila ada bagian
	// tanpa pemeriksa atau role yang tidak dikenal.
	roles.Seed()
	if err := roles.Load(); err != nil {
		log.Fatalf("roles: gagal membaca role staf: %v", err)
	}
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

	// Penolakan lama yang hanya membuka Kode BOQ pada objek pajak tanpa Kode
	// BOQ (kolomnya tersembunyi) dibuka seluruh barisnya.
	vendor.RepairHiddenKodeBoqUnlocks()

	// Cabut auto-approve Procurement lama pada vendor input internal yang
	// dokumen wajibnya belum lengkap diunggah.
	vendor.RevokeIncompleteInternalProcurement()

	// Registrasi hasil input internal tidak menunggu verifikasi Procurement
	// (vendor/internalapprove.go). Yang telanjur menunggu sebelum aturan ini
	// ada dibereskan di sini, dan yang kini sudah selesai di semua tim
	// langsung diputuskan.
	for _, id := range vendor.BackfillInternalProcurement() {
		if err := review.CompleteIfAllSigned(id, "sistem"); err != nil {
			log.Printf("backfill: registrasi %d gagal dituntaskan: %v", id, err)
		}
	}

	// Ringkasan harian ke tiap tim internal. Berjalan di latar belakang dan
	// tidak menghalangi server menyala.
	digest.Start()

	// Pengingat masa berlaku data vendor. Saklarnya sendiri (lihat
	// config.Validity) supaya mematikan ringkasan harian tidak ikut mematikan
	// satu-satunya peringatan bahwa sebuah data akan berhenti berlaku.
	validity.Start()

	// Pembersihan audit log yang melewati AUDIT_RETENTION_YEARS, tiap 24 jam.
	audit.StartPurger()

	if cfg.IsProduction() {
		gin.SetMode(gin.ReleaseMode)
	}

	engine := router.New(cfg)
	log.Printf("backend berjalan di :%s (env=%s)", cfg.Server.Port, cfg.Server.Env)
	if err := engine.Run(":" + cfg.Server.Port); err != nil {
		log.Fatalf("server berhenti: %v", err)
	}
}
