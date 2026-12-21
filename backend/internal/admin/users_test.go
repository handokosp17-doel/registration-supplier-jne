package admin

import "testing"

func TestCheckUsername(t *testing.T) {
	cases := map[string]bool{ // username (sudah dinormalkan) → boleh
		"budi.tax":   true,
		"jne_tax":    true,
		"a-1":        true,
		"ab":         false, // terlalu pendek
		"rudi;--<b>": false,
		"budi tax":   false,
		"Budi":       false, // seharusnya sudah dinormalkan jadi huruf kecil
		"":           false,
	}
	for in, ok := range cases {
		if got := checkUsername(in) == ""; got != ok {
			t.Errorf("checkUsername(%q) lolos=%v, harusnya %v", in, got, ok)
		}
	}
	if got := normalizeUsername("  Budi.Tax "); got != "budi.tax" {
		t.Errorf("normalizeUsername = %q", got)
	}
}

func TestCheckEmail(t *testing.T) {
	cases := map[string]bool{
		"budi@jne.co.id":        true,
		"":                      false,
		"a@b":                   false,
		"bukan email":           false,
		"Budi <budi@jne.co.id>": false,
		"budi@jne.co.id.":       false,
	}
	for in, ok := range cases {
		if got := checkEmail(in) == ""; got != ok {
			t.Errorf("checkEmail(%q) lolos=%v, harusnya %v", in, got, ok)
		}
	}
}
