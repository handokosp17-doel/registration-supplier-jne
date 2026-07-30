package mailer

// Pengiriman email. Kalau SMTP_HOST kosong, email tidak dikirim tetapi isinya
// dicetak ke log — supaya seluruh alur (verifikasi akun, hasil review, reset
// password) tetap bisa dites tanpa server SMTP.

import (
	"fmt"
	"log"
	"net"
	"net/smtp"
	"strings"

	"backend/internal/config"
)

// Send mengirim satu email teks biasa.
//
// Kegagalan pengiriman tidak pernah dianggap fatal: keputusan review atau
// pendaftaran akun yang sudah tersimpan tidak boleh dibatalkan gara-gara email.
func Send(to, subject, body string) {
	cfg := config.Get()

	if !cfg.SMTPEnabled() {
		log.Printf("\n"+
			"┌─ EMAIL (SMTP nonaktif — hanya dicetak) ─────────────\n"+
			"│ Kepada : %s\n"+
			"│ Subjek : %s\n"+
			"├─────────────────────────────────────────────────────\n"+
			"%s\n"+
			"└─────────────────────────────────────────────────────\n", to, subject, body)
		return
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
	if err := smtp.SendMail(addr, auth, cfg.SMTP.From, []string{to}, []byte(msg)); err != nil {
		log.Printf("mailer: gagal mengirim ke %s (%s): %v", to, subject, err)
		return
	}
	log.Printf("mailer: terkirim ke %s — %s", to, subject)
}

// SendAsync mengirim di goroutine terpisah supaya request HTTP tidak menunggu SMTP.
func SendAsync(to, subject, body string) {
	if to == "" {
		return
	}
	go Send(to, subject, body)
}

// signature adalah penutup seragam untuk semua email otomatis.
const signature = `

Terima kasih,
Tim Vendor Management JNE

--
Email ini dikirim otomatis, mohon tidak membalas.`

// portalURL = tautan ke portal supplier, dipakai di hampir semua email.
func portalURL() string { return config.Get().Server.FrontendURL + "/supplier" }
