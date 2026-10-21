package mailer

// Antrean email keluar dan pekerja yang mengosongkannya.
//
// Alasan keberadaannya sederhana: email dalam sistem ini bukan hiasan. Kode
// aktivasi akun, tautan reset password, pemberitahuan bahwa registrasi perlu
// diperbaiki — semuanya satu-satunya jalan keluar informasi ke supplier. Kalau
// SMTP sedang tidak bisa dihubungi selama lima menit, versi lama kehilangan
// setiap email pada rentang itu secara permanen, dan tidak ada seorang pun yang
// tahu. Supplier hanya merasa "kok emailnya tidak masuk".
//
// Jeda antar percobaan naik: 1 menit, 5, 15, 1 jam, 6 jam. Naik karena
// kegagalan pertama biasanya sekejap (jaringan tersendat) sementara kegagalan
// kelima biasanya bukan — mencoba tiap detik hanya menambah beban pada server
// yang sudah bermasalah, dan bisa membuat alamat pengirim kita dicurigai.
//
// Setelah percobaan terakhir habis, email ditandai gagal dan berhenti di sana.
// Ia tidak dibuang: justru sejak titik itu ia menjadi pekerjaan manusia, dan
// panel di dashboard staf ada supaya pekerjaan itu terlihat.

import (
	"database/sql"
	"log"
	"strings"
	"time"

	"backend/internal/database"
)

// Status baris antrean.
const (
	StatusPending = "pending" // menunggu giliran kirim
	StatusSending = "sending" // sedang dikirim oleh pekerja
	StatusSent    = "sent"    // berhasil
	StatusFailed  = "failed"  // percobaan habis, perlu tindakan manusia
	// StatusSuperseded — batal karena ada penggantinya yang lebih baru.
	//
	// Barisnya tidak dihapus. Kalau supplier bertanya "kenapa kode pertama saya
	// tidak pernah datang", jawabannya harus bisa ditemukan; baris yang hilang
	// tidak menjawab apa pun. Status ini sengaja di luar daftar yang dibaca
	// Summary dan ListStuck — email yang dibatalkan tidak menuntut keputusan
	// siapa pun, jadi ia tidak pantas muncul di panel antrean.
	StatusSuperseded = "superseded"
)

// Jenis email yang isinya SEKALI PAKAI: begitu ada yang baru untuk penerima
// yang sama, yang lama tidak berguna lagi.
//
// Kode aktivasi dan tautan reset sama-sama ditimpa di database setiap kali
// dibuat ulang, jadi yang lama sudah pasti ditolak saat dipakai. Mengirimkannya
// hanya memberi supplier beberapa kode yang tak satu pun jelas mana yang benar.
//
// Email selain ini TIDAK diberi jenis, dan karena itu tidak pernah saling
// membatalkan — dua pemberitahuan hasil verifikasi tetap dua kabar berbeda.
const (
	KindVerify          = "verify"
	KindReset           = "reset"
	KindStaffActivation = "staff_activation"
)

// backoff[i] = jeda sebelum percobaan ke-(i+2). Panjangnya sekaligus menentukan
// berapa kali sebuah email dicoba: 1 percobaan awal + len(backoff).
//
// Array [...], bukan slice. Bukan sekadar selera: len() atas sebuah slice tidak
// dihitung saat kompilasi, jadi maxAttempts di bawah tidak bisa menjadi const
// kalau bentuknya slice. Array juga lebih jujur menggambarkan isinya — jadwal
// percobaan ulang ini memang tetap, tidak pernah ditambah saat program jalan.
var backoff = [...]time.Duration{
	1 * time.Minute,
	5 * time.Minute,
	15 * time.Minute,
	1 * time.Hour,
	6 * time.Hour,
}

// maxAttempts = percobaan pertama ditambah seluruh percobaan ulang.
const maxAttempts = 1 + len(backoff)

// Seberapa sering pekerja memeriksa antrean, dan berapa email diambil sekali
// jalan. Batasnya ada supaya satu putaran tidak menahan koneksi SMTP
// berlama-lama saat antrean menumpuk setelah gangguan panjang.
const (
	tickInterval = 30 * time.Second
	batchSize    = 20
)

// nudge membangunkan pekerja tanpa menunggu tick berikutnya. Berkapasitas 1 dan
// ditulis secara non-blocking: satu sinyal yang tertunda sudah cukup, karena
// yang dilakukan pekerja setelah bangun adalah memeriksa SELURUH antrean.
var nudge = make(chan struct{}, 1)

func wake() {
	select {
	case nudge <- struct{}{}:
	default:
	}
}

// Enqueue menaruh satu email di antrean untuk dikirim segera.
//
// Kegagalan menulis antrean tidak boleh menggagalkan pemanggilnya — registrasi
// yang sudah disetujui tidak batal hanya karena barisnya gagal masuk. Karena
// itu isinya tetap dicetak ke log sebagai jaring pengaman terakhir.
func Enqueue(to, subject, body string) {
	EnqueueKind(to, "", subject, body)
}

// EnqueueKind mengantre email yang MENGGANTIKAN email sejenis ke penerima yang
// sama.
//
// Sebelum menyisipkan, seluruh email berjenis sama yang masih menunggu ditandai
// batal. Tanpa itu, gangguan pengiriman beberapa menit membuat supplier
// menerima tiga kode aktivasi sekaligus — dan hanya yang terakhir bisa dipakai,
// tanpa cara baginya menebak yang mana. Itu benar-benar terjadi saat Railway
// memblokir SMTP: dua kode lama ikut terkirim setelah akunnya sudah aktif.
//
// Yang dibatalkan HANYA yang berstatus pending. Yang sedang dikirim sudah
// telanjur di jalan dan tidak bisa ditarik; yang gagal permanen sengaja
// ditinggal apa adanya karena ia menunggu keputusan manusia di panel antrean.
//
// kind kosong berarti email berdiri sendiri dan tidak membatalkan apa pun.
func EnqueueKind(to, kind, subject, body string) {
	if database.DB == nil {
		log.Printf("mailer: database belum siap, email ke %s (%s) hanya dicatat", to, subject)
		return
	}
	recipient := strings.TrimSpace(to)

	if kind != "" {
		res, err := database.DB.Exec(
			`UPDATE email_outbox SET status = $1
			 WHERE recipient = $2 AND kind = $3 AND status = $4`,
			StatusSuperseded, recipient, kind, StatusPending)
		if err != nil {
			// Bukan alasan membatalkan pengiriman. Gagal membatalkan yang lama
			// hanya berarti supplier menerima satu email berlebih — sedangkan
			// gagal mengirim yang baru berarti ia tidak menerima apa pun.
			log.Printf("mailer: gagal membatalkan %s lama ke %s: %v", kind, recipient, err)
		} else if n, _ := res.RowsAffected(); n > 0 {
			log.Printf("mailer: %d email %s lama ke %s dibatalkan, digantikan yang baru",
				n, kind, recipient)
		}
	}

	if _, err := database.DB.Exec(
		`INSERT INTO email_outbox (recipient, kind, subject, body) VALUES ($1, $2, $3, $4)`,
		recipient, kind, subject, body); err != nil {
		log.Printf("mailer: gagal mengantre email ke %s (%s): %v\n%s", to, subject, err, body)
		return
	}
	wake()
}

// StartWorker menjalankan pengosong antrean di latar belakang.
func StartWorker() {
	// Baris yang tertinggal berstatus "sending" adalah sisa dari backend yang
	// mati di tengah pengiriman. Percobaannya sudah terhitung, jadi
	// mengembalikannya ke antrean tidak berisiko mengulang tanpa batas.
	if n, err := reclaimStuck(); err != nil {
		log.Printf("mailer: gagal memulihkan antrean yang tertinggal: %v", err)
	} else if n > 0 {
		log.Printf("mailer: %d email yang tertinggal dikembalikan ke antrean", n)
	}

	log.Printf("mailer: pekerja antrean aktif (cek tiap %s, maksimal %d percobaan per email)",
		tickInterval, maxAttempts)

	go func() {
		ticker := time.NewTicker(tickInterval)
		defer ticker.Stop()

		drain()
		for {
			select {
			case <-ticker.C:
			case <-nudge:
			}
			drain()
		}
	}()
}

func reclaimStuck() (int64, error) {
	res, err := database.DB.Exec(
		`UPDATE email_outbox SET status = $1 WHERE status = $2`, StatusPending, StatusSending)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

// drain mengirim seluruh email yang sudah waktunya, sebatch demi sebatch.
func drain() {
	for {
		sent, err := processBatch()
		if err != nil {
			log.Printf("mailer: antrean gagal diproses: %v", err)
			return
		}
		if sent < batchSize {
			return // antrean habis untuk saat ini
		}
	}
}

type queued struct {
	id        int
	recipient string
	subject   string
	body      string
	attempts  int
}

// processBatch mengambil sekelompok email yang jatuh tempo lalu mengirimnya.
//
// Pengambilannya memakai UPDATE ... RETURNING dengan SKIP LOCKED, jadi baris
// yang sudah diambil satu proses tidak akan terambil proses lain — antreannya
// tetap benar bila suatu saat backend dijalankan lebih dari satu instance.
func processBatch() (int, error) {
	rows, err := database.DB.Query(`
		UPDATE email_outbox SET status = $1, attempts = attempts + 1
		WHERE id IN (
			SELECT id FROM email_outbox
			WHERE status = $2 AND next_attempt_at <= now()
			ORDER BY id
			LIMIT $3
			FOR UPDATE SKIP LOCKED
		)
		RETURNING id, recipient, subject, body, attempts`,
		StatusSending, StatusPending, batchSize)
	if err != nil {
		return 0, err
	}

	batch := []queued{}
	for rows.Next() {
		var q queued
		if err := rows.Scan(&q.id, &q.recipient, &q.subject, &q.body, &q.attempts); err != nil {
			rows.Close()
			return 0, err
		}
		batch = append(batch, q)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return 0, err
	}
	// Ditutup sebelum pengiriman: SMTP bisa memakan waktu, dan menahan koneksi
	// database selama itu tidak ada gunanya.
	rows.Close()

	for _, q := range batch {
		if err := deliver(q.recipient, q.subject, q.body); err != nil {
			recordFailure(q, err)
			continue
		}
		markSent(q)
	}
	return len(batch), nil
}

func markSent(q queued) {
	if _, err := database.DB.Exec(
		`UPDATE email_outbox SET status = $1, last_error = '', sent_at = now() WHERE id = $2`,
		StatusSent, q.id); err != nil {
		log.Printf("mailer: email #%d terkirim tapi statusnya gagal disimpan: %v", q.id, err)
		return
	}
	log.Printf("mailer: terkirim ke %s — %s", q.recipient, q.subject)
}

// recordFailure menjadwalkan percobaan berikutnya, atau menyerah.
func recordFailure(q queued, cause error) {
	msg := cause.Error()

	if q.attempts >= maxAttempts {
		if _, err := database.DB.Exec(
			`UPDATE email_outbox SET status = $1, last_error = $2 WHERE id = $3`,
			StatusFailed, msg, q.id); err != nil {
			log.Printf("mailer: gagal menandai email #%d sebagai gagal: %v", q.id, err)
		}
		log.Printf("mailer: menyerah pada email ke %s (%s) setelah %d percobaan: %v",
			q.recipient, q.subject, q.attempts, cause)
		return
	}

	wait := backoff[q.attempts-1]
	if _, err := database.DB.Exec(
		`UPDATE email_outbox SET status = $1, last_error = $2, next_attempt_at = now() + $3::interval
		 WHERE id = $4`,
		StatusPending, msg, wait.String(), q.id); err != nil {
		log.Printf("mailer: gagal menjadwalkan ulang email #%d: %v", q.id, err)
	}
	log.Printf("mailer: percobaan %d/%d ke %s gagal (%v), dicoba lagi dalam %s",
		q.attempts, maxAttempts, q.recipient, cause, wait)
}

// ================= Dibaca dashboard staf =================

// OutboxEntry adalah satu baris antrean sebagaimana dilihat staf.
//
// Isi email sengaja tidak ikut: badan email memuat kode aktivasi dan tautan
// reset password milik supplier, dan tidak ada alasan seorang staf perlu
// membacanya untuk memutuskan "kirim ulang".
type OutboxEntry struct {
	ID            int    `json:"id"`
	Recipient     string `json:"recipient"`
	Subject       string `json:"subject"`
	Status        string `json:"status"`
	Attempts      int    `json:"attempts"`
	MaxAttempts   int    `json:"max_attempts"`
	LastError     string `json:"last_error"`
	NextAttemptAt string `json:"next_attempt_at"`
	CreatedAt     string `json:"created_at"`
	SentAt        string `json:"sent_at"`
}

// OutboxSummary — angka yang cukup untuk memutuskan perlu tidaknya membuka panel.
type OutboxSummary struct {
	Pending int `json:"pending"`
	Failed  int `json:"failed"`
	SentDay int `json:"sent_today"`
}

// Summary menghitung isi antrean saat ini.
func Summary() (OutboxSummary, error) {
	var s OutboxSummary
	err := database.DB.QueryRow(`
		SELECT
			COUNT(*) FILTER (WHERE status IN ($1, $2)),
			COUNT(*) FILTER (WHERE status = $3),
			COUNT(*) FILTER (WHERE status = $4 AND sent_at >= date_trunc('day', now()))
		FROM email_outbox`,
		StatusPending, StatusSending, StatusFailed, StatusSent).
		Scan(&s.Pending, &s.Failed, &s.SentDay)
	return s, err
}

// ListStuck mengembalikan email yang belum sampai — gagal permanen lebih dulu,
// lalu yang masih mengantre. Yang sudah terkirim tidak ikut: ia tidak menuntut
// keputusan apa pun.
func ListStuck(limit int) ([]OutboxEntry, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	rows, err := database.DB.Query(`
		SELECT id, recipient, subject, status, attempts, last_error,
		       to_char(next_attempt_at, 'YYYY-MM-DD HH24:MI'),
		       to_char(created_at, 'YYYY-MM-DD HH24:MI'),
		       COALESCE(to_char(sent_at, 'YYYY-MM-DD HH24:MI'), '')
		FROM email_outbox
		WHERE status IN ($1, $2, $3)
		ORDER BY (status = $3) DESC, id DESC
		LIMIT $4`,
		StatusPending, StatusSending, StatusFailed, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []OutboxEntry{}
	for rows.Next() {
		var e OutboxEntry
		if err := rows.Scan(&e.ID, &e.Recipient, &e.Subject, &e.Status, &e.Attempts,
			&e.LastError, &e.NextAttemptAt, &e.CreatedAt, &e.SentAt); err != nil {
			return nil, err
		}
		e.MaxAttempts = maxAttempts
		out = append(out, e)
	}
	return out, rows.Err()
}

// RetryNow mengembalikan satu email ke antrean dan membangunkan pekerja.
//
// Jumlah percobaan direset: staf yang menekan tombol ini biasanya baru saja
// memperbaiki sesuatu (alamat SMTP, kuota, izin relay), dan email itu layak
// mendapat kesempatan penuh lagi, bukan sisa jatah percobaan lama.
func RetryNow(id int) error {
	res, err := database.DB.Exec(`
		UPDATE email_outbox
		SET status = $1, attempts = 0, last_error = '', next_attempt_at = now()
		WHERE id = $2 AND status <> $3`,
		StatusPending, id, StatusSent)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return sql.ErrNoRows
	}
	wake()
	return nil
}

// RetryAllFailed mengantre ulang seluruh email yang sudah menyerah.
func RetryAllFailed() (int64, error) {
	res, err := database.DB.Exec(`
		UPDATE email_outbox
		SET status = $1, attempts = 0, last_error = '', next_attempt_at = now()
		WHERE status = $2`, StatusPending, StatusFailed)
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	if n > 0 {
		wake()
	}
	return n, nil
}
