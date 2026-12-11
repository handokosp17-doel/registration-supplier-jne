package vendor

import "testing"

func TestWebURLFormat(t *testing.T) {
	sah := []string{
		"", // opsional
		"www.majulogistik.co.id",
		"https://www.majulogistik.co.id",
		"http://majulogistik.com/tentang-kami",
		"majulogistik.co.id:8080/profil",
	}
	for _, v := range sah {
		if err := ValidateRuleValue("vendor.web_url", v); err != nil {
			t.Errorf("%q seharusnya sah: %v", v, err)
		}
	}
	tolak := []string{"abc", "www", "https://", "majulogistik", "maju logistik.com", "ftp://maju.com"}
	for _, v := range tolak {
		if err := ValidateRuleValue("vendor.web_url", v); err == nil {
			t.Errorf("%q seharusnya ditolak", v)
		}
	}
}
