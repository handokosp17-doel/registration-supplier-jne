package validity

// Pengingat masa berlaku data vendor.
//
// Masa berlakunya sendiri disimpan dan ditetapkan di package vendor. Yang
// dikerjakan di sini hanya satu hal: sekali sehari, cari data yang mendekati
// atau sudah melewati tanggal itu, lalu kabari supplier dan Procurement.
//
// Dipisah dari package digest walaupun bentuknya mirip. Ringkasan harian
// merangkum SATU HARI dan tidak berarti apa-apa bila terlewat; pengingat ini
// mengejar TANGGAL TERTENTU per vendor, dan yang terlewat tidak pernah kembali.
// Perbedaan itu ada di penandanya: digest menandai tanggal kirim, di sini yang
// ditandai adalah pasangan (vendor, jenis pengingat, tanggal berakhir).
//
// Backend yang mati seminggu tidak membuat pengingatnya hilang: yang diperiksa
// adalah "sisa harinya sudah mencapai ambang atau belum", bukan "sisa harinya
// tepat 30 atau tidak". Vendor yang saat backend menyala tinggal 12 hari lagi
// tetap menerima pengingat H-30 yang terlewat — sekali, lalu tidak diulang.

import (
	"log"
	"time"

	"backend/internal/auth"
	"backend/internal/config"
	"backend/internal/mailer"
	"backend/internal/vendor"
)

// checkInterval — seberapa sering penjadwal memeriksa jam.
const checkInterval = 5 * time.Minute

// Ambang pengingat, dalam sisa hari.
//
// Urutannya dari yang paling jauh ke yang paling dekat, dan kodenya dipakai apa
// adanya sebagai kolom `kind` di tabel penanda. Menambah ambang baru cukup
// dengan menambah satu baris; yang lama tidak terpengaruh karena masing-masing
// punya penandanya sendiri.
var thresholds = []struct {
	kind string
	days int // sisa hari; 0 berarti tepat pada hari terakhir atau sesudahnya
}{
	{"h30", 30},
	{"h7", 7},
	{"expired", 0},
}

// Start menjalankan penjadwal di latar belakang.
func Start() {
	cfg := config.Get()
	if !cfg.Validity.Enabled {
		log.Println("masa berlaku: pengingat dimatikan (VALIDITY_REMINDER_ENABLED=false)")
		return
	}

	log.Printf("masa berlaku: pengingat aktif, diperiksa setiap hari pukul %02d:%02d %s",
		cfg.Validity.Hour, cfg.Validity.Minute, time.Now().Format("MST"))

	go func() {
		ticker := time.NewTicker(checkInterval)
		defer ticker.Stop()

		runIfDue()
		for range ticker.C {
			runIfDue()
		}
	}()
}

// lastRun menjaga agar pemeriksaan berjalan sekali sehari.
//
// Cukup di memori, tidak perlu tabel: yang menjaga email tidak terkirim dua kali
// adalah penanda per vendor di database, bukan penanda per hari. Kalau backend
// restart dan pemeriksaan berjalan lagi pada hari yang sama, hasilnya nol email.
var lastRun time.Time

func runIfDue() {
	cfg := config.Get()
	now := time.Now()

	sendAt := time.Date(now.Year(), now.Month(), now.Day(),
		cfg.Validity.Hour, cfg.Validity.Minute, 0, 0, now.Location())
	if now.Before(sendAt) {
		return
	}
	if !lastRun.IsZero() && sameDay(lastRun, now) {
		return
	}
	lastRun = now

	if err := RunOnce(now); err != nil {
		log.Printf("masa berlaku: pemeriksaan gagal: %v", err)
	}
}

func sameDay(a, b time.Time) bool {
	ay, am, ad := a.Date()
	by, bm, bd := b.Date()
	return ay == by && am == bm && ad == bd
}

// RunOnce memeriksa seluruh registrasi dan mengirim pengingat yang belum pernah
// dikirim. Diekspor supaya bisa dipanggil manual saat pengujian.
func RunOnce(now time.Time) error {
	rows, err := loadExpiring(now)
	if err != nil {
		return err
	}

	// Yang dikirim ke Procurement dikumpulkan dulu, lalu dikirim sebagai satu
	// email di akhir — lihat mailer.ValidityDigestInternal.
	internal := []mailer.ExpiringItem{}
	terkirim := 0

	for _, r := range rows {
		if !claimNext(r) {
			continue
		}

		v, err := vendor.LoadByID(r.VendorID)
		if err != nil || v == nil {
			log.Printf("masa berlaku: vendor=%d tidak bisa dibaca: %v", r.VendorID, err)
			continue
		}

		if r.OwnerEmail != "" {
			mailer.ValidityExpiring(r.OwnerEmail, v, r.ValidUntil, r.DaysLeft)
			terkirim++
		}

		internal = append(internal, mailer.ExpiringItem{
			Name:           v.VendorName,
			RegistrationNo: v.RegistrationNo,
			ValidUntil:     r.ValidUntil,
			DaysLeft:       r.DaysLeft,
		})
	}

	if len(internal) > 0 {
		notifyProcurement(internal)
	}

	if terkirim > 0 || len(internal) > 0 {
		log.Printf("masa berlaku: %d pengingat ke supplier, %d baris ke tim internal",
			terkirim, len(internal))
	}
	return nil
}

// claimNext mengklaim ambang PERTAMA yang berlaku dan belum pernah dikirim.
//
// Bagian "dan belum pernah dikirim" itu yang penting, dan sempat salah. Versi
// pertama hanya memilih ambang terjauh yang berlaku, lalu berhenti bila
// klaimnya gagal. Akibatnya sisa 7 hari selalu memilih h30 — yang sudah
// tertandai sejak minggu lalu — sehingga h7 dan "expired" tidak pernah
// terkirim sama sekali. Yang benar adalah berjalan ke ambang berikutnya.
//
// Klaim dilakukan SEBELUM email dikirim: kalau dua instance backend menyala
// bersamaan, hanya satu yang berhasil menyisipkan penandanya, dan supplier
// tidak menerima email kembar.
//
// Paling banyak satu email per vendor per pemeriksaan. Vendor yang melewati dua
// ambang sekaligus (backend mati sebulan) menerima h30 hari ini dan h7 besok —
// dua kalimat berbeda pada hari yang sama hanya membingungkan.
func claimNext(r expiring) bool {
	for _, t := range thresholds {
		if r.DaysLeft > t.days {
			continue
		}
		claimed, err := claim(r.VendorID, t.kind, r.ValidUntil)
		if err != nil {
			log.Printf("masa berlaku: gagal menandai vendor=%d kind=%s: %v",
				r.VendorID, t.kind, err)
			return false
		}
		if claimed {
			return true
		}
	}
	return false
}

// notifyProcurement mengirim satu ringkasan ke alamat tim Procurement.
func notifyProcurement(items []mailer.ExpiringItem) {
	emails, err := auth.StaffEmailsByRole()
	if err != nil {
		log.Printf("masa berlaku: gagal membaca alamat tim internal: %v", err)
		return
	}
	to, ok := emails[vendor.RoleProcurement]
	if !ok || to == "" {
		log.Printf("masa berlaku: %d data perlu ditinjau, tetapi alamat %s belum diisi",
			len(items), vendor.RoleProcurement)
		return
	}
	mailer.ValidityDigestInternal(to, items)
}
