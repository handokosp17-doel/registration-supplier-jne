package digest

import (
	"log"
	"time"

	"backend/internal/auth"
	"backend/internal/config"
	"backend/internal/mailer"
	"backend/internal/workflow"
)

// checkInterval — seberapa sering penjadwal memeriksa jam. Cukup jarang karena
// yang dijaga hanya "sudah lewat jam kirim atau belum".
const checkInterval = 5 * time.Minute

// Start menjalankan penjadwal di latar belakang.
func Start() {
	cfg := config.Get()
	if !cfg.Digest.Enabled {
		log.Println("digest: ringkasan harian dimatikan (DAILY_DIGEST_ENABLED=false)")
		return
	}

	log.Printf("digest: ringkasan harian aktif, dikirim Senin–Jumat pukul %02d:%02d %s",
		cfg.Digest.Hour, cfg.Digest.Minute, time.Now().Format("MST"))

	go func() {
		ticker := time.NewTicker(checkInterval)
		defer ticker.Stop()

		runIfDue()
		for range ticker.C {
			runIfDue()
		}
	}()
}

// runIfDue mengirim ringkasan bila hari ini hari kerja, jam kirim sudah lewat,
// dan ringkasannya belum pernah dikirim.
//
// Hanya Senin–Jumat: tim internal tidak membaca email di akhir pekan, dan
// ringkasan yang tiba Sabtu pagi sudah basi saat dibuka Senin. Supaya
// pendaftaran akhir pekan tidak hilang, ringkasan Senin merangkum Jumat
// sampai Minggu — tiap ringkasan mencakup sejak hari kerja sebelumnya.
func runIfDue() {
	cfg := config.Get()
	now := time.Now()

	if isWeekend(now) {
		return
	}

	sendAt := time.Date(now.Year(), now.Month(), now.Day(),
		cfg.Digest.Hour, cfg.Digest.Minute, 0, 0, now.Location())
	if now.Before(sendAt) {
		return
	}

	// Pendaftaran hari ini belum selesai, jadi rentangnya berhenti di awal
	// hari ini dan dimulai di awal hari kerja sebelumnya.
	to := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	from := previousWorkday(to)

	// Penandanya tetap hari terakhir yang dirangkum (kemarin), sama seperti
	// sebelum ringkasan mencakup lebih dari satu hari.
	sent, err := alreadySent(to.AddDate(0, 0, -1))
	if err != nil {
		log.Printf("digest: gagal memeriksa penanda kirim: %v", err)
		return
	}
	if sent {
		return
	}

	if err := SendFor(from, to); err != nil {
		log.Printf("digest: gagal mengirim ringkasan %s: %v", periodLabel(from, to), err)
	}
}

func isWeekend(t time.Time) bool {
	return t.Weekday() == time.Saturday || t.Weekday() == time.Sunday
}

// previousWorkday = awal hari kerja sebelum day. Senin → Jumat.
func previousWorkday(day time.Time) time.Time {
	d := day.AddDate(0, 0, -1)
	for isWeekend(d) {
		d = d.AddDate(0, 0, -1)
	}
	return d
}

// periodLabel menulis rentang [from, to) untuk log, mis. "2026-10-17..2026-10-19".
func periodLabel(from, to time.Time) string {
	last := to.AddDate(0, 0, -1)
	if last.Equal(from) {
		return from.Format("2006-01-02")
	}
	return from.Format("2006-01-02") + ".." + last.Format("2006-01-02")
}

// SendFor menyusun dan mengirim ringkasan rentang [from, to) ke tiap tim.
// Diekspor supaya bisa dipanggil manual saat pengujian.
func SendFor(from, to time.Time) error {
	day := to.AddDate(0, 0, -1) // hari terakhir yang dirangkum, kunci penanda kirim
	summary, err := Collect(from, to)
	if err != nil {
		return err
	}

	// Tidak ada pendaftaran: tidak ada yang perlu dikabarkan.
	if summary.NewToday == 0 {
		if _, err := claimDay(day, 0, 0); err != nil {
			return err
		}
		log.Printf("digest: %s tidak ada registrasi masuk, email dilewati",
			periodLabel(from, to))
		return nil
	}

	// Setiap PIC menerima ringkasannya sendiri (UAT 2026-11-26), bukan satu
	// alamat per tim. Alamat departemen masih menunggu keputusan.
	emails, err := auth.PICEmailsByDepartment()
	if err != nil {
		return err
	}
	recipients := 0
	for _, role := range workflow.Roles() {
		recipients += len(emails[role])
	}

	// Klaim dulu sebelum mengirim. Kalau proses lain sudah mengklaim hari ini,
	// berhenti — lebih baik satu email terlewat daripada tim menerima dobel.
	claimed, err := claimDay(day, summary.NewToday, recipients)
	if err != nil {
		return err
	}
	if !claimed {
		return nil
	}

	if recipients == 0 {
		log.Printf("digest: %d registrasi pada %s, tetapi belum ada akun PIC beralamat email",
			summary.NewToday, periodLabel(from, to))
		return nil
	}

	for _, role := range workflow.Roles() {
		for _, to := range emails[role] {
			mailer.DailyDigest(to, mailer.DigestData{
				RoleLabel:   workflow.RoleLabel(role),
				ScopeLabel:  scopeSummary(role),
				From:        summary.From,
				Date:        summary.Date,
				NewToday:    summary.NewToday,
				Names:       summary.Names,
				PendingMine: summary.PendingByRole[role],
				MoreNames:   summary.NewToday - len(summary.Names),
			})
		}
	}

	log.Printf("digest: ringkasan %s terkirim ke %d PIC (%d registrasi)",
		periodLabel(from, to), recipients, summary.NewToday)
	return nil
}

// scopeSummary menyebut bagian yang jadi tanggung jawab sebuah role.
func scopeSummary(role string) string {
	labels := []string{}
	for _, s := range workflow.ScopesOf(role) {
		if label, ok := workflow.ScopeLabel[s]; ok {
			labels = append(labels, label)
		}
	}
	if len(labels) == 0 {
		return ""
	}
	out := labels[0]
	for _, l := range labels[1:] {
		out += ", " + l
	}
	return out
}
