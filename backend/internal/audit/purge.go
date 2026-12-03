package audit

// Pembersihan masa simpan: catatan yang lebih tua dari AUDIT_RETENTION_YEARS
// dihapus sekali sehari.
//
// Ini satu-satunya DELETE yang diizinkan trigger audit_log_lock, dan hanya
// karena transaksinya menyalakan set_config('audit.purge', 'on', true) — "true"
// berarti berlaku untuk transaksi ini saja. Koneksi lain, termasuk psql milik
// siapa pun, tetap ditolak.

import (
	"fmt"
	"log"
	"time"

	"backend/internal/config"
	"backend/internal/database"
)

// purgeLockKey = kunci advisory supaya beberapa instance backend tidak
// membersihkan bersamaan.
const purgeLockKey = 74_011_001

// StartPurger menjalankan pembersihan saat backend menyala, lalu tiap 24 jam.
func StartPurger() {
	years := config.Get().Audit.RetentionYears
	log.Printf("audit: masa simpan %d tahun, dibersihkan tiap 24 jam", years)
	go func() {
		for {
			if n, err := Purge(years); err != nil {
				log.Printf("audit: pembersihan gagal: %v", err)
			} else if n > 0 {
				log.Printf("audit: %d catatan lebih tua dari %d tahun dihapus", n, years)
			}
			time.Sleep(24 * time.Hour)
		}
	}()
}

// Purge menghapus catatan yang lebih tua dari `years` tahun dan mencatat
// pembersihannya sendiri. Mengembalikan jumlah baris yang dihapus.
func Purge(years int) (int64, error) {
	if years < 1 {
		return 0, fmt.Errorf("masa simpan %d tahun tidak sah", years)
	}
	tx, err := database.DB.Begin()
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()

	var dapat bool
	if err := tx.QueryRow(`SELECT pg_try_advisory_xact_lock($1)`, purgeLockKey).Scan(&dapat); err != nil {
		return 0, err
	}
	if !dapat {
		return 0, nil // instance lain sedang membersihkan
	}
	if _, err := tx.Exec(`SELECT set_config('audit.purge', 'on', true)`); err != nil {
		return 0, err
	}
	res, err := tx.Exec(`DELETE FROM audit_log WHERE at < now() - make_interval(years => $1)`, years)
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	if err := tx.Commit(); err != nil {
		return 0, err
	}

	if n > 0 {
		Write(Entry{
			Actor:     "system",
			ActorKind: "system",
			Action:    ActionPurge,
			Outcome:   "ok",
			Detail: map[string]string{
				"dihapus":     fmt.Sprint(n),
				"masa_simpan": fmt.Sprintf("%d tahun", years),
			},
		})
	}
	return n, nil
}
