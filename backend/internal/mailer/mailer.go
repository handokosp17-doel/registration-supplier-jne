package mailer

// Pengiriman email, tiga jalur yang dipilih menurut konfigurasi:
//
//	GMAIL_* diisi       → Gmail API lewat HTTPS (lihat gmail.go)
//	BREVO_API_KEY diisi → HTTPS API Brevo (lihat brevo.go)
//	SMTP_HOST diisi     → SMTP biasa
//	semuanya kosong     → tidak dikirim, isinya dicetak ke log
//
// Jalur ketiga bukan kegagalan diam-diam melainkan pilihan: seluruh alur —
// verifikasi akun, hasil review, reset password — tetap bisa dites tanpa server
// email, karena kode aktivasinya bisa dibaca dari log.
//
// Brevo didahulukan karena ia jawaban atas kendala yang tidak bisa dikonfigurasi
// keluar: Railway memblokir port SMTP keluar pada paket Free, Trial, dan Hobby.
// Bila keduanya diisi, yang berjalan Brevo — deployment yang memang butuh HTTPS
// tidak boleh diam-diam jatuh kembali ke jalur yang pasti gagal. Gmail API
// didahulukan di atas keduanya: ia juga HTTPS, dan siapa pun yang sampai
// repot mengambil refresh token jelas ingin email keluar dari akunnya.
//
// Kapan sebuah email dikirim, berapa kali dicoba, dan apa yang terjadi kalau
// gagal — semuanya tetap di outbox.go, dan ia tidak tahu jalur mana yang dipakai.

import (
	"fmt"
	"log"
	"net"
	"net/smtp"
	"strings"

	"backend/internal/config"
)

// deliver mengirim satu email dan MENGEMBALIKAN kegagalannya.
//
// Ini perubahan penting dari versi sebelumnya, yang menelan error menjadi satu
// baris log. Selama kegagalan tidak dikembalikan, tidak ada yang bisa
// memutuskan untuk mencoba lagi.
func deliver(to, subject, body string) error {
	cfg := config.Get()

	if cfg.GmailEnabled() {
		return deliverGmail(to, subject, body)
	}
	if cfg.BrevoEnabled() {
		return deliverBrevo(to, subject, body)
	}

	if !cfg.SMTPEnabled() {
		log.Printf("\n"+
			"┌─ EMAIL (tidak dikirim — hanya dicetak) ─────────────\n"+
			"│ Kepada : %s\n"+
			"│ Subjek : %s\n"+
			"├─────────────────────────────────────────────────────\n"+
			"%s\n"+
			"└─────────────────────────────────────────────────────\n", to, subject, body)
		return nil
	}

	msg := strings.Join([]string{
		fmt.Sprintf("From: %s <%s>", cfg.SMTP.FromName, cfg.SMTP.From),
		"To: " + to,
		"Subject: " + subject,
		"MIME-Version: 1.0",
		`Content-Type: text/plain; charset="utf-8"`,
		"",
		body,
	}, "\r\n")

	var auth smtp.Auth
	if cfg.SMTP.Username != "" {
		auth = smtp.PlainAuth("", cfg.SMTP.Username, cfg.SMTP.Password, cfg.SMTP.Host)
	}

	addr := net.JoinHostPort(cfg.SMTP.Host, cfg.SMTP.Port)
	return smtp.SendMail(addr, auth, cfg.SMTP.From, []string{to}, []byte(msg))
}

// SendAsync menaruh email di antrean, lalu kembali seketika.
//
// Namanya dipertahankan karena maknanya bagi pemanggil tidak berubah: "kirim
// ini, jangan tunggu saya". Yang berubah adalah janjinya — dulu sekali coba
// lalu menyerah, sekarang dicoba sampai berhasil atau sampai jelas tidak akan
// pernah berhasil.
func SendAsync(to, subject, body string) {
	SendAsyncKind(to, "", subject, body)
}

// SendAsyncKind sama, untuk email yang menggantikan email sejenis sebelumnya.
// Lihat EnqueueKind untuk alasannya.
func SendAsyncKind(to, kind, subject, body string) {
	if strings.TrimSpace(to) == "" {
		return
	}
	EnqueueKind(to, kind, subject, body)
}

// signature adalah penutup seragam untuk semua email otomatis.
const signature = `

Terima kasih,
Tim Vendor Management JNE

--
Email ini dikirim otomatis, mohon tidak membalas.`

// portalURL = tautan ke portal supplier, dipakai di hampir semua email.
func portalURL() string { return config.Get().SupplierURL() }

// staffURL = tautan ke konsol tim internal.
//
// Sengaja berbeda dari portalURL: akar situs adalah halaman supplier, jadi
// email tim yang menaut ke sana mengirim verifikator ke tempat yang salah.
// Alamat konsolnya disamarkan dan hanya diketahui lewat STAFF_PATH, maka
// tautannya dirakit di satu tempat ini saja.
func staffURL() string { return config.Get().StaffURL() }
