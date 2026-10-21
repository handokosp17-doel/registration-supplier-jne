// Command gmail-token mengambil GMAIL_REFRESH_TOKEN untuk pengiriman email
// lewat Gmail API. Cukup dijalankan sekali (dan lagi bila tokennya dicabut):
//
//	cd backend && go run ./cmd/gmail-token
//
// GMAIL_CLIENT_ID dan GMAIL_CLIENT_SECRET dibaca dari .env. Peramban dibuka ke
// halaman izin Google; sesudah pemilik akun menekan Izinkan, Google kembali ke
// http://localhost:8765/oauth2callback — alamat yang sama harus terdaftar di
// "Authorized redirect URIs" OAuth client di Google Cloud Console.
//
// Pemilik akun di komputer LAIN (mis. pemegang Gmail proyek):
//
//	go run ./cmd/gmail-token -manual
//
// Skrip mencetak tautan izin untuk dikirim ke pemilik akun. Ia membukanya di
// komputernya sendiri, login, menekan Izinkan, lalu mendapat halaman "This site
// can't be reached" — wajar, karena localhost:8765 menunjuk komputernya, bukan
// komputer ini. Alamat halaman itu (berisi kode izin) ia salin dan kirim balik,
// lalu ditempel ke sini. Kodenya sekali pakai, berlaku ±10 menit, dan tidak
// berguna tanpa Client Secret yang hanya ada di .env komputer ini.
//
// Tokennya langsung ditulis ke .env, tidak dicetak ke layar: token ini setara
// dengan izin mengirim email atas nama akun tersebut.
package main

import (
	"bufio"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"time"
)

const (
	envFile     = ".env"
	listenAddr  = "localhost:8765"
	redirectURI = "http://localhost:8765/oauth2callback"
	scope       = "https://www.googleapis.com/auth/gmail.send"
)

func main() {
	log.SetFlags(0)
	manual := flag.Bool("manual", false,
		"pemilik akun memberi izin dari komputer lain; alamat hasilnya ditempel ke terminal")
	flag.Parse()

	env := readEnv(envFile)
	clientID := firstNonEmpty(os.Getenv("GMAIL_CLIENT_ID"), env["GMAIL_CLIENT_ID"])
	clientSecret := firstNonEmpty(os.Getenv("GMAIL_CLIENT_SECRET"), env["GMAIL_CLIENT_SECRET"])
	if clientID == "" || clientSecret == "" {
		log.Fatalf("GMAIL_CLIENT_ID dan GMAIL_CLIENT_SECRET belum diisi di %s. "+
			"Jalankan perintah ini dari folder backend.", envFile)
	}

	state := randomState()
	authURL := "https://accounts.google.com/o/oauth2/v2/auth?" + url.Values{
		"client_id":     {clientID},
		"redirect_uri":  {redirectURI},
		"response_type": {"code"},
		"scope":         {scope},
		// offline + consent: tanpa keduanya Google tidak memberikan refresh
		// token, atau hanya memberikannya pada izin yang pertama kali.
		"access_type": {"offline"},
		"prompt":      {"consent"},
		"state":       {state},
	}.Encode()

	var code string
	var err error
	if *manual {
		code, err = codeFromPaste(authURL, state)
	} else {
		code, err = codeFromLocalServer(authURL, state)
	}
	if err != nil {
		log.Fatal(err)
	}

	refresh, err := exchange(clientID, clientSecret, code)
	if err != nil {
		log.Fatal(err)
	}
	if err := writeEnv(envFile, "GMAIL_REFRESH_TOKEN", refresh); err != nil {
		log.Fatalf("token didapat, tetapi gagal menulis %s: %v", envFile, err)
	}

	fmt.Printf("Selesai. GMAIL_REFRESH_TOKEN sudah ditulis ke %s.\n", envFile)
	fmt.Println("Pastikan GMAIL_SENDER sama dengan akun yang baru memberi izin.")
	fmt.Println("Restart backend supaya mulai mengirim lewat Gmail API.")
	fmt.Println("Untuk Railway: salin nilai GMAIL_REFRESH_TOKEN dari file itu ke Variables.")
}

// codeFromPaste: tautan izin dibuka di komputer lain, dan alamat halaman yang
// muncul sesudahnya ditempel ke terminal ini.
func codeFromPaste(authURL, state string) (string, error) {
	fmt.Println("Kirim tautan ini ke pemilik akun Gmail:")
	fmt.Println()
	fmt.Println(authURL)
	fmt.Println()
	fmt.Println("Ia membukanya, login, lalu menekan Izinkan. Halaman berikutnya akan berkata")
	fmt.Println(`"This site can't be reached" — itu wajar. Minta ia menyalin SELURUH alamat`)
	fmt.Println("di address bar halaman itu (diawali http://localhost:8765/oauth2callback?...).")
	fmt.Println("Kodenya berlaku ±10 menit.")
	fmt.Println()
	// Salah tempel (mis. alamat email, atau alamat sebelum menekan Izinkan)
	// tidak menghentikan skrip: tautan izin yang sudah dikirim tetap berlaku,
	// dan menjalankan ulang berarti mengirim tautan baru ke pemilik akun.
	in := bufio.NewReader(os.Stdin)
	for {
		fmt.Print("Tempel alamatnya di sini lalu tekan Enter: ")
		line, err := in.ReadString('\n')
		line = strings.TrimSpace(line)
		if err != nil && line == "" {
			return "", fmt.Errorf("tidak ada yang ditempel")
		}

		q := url.Values{}
		if u, perr := url.Parse(line); perr == nil {
			q = u.Query()
		}
		switch {
		case q.Get("error") != "":
			return "", fmt.Errorf("Google menjawab: %s", q.Get("error"))
		case q.Get("code") == "":
			fmt.Println("Itu bukan alamat yang dimaksud. Salin alamat di address bar halaman " +
				`"This site can't be reached", utuh dari http://localhost:8765/... sampai akhir.`)
			continue
		case q.Get("state") != state:
			fmt.Println("Alamat itu berasal dari tautan izin lain. Pastikan pemilik akun membuka " +
				"tautan yang dicetak di atas, lalu tempel alamat hasilnya.")
			continue
		}
		return q.Get("code"), nil
	}
}

// codeFromLocalServer: pemilik akun memberi izin di peramban komputer ini, dan
// Google mengembalikan kodenya ke localhost:8765.
func codeFromLocalServer(authURL, state string) (string, error) {
	codeCh := make(chan string, 1)
	errCh := make(chan error, 1)

	mux := http.NewServeMux()
	mux.HandleFunc("/oauth2callback", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		switch {
		case q.Get("state") != state:
			http.Error(w, "state tidak cocok", http.StatusBadRequest)
			errCh <- fmt.Errorf("state tidak cocok — buka ulang tautan dari terminal")
		case q.Get("error") != "":
			fmt.Fprintln(w, "Izin ditolak. Tutup tab ini dan lihat terminal.")
			errCh <- fmt.Errorf("Google menjawab: %s", q.Get("error"))
		default:
			fmt.Fprintln(w, "Berhasil. Tutup tab ini dan kembali ke terminal.")
			codeCh <- q.Get("code")
		}
	})
	srv := &http.Server{Addr: listenAddr, Handler: mux}
	go func() {
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			errCh <- fmt.Errorf("tidak bisa membuka %s: %w", listenAddr, err)
		}
	}()

	fmt.Println("Membuka peramban untuk memberi izin kirim email...")
	fmt.Println("Kalau peramban tidak terbuka, salin tautan ini:")
	fmt.Println()
	fmt.Println(authURL)
	fmt.Println()
	openBrowser(authURL)

	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = srv.Shutdown(ctx)
	}()

	select {
	case code := <-codeCh:
		return code, nil
	case err := <-errCh:
		return "", err
	case <-time.After(5 * time.Minute):
		return "", fmt.Errorf("tidak ada jawaban dari Google dalam 5 menit")
	}
}

// exchange menukar kode izin dengan refresh token.
func exchange(clientID, clientSecret, code string) (string, error) {
	resp, err := http.PostForm("https://oauth2.googleapis.com/token", url.Values{
		"client_id":     {clientID},
		"client_secret": {clientSecret},
		"code":          {code},
		"grant_type":    {"authorization_code"},
		"redirect_uri":  {redirectURI},
	})
	if err != nil {
		return "", fmt.Errorf("gagal menghubungi Google: %w", err)
	}
	defer resp.Body.Close()

	var out struct {
		RefreshToken string `json:"refresh_token"`
		Error        string `json:"error"`
		Description  string `json:"error_description"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return "", fmt.Errorf("jawaban Google tidak terbaca: %w", err)
	}
	if out.Error != "" {
		return "", fmt.Errorf("Google menolak: %s — %s", out.Error, out.Description)
	}
	if out.RefreshToken == "" {
		return "", fmt.Errorf("Google tidak memberikan refresh token — coba lagi")
	}
	return out.RefreshToken, nil
}

// readEnv membaca pasangan KEY=VALUE dari berkas .env. Cukup untuk dua nilai
// yang dibutuhkan di sini; tanda kutip di sekelilingnya dibuang.
func readEnv(path string) map[string]string {
	out := map[string]string{}
	f, err := os.Open(path)
	if err != nil {
		return out
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		k, v, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		out[strings.TrimSpace(k)] = strings.Trim(strings.TrimSpace(v), `"'`)
	}
	return out
}

// writeEnv mengganti baris KEY=... di berkas .env, atau menambahkannya di akhir.
func writeEnv(path, key, value string) error {
	raw, err := os.ReadFile(path)
	if err != nil && !os.IsNotExist(err) {
		return err
	}
	lines := strings.Split(strings.TrimRight(string(raw), "\n"), "\n")
	found := false
	for i, line := range lines {
		if strings.HasPrefix(strings.TrimSpace(line), key+"=") {
			lines[i] = key + "=" + value
			found = true
		}
	}
	if !found {
		lines = append(lines, key+"="+value)
	}
	return os.WriteFile(path, []byte(strings.Join(lines, "\n")+"\n"), 0o600)
}

func openBrowser(u string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.Command("open", u)
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", u)
	default:
		cmd = exec.Command("xdg-open", u)
	}
	_ = cmd.Start()
}

func randomState() string {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		log.Fatalf("gagal membuat state acak: %v", err)
	}
	return hex.EncodeToString(b)
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if v != "" {
			return v
		}
	}
	return ""
}
