package digest

// Query untuk menyusun ringkasan harian dan mencatat pengirimannya.

import (
	"database/sql"
	"errors"
	"time"

	"backend/internal/database"
	"backend/internal/workflow"
)

// Summary adalah bahan satu email ringkasan.
type Summary struct {
	// From..Date = hari pertama dan terakhir yang dirangkum. Sama untuk
	// ringkasan satu hari; Senin merangkum Jumat sampai Minggu.
	From time.Time
	Date time.Time

	// NewToday = registrasi yang dikirim supplier dalam rentang itu. Vendor
	// input internal tidak dihitung: tim lain dikabari sendiri begitu
	// dokumen wajibnya lengkap (vendor.NotifyDocsReady).
	NewToday int
	// Names = nama supplier yang mendaftar hari itu, untuk ditulis di email.
	Names []string

	// PendingByRole = jumlah registrasi yang bagiannya belum diselesaikan role
	// tersebut. Angka ini mencakup kiriman hari-hari sebelumnya, jadi tim tahu
	// total antreannya, bukan cuma yang baru.
	PendingByRole map[string]int
}

// maxNamesInEmail membatasi daftar nama supaya email tidak menjadi sangat panjang.
const maxNamesInEmail = 15

// Collect menyusun ringkasan untuk rentang [from, to); keduanya awal hari.
func Collect(from, to time.Time) (Summary, error) {
	s := Summary{From: from, Date: to.AddDate(0, 0, -1), PendingByRole: map[string]int{}}

	rows, err := database.DB.Query(`
		SELECT vendor_name FROM vendors
		WHERE submitted_at >= $1 AND submitted_at < $2
		  AND imported_by = ''
		ORDER BY submitted_at`, from, to)
	if err != nil {
		return s, err
	}
	defer rows.Close()

	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return s, err
		}
		s.NewToday++
		if len(s.Names) < maxNamesInEmail {
			s.Names = append(s.Names, name)
		}
	}
	if err := rows.Err(); err != nil {
		return s, err
	}

	for _, role := range workflow.Roles() {
		count, err := pendingForRole(role)
		if err != nil {
			return s, err
		}
		s.PendingByRole[role] = count
	}
	return s, nil
}

// pendingForRole menghitung registrasi yang masih menunggu satu role:
// berstatus submitted dan belum ada sign-off dari role tersebut.
func pendingForRole(role string) (int, error) {
	var count int
	err := database.DB.QueryRow(`
		SELECT COUNT(*) FROM vendors v
		WHERE v.status = $1
		  AND NOT EXISTS (
		      SELECT 1 FROM vendor_review_signoffs s
		      WHERE s.vendor_id = v.id AND s.role = $2
		  )`, workflow.StatusSubmitted, role).Scan(&count)
	return count, err
}

// ================= Penanda sudah terkirim =================

// claimDay mencatat bahwa ringkasan hari itu sedang/sudah dikirim.
//
// Mengembalikan false bila hari tersebut sudah pernah tercatat. INSERT dengan
// kunci primer tanggal membuat pemeriksaan ini atomik — dua instance backend
// yang menyala bersamaan tidak akan mengirim ringkasan ganda.
func claimDay(day time.Time, registrations, recipients int) (bool, error) {
	var inserted string
	err := database.DB.QueryRow(`
		INSERT INTO daily_digest_log (digest_date, registrations, recipients)
		VALUES ($1, $2, $3)
		ON CONFLICT (digest_date) DO NOTHING
		RETURNING digest_date`, day.Format("2006-01-02"), registrations, recipients).Scan(&inserted)

	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}

func alreadySent(day time.Time) (bool, error) {
	var count int
	err := database.DB.QueryRow(
		`SELECT COUNT(*) FROM daily_digest_log WHERE digest_date = $1`,
		day.Format("2006-01-02")).Scan(&count)
	return count > 0, err
}
