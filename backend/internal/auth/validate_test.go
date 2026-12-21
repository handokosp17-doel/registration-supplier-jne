package auth

import (
	"testing"
	"time"
)

func TestValidateEmailFormat(t *testing.T) {
	ok := []string{
		"budi@contoh.co.id",
		"budi.santoso+1@gmail.com",
		"a_b-c@sub.domain.id",
	}
	for _, e := range ok {
		if err := validateEmailFormat(e); err != nil {
			t.Errorf("%q harus diterima, ditolak: %v", e, err)
		}
	}

	// Bentuk berlabel sempat lolos dan tersimpan apa adanya: tidak bisa
	// dikirimi email, dan melewati pemeriksaan email ganda.
	bad := []string{
		"",
		"foo",
		"a@b",
		"a@.com",
		"a@contoh.",
		"Budi <budi@contoh.co.id>",
		"x <budi@contoh.co.id>",
		"<budi@contoh.co.id>",
		"budi@contoh.co.id, lain@contoh.co.id",
	}
	for _, e := range bad {
		if err := validateEmailFormat(e); err == nil {
			t.Errorf("%q harus ditolak, tetapi diterima", e)
		}
	}
}

func TestValidatePasswordSpasiTepi(t *testing.T) {
	// MinPasswordLength dari konfigurasi kosong bernilai 0, jadi yang diuji di
	// sini hanya aturan spasi dan huruf+angka.
	for _, pw := range []string{"a1      ", "   rahasia123", "rahasia123 ", "\trahasia123"} {
		if err := validatePassword(pw); err == nil {
			t.Errorf("%q harus ditolak karena spasi di tepi", pw)
		}
	}
	for _, pw := range []string{"rahasia123", "kata sandi 123"} {
		if err := validatePassword(pw); err != nil {
			t.Errorf("%q harus diterima, ditolak: %v", pw, err)
		}
	}
}

func TestDurationText(t *testing.T) {
	cases := map[time.Duration]string{
		2 * time.Hour:    "2 jam",
		time.Hour:        "1 jam",
		30 * time.Minute: "30 menit",
		90 * time.Minute: "90 menit",
	}
	for d, want := range cases {
		if got := durationText(d); got != want {
			t.Errorf("durationText(%v) = %q, mau %q", d, got, want)
		}
	}
}
