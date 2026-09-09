package review

// Query tabel vendor_field_reviews (keputusan per field) dan
// vendor_review_signoffs (penanda satu role sudah menyelesaikan bagiannya).

import (
	"database/sql"
	"strings"

	"backend/internal/database"
	"backend/internal/model"
	"backend/internal/workflow"
)

// ================= Keputusan per field =================

// LoadAll mengambil seluruh keputusan untuk satu registrasi, dari semua role.
func LoadAll(vendorID int) ([]model.FieldReview, error) {
	rows, err := database.DB.Query(`
		SELECT stage, role, field_key, status, note, reviewer,
		       to_char(updated_at, 'YYYY-MM-DD HH24:MI'), columns
		FROM vendor_field_reviews
		WHERE vendor_id = $1
		ORDER BY stage, id`, vendorID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.FieldReview{}
	for rows.Next() {
		var r model.FieldReview
		var cols string
		if err := rows.Scan(&r.Stage, &r.Role, &r.FieldKey, &r.Status,
			&r.Note, &r.Reviewer, &r.UpdatedAt, &cols); err != nil {
			return nil, err
		}
		r.Columns = splitColumns(cols)
		out = append(out, r)
	}
	return out, rows.Err()
}

// decision adalah keputusan satu field.
type decision struct {
	Status string
	Note   string
	Role   string
	// Kolom yang benar-benar ditolak di dalam baris majemuk; kosong = seluruh baris.
	Columns []string
}

// decisionsByField mengambil seluruh keputusan sebagai map, kunci field_key.
// Karena setiap field hanya dipegang satu role, tidak ada tabrakan kunci.
func decisionsByField(tx *sql.Tx, vendorID int) (map[string]decision, error) {
	rows, err := tx.Query(`SELECT field_key, status, note, role, columns
		FROM vendor_field_reviews WHERE vendor_id = $1`, vendorID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := map[string]decision{}
	for rows.Next() {
		var key string
		var d decision
		var cols string
		if err := rows.Scan(&key, &d.Status, &d.Note, &d.Role, &cols); err != nil {
			return nil, err
		}
		d.Columns = splitColumns(cols)
		out[key] = d
	}
	return out, rows.Err()
}

// saveDecision menyimpan (atau memperbarui) satu keputusan.
func saveDecision(tx *sql.Tx, vendorID, roleIndex int, role, fieldKey, status, note, reviewer string, columns []string) error {
	// Kolom hanya berarti pada penolakan. Menyimpannya pada persetujuan akan
	// menyisakan daftar yang tidak pernah dibaca — dan yang lebih buruk, akan
	// ikut terbawa bila status baris itu suatu saat berubah jadi ditolak.
	cols := ""
	if status == workflow.DecisionRejected {
		cols = joinColumns(columns)
	}
	_, err := tx.Exec(`INSERT INTO vendor_field_reviews
		(vendor_id, stage, role, field_key, status, note, reviewer, columns, updated_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now())
		ON CONFLICT (vendor_id, stage, field_key) DO UPDATE
			SET status = EXCLUDED.status,
			    note = EXCLUDED.note,
			    role = EXCLUDED.role,
			    reviewer = EXCLUDED.reviewer,
			    columns = EXCLUDED.columns,
			    updated_at = now()`,
		vendorID, roleIndex, role, fieldKey, status, note, reviewer, cols)
	return err
}

// splitColumns & joinColumns memindahkan daftar kolom antara satu sel TEXT dan
// slice Go.
//
// Disimpan sebagai teks berkoma, bukan tabel tersendiri: isinya paling banyak
// enam nama kolom, hanya pernah dibaca bersama barisnya, dan tidak pernah
// dicari sendiri. Tabel kedua untuk itu hanya menambah join di setiap query.
func splitColumns(raw string) []string {
	out := []string{}
	for _, part := range strings.Split(raw, ",") {
		if p := strings.TrimSpace(part); p != "" {
			out = append(out, p)
		}
	}
	return out
}

func joinColumns(cols []string) string {
	clean := []string{}
	for _, c := range cols {
		if p := strings.TrimSpace(c); p != "" {
			clean = append(clean, p)
		}
	}
	return strings.Join(clean, ",")
}

// ================= Sign-off per role =================

// LoadSignoffs mengambil daftar role yang sudah menyelesaikan bagiannya.
func LoadSignoffs(vendorID int) ([]model.ReviewSignoff, error) {
	rows, err := database.DB.Query(`
		SELECT role, reviewer, has_rejection, to_char(signed_at, 'YYYY-MM-DD HH24:MI')
		FROM vendor_review_signoffs WHERE vendor_id = $1 ORDER BY signed_at`, vendorID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.ReviewSignoff{}
	for rows.Next() {
		var s model.ReviewSignoff
		if err := rows.Scan(&s.Role, &s.Reviewer, &s.HasRejection, &s.SignedAt); err != nil {
			return nil, err
		}
		s.RoleLabel = workflow.RoleLabel(s.Role)
		out = append(out, s)
	}
	return out, rows.Err()
}

// saveSignoff menandai satu role selesai. Dijalankan ulang bila role yang sama
// mengirim keputusan lagi (mis. setelah perbaikan alasan).
func saveSignoff(tx *sql.Tx, vendorID int, role, reviewer string, hasRejection bool) error {
	_, err := tx.Exec(`INSERT INTO vendor_review_signoffs
		(vendor_id, role, reviewer, has_rejection, signed_at)
		VALUES ($1,$2,$3,$4, now())
		ON CONFLICT (vendor_id, role) DO UPDATE
			SET reviewer = EXCLUDED.reviewer,
			    has_rejection = EXCLUDED.has_rejection,
			    signed_at = now()`,
		vendorID, role, reviewer, hasRejection)
	return err
}

// signedRoles mengembalikan role yang sudah menyelesaikan bagiannya, di dalam transaksi.
func signedRoles(tx *sql.Tx, vendorID int) (map[string]bool, error) {
	rows, err := tx.Query(`SELECT role FROM vendor_review_signoffs WHERE vendor_id = $1`, vendorID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := map[string]bool{}
	for rows.Next() {
		var role string
		if err := rows.Scan(&role); err != nil {
			return nil, err
		}
		out[role] = true
	}
	return out, rows.Err()
}

// ================= Status registrasi =================

// updateProgress menyimpan jumlah role yang sudah selesai, dipakai untuk tampilan.
func updateProgress(tx *sql.Tx, vendorID, completedRoles int) error {
	_, err := tx.Exec(`UPDATE vendors SET review_stage = $1 WHERE id = $2`, completedRoles, vendorID)
	return err
}

// finalize menyimpan keputusan akhir setelah semua role selesai.
func finalize(tx *sql.Tx, vendorID int, status string, completedRoles int) error {
	_, err := tx.Exec(`UPDATE vendors SET status = $1, review_stage = $2, reviewed_at = now()
		WHERE id = $3`, status, completedRoles, vendorID)
	return err
}
