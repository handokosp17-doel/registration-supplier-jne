package review

// Isi lama field yang berubah sejak terakhir diputuskan.
//
// Saat registrasi kembali masuk verifikasi — supplier mengirim ulang
// perbaikannya, tim internal mengedit, permintaan ubah disetujui — verifikator
// melihat isi TERBARU sebuah field tanpa tahu isi yang dulu ia tolak. Ia jadi
// harus mengingat, atau membuka Riwayat Perubahan dan mencocokkannya sendiri,
// hanya untuk menjawab "apa yang diperbaiki".
//
// Sumbernya dua tabel yang sudah ada: vendor_change_log (setiap nilai yang
// berubah, dengan isi lama dan barunya) dan vendor_field_review_history
// (setiap keputusan yang pernah disimpan). Untuk satu field, yang ditampilkan
// adalah perubahan SESUDAH keputusan terakhir yang mendahului perubahannya —
// dengan kata lain, sejak verifikator terakhir melihat isinya.
//
// Field yang belum pernah diputuskan tidak mendapat apa-apa: perubahan semasa
// draft bukan perbaikan, dan isi pertamanya memang yang sedang diperiksa.
// Field yang keputusannya terkunci (disetujui di putaran sebelumnya dan tidak
// berubah) juga tidak — tidak ada yang perlu dibandingkan di sana.

import (
	"strings"
	"time"

	"backend/internal/database"
	"backend/internal/model"
)

// changeRow = satu baris vendor_change_log berjenis field.
type changeRow struct {
	key, label, oldValue, newValue, actor, shown string
	at                                           time.Time
}

// ChangesSinceDecision mengembalikan, per key field review, perubahan isinya
// sejak keputusan sebelumnya. reviews dipakai untuk melewati field terkunci.
func ChangesSinceDecision(vendorID int, reviews []model.FieldReview) (map[string][]model.FieldChange, error) {
	locked := map[string]bool{}
	for _, r := range reviews {
		if r.Locked {
			locked[r.FieldKey] = true
		}
	}

	decided, err := decisionTimes(vendorID)
	if err != nil {
		return nil, err
	}
	changes, err := fieldChanges(vendorID)
	if err != nil {
		return nil, err
	}

	out := map[string][]model.FieldChange{}
	for key, rows := range changes {
		times := decided[key]
		if locked[key] || len(times) == 0 {
			continue
		}
		last := rows[len(rows)-1].at
		// Keputusan terakhir SEBELUM perubahan terakhir: titik saat
		// verifikator terakhir melihat isi lamanya.
		var baseline time.Time
		for _, t := range times {
			if t.Before(last) {
				baseline = t
			}
		}
		if baseline.IsZero() {
			continue
		}
		if net := netChanges(rows, baseline); len(net) > 0 {
			out[key] = net
		}
	}
	return out, nil
}

// netChanges merangkum perubahan sesudah baseline per kolom: isi paling awal
// → isi paling akhir. Kolom yang kembali ke isi semula (mis. edit tim internal
// yang lalu dibatalkan) dibuang.
func netChanges(rows []changeRow, baseline time.Time) []model.FieldChange {
	order := []string{}
	byKey := map[string]*model.FieldChange{}
	for _, r := range rows {
		if !r.at.After(baseline) {
			continue
		}
		c, ok := byKey[r.key]
		if !ok {
			c = &model.FieldChange{Label: r.label, OldValue: r.oldValue}
			byKey[r.key] = c
			order = append(order, r.key)
		}
		c.NewValue = r.newValue
		c.Actor = r.actor
		c.ChangedAt = r.shown
	}
	out := []model.FieldChange{}
	for _, k := range order {
		if c := byKey[k]; c.OldValue != c.NewValue {
			out = append(out, *c)
		}
	}
	return out
}

// decisionTimes = waktu setiap keputusan per field, urut dari yang terlama.
func decisionTimes(vendorID int) (map[string][]time.Time, error) {
	rows, err := database.DB.Query(`SELECT field_key, decided_at FROM vendor_field_review_history
		WHERE vendor_id = $1 ORDER BY decided_at, id`, vendorID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string][]time.Time{}
	for rows.Next() {
		var key string
		var at time.Time
		if err := rows.Scan(&key, &at); err != nil {
			return nil, err
		}
		out[key] = append(out[key], at)
	}
	return out, rows.Err()
}

// fieldChanges = perubahan nilai per key field review, urut dari yang terlama.
func fieldChanges(vendorID int) (map[string][]changeRow, error) {
	rows, err := database.DB.Query(`SELECT field_key, label, old_value, new_value, actor,
			to_char(created_at, 'YYYY-MM-DD HH24:MI'), created_at
		FROM vendor_change_log WHERE vendor_id = $1 AND kind = 'field' ORDER BY id`, vendorID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string][]changeRow{}
	for rows.Next() {
		var r changeRow
		if err := rows.Scan(&r.key, &r.label, &r.oldValue, &r.newValue, &r.actor, &r.shown, &r.at); err != nil {
			return nil, err
		}
		if k := reviewKeyOfChange(r.key); k != "" {
			out[k] = append(out[k], r)
		}
	}
	return out, rows.Err()
}

// reviewKeyOfChange menerjemahkan key riwayat ke key field review:
//
//	vendor.address     → vendor.address
//	contact.7.phone    → contact.7
//	document.12        → document.12
func reviewKeyOfChange(key string) string {
	parts := strings.Split(key, ".")
	switch {
	case len(parts) == 2 && (parts[0] == "vendor" || parts[0] == "document"):
		return key
	case len(parts) == 3 && (parts[0] == "contact" || parts[0] == "mapping" || parts[0] == "bank" || parts[0] == "address"):
		return parts[0] + "." + parts[1]
	default:
		return ""
	}
}
