package vendor

import "testing"

func TestNormalizePaymentTerms(t *testing.T) {
	cases := []struct {
		in, want string
		ok       bool
	}{
		{"D014", "D014", true},
		{"d14", "D014", true},
		{"14", "D014", true},
		{" 030 ", "D030", true},
		{"D0", "D000", true},
		{"D999", "D999", true},
		{"", "", true},
		{"D1000", "", false},
		{"D", "", false},
		{"14 hari", "", false},
		{"D-14", "", false},
		{"N30", "", false},
	}
	for _, c := range cases {
		got, ok := NormalizePaymentTerms(c.in)
		if got != c.want || ok != c.ok {
			t.Errorf("NormalizePaymentTerms(%q) = %q,%v; want %q,%v", c.in, got, ok, c.want, c.ok)
		}
	}
}

func TestPaymentTermsOrDefault(t *testing.T) {
	if v, ok := PaymentTermsOrDefault(""); v != DefaultPaymentTerms || !ok {
		t.Fatalf("kosong harus jadi %s, dapat %q", DefaultPaymentTerms, v)
	}
	if v, ok := PaymentTermsOrDefault("45"); v != "D045" || !ok {
		t.Fatalf("45 harus jadi D045, dapat %q", v)
	}
	if _, ok := PaymentTermsOrDefault("abc"); ok {
		t.Fatal("abc harus ditolak")
	}
}
