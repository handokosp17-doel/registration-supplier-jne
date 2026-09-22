package export

// Penyaringan data sebelum diekspor.
//
// Aturan tetap: HANYA registrasi berstatus "approved" yang boleh diekspor.
// Data yang masih diverifikasi atau perlu diperbaiki belum final, jadi tidak
// boleh ikut masuk ke berkas yang dipakai untuk staging ke ERP.

import (
	"fmt"
	"strings"
	"time"

	"backend/internal/model"
	"backend/internal/workflow"
)

const dateLayout = "2006-01-02"

// Filter menyaring berdasarkan tanggal registrasi DISETUJUI (reviewed_at).
// Keduanya opsional: kosong berarti tanpa batas di sisi itu.
type Filter struct {
	From *time.Time
	To   *time.Time
}

// ParseFilter membaca query ?from=YYYY-MM-DD&to=YYYY-MM-DD
func ParseFilter(from, to string) (Filter, error) {
	var f Filter

	if v, err := parseDay(from); err != nil {
		return f, fmt.Errorf("Tanggal mulai tidak valid, gunakan format YYYY-MM-DD")
	} else if v != nil {
		f.From = v
	}

	if v, err := parseDay(to); err != nil {
		return f, fmt.Errorf("Tanggal akhir tidak valid, gunakan format YYYY-MM-DD")
	} else if v != nil {
		// "sampai" bersifat inklusif: geser ke akhir hari supaya registrasi yang
		// disetujui siang hari pada tanggal itu tetap ikut terekspor.
		end := v.Add(24*time.Hour - time.Second)
		f.To = &end
	}

	if f.From != nil && f.To != nil && f.To.Before(*f.From) {
		return f, fmt.Errorf("Tanggal akhir tidak boleh lebih awal dari tanggal mulai")
	}
	return f, nil
}

func parseDay(s string) (*time.Time, error) {
	if strings.TrimSpace(s) == "" {
		return nil, nil
	}
	t, err := time.Parse(dateLayout, strings.TrimSpace(s))
	if err != nil {
		return nil, err
	}
	return &t, nil
}

// Apply mengembalikan registrasi yang lolos saringan.
func (f Filter) Apply(vendors []model.Vendor) []model.Vendor {
	out := make([]model.Vendor, 0, len(vendors))
	for _, v := range vendors {
		if f.matches(v) {
			out = append(out, v)
		}
	}
	return out
}

func (f Filter) matches(v model.Vendor) bool {
	if v.Status != workflow.StatusApproved {
		return false
	}
	// Vendor yang dinonaktifkan tidak ikut, apa pun rentang tanggalnya.
	// Berkas export ini menjadi daftar vendor yang boleh dipakai bertransaksi;
	// yang sudah dinyatakan tidak dipakai lagi tidak boleh muncul di sana hanya
	// karena persetujuannya jatuh di dalam rentang yang diminta.
	if v.DeactivatedAt != "" {
		return false
	}
	if f.From == nil && f.To == nil {
		return true
	}

	approvedAt, ok := approvalTime(v)
	if !ok {
		// Disetujui tapi tanpa tanggal (data lama): ikut hanya bila tidak ada
		// batas tanggal sama sekali — kalau ada, kita tidak bisa memastikannya.
		return false
	}
	if f.From != nil && approvedAt.Before(*f.From) {
		return false
	}
	if f.To != nil && approvedAt.After(*f.To) {
		return false
	}
	return true
}

// approvalTime membaca reviewed_at yang formatnya "YYYY-MM-DD HH:MM".
func approvalTime(v model.Vendor) (time.Time, bool) {
	if v.ReviewedAt == nil || *v.ReviewedAt == "" {
		return time.Time{}, false
	}
	t, err := time.Parse("2006-01-02 15:04", *v.ReviewedAt)
	if err != nil {
		return time.Time{}, false
	}
	return t, true
}

// Describe merangkum saringan untuk nama berkas dan judul di dalam Excel.
func (f Filter) Describe() string {
	switch {
	case f.From != nil && f.To != nil:
		return f.From.Format(dateLayout) + " s/d " + f.To.Format(dateLayout)
	case f.From != nil:
		return "sejak " + f.From.Format(dateLayout)
	case f.To != nil:
		return "sampai " + f.To.Format(dateLayout)
	default:
		return "semua tanggal"
	}
}

// FilenameSuffix menghasilkan potongan nama berkas, mis. "20260701_20260731".
func (f Filter) FilenameSuffix() string {
	const compact = "20060102"
	switch {
	case f.From != nil && f.To != nil:
		return f.From.Format(compact) + "_" + f.To.Format(compact)
	case f.From != nil:
		return "sejak_" + f.From.Format(compact)
	case f.To != nil:
		return "sampai_" + f.To.Format(compact)
	default:
		return "semua"
	}
}
