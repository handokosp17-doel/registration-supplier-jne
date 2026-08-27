package mailer

// Pengiriman email. Kalau SMTP_HOST kosong, email tidak dikirim tetapi isinya
// dicetak ke log — supaya seluruh alur (verifikasi akun, hasil review, reset
// password) tetap bisa dites tanpa server SMTP.
//
// Berkas ini hanya tahu cara berbicara dengan SMTP. Kapan sebuah email dikirim,
// berapa kali dicoba, dan apa yang terjadi kalau gagal — semuanya di outbox.go.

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

	if !cfg.SMTPEnabled() {
		log.Printf("\n"+
			"┌─ EMAIL (SMTP nonaktif — hanya dicetak) ─────────────\n"+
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
	if strings.TrimSpace(to) == "" {
		return
	}
	Enqueue(to, subject, body)
}

// signature adalah penutup seragam untuk semua email otomatis.
const signature = `

Terima kasih,
Tim Vendor Management JNE

--
Email ini dikirim otomatis, mohon tidak membalas.`

// portalURL = tautan ke portal supplier, dipakai di hampir semua email.
func portalURL() string { return config.Get().Server.FrontendURL + "/supplier" }
