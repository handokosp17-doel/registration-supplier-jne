package config

// Satu-satunya tempat environment variable dibaca.
// Package lain memanggil config.Get() dan tidak pernah menyentuh os.Getenv,
// supaya jelas apa saja yang bisa dikonfigurasi dan apa nilai defaultnya.

import (
	"crypto/rand"
	"encoding/hex"
	"log"
	"os"
	"strconv"
	"strings"
	"time"
)

const (
	EnvDevelopment = "development"
	EnvProduction  = "production"
)

type Server struct {
	Env         string // development | production
	Port        string // port HTTP backend, mis. "8080"
	UploadDir   string // folder penyimpanan dokumen
	FrontendURL string // base URL frontend, dipakai untuk redirect & link email
	// StaffPath = segmen pertama URL dashboard staf, tanpa garis miring.
	//
	// Frontend menyamarkan area internal di belakang alamat yang tidak bisa
	// ditebak (NEXT_PUBLIC_STAFF_PATH), dan email ke tim internal harus menaut
	// ke sana — bukan ke akar situs, yang justru membuka halaman supplier.
	//
	// Backend tidak bisa membaca variable NEXT_PUBLIC_ milik frontend, jadi
	// nilainya diulang di sini. Keduanya harus diisi sama; kalau berbeda,
	// tautan email mendarat di halaman 404, bukan di tempat yang berbahaya.
	StaffPath string
	// AllowedOrigin = daftar origin yang boleh memanggil API, dipisah koma.
	//
	// Berupa daftar, bukan satu nilai, karena Vercel memberi URL berbeda untuk
	// setiap deployment: satu untuk produksi dan satu lagi setiap kali ada
	// preview. Menyimpan hanya satu berarti memilih antara produksi berjalan
	// atau preview bisa diuji.
	//
	// "*" tetap diterima dan berarti semua origin. Itu aman di sini hanya karena
	// autentikasinya memakai header Authorization, bukan cookie — tidak ada
	// kredensial yang ikut terkirim otomatis oleh browser. Tetap tidak pantas
	// dipakai di produksi, dan warn() menyebutnya.
	AllowedOrigin string
}

type Database struct {
	URL string
}

type Auth struct {
	Secret     string        // kunci HMAC induk; kunci per jenis sesi diturunkan darinya
	SessionTTL time.Duration // masa berlaku sesi supplier
	// Sesi staf lebih pendek: satu akun staf bisa membaca dan memutuskan data
	// seluruh supplier, dan komputernya dipakai bergantian di kantor. Sesi
	// supplier justru sebaliknya — dipakai sendiri, dan mengisi formulir
	// registrasi bisa memakan waktu berjam-jam.
	StaffSessionTTL time.Duration

	// CookieSameSite = "lax" (bawaan) atau "none".
	//
	// lax  — frontend & backend satu situs: lewat rewrite /api, atau domain
	//        sekeluarga (vendor.jne.co.id + api.vendor.jne.co.id).
	// none — frontend & backend beda situs (*.vercel.app ↔ *.railway.app).
	//        Cookie dikirim lintas situs; Safari memblokirnya, jadi ini hanya
	//        untuk masa uji sebelum domain JNE dipakai.
	CookieSameSite string
	// CookieDomain = domain cookie, mis. ".vendor.jne.co.id" agar ikut ke
	// api.vendor.jne.co.id. Kosong = hanya host backend yang memasangnya.
	CookieDomain string
}

type Clamav struct {
	// Saat ini dimatikan: layanan clamav sudah dikeluarkan dari
	// docker-compose.yml. Selama false, berkas unggahan supplier tidak
	// diperiksa sama sekali — lihat catatan di docker-compose.yml untuk cara
	// menyalakannya kembali.
	Enabled bool
	Addr    string        // host:port clamd, mis. clamav:3310
	Timeout time.Duration // batas satu percakapan pemindaian
}

type Accounts struct {
	AdminUsername    string
	AdminPassword    string
	ReviewerPassword string            // password awal akun reviewer yang di-seed
	Emails           map[string]string // role → alamat email tujuan ringkasan harian

	// ActivationTTL = masa berlaku tautan aktivasi akun staf baru. Di tautan
	// itulah pemiliknya membuat passwordnya sendiri — tidak ada lagi password
	// default bersama yang dikirim lewat email.
	ActivationTTL time.Duration
	// PasswordLinkTTL = masa berlaku tautan reset password yang dikirim
	// superadmin untuk staf yang lupa passwordnya.
	PasswordLinkTTL time.Duration
}

// Digest mengatur ringkasan harian yang dikirim ke tiap tim internal.
type Digest struct {
	Enabled bool // matikan bila tidak ingin ada email terjadwal sama sekali
	Hour    int  // jam pengiriman (0–23), waktu lokal server; hanya Senin–Jumat
	Minute  int
}

// Validity mengatur pengingat masa berlaku data vendor.
//
// Terpisah dari Digest walaupun jamnya sama secara default: ringkasan harian
// adalah laporan yang boleh dimatikan tanpa akibat, sedangkan pengingat
// kedaluwarsa adalah satu-satunya cara sistem memberi tahu bahwa sebuah data
// akan berhenti berlaku. Menggabungkan keduanya di balik satu saklar berarti
// mematikan yang pertama diam-diam mematikan yang kedua.
type Validity struct {
	Enabled bool
	Hour    int
	Minute  int
}

// Brevo mengirim email lewat HTTPS, bukan SMTP.
//
// Diperlukan karena sebagian platform — Railway pada paket Free, Trial, dan
// Hobby di antaranya — memblokir port SMTP keluar. Blokirnya di lapisan
// jaringan, jadi tidak ada konfigurasi aplikasi yang bisa mengatasinya:
// sambungan ke smtp.gmail.com:587 hanya berakhir sebagai timeout.
type Brevo struct {
	APIKey string
	// SenderEmail harus alamat yang sudah diverifikasi di Brevo. Brevo menolak
	// pengirim yang tidak dikenal dengan HTTP 401 — kode yang sama dengan API
	// key salah, jadi pesan penolakannya perlu dibaca utuh (lihat brevo.go).
	SenderEmail string
}

// Gmail mengirim email lewat Gmail API (HTTPS) atas nama satu akun Gmail.
//
// Izinnya OAuth2: ClientID & ClientSecret dari Google Cloud Console, dan
// RefreshToken yang diperoleh sekali lewat `go run ./cmd/gmail-token`. Scope
// yang diminta hanya gmail.send — token ini tidak bisa membaca inbox.
type Gmail struct {
	ClientID     string
	ClientSecret string
	RefreshToken string
	// Sender harus alamat akun Gmail pemilik RefreshToken. Gmail mengganti
	// alamat From lain dengan alamat akun itu sendiri.
	Sender string
}

type Review struct {
	Stages []string // urutan role yang harus menyetujui (maks. 3)
}

type VendorAccount struct {
	AllowedEmailDomains []string      // kosong = semua domain boleh
	RequireVerification bool          // wajib klik link verifikasi sebelum bisa login
	VerificationTTL     time.Duration // masa berlaku kode aktivasi
	ResendCooldown      time.Duration // jeda minimum antar pengiriman kode
	PasswordResetTTL    time.Duration // masa berlaku link reset password
	ResetCooldown       time.Duration // jeda minimum antar pengiriman link reset password
	MinPasswordLength   int
}

// Mail = aturan umum pengiriman email, di luar setelan tiap jalurnya.
type Mail struct {
	// RealInDev = izinkan email SUNGGUHAN (Gmail API, Brevo, SMTP ke server
	// luar) walaupun APP_ENV bukan production. Bawaannya false: di laptop,
	// email hanya ke penangkap lokal (Mailpit) atau dicetak ke log — lihat
	// ExternalMailAllowed.
	RealInDev bool
}

type SMTP struct {
	Host     string
	Port     string
	Username string
	Password string
	From     string
	FromName string
}

// Audit mengatur audit log (lihat internal/audit).
type Audit struct {
	// RetentionYears = berapa tahun catatan disimpan sebelum dihapus otomatis.
	RetentionYears int
}

// Storage menentukan tempat berkas dokumen disimpan (lihat internal/storage).
type Storage struct {
	Driver string // StorageDisk | StorageS3

	// Endpoint = alamat S3 yang dipakai BACKEND, mis. http://objectstore:8333.
	Endpoint string
	// PublicEndpoint = alamat S3 yang dibuka PERAMBAN lewat signed URL, mis.
	// http://localhost:8333 atau https://storage.<domain-jne>. Kosong = berkas
	// diproksi backend, dan penyimpanannya tidak perlu terbuka ke luar sama sekali.
	PublicEndpoint string

	Region    string
	Bucket    string
	AccessKey string
	SecretKey string
	URLTTL    time.Duration // umur signed URL
	// URLStyle = "path" (endpoint/bucket/key — SeaweedFS, MinIO) atau
	// "virtual" (bucket.endpoint/key — Railway Buckets, AWS S3).
	URLStyle string

	// EncryptionKey = FILE_ENCRYPTION_KEY: 32 byte (base64/hex) untuk
	// menyandikan dokumen sebelum disimpan (lihat internal/storage/crypt.go).
	// Kosong = dokumen tersimpan apa adanya.
	EncryptionKey string
	// EncryptionOldKeys = FILE_ENCRYPTION_OLD_KEYS: kunci sebelumnya, dipisah
	// koma. Hanya untuk membuka; berkasnya disandikan ulang dengan kunci aktif.
	EncryptionOldKeys []string
}

const (
	StorageDisk = "disk"
	StorageS3   = "s3"
)

type Config struct {
	Server        Server
	Database      Database
	Auth          Auth
	Accounts      Accounts
	Review        Review
	Digest        Digest
	Validity      Validity
	VendorAccount VendorAccount
	Mail          Mail
	SMTP          SMTP
	Brevo         Brevo
	Gmail         Gmail
	Clamav        Clamav
	Storage       Storage
	Audit         Audit
}

var current Config

// Get mengembalikan konfigurasi yang sudah dimuat. Panggil Load() lebih dulu di main().
func Get() Config { return current }

// Load membaca file .env (kalau ada) lalu seluruh environment variable.
//
// Urutan file: .env → .env.<APP_ENV> → .env.local
// File yang belakangan TIDAK menimpa yang sudah terisi, dan environment asli
// selalu menang atas isi file — lihat dotenv.go.
func Load() Config {
	appEnv := envOr("APP_ENV", EnvDevelopment)
	loadDotEnvFiles(".env", ".env."+appEnv, ".env.local")
	// APP_ENV bisa saja baru terdefinisi di dalam file .env.
	appEnv = envOr("APP_ENV", appEnv)

	current = Config{
		Server: Server{
			Env:           appEnv,
			Port:          envOr("PORT", "8080"),
			UploadDir:     envOr("UPLOAD_DIR", "./uploads"),
			FrontendURL:   strings.TrimRight(envOr("FRONTEND_URL", "http://localhost:3000"), "/"),
			StaffPath:     strings.Trim(envOr("STAFF_PATH", "staff-console"), "/"),
			AllowedOrigin: envOr("ALLOWED_ORIGIN", "*"),
		},
		Database: Database{
			URL: envOr("DATABASE_URL", "postgres://admin:secretpassword@localhost:5432/mydatabase?sslmode=disable"),
		},
		Auth: Auth{
			Secret:          envOr("AUTH_SECRET", ""),
			SessionTTL:      envDuration("SESSION_TTL_HOURS", 12*time.Hour),
			StaffSessionTTL: envDuration("STAFF_SESSION_TTL_HOURS", 4*time.Hour),
			CookieSameSite:  strings.ToLower(envOr("COOKIE_SAMESITE", "lax")),
			CookieDomain:    envOr("COOKIE_DOMAIN", ""),
		},
		Audit: Audit{
			// 5 tahun bawaan; bisa dinaikkan. Dokumen perpajakan di Indonesia
			// wajib disimpan 10 tahun — pertimbangkan nilai itu bila audit log
			// dipakai sebagai bukti pemeriksaan pajak.
			RetentionYears: envRange("AUDIT_RETENTION_YEARS", 5, 1, 50),
		},
		Storage: Storage{
			// Bawaannya mengikuti ada-tidaknya S3_ENDPOINT, supaya lingkungan
			// yang belum punya object storage tetap berjalan seperti dulu (disk).
			Driver:         strings.ToLower(envOr("STORAGE_DRIVER", storageDefault())),
			Endpoint:       envOr("S3_ENDPOINT", ""),
			PublicEndpoint: envOr("S3_PUBLIC_ENDPOINT", ""),
			Region:         envOr("S3_REGION", "us-east-1"),
			Bucket:         envOr("S3_BUCKET", "jne-vendor-documents"),
			AccessKey:      envOr("S3_ACCESS_KEY", ""),
			SecretKey:      envOr("S3_SECRET_KEY", ""),
			URLTTL:         time.Duration(envRange("S3_URL_TTL_MINUTES", 5, 1, 60)) * time.Minute,
			URLStyle:       strings.ToLower(envOr("S3_URL_STYLE", "path")),

			EncryptionKey:     envOr("FILE_ENCRYPTION_KEY", ""),
			EncryptionOldKeys: strings.Split(envOr("FILE_ENCRYPTION_OLD_KEYS", ""), ","),
		},
		Clamav: Clamav{
			// Bawaannya MATI.
			//
			// Layanan clamav tidak lagi ada di docker-compose, jadi bawaan
			// "true" akan membuat setiap unggahan ditolak — jalurnya memang
			// menolak saat pemindai tak bisa dihubungi. Bawaan yang aman di
			// sini adalah yang cocok dengan susunan yang benar-benar berjalan.
			Enabled: envBool("CLAMAV_ENABLED", false),
			Addr:    envOr("CLAMAV_ADDR", "clamav:3310"),
			// Detik, bukan jam: pemindaian berkas 10 MB hitungan detik, dan
			// envDuration di berkas ini memang bersatuan jam.
			Timeout: time.Duration(envInt("CLAMAV_TIMEOUT_SECONDS", 30)) * time.Second,
		},
		Accounts: Accounts{
			AdminUsername:    envOr("ADMIN_USERNAME", "jne_admin"),
			AdminPassword:    envOr("ADMIN_PASSWORD", "Jn3@2026!"),
			ReviewerPassword: envOr("REVIEWER_PASSWORD", envOr("ADMIN_PASSWORD", "Jn3@2026!")),
			Emails:           envRoleEmails("STAFF_EMAILS"),
			ActivationTTL:    envDuration("STAFF_ACTIVATION_TTL_HOURS", 72*time.Hour),
			PasswordLinkTTL:  envDuration("STAFF_PASSWORD_RESET_TTL_HOURS", 24*time.Hour),
		},
		Review: Review{
			Stages: envList("REVIEW_STAGES", []string{"admin"}, 3),
		},
		Digest: Digest{
			Enabled: envBool("DAILY_DIGEST_ENABLED", true),
			Hour:    envHour("DAILY_DIGEST_HOUR", 9),
			Minute:  envRange("DAILY_DIGEST_MINUTE", 0, 0, 59),
		},
		Validity: Validity{
			Enabled: envBool("VALIDITY_REMINDER_ENABLED", true),
			// Pukul 09:00, sama dengan ringkasan harian: tim internal sudah
			// membuka dashboard-nya, jadi pengingat yang masuk punya konteks.
			Hour:   envHour("VALIDITY_REMINDER_HOUR", 9),
			Minute: envRange("VALIDITY_REMINDER_MINUTE", 0, 0, 59),
		},
		VendorAccount: VendorAccount{
			AllowedEmailDomains: envList("ALLOWED_EMAIL_DOMAINS", nil, 0),
			RequireVerification: envBool("REQUIRE_EMAIL_VERIFICATION", true),
			// Kode aktivasi berumur menit, bukan jam.
			//
			// Yang dikirim adalah enam angka, dan enam angka yang berlaku sehari
			// penuh memberi waktu sangat lapang bagi siapa pun yang menebaknya —
			// juga bagi kode yang tertinggal di inbox bersama lalu dipakai orang
			// lain. Pembatas percobaan menutup sebagian lubang itu; umur pendek
			// menutup sisanya.
			//
			// Sepuluh menit, bukan dua. Dua menit pernah dipakai dan terlalu
			// pendek: pengiriman email yang gagal di percobaan pertama baru
			// diulang semenit kemudian, dan email yang telat sebentar saja sudah
			// membawa kode yang hangus. Penebakan tetap tertutup oleh batas lima
			// kali salah per kode (peluangnya 5 dari sejuta), bukan oleh umur
			// kodenya.
			VerificationTTL: envMinutes("EMAIL_VERIFICATION_TTL_MINUTES", 10*time.Minute),
			// Jeda antar pengiriman kode. Menahan satu alamat email dari
			// dibanjiri oleh siapa pun yang tahu alamat itu terdaftar —
			// endpoint kirim-ulang tidak memerlukan sesi, jadi tanpa jeda ini
			// siapa saja bisa memanggilnya berulang-ulang.
			ResendCooldown:   envMinutes("VERIFICATION_RESEND_COOLDOWN_MINUTES", 2*time.Minute),
			PasswordResetTTL: envDuration("PASSWORD_RESET_TTL_HOURS", 2*time.Hour),
			// Jeda antar permintaan "Lupa password" untuk satu akun. Selama
			// jedanya berjalan, permintaan berikutnya dijawab sama persis tetapi
			// tidak mengirim email baru, jadi tautan di email sebelumnya tetap
			// berlaku dan jawabannya tetap tidak membedakan email terdaftar.
			ResetCooldown:     envMinutes("PASSWORD_RESET_COOLDOWN_MINUTES", 2*time.Minute),
			MinPasswordLength: envInt("MIN_PASSWORD_LENGTH", 8),
		},
		Mail: Mail{
			RealInDev: envBool("EMAIL_SEND_REAL_IN_DEV", false),
		},
		SMTP: SMTP{
			Host:     envOr("SMTP_HOST", ""),
			Port:     envOr("SMTP_PORT", "587"),
			Username: envOr("SMTP_USERNAME", ""),
			Password: envOr("SMTP_PASSWORD", ""),
			From:     envOr("SMTP_FROM", envOr("SMTP_USERNAME", "no-reply@jne.co.id")),
			FromName: envOr("SMTP_FROM_NAME", "JNE Vendor Registration"),
		},
		Brevo: Brevo{
			APIKey: envOr("BREVO_API_KEY", ""),
			// Ikut SMTP_FROM bila tidak diisi sendiri. Keduanya menjawab
			// pertanyaan yang sama — "email ini dari siapa" — dan memaksa dua
			// variabel untuk satu jawaban hanya menciptakan peluang keduanya
			// berbeda tanpa ada yang menyadarinya.
			SenderEmail: envOr("BREVO_SENDER", envOr("SMTP_FROM", envOr("SMTP_USERNAME", ""))),
		},
		Gmail: Gmail{
			ClientID:     envOr("GMAIL_CLIENT_ID", ""),
			ClientSecret: envOr("GMAIL_CLIENT_SECRET", ""),
			RefreshToken: envOr("GMAIL_REFRESH_TOKEN", ""),
			Sender:       envOr("GMAIL_SENDER", ""),
		},
	}

	// Tanpa AUTH_SECRET, token hangus setiap backend restart. Aman untuk dev, tidak untuk produksi.
	if current.Auth.Secret == "" {
		current.Auth.Secret = randomSecret()
		log.Println("config: AUTH_SECRET belum diset — memakai secret acak, token akan hangus saat restart")
	}

	current.warn()
	current.mustBeSendable()
	return current
}

// mustBeSendable menolak menjalankan server yang PASTI mengirim email rusak.
//
// Syaratnya dua, dan keduanya harus benar: email bisa KELUAR dari mesin ini,
// dan tautannya menunjuk KEMBALI ke mesin ini. Tidak ada konfigurasi sah yang
// berbentuk begitu — email sungguhan dengan tautan ke localhost tidak bisa
// dibuka siapa pun kecuali orang yang duduk di depan server itu.
//
// Dijadikan penolakan, bukan peringatan, karena peringatannya sudah ada dan
// sudah tercetak di setiap start — dan tetap lolos dua kali. Kegagalan ini
// tidak terlihat dari sisi server: emailnya terkirim, lognya bersih, yang rusak
// hanya tautannya, di inbox orang lain, berhari-hari kemudian.
//
// Yang DIKECUALIKAN: penangkap email lokal seperti Mailpit. Di sana emailnya
// tidak pernah meninggalkan mesin, dan tautan ke localhost justru satu-satunya
// yang benar. Versi pertama aturan ini melewatkan itu dan mematikan seluruh
// lingkungan pengembangan — docker-compose.override.yml memang mengarahkan
// SMTP ke Mailpit, jadi setiap `docker compose up` langsung berhenti.
func (c Config) mustBeSendable() {
	if !c.EmailEnabled() || c.MailStaysLocal() || !c.FrontendURLIsLocal() {
		return
	}
	// Di laptop dengan EMAIL_SEND_REAL_IN_DEV=true, orangnya sengaja mencoba
	// jalur email sungguhan dari mesinnya sendiri — tautan ke localhost memang
	// bisa ia buka. Cukup diingatkan (lihat warn), tidak dihentikan.
	if !c.IsProduction() {
		return
	}
	log.Fatalf("config: BERHENTI — jalur kirim email aktif tetapi FRONTEND_URL masih %q.\n"+
		"Setiap email yang terkirim akan memuat tautan yang tidak bisa dibuka penerimanya.\n"+
		"Isi FRONTEND_URL dengan alamat frontend yang sesungguhnya, mis.\n"+
		"  FRONTEND_URL=https://jne-registration-app.vercel.app\n"+
		"Samakan juga STAFF_PATH dengan NEXT_PUBLIC_STAFF_PATH di frontend, karena\n"+
		"tautan email tim internal dirakit dari keduanya.", c.Server.FrontendURL)
}

// IsProduction dipakai untuk hal-hal yang berbeda antara dev dan produksi,
// mis. mode gin dan penanda cookie Secure.
func (c Config) IsProduction() bool { return c.Server.Env == EnvProduction }

// localMailHosts = penangkap email yang berjalan di mesin yang sama.
//
// Daftar tertutup, bukan tebakan: yang dipakai di repositori ini hanya Mailpit
// (lihat docker-compose.override.yml), dan dua nama lain ditambahkan karena
// sama-sama lazim dipakai orang untuk keperluan yang sama.
var localMailHosts = map[string]bool{
	"localhost": true, "127.0.0.1": true, "::1": true,
	"mailpit": true, "mailhog": true, "maildev": true,
}

// MailStaysLocal menjawab apakah email yang dikirim TIDAK akan meninggalkan
// mesin ini.
//
// Brevo selalu keluar — ia HTTPS ke server orang lain. SMTP ke penangkap lokal
// tidak: emailnya berhenti di kotak yang dibuka lewat peramban di komputer yang
// sama, dan di sana tautan ke localhost justru alamat yang benar.
func (c Config) MailStaysLocal() bool {
	if c.GmailEnabled() || c.BrevoEnabled() {
		return false
	}
	return c.smtpHostIsLocal()
}

func (c Config) smtpHostIsLocal() bool {
	return localMailHosts[strings.ToLower(strings.TrimSpace(c.SMTP.Host))]
}

// ExternalMailAllowed menjawab apakah email boleh meninggalkan mesin ini.
//
// Hanya di produksi (APP_ENV=production, mis. Railway), atau bila sengaja
// dibuka dengan EMAIL_SEND_REAL_IN_DEV=true. Di luar itu Gmail API, Brevo, dan
// SMTP ke server luar dianggap tidak ada, walaupun kredensialnya terisi.
//
// Alasannya: backend/.env lokal kerap berisi salinan kredensial produksi
// (GMAIL_* dari `go run ./cmd/gmail-token`), dan satu kali uji alur di laptop
// lalu mengirim email sungguhan ke alamat staf dan supplier — dengan tautan
// ke localhost. Lingkungan pengembangan tidak boleh bergantung pada orang
// ingat mengosongkan variabel; yang aman harus menjadi bawaan.
func (c Config) ExternalMailAllowed() bool { return c.IsProduction() || c.Mail.RealInDev }

// externalMailSuppressed = ada jalur email sungguhan yang terisi tetapi
// sengaja tidak dipakai karena bukan produksi.
func (c Config) externalMailSuppressed() bool {
	if c.ExternalMailAllowed() {
		return false
	}
	g := c.Gmail
	gmail := g.ClientID != "" && g.ClientSecret != "" && g.RefreshToken != "" && g.Sender != ""
	brevo := c.Brevo.APIKey != "" && c.Brevo.SenderEmail != ""
	smtpLuar := c.SMTP.Host != "" && !c.smtpHostIsLocal()
	return gmail || brevo || smtpLuar
}

// SupplierURL dan StaffURL adalah dua pintu masuk aplikasi.
//
// Keduanya ada di sini, bukan di mailer, karena redirect login memerlukan
// alamat yang sama persis dengan yang ditulis di email. Satu tempat berarti
// keduanya tidak bisa berselisih.
func (c Config) SupplierURL() string { return c.Server.FrontendURL + "/supplier" }

// StaffURL menunjuk halaman masuk staf, bukan akar konsol: penerima email
// hampir selalu belum punya sesi, dan konsol tanpa sesi hanya melempar ke
// halaman masuk juga — dengan satu lompatan yang tidak perlu.
func (c Config) StaffURL() string { return c.Server.FrontendURL + "/" + c.Server.StaffPath + "/login" }

// StaffActivationURL = tautan aktivasi akun staf baru, dikirim lewat email.
func (c Config) StaffActivationURL(token string) string {
	return c.Server.FrontendURL + "/" + c.Server.StaffPath + "/activate?token=" + token
}

// FrontendURLIsLocal menjawab apakah alamat frontend masih menunjuk komputer
// sendiri. Dipakai warn() supaya salah konfigurasi ini terlihat di log, bukan
// baru ketahuan saat ada supplier menerima tautan yang tidak bisa dibuka.
func (c Config) FrontendURLIsLocal() bool {
	u := strings.ToLower(c.Server.FrontendURL)
	return strings.Contains(u, "localhost") || strings.Contains(u, "127.0.0.1") || strings.Contains(u, "0.0.0.0")
}

// SMTPEnabled: SMTP_HOST terisi, dan — di luar produksi — tujuannya penangkap
// lokal seperti Mailpit (lihat ExternalMailAllowed).
func (c Config) SMTPEnabled() bool {
	return c.SMTP.Host != "" && (c.smtpHostIsLocal() || c.ExternalMailAllowed())
}

// BrevoEnabled menjawab apakah email dikirim lewat HTTPS API, bukan SMTP.
//
// Menuntut KEDUANYA terisi. API key tanpa alamat pengirim akan ditolak Brevo
// pada setiap email, dan menjatuhkannya ke SMTP di keadaan itu lebih baik
// daripada memilih jalur yang sudah pasti gagal.
func (c Config) BrevoEnabled() bool {
	return c.Brevo.APIKey != "" && c.Brevo.SenderEmail != "" && c.ExternalMailAllowed()
}

// GmailEnabled menjawab apakah email dikirim lewat Gmail API. Keempat nilainya
// wajib: tanpa salah satunya, setiap pengiriman pasti ditolak Google.
//
// Di luar produksi selalu false kecuali EMAIL_SEND_REAL_IN_DEV=true.
func (c Config) GmailEnabled() bool {
	g := c.Gmail
	return g.ClientID != "" && g.ClientSecret != "" && g.RefreshToken != "" && g.Sender != "" &&
		c.ExternalMailAllowed()
}

// EmailEnabled menjawab apakah ada jalur kirim sama sekali.
//
// Gmail ikut dihitung. Sebelumnya tidak, sehingga deployment yang hanya
// memakai Gmail API dianggap "tanpa email" — peringatannya salah, dan
// pengaman FRONTEND_URL di mustBeSendable tidak pernah menyala untuknya.
func (c Config) EmailEnabled() bool { return c.GmailEnabled() || c.BrevoEnabled() || c.SMTPEnabled() }

// warn menyalakan lampu kuning untuk konfigurasi yang berisiko di produksi.
func (c Config) warn() {
	log.Printf("config: APP_ENV=%s, review stages=%v", c.Server.Env, c.Review.Stages)
	switch {
	case c.GmailEnabled():
		log.Printf("config: email dikirim lewat Gmail API, pengirim %s", c.Gmail.Sender)
	case c.BrevoEnabled():
		log.Printf("config: email dikirim lewat HTTPS API Brevo, pengirim %s", c.Brevo.SenderEmail)
	case c.SMTPEnabled():
		log.Printf("config: email dikirim lewat SMTP %s:%s", c.SMTP.Host, c.SMTP.Port)
	case c.externalMailSuppressed():
		log.Println("config: email tidak dikirim, isinya hanya dicetak ke log (lihat catatan APP_ENV di bawah)")
	default:
		log.Println("config: GMAIL_*, BREVO_API_KEY, dan SMTP_HOST kosong — email tidak dikirim, isinya hanya dicetak ke log")
	}
	// API key terisi tetapi pengirimnya tidak: diam-diam jatuh ke SMTP, dan
	// pada Railway itu berarti tidak ada email yang pernah sampai. Pantas
	// disebut, karena dari luar keadaan ini terlihat seperti Brevo yang rusak.
	if c.externalMailSuppressed() {
		log.Printf("config: APP_ENV=%s — kredensial email sungguhan (GMAIL_* / BREVO_* / SMTP luar) "+
			"DIABAIKAN; email hanya ke Mailpit atau dicetak ke log. "+
			"Set EMAIL_SEND_REAL_IN_DEV=true bila memang ingin mengirim sungguhan dari mesin ini", c.Server.Env)
	}
	if !c.IsProduction() && c.Mail.RealInDev && c.EmailEnabled() && !c.MailStaysLocal() {
		log.Println("config: PERINGATAN — EMAIL_SEND_REAL_IN_DEV=true: email SUNGGUHAN akan terkirim " +
			"dari lingkungan pengembangan, ke alamat asli penerimanya")
	}
	// Railway mengisi RAILWAY_ENVIRONMENT_NAME sendiri. Deployment Railway yang
	// lupa APP_ENV=production tidak akan mengirim email sama sekali — disebut
	// lantang, karena dari luar ia terlihat seperti Gmail yang rusak.
	if os.Getenv("RAILWAY_ENVIRONMENT_NAME") != "" && !c.IsProduction() {
		log.Println("config: PERINGATAN — berjalan di Railway tetapi APP_ENV bukan production; " +
			"Gmail API/Brevo tidak dipakai dan email tidak terkirim. Set APP_ENV=production")
	}
	// Sebagian GMAIL_* terisi: biasanya refresh token belum diambil. Tanpa
	// peringatan ini, email diam-diam jatuh ke jalur lain atau hanya ke log.
	if g := c.Gmail; (g.ClientID == "" || g.ClientSecret == "" || g.RefreshToken == "" || g.Sender == "") &&
		(g.ClientID != "" || g.RefreshToken != "") {
		log.Println("config: PERINGATAN — GMAIL_* baru terisi sebagian; Gmail API tidak dipakai. " +
			"Lengkapi GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_SENDER, lalu jalankan " +
			"`go run ./cmd/gmail-token` untuk GMAIL_REFRESH_TOKEN")
	}
	if c.Brevo.APIKey != "" && c.Brevo.SenderEmail == "" {
		log.Println("config: PERINGATAN — BREVO_API_KEY terisi tetapi alamat pengirim kosong, " +
			"isi BREVO_SENDER (atau SMTP_FROM) dengan alamat yang sudah diverifikasi di Brevo")
	}
	// Tautan email adalah satu-satunya jalan supplier kembali ke portal, dan
	// alamatnya hanya datang dari FRONTEND_URL. Kalau nilainya masih localhost,
	// email tetap terkirim dan tetap terlihat benar dari sisi server — yang
	// rusak hanya tautannya, di komputer orang lain. Itu jenis kegagalan yang
	// paling lama tidak ketahuan, jadi disebut di setiap start, bukan hanya di
	// produksi: APP_ENV sendiri sering lupa diisi pada platform seperti Railway.
	if c.FrontendURLIsLocal() && (c.IsProduction() || (c.EmailEnabled() && !c.MailStaysLocal())) {
		log.Printf("config: PERINGATAN — FRONTEND_URL masih %q, jadi tautan di email "+
			"menunjuk komputer server dan tidak bisa dibuka penerimanya. "+
			"Isi dengan alamat frontend yang sesungguhnya.", c.Server.FrontendURL)
	}
	if !c.IsProduction() {
		return
	}
	// Konsol staf disamarkan di frontend. Bawaannya sengaja tidak dipakai di
	// produksi — penyamaran yang nilainya ada di repositori tidak menyamarkan
	// apa pun, dan email tim akan menaut ke halaman yang tidak ada.
	if c.Server.StaffPath == "staff-console" {
		log.Println("config: PERINGATAN — STAFF_PATH masih bawaan 'staff-console', " +
			"samakan dengan NEXT_PUBLIC_STAFF_PATH di frontend supaya tautan email tim benar")
	}
	if os.Getenv("AUTH_SECRET") == "" {
		log.Println("config: PERINGATAN — AUTH_SECRET wajib diisi di produksi")
	}
	if strings.TrimSpace(c.Storage.EncryptionKey) == "" {
		log.Println("config: PERINGATAN — FILE_ENCRYPTION_KEY kosong: dokumen supplier tersimpan TANPA sandi " +
			"di penyimpanan. Isi dengan `openssl rand -base64 32` dan simpan salinan kuncinya di luar server")
	}
	if c.Auth.CookieSameSite != "lax" && c.Auth.CookieSameSite != "none" {
		log.Fatalf("config: COOKIE_SAMESITE %q tidak dikenal — pakai \"lax\" atau \"none\"", c.Auth.CookieSameSite)
	}
	if c.Auth.CookieSameSite == "none" && c.Server.AllowedOrigin == "*" {
		log.Fatalf("config: COOKIE_SAMESITE=none wajib disertai ALLOWED_ORIGIN yang berisi origin frontend, bukan '*'")
	}
	if c.Server.AllowedOrigin == "*" {
		log.Println("config: PERINGATAN — ALLOWED_ORIGIN masih '*', sebaiknya diisi origin frontend")
	}
	if os.Getenv("STAFF_DEFAULT_PASSWORD") != "" {
		log.Println("config: PERINGATAN — STAFF_DEFAULT_PASSWORD sudah tidak dipakai. " +
			"Akun staf baru membuat password sendiri di halaman aktivasi; hapus variabel ini")
	}
	if c.Accounts.AdminPassword == "Jn3@2026!" {
		log.Println("config: PERINGATAN — ADMIN_PASSWORD masih memakai nilai default")
	}
	// EmailEnabled, bukan SMTPEnabled: sejak ada jalur HTTPS, "SMTP kosong"
	// tidak lagi berarti "email tidak jalan". Memakai yang lama akan mencetak
	// peringatan palsu pada setiap deployment Railway yang justru sudah benar —
	// dan peringatan yang selalu salah adalah peringatan yang berhenti dibaca.
	if !c.EmailEnabled() {
		log.Println("config: PERINGATAN — belum ada jalur kirim email, vendor tidak akan menerima kode verifikasi")
	}
	// Variabel lama tidak lagi dibaca. Membiarkannya diabaikan diam-diam berarti
	// masa berlaku yang sengaja dipanjangkan seseorang berubah tanpa ada yang
	// tahu — dan baru ketahuan sebagai keluhan "kode saya selalu kedaluwarsa".
	if os.Getenv("EMAIL_VERIFICATION_TTL_HOURS") != "" {
		log.Println("config: PERINGATAN — EMAIL_VERIFICATION_TTL_HOURS sudah tidak dipakai, " +
			"kode aktivasi kini bersatuan menit. Pindahkan nilainya ke EMAIL_VERIFICATION_TTL_MINUTES")
	}
}

// storageDefault: s3 bila S3_ENDPOINT diisi, selain itu disk.
func storageDefault() string {
	if strings.TrimSpace(os.Getenv("S3_ENDPOINT")) != "" {
		return StorageS3
	}
	return StorageDisk
}

// ================= Pembaca environment =================

func envOr(key, def string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return def
}

func envInt(key string, def int) int {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return def
	}
	n, err := strconv.Atoi(v)
	if err != nil {
		log.Printf("config: %s bukan angka (%q), memakai default %d", key, v, def)
		return def
	}
	return n
}

func envBool(key string, def bool) bool {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return def
	}
	b, err := strconv.ParseBool(v)
	if err != nil {
		log.Printf("config: %s bukan boolean (%q), memakai default %v", key, v, def)
		return def
	}
	return b
}

// envDuration membaca nilai dalam satuan jam, mis. SESSION_TTL_HOURS=12.
func envDuration(key string, def time.Duration) time.Duration {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return def
	}
	hours, err := strconv.ParseFloat(v, 64)
	if err != nil || hours <= 0 {
		log.Printf("config: %s bukan jumlah jam yang valid (%q), memakai default %v", key, v, def)
		return def
	}
	return time.Duration(hours * float64(time.Hour))
}

// envMinutes membaca durasi bersatuan MENIT.
//
// Berdampingan dengan envDuration yang bersatuan jam: keduanya ada karena
// keduanya memang dipakai, dan satuan sebuah variabel disebut di namanya
// (…_TTL_MINUTES vs …_TTL_HOURS) supaya tidak ada yang perlu menebak.
func envMinutes(key string, def time.Duration) time.Duration {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return def
	}
	minutes, err := strconv.ParseFloat(v, 64)
	if err != nil || minutes <= 0 {
		log.Printf("config: %s bukan jumlah menit yang valid (%q), memakai default %v", key, v, def)
		return def
	}
	return time.Duration(minutes * float64(time.Minute))
}

// envList membaca daftar yang dipisah koma. max 0 = tanpa batas.
func envList(key string, def []string, max int) []string {
	raw := strings.TrimSpace(os.Getenv(key))
	if raw == "" {
		return def
	}
	out := []string{}
	for _, part := range strings.Split(raw, ",") {
		if p := strings.ToLower(strings.TrimSpace(part)); p != "" {
			out = append(out, p)
		}
	}
	if len(out) == 0 {
		return def
	}
	if max > 0 && len(out) > max {
		log.Printf("config: %s dibatasi %d item, sisanya diabaikan", key, max)
		out = out[:max]
	}
	return out
}

// envRange membaca angka dan menjaganya tetap di rentang yang masuk akal.
func envRange(key string, def, min, max int) int {
	n := envInt(key, def)
	if n < min || n > max {
		log.Printf("config: %s=%d di luar rentang %d–%d, memakai default %d", key, n, min, max, def)
		return def
	}
	return n
}

func envHour(key string, def int) int { return envRange(key, def, 0, 23) }

// envRoleEmails membaca pasangan "role:email" yang dipisah koma, mis.
//
//	STAFF_EMAILS=procurement:proc@jne.co.id,tax:tax@jne.co.id,treasury:treas@jne.co.id
//
// Alamat inilah yang menerima ringkasan harian. Role tanpa alamat hanya
// dilewati — bukan error, karena tidak semua deployment memakai ketiga tim.
func envRoleEmails(key string) map[string]string {
	out := map[string]string{}

	raw := strings.TrimSpace(os.Getenv(key))
	if raw == "" {
		return out
	}

	for _, pair := range strings.Split(raw, ",") {
		role, email, found := strings.Cut(strings.TrimSpace(pair), ":")
		role = strings.ToLower(strings.TrimSpace(role))
		email = strings.TrimSpace(email)

		if !found || role == "" || email == "" {
			log.Printf("config: %s — bagian %q dilewati, formatnya harus role:email", key, pair)
			continue
		}
		out[role] = email
	}
	return out
}

func randomSecret() string {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		log.Fatalf("config: tidak bisa membuat secret acak: %v", err)
	}
	return hex.EncodeToString(b)
}
