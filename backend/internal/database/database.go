package database

// Koneksi database. DB dipakai langsung oleh package lain (vendor, review, auth)
// karena aplikasi ini hanya punya satu sumber data.

import (
	"database/sql"
	"log"
	"net/url"
	"os"
	"strings"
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
		DB, err = sql.Open("postgres", withTimeZone(dsn))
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

// TimeZone = zona waktu sesi database. Seluruh jam yang ditampilkan dirakit
// Postgres lewat to_char(…), dan to_char memakai zona waktu SESI — di Supabase
// bawaannya UTC, sehingga registrasi yang dikirim pukul 00.03 WIB tampil
// "17.03" (jam 5 sore hari sebelumnya). Bisa ditimpa lewat DB_TIMEZONE.
func TimeZone() string {
	if tz := strings.TrimSpace(os.Getenv("DB_TIMEZONE")); tz != "" {
		return tz
	}
	return "Asia/Jakarta"
}

// withTimeZone menambahkan parameter timezone ke DSN, kecuali sudah ada.
// lib/pq meneruskan parameter yang tidak ia kenal sebagai parameter sesi.
func withTimeZone(dsn string) string {
	if strings.Contains(strings.ToLower(dsn), "timezone=") {
		return dsn
	}
	tz := TimeZone()
	if strings.HasPrefix(dsn, "postgres://") || strings.HasPrefix(dsn, "postgresql://") {
		u, err := url.Parse(dsn)
		if err != nil {
			return dsn
		}
		q := u.Query()
		q.Set("timezone", tz)
		u.RawQuery = q.Encode()
		return u.String()
	}
	return dsn + " timezone=" + tz
}
