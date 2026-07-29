package database

// Koneksi database. DB dipakai langsung oleh package lain (vendor, review, auth)
// karena aplikasi ini hanya punya satu sumber data.

import (
	"database/sql"
	"log"
	"time"

	_ "github.com/lib/pq"
)

// DB terisi setelah Connect() berhasil.
var DB *sql.DB

// Connect mencoba menyambung ke Postgres, menunggu sampai database siap.
// Berguna di docker compose ketika backend menyala lebih dulu dari database.
func Connect(dsn string) {
	const attempts = 30

	var err error
	for i := 1; i <= attempts; i++ {
		DB, err = sql.Open("postgres", dsn)
		if err == nil {
			err = DB.Ping()
		}
		if err == nil {
			DB.SetMaxOpenConns(25)
			DB.SetMaxIdleConns(5)
			DB.SetConnMaxLifetime(time.Hour)
			log.Println("database: terhubung")
			return
		}
		log.Printf("database: menunggu koneksi (%d/%d): %v", i, attempts, err)
		time.Sleep(2 * time.Second)
	}
	log.Fatalf("database: gagal terhubung setelah %d percobaan: %v", attempts, err)
}

// Close menutup koneksi, dipanggil saat aplikasi berhenti.
func Close() {
	if DB != nil {
		_ = DB.Close()
	}
}
