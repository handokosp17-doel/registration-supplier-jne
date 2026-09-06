package validity

// Query untuk memilih siapa yang perlu diingatkan dan menandai yang sudah.

import (
	"database/sql"
	"errors"
	"time"

	"backend/internal/database"
	"backend/internal/workflow"
)

// expiring adalah satu registrasi yang masa berlakunya perlu diperhatikan.
type expiring struct {
	VendorID   int
	ValidUntil time.Time
	DaysLeft   int // negatif = sudah lewat
	OwnerEmail string
}

// maxThresholdDays = ambang terjauh yang dipakai, dipakai membatasi query.
//
// Dihitung dari daftar ambangnya sendiri, bukan ditulis ulang sebagai angka:
// menambah ambang H-90 nanti tidak boleh diam-diam membuat query ini melewatkan
// vendor yang seharusnya masuk.
func maxThresholdDays() int {
	max := 0
	for _, t := range thresholds {
		if t.days > max {
			max = t.days
		}
	}
	return max
}

// loadExpiring mengambil registrasi disetujui yang tanggal berlakunya sudah
// masuk ambang terjauh.
//
// Sisa harinya dihitung di Postgres, bukan di Go, supaya perbandingannya
// memakai satu zona waktu yang sama dengan kolom DATE-nya dan tidak bergeser
// satu hari di sekitar tengah malam.
func loadExpiring(now time.Time) ([]expiring, error) {
	rows, err := database.DB.Query(`
		SELECT v.id, v.valid_until, (v.valid_until - $1::date) AS days_left,
		       COALESCE(u.email, '')
		FROM vendors v
		LEFT JOIN vendor_users u ON u.id = v.owner_user_id
		WHERE v.valid_until IS NOT NULL
		  AND v.status = $2
		  AND v.valid_until <= $1::date + $3::int
		ORDER BY v.valid_until, v.id`,
		now.Format("2006-01-02"), workflow.StatusApproved, maxThresholdDays())
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []expiring{}
	for rows.Next() {
		var e expiring
		if err := rows.Scan(&e.VendorID, &e.ValidUntil, &e.DaysLeft, &e.OwnerEmail); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

// claim mencatat bahwa satu pengingat sedang/sudah dikirim.
//
// Mengembalikan false bila pasangan (vendor, jenis, tanggal berakhir) sudah
// pernah tercatat. Penyisipan dengan kunci primer gabungan membuat pemeriksaan
// ini atomik — dua instance backend tidak akan mengirim pengingat yang sama.
func claim(vendorID int, kind string, validUntil time.Time) (bool, error) {
	var inserted int
	err := database.DB.QueryRow(`
		INSERT INTO vendor_validity_notices (vendor_id, kind, valid_until)
		VALUES ($1, $2, $3)
		ON CONFLICT (vendor_id, kind, valid_until) DO NOTHING
		RETURNING vendor_id`, vendorID, kind, validUntil.Format("2006-01-02")).Scan(&inserted)

	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}
