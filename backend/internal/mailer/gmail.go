package mailer

// Pengiriman email lewat Gmail API, atas nama satu akun Gmail.
//
// Alasannya sama dengan brevo.go: Railway memblokir port SMTP keluar, sedangkan
// Gmail API berjalan di HTTPS (port 443). Bedanya, pengirimnya akun Gmail
// sendiri — tanpa layanan perantara dan tanpa verifikasi domain.
//
// Izinnya OAuth2. Refresh token (diambil sekali lewat cmd/gmail-token) ditukar
// dengan access token yang berlaku sekitar satu jam; access token itu disimpan
// di memori dan dipakai ulang sampai menjelang kedaluwarsa.

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"backend/internal/config"
)

const (
	gmailTokenEndpoint = "https://oauth2.googleapis.com/token"
	gmailSendEndpoint  = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"
)

// gmailClient memakai batas waktu yang sama dengan Brevo, dengan alasan yang
// sama: permintaan yang menggantung menahan satu-satunya pekerja antrean.
var gmailClient = &http.Client{Timeout: brevoTimeout}

// gmailToken = access token yang sedang berlaku. Pekerja antrean hanya satu,
// tetapi mutex tetap dipasang supaya aman bila suatu hari jumlahnya bertambah.
var gmailToken struct {
	sync.Mutex
	value   string
	expires time.Time
}

// deliverGmail mengirim satu email lewat Gmail API. Kontraknya sama dengan
// deliverBrevo: nil berarti sudah diterima Google, error berarti belum.
func deliverGmail(to, subject, body string) error {
	token, err := gmailAccessToken()
	if err != nil {
		return err
	}

	raw := base64.RawURLEncoding.EncodeToString(gmailMessage(to, subject, body))
	payload, err := json.Marshal(map[string]string{"raw": raw})
	if err != nil {
		return fmt.Errorf("gmail: gagal menyusun permintaan: %w", err)
	}

	req, err := http.NewRequest(http.MethodPost, gmailSendEndpoint, bytes.NewReader(payload))
	if err != nil {
		return fmt.Errorf("gmail: gagal membuat permintaan: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)

	resp, err := gmailClient.Do(req)
	if err != nil {
		return fmt.Errorf("gmail: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 200 && resp.StatusCode < 300 {
		return nil
	}
	// Token dicabut atau kedaluwarsa lebih cepat dari perkiraan: buang dari
	// memori supaya percobaan berikutnya meminta yang baru.
	if resp.StatusCode == http.StatusUnauthorized {
		forgetGmailToken()
	}
	return fmt.Errorf("gmail: %s — %s", resp.Status, readDetail(resp.Body, resp.Status))
}

// gmailAccessToken mengembalikan access token yang masih berlaku, atau
// menukarkan refresh token untuk yang baru.
func gmailAccessToken() (string, error) {
	gmailToken.Lock()
	defer gmailToken.Unlock()

	// Diperbarui satu menit lebih awal, supaya token tidak kedaluwarsa di
	// tengah perjalanan permintaan.
	if gmailToken.value != "" && time.Now().Add(time.Minute).Before(gmailToken.expires) {
		return gmailToken.value, nil
	}

	g := config.Get().Gmail
	form := url.Values{
		"client_id":     {g.ClientID},
		"client_secret": {g.ClientSecret},
		"refresh_token": {g.RefreshToken},
		"grant_type":    {"refresh_token"},
	}
	resp, err := gmailClient.PostForm(gmailTokenEndpoint, form)
	if err != nil {
		return "", fmt.Errorf("gmail: gagal meminta access token: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		// "invalid_grant" hampir selalu berarti refresh token sudah dicabut:
		// password Gmail diganti, izinnya dicabut di akun Google, atau
		// consent screen masih berstatus Testing (token mati setelah 7 hari).
		return "", fmt.Errorf("gmail: refresh token ditolak (%s) — %s. "+
			"Jalankan ulang `go run ./cmd/gmail-token`", resp.Status, readDetail(resp.Body, resp.Status))
	}

	var out struct {
		AccessToken string `json:"access_token"`
		ExpiresIn   int    `json:"expires_in"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil || out.AccessToken == "" {
		return "", fmt.Errorf("gmail: jawaban token tidak terbaca: %v", err)
	}

	gmailToken.value = out.AccessToken
	gmailToken.expires = time.Now().Add(time.Duration(out.ExpiresIn) * time.Second)
	return gmailToken.value, nil
}

func forgetGmailToken() {
	gmailToken.Lock()
	gmailToken.value = ""
	gmailToken.Unlock()
}

// gmailMessage menyusun email RFC 2822 yang diminta Gmail API.
//
// Subjek dan nama pengirim dikodekan MIME karena boleh berisi huruf di luar
// ASCII; badannya base64 supaya baris panjang dan karakter apa pun tiba utuh.
func gmailMessage(to, subject, body string) []byte {
	cfg := config.Get()
	from := cfg.Gmail.Sender
	if name := cfg.SMTP.FromName; name != "" {
		from = fmt.Sprintf("%s <%s>", mime.QEncoding.Encode("utf-8", name), from)
	}

	var b strings.Builder
	b.WriteString("From: " + from + "\r\n")
	b.WriteString("To: " + to + "\r\n")
	b.WriteString("Subject: " + mime.QEncoding.Encode("utf-8", subject) + "\r\n")
	b.WriteString("MIME-Version: 1.0\r\n")
	b.WriteString("Content-Type: text/plain; charset=\"utf-8\"\r\n")
	b.WriteString("Content-Transfer-Encoding: base64\r\n\r\n")

	encoded := base64.StdEncoding.EncodeToString([]byte(body))
	for len(encoded) > 76 {
		b.WriteString(encoded[:76] + "\r\n")
		encoded = encoded[76:]
	}
	b.WriteString(encoded + "\r\n")
	return []byte(b.String())
}

// readDetail membaca penjelasan penolakan dari badan respons, dipotong
// secukupnya — kode statusnya saja jarang menuntun ke penyebabnya.
func readDetail(r io.Reader, fallback string) string {
	detail, _ := io.ReadAll(io.LimitReader(r, 500))
	if s := strings.TrimSpace(string(detail)); s != "" {
		return s
	}
	return fallback
}
