package vendor

import (
	"strings"
	"testing"

	"backend/internal/options"
)

func TestContactDepartmentAndJobTitleAllowOtherValues(t *testing.T) {
	options.Prime("department", []options.Option{{Code: "Sales & Commercial"}, {Code: "Other"}})
	options.Prime("job_title", []options.Option{{Code: "Director"}, {Code: "Other"}})
	t.Cleanup(func() {
		options.Invalidate("department")
		options.Invalidate("job_title")
	})

	for _, field := range []struct {
		key         string
		label       string
		otherOption string
	}{
		{key: "contact.department", label: "departemen", otherOption: "Other"},
		{key: "contact.job_title", label: "jabatan", otherOption: "Other"},
	} {
		t.Run(field.label, func(t *testing.T) {
			if err := ValidateRuleValue(field.key, field.otherOption); err != nil {
				t.Fatalf("the Other option should be accepted: %v", err)
			}
			if err := ValidateRuleValue(field.key, "Custom value"); err != nil {
				t.Fatalf("custom value should be accepted: %v", err)
			}
			if err := ValidateRuleValue(field.key, strings.Repeat("x", 121)); err == nil {
				t.Fatal("custom value longer than 120 characters should be rejected")
			}
		})
	}
}
