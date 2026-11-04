package workflow

// Field ownership: data mana yang dipegang tim mana.
//
// Pembagian bawaannya ditulis di kode (review/fields.go): Supplier Identity
// untuk Procurement, data pajak untuk Tax, rekening untuk Treasury, dan
// dokumen menurut jenisnya. Superadmin bisa memindahkan satu item ke tim lain
// — "Email diverifikasi Treasury", "Surat PKS diverifikasi Tax" — tanpa
// mengubah kode. Yang disimpan hanya pemindahannya; item yang tidak
// dipindahkan mengikuti bawaannya.
//
// Pemilik sebuah item menentukan dua hal sekaligus: tim mana yang
// memverifikasinya dan tim mana yang boleh mengeditnya (Edit Internal).
//
// Key item:
//
//	vendor.<kolom>   satu kolom Data Supplier / Pajak / Pembayaran
//	contact          seluruh contact person
//	mapping          seluruh objek pajak
//	bank             seluruh rekening bank
//	doc:<jenis>      satu jenis dokumen, mis. "doc:NIB"

import "sync"

var (
	ownershipMu sync.RWMutex
	// ownership: key item → scope (ScopeIdentity/ScopeTax/ScopeBank).
	ownership = map[string]string{}
)

// SetOwnership memasang pemindahan yang berlaku (dibaca dari database).
func SetOwnership(items map[string]string) {
	m := make(map[string]string, len(items))
	for k, v := range items {
		m[k] = v
	}
	ownershipMu.Lock()
	ownership = m
	ownershipMu.Unlock()
}

// OwnerScope mengembalikan scope sebuah item: pemindahan superadmin bila ada,
// selain itu bawaannya.
func OwnerScope(item, fallback string) string {
	ownershipMu.RLock()
	defer ownershipMu.RUnlock()
	if s, ok := ownership[item]; ok && s != "" {
		return s
	}
	return fallback
}

// ScopeOfDepartment = scope yang dipegang sebuah tim.
func ScopeOfDepartment(dept string) string {
	if s, ok := roleScopes[dept]; ok && len(s) == 1 {
		return s[0]
	}
	return ""
}

// DepartmentOfScope = tim pemegang sebuah scope menurut pembagian bawaan.
func DepartmentOfScope(scope string) string {
	for dept, scopes := range roleScopes {
		if dept != RoleAdmin && len(scopes) == 1 && scopes[0] == scope {
			return dept
		}
	}
	return ""
}

// Departments = tim verifikator yang aktif (REVIEW_STAGES), tanpa admin.
func Departments() []string {
	out := []string{}
	for _, r := range Roles() {
		if r != RoleAdmin && ScopeOfDepartment(r) != "" {
			out = append(out, r)
		}
	}
	return out
}
