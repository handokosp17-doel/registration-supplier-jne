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

// Dasar tanggal yang disaring.
//
// Dulu hanya ada satu — tanggal disetujui — dan kolomnya bahkan tidak ikut di
// berkas. Tim yang menarik "1–3 November" lalu membaca kolom Submitted At
// berisi 10 Oktober wajar mengira saringannya rusak: yang tersaring adalah
// registrasi yang DISETUJUI 1–3 November, yang diajukannya sebulan sebelumnya.
// Sekarang dasarnya dipilih, dan keempat tanggalnya ikut tertulis di berkas.
const (
	// BasisSubmitted = tanggal supplier PERTAMA KALI mengajukan registrasinya
	// (first_submitted_at). Tidak bergeser saat registrasinya dikirim ulang.
	BasisSubmitted = "submitted"
	// BasisApproved = tanggal registrasi disetujui (reviewed_at): saat tim
	// terakhir menyelesaikan verifikasinya.
	BasisApproved = "approved"
)

// BasisLabel = nama dasar tanggal, sama dengan judul kolomnya di berkas.
var BasisLabel = map[string]string{
	BasisSubmitted: KolomTglPengajuanPertama,
	BasisApproved:  KolomTglDisetujui,
}

// Filter menyaring berdasarkan satu dasar tanggal (lihat Basis*).
// From/To opsional: kosong berarti tanpa batas di sisi itu.
type Filter struct {
	Basis string
	From  *time.Time
	To    *time.Time
}

// ParseFilter membaca query ?by=submitted|approved&from=YYYY-MM-DD&to=YYYY-MM-DD.
// Tanpa by, dasarnya tanggal pengajuan pertama.
func ParseFilter(basis, from, to string) (Filter, error) {
	f := Filter{Basis: BasisSubmitted}
	switch strings.TrimSpace(basis) {
	case "", BasisSubmitted:
	case BasisApproved:
		f.Basis = BasisApproved
	default:
		return f, fmt.Errorf("Dasar tanggal tidak dikenal: %q — pilih submitted atau approved", basis)
	}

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
	if f.From == nil && f.To == nil {
		return true
	}

	at, ok := f.timeOf(v)
	if !ok {
		// Tanpa tanggal (data lama): ikut hanya bila tidak ada batas tanggal
		// sama sekali — kalau ada, kita tidak bisa memastikannya.
		return false
	}
	if f.From != nil && at.Before(*f.From) {
		return false
	}
	if f.To != nil && at.After(*f.To) {
		return false
	}
	return true
}

// timeOf membaca tanggal dasar saringan, yang formatnya "YYYY-MM-DD HH:MM".
func (f Filter) timeOf(v model.Vendor) (time.Time, bool) {
	s := v.FirstSubmittedAt
	if f.Basis == BasisApproved {
		s = v.ReviewedAt
	}
	if s == nil || *s == "" {
		return time.Time{}, false
	}
	t, err := time.Parse("2006-01-02 15:04", *s)
	if err != nil {
		return time.Time{}, false
	}
	return t, true
}

// Describe merangkum saringan untuk nama berkas dan judul di dalam Excel,
// lengkap dengan dasar tanggalnya: "Tanggal Pengajuan Pertama 2026-11-01 s/d 2026-11-03".
func (f Filter) Describe() string {
	if f.From == nil && f.To == nil {
		return "semua tanggal"
	}
	return BasisLabel[f.Basis] + " " + f.describeRange()
}

func (f Filter) describeRange() string {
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
