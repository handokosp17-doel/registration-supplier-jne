package config

import "testing"

// Aturan jalur email: email sungguhan hanya di produksi, kecuali sengaja
// dibuka dengan EMAIL_SEND_REAL_IN_DEV. Lihat ExternalMailAllowed.
func TestMailPathByEnvironment(t *testing.T) {
	gmail := Gmail{ClientID: "id", ClientSecret: "secret", RefreshToken: "token", Sender: "a@gmail.com"}

	cases := []struct {
		name      string
		cfg       Config
		wantGmail bool
		wantSMTP  bool
		wantLocal bool
	}{
		{
			name: "dev + Gmail terisi + Mailpit → Mailpit",
			cfg: Config{Server: Server{Env: EnvDevelopment}, Gmail: gmail,
				SMTP: SMTP{Host: "mailpit"}},
			wantGmail: false, wantSMTP: true, wantLocal: true,
		},
		{
			name:      "dev + Gmail terisi, tanpa SMTP → hanya log",
			cfg:       Config{Server: Server{Env: EnvDevelopment}, Gmail: gmail},
			wantGmail: false, wantSMTP: false, wantLocal: false,
		},
		{
			name:      "dev + SMTP server luar → tidak dipakai",
			cfg:       Config{Server: Server{Env: EnvDevelopment}, SMTP: SMTP{Host: "smtp.gmail.com"}},
			wantGmail: false, wantSMTP: false, wantLocal: false,
		},
		{
			name: "dev + EMAIL_SEND_REAL_IN_DEV → Gmail",
			cfg: Config{Server: Server{Env: EnvDevelopment}, Gmail: gmail,
				Mail: Mail{RealInDev: true}},
			wantGmail: true, wantSMTP: false, wantLocal: false,
		},
		{
			name:      "produksi + Gmail → Gmail",
			cfg:       Config{Server: Server{Env: EnvProduction}, Gmail: gmail},
			wantGmail: true, wantSMTP: false, wantLocal: false,
		},
		{
			name:      "produksi + SMTP luar → SMTP",
			cfg:       Config{Server: Server{Env: EnvProduction}, SMTP: SMTP{Host: "smtp.gmail.com"}},
			wantGmail: false, wantSMTP: true, wantLocal: false,
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := tc.cfg.GmailEnabled(); got != tc.wantGmail {
				t.Errorf("GmailEnabled = %v, mau %v", got, tc.wantGmail)
			}
			if got := tc.cfg.SMTPEnabled(); got != tc.wantSMTP {
				t.Errorf("SMTPEnabled = %v, mau %v", got, tc.wantSMTP)
			}
			if got := tc.cfg.EmailEnabled() && tc.cfg.MailStaysLocal(); got != tc.wantLocal {
				t.Errorf("email tetap di mesin ini = %v, mau %v", got, tc.wantLocal)
			}
		})
	}
}

// Gmail ikut dihitung sebagai jalur kirim — dulu tidak, sehingga produksi yang
// hanya memakai Gmail dianggap "tanpa email" dan pengaman FRONTEND_URL tidak
// pernah menyala untuknya.
func TestGmailCountsAsEmailPath(t *testing.T) {
	c := Config{Server: Server{Env: EnvProduction},
		Gmail: Gmail{ClientID: "id", ClientSecret: "s", RefreshToken: "t", Sender: "a@gmail.com"}}
	if !c.EmailEnabled() {
		t.Fatal("EmailEnabled harus true bila Gmail API aktif")
	}
	if c.MailStaysLocal() {
		t.Fatal("email lewat Gmail API tidak tetap di mesin ini")
	}
}
