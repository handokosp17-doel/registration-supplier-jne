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

	log.Printf("digest: ringkasan harian aktif, dikirim setiap hari pukul %02d:%02d %s",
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

// runIfDue mengirim ringkasan bila jam kirim hari ini sudah lewat dan belum
// pernah dikirim.
func runIfDue() {
	cfg := config.Get()
	now := time.Now()

	sendAt := time.Date(now.Year(), now.Month(), now.Day(),
		cfg.Digest.Hour, cfg.Digest.Minute, 0, 0, now.Location())
	if now.Before(sendAt) {
		return
	}

	// Ringkasan pagi ini merangkum kemarin: pendaftaran hari ini belum selesai.
	day := now.AddDate(0, 0, -1)

	sent, err := alreadySent(day)
	if err != nil {
		log.Printf("digest: gagal memeriksa penanda kirim: %v", err)
		return
	}
	if sent {
		return
	}

	if err := SendFor(day); err != nil {
		log.Printf("digest: gagal mengirim ringkasan %s: %v", day.Format("2006-01-02"), err)
	}
}

// SendFor menyusun dan mengirim ringkasan satu hari ke tiap tim.
// Diekspor supaya bisa dipanggil manual saat pengujian.
func SendFor(day time.Time) error {
	summary, err := Collect(day)
	if err != nil {
		return err
	}

	// Tidak ada pendaftaran: tidak ada yang perlu dikabarkan.
	if summary.NewToday == 0 {
		if _, err := claimDay(day, 0, 0); err != nil {
			return err
		}
		log.Printf("digest: %s tidak ada registrasi masuk, email dilewati",
			day.Format("2006-01-02"))
		return nil
	}

	emails, err := auth.StaffEmailsByRole()
	if err != nil {
		return err
	}

	// Klaim dulu sebelum mengirim. Kalau proses lain sudah mengklaim hari ini,
	// berhenti — lebih baik satu email terlewat daripada tim menerima dobel.
	claimed, err := claimDay(day, summary.NewToday, len(emails))
	if err != nil {
		return err
	}
	if !claimed {
		return nil
	}

	if len(emails) == 0 {
		log.Printf("digest: %d registrasi pada %s, tetapi belum ada alamat di STAFF_EMAILS",
			summary.NewToday, day.Format("2006-01-02"))
		return nil
	}

	for _, role := range workflow.Roles() {
		to, ok := emails[role]
		if !ok {
			continue
		}
		mailer.DailyDigest(to, mailer.DigestData{
			RoleLabel:   workflow.RoleLabel(role),
			ScopeLabel:  scopeSummary(role),
			Date:        summary.Date,
			NewToday:    summary.NewToday,
			Names:       summary.Names,
			PendingMine: summary.PendingByRole[role],
			MoreNames:   summary.NewToday - len(summary.Names),
		})
	}

	log.Printf("digest: ringkasan %s terkirim ke %d tim (%d registrasi)",
		day.Format("2006-01-02"), len(emails), summary.NewToday)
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
