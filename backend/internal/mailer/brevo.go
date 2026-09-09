package mailer

// Pengiriman email lewat HTTPS API Brevo.
//
// Ada karena satu kenyataan di luar kode: Railway memblokir seluruh port SMTP
// keluar (25, 465, 587) untuk paket Free, Trial, dan Hobby. Gejalanya bukan
// penolakan yang jelas melainkan `connection timed out` — paketnya tidak pernah
// sampai, jadi tidak ada pesan dari Gmail yang bisa dibaca. Dari log, itu
// terlihat persis seperti salah password.
//
// Jalur ini memakai port 443, sama seperti permintaan web biasa, dan karena itu
// tidak pernah diblokir siapa pun.
//
// SMTP sengaja TIDAK dibuang. Docker Compose lokal memakai Mailpit lewat SMTP,
// dan menggantinya berarti pengembangan lokal bergantung pada layanan luar
// beserta kuota hariannya. Yang memilih jalur ada di deliver().

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"backend/internal/config"
)

// brevoEndpoint — satu-satunya alamat yang dipanggil berkas ini.
const brevoEndpoint = "https://api.brevo.com/v3/smtp/email"

// brevoTimeout membatasi satu percobaan kirim.
//
// Tanpa batas, permintaan yang menggantung menahan pekerja antrean selamanya —
// dan pekerja itu satu-satunya yang mengosongkan antrean. Satu email yang macet
// akan menghentikan seluruh email berikutnya, bukan hanya dirinya sendiri.
const brevoTimeout = 20 * time.Second

// brevoClient dipakai ulang antar pengiriman supaya koneksi TLS-nya tidak
// dibangun dari nol setiap email.
var brevoClient = &http.Client{Timeout: brevoTimeout}

// brevoAddress adalah satu alamat dalam permintaan Brevo.
type brevoAddress struct {
	Email string `json:"email"`
	Name  string `json:"name,omitempty"`
}

// brevoPayload adalah badan permintaan kirim email.
//
// TextContent, bukan HtmlContent: seluruh template di templates.go ditulis
// sebagai teks biasa, dan mengirimkannya sebagai HTML akan meruntuhkan setiap
// baris baru menjadi satu paragraf panjang.
type brevoPayload struct {
	Sender      brevoAddress   `json:"sender"`
	To          []brevoAddress `json:"to"`
	Subject     string         `json:"subject"`
	TextContent string         `json:"textContent"`
}

// deliverBrevo mengirim satu email lewat API, dan mengembalikan kegagalannya.
//
// Kontraknya sama persis dengan jalur SMTP: nil berarti sudah diterima Brevo,
// error berarti belum. Yang memutuskan mencoba lagi tetap outbox.go, dan ia
// tidak perlu tahu jalur mana yang dipakai.
func deliverBrevo(to, subject, body string) error {
	cfg := config.Get()

	payload := brevoPayload{
		Sender: brevoAddress{
			Email: cfg.Brevo.SenderEmail,
			Name:  cfg.SMTP.FromName,
		},
		To:          []brevoAddress{{Email: to}},
		Subject:     subject,
		TextContent: body,
	}

	raw, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("brevo: gagal menyusun permintaan: %w", err)
	}

	req, err := http.NewRequest(http.MethodPost, brevoEndpoint, bytes.NewReader(raw))
	if err != nil {
		return fmt.Errorf("brevo: gagal membuat permintaan: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	req.Header.Set("api-key", cfg.Brevo.APIKey)

	resp, err := brevoClient.Do(req)
	if err != nil {
		return fmt.Errorf("brevo: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 200 && resp.StatusCode < 300 {
		return nil
	}

	// Isi jawabannya ikut dikembalikan, dipotong secukupnya.
	//
	// Brevo menjelaskan penolakannya di badan respons, bukan di kode status:
	// "sender not valid" dan "api key tidak dikenal" sama-sama HTTP 401. Tanpa
	// isinya, panel antrean email hanya menampilkan angka yang tidak menuntun
	// ke mana pun.
	detail, _ := io.ReadAll(io.LimitReader(resp.Body, 500))
	pesan := strings.TrimSpace(string(detail))
	if pesan == "" {
		pesan = resp.Status
	}
	return fmt.Errorf("brevo: %s — %s", resp.Status, pesan)
}
