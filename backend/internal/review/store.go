package review

// Query tabel vendor_field_reviews.

import (
	"database/sql"

	"backend/internal/database"
	"backend/internal/model"
)

// LoadAll mengambil seluruh keputusan untuk satu registrasi, dari semua stage.
func LoadAll(vendorID int) ([]model.FieldReview, error) {
	rows, err := database.DB.Query(`
		SELECT stage, role, field_key, status, note, reviewer,
		       to_char(updated_at, 'YYYY-MM-DD HH24:MI')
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
		if err := rows.Scan(&r.Stage, &r.Role, &r.FieldKey, &r.Status,
			&r.Note, &r.Reviewer, &r.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// decision adalah keputusan satu field di satu stage.
type decision struct {
	Status string
	Note   string
}

// loadStageDecisions mengambil keputusan yang sudah tersimpan di satu stage.
func loadStageDecisions(tx *sql.Tx, vendorID, stage int) (map[string]decision, error) {
	rows, err := tx.Query(`SELECT field_key, status, note FROM vendor_field_reviews
		WHERE vendor_id = $1 AND stage = $2`, vendorID, stage)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := map[string]decision{}
	for rows.Next() {
		var key string
		var d decision
		if err := rows.Scan(&key, &d.Status, &d.Note); err != nil {
			return nil, err
		}
		out[key] = d
	}
	return out, rows.Err()
}

// saveDecision menyimpan (atau memperbarui) satu keputusan.
func saveDecision(tx *sql.Tx, vendorID, stage int, role, fieldKey, status, note, reviewer string) error {
	_, err := tx.Exec(`INSERT INTO vendor_field_reviews
		(vendor_id, stage, role, field_key, status, note, reviewer, updated_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7, now())
		ON CONFLICT (vendor_id, stage, field_key) DO UPDATE
			SET status = EXCLUDED.status,
			    note = EXCLUDED.note,
			    role = EXCLUDED.role,
			    reviewer = EXCLUDED.reviewer,
			    updated_at = now()`,
		vendorID, stage, role, fieldKey, status, note, reviewer)
	return err
}

// updateRegistrationStatus menyimpan hasil akhir satu stage.
func updateRegistrationStatus(tx *sql.Tx, vendorID int, status string, stage int) error {
	_, err := tx.Exec(`UPDATE vendors SET status = $1, review_stage = $2, reviewed_at = now()
		WHERE id = $3`, status, stage, vendorID)
	return err
}
