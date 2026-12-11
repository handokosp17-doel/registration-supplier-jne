package export

import (
	"reflect"
	"testing"
)

// Address Name di Oracle harus unik per supplier, padahal Jenis Alamat hanya
// tiga pilihan. Kemunculan kedua dan seterusnya diberi nomor.
func TestAddressNamesUnikPerSupplier(t *testing.T) {
	got := AddressNames([]string{"Head Office", "Branch Office", "Branch Office", "Personal", "Branch Office"})
	want := []string{"Head Office", "Branch Office", "Branch Office 2", "Personal", "Branch Office 3"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("dapat %q, mau %q", got, want)
	}
	if got := AddressNames([]string{"Head Office"}); !reflect.DeepEqual(got, []string{"Head Office"}) {
		t.Fatalf("satu alamat: %q", got)
	}
}
