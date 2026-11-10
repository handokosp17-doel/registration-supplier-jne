package workflow

// Role staf: tingkatan, tim, dan tanggung jawabnya.
//
// Dulu role staf SAMA DENGAN timnya — "procurement", "tax", "treasury" — dan
// apa yang boleh dilakukan sebuah akun ditulis tersebar di handler:
// "hanya Procurement yang boleh menetapkan masa berlaku", "hanya superadmin
// yang menyetujui edit tim internal". Tidak ada tempat untuk Head Department,
// dan menambah satu tanggung jawab berarti mengubah kode.
//
// Sekarang sebuah role adalah tiga hal:
//
//	Tingkatan (Level)    PIC atau Head Department
//	Tim (Department)     procurement / tax / treasury — sama dengan role
//	                     verifikator di REVIEW_STAGES, jadi keputusan verifikasi
//	                     tetap dicatat atas nama tim, bukan atas nama role
//	Tanggung jawab       daftar izin (Perm*), diatur superadmin
//
// Data mana yang dipegang sebuah tim (field ownership) diatur terpisah — lihat
// ownership.go. PIC dan Head satu tim memegang data yang sama.
//
// Kunci role PIC bawaan sengaja sama dengan nama timnya ("procurement", dst.)
// supaya akun dan usulan yang sudah ada tetap terbaca tanpa migrasi data.
//
// Package ini tidak membaca database; isinya dipasang dari luar (package roles)
// lewat SetRoleDefs. Sebelum itu, yang berlaku adalah DefaultRoleDefs.

import (
	"sort"
	"sync"
)

// Izin — satu baris "Responsibility" di tabel role.
const (
	PermVerify              = "verify"                // memverifikasi data tim sendiri
	PermEditInternal        = "edit_internal"         // mengajukan edit data tim sendiri
	PermApproveEditInternal = "approve_edit_internal" // menyetujui edit tim internal timnya
	PermApproveEditRequest  = "approve_edit_request"  // memutuskan permintaan ubah data dari supplier
	PermInternalCreate      = "internal_create"       // membuat supplier dari dalam (manual & impor massal)
	PermSetupAging          = "setup_aging"           // menetapkan masa berlaku data vendor
	PermSetupRelationship   = "setup_relationship"    // menetapkan Business Relationship
	PermSetupPaymentTerms   = "setup_payment_terms"   // mengubah Payment Terms (default D014)
)

// PermissionDef = satu izin beserta penjelasannya untuk layar superadmin.
type PermissionDef struct {
	Key   string `json:"key"`
	Label string `json:"label"`
	Hint  string `json:"hint"`
}

// Permissions = seluruh izin, urut seperti di layar.
var Permissions = []PermissionDef{
	{PermVerify, "Verifikasi", "Menyetujui atau menolak data tim sendiri pada registrasi yang diajukan."},
	{PermEditInternal, "Edit Internal", "Mengajukan perubahan data tim sendiri. Berlaku setelah disetujui Head Department timnya."},
	{PermApproveEditInternal, "Approve Edit Internal", "Menyetujui atau menolak edit yang diajukan anggota timnya."},
	{PermApproveEditRequest, "Approve Request to Edit", "Memutuskan permintaan ubah data yang diajukan supplier."},
	{PermInternalCreate, "Internal Creation (Manual & Bulk)", "Membuat supplier dari dalam: isi manual dan impor Excel."},
	{PermSetupAging, "Setup Aging", "Menetapkan masa berlaku data vendor yang sudah disetujui."},
	{PermSetupRelationship, "Setup Business Relationship", "Menetapkan Business Relationship vendor."},
	{PermSetupPaymentTerms, "Setup Payment Terms", "Mengubah Payment Terms vendor (default D014 = 14 hari)."},
}

// KnownPermission menjawab apakah key adalah izin yang dikenal.
func KnownPermission(key string) bool {
	for _, p := range Permissions {
		if p.Key == key {
			return true
		}
	}
	return false
}

// Tingkatan role.
const (
	LevelPIC  = "pic"
	LevelHead = "head"
)

// LevelLabel = nama tingkatan untuk tampilan.
var LevelLabel = map[string]string{
	LevelPIC:  "PIC",
	LevelHead: "Head Department",
}

// RoleDef = satu role staf.
type RoleDef struct {
	Key         string   `json:"key"`
	Name        string   `json:"name"`
	Level       string   `json:"level"`
	Department  string   `json:"department"`
	Permissions []string `json:"permissions"`
	// Builtin: role bawaan. Bisa diubah nama dan izinnya, tetapi tidak bisa
	// dihapus — akun bawaan (seed) memakai kuncinya.
	Builtin bool `json:"builtin"`
}

// Has menjawab apakah role ini memegang sebuah izin.
func (r RoleDef) Has(perm string) bool {
	for _, p := range r.Permissions {
		if p == perm {
			return true
		}
	}
	return false
}

// DefaultRoleDefs = role bawaan, sesuai tabel role yang disusun tim
// Procurement (Suggest role.xlsx).
func DefaultRoleDefs() []RoleDef {
	procurement := []string{PermApproveEditRequest, PermInternalCreate, PermSetupAging, PermSetupRelationship, PermSetupPaymentTerms}
	// Payment Terms juga urusan Treasury: merekalah yang membayar.
	treasury := []string{PermSetupPaymentTerms}
	return []RoleDef{
		{Key: "procurement", Name: "PIC Procurement", Level: LevelPIC, Department: "procurement", Builtin: true,
			Permissions: append([]string{PermVerify, PermEditInternal}, procurement...)},
		{Key: "tax", Name: "PIC Tax", Level: LevelPIC, Department: "tax", Builtin: true,
			Permissions: []string{PermVerify, PermEditInternal}},
		{Key: "treasury", Name: "PIC Treasury", Level: LevelPIC, Department: "treasury", Builtin: true,
			Permissions: append([]string{PermVerify, PermEditInternal}, treasury...)},
		{Key: "head_procurement", Name: "Head Department Procurement", Level: LevelHead, Department: "procurement", Builtin: true,
			Permissions: append([]string{PermVerify, PermApproveEditInternal}, procurement...)},
		{Key: "head_tax", Name: "Head Department Tax", Level: LevelHead, Department: "tax", Builtin: true,
			Permissions: []string{PermVerify, PermApproveEditInternal}},
		{Key: "head_treasury", Name: "Head Department Treasury", Level: LevelHead, Department: "treasury", Builtin: true,
			Permissions: append([]string{PermVerify, PermApproveEditInternal}, treasury...)},
	}
}

var (
	rolesMu  sync.RWMutex
	roleDefs = indexRoles(DefaultRoleDefs())
)

func indexRoles(defs []RoleDef) map[string]RoleDef {
	out := make(map[string]RoleDef, len(defs))
	for _, d := range defs {
		out[d.Key] = d
	}
	return out
}

// SetRoleDefs memasang daftar role yang berlaku (dibaca dari database).
func SetRoleDefs(defs []RoleDef) {
	m := indexRoles(defs)
	rolesMu.Lock()
	roleDefs = m
	rolesMu.Unlock()
}

// RoleDefOf mengembalikan definisi sebuah role. Admin tidak punya definisi:
// ia memegang semuanya (lihat Can).
func RoleDefOf(key string) (RoleDef, bool) {
	rolesMu.RLock()
	defer rolesMu.RUnlock()
	d, ok := roleDefs[key]
	return d, ok
}

// RoleDefs mengembalikan seluruh role, urut per tim lalu per tingkatan.
func RoleDefs() []RoleDef {
	rolesMu.RLock()
	out := make([]RoleDef, 0, len(roleDefs))
	for _, d := range roleDefs {
		out = append(out, d)
	}
	rolesMu.RUnlock()
	sort.Slice(out, func(i, j int) bool {
		a, b := out[i], out[j]
		if da, db := departmentRank(a.Department), departmentRank(b.Department); da != db {
			return da < db
		}
		if a.Level != b.Level {
			return a.Level == LevelPIC
		}
		return a.Name < b.Name
	})
	return out
}

// departmentRank mengikuti urutan REVIEW_STAGES; tim di luarnya di belakang.
func departmentRank(dept string) int {
	if i := RoleIndex(dept); i >= 0 {
		return i
	}
	return len(Roles())
}

// DepartmentOf mengembalikan tim sebuah role, atau "" untuk admin dan role
// yang tidak dikenal.
func DepartmentOf(role string) string {
	if role == RoleAdmin {
		return ""
	}
	if d, ok := RoleDefOf(role); ok {
		return d.Department
	}
	if RoleIndex(role) >= 0 {
		return role
	}
	return ""
}

// Can menjawab apakah sebuah role memegang izin tertentu. Admin (superadmin)
// memegang semuanya.
func Can(role, perm string) bool {
	if role == RoleAdmin {
		return true
	}
	d, ok := RoleDefOf(role)
	return ok && d.Has(perm)
}

// PermissionsOf = izin yang dipegang sebuah role, untuk dikirim ke layar.
func PermissionsOf(role string) []string {
	if role == RoleAdmin {
		out := make([]string, len(Permissions))
		for i, p := range Permissions {
			out[i] = p.Key
		}
		return out
	}
	if d, ok := RoleDefOf(role); ok {
		return append([]string{}, d.Permissions...)
	}
	return []string{}
}

// DepartmentLabel = nama tim untuk tampilan.
func DepartmentLabel(dept string) string {
	switch dept {
	case "procurement":
		return "Procurement"
	case "tax":
		return "Tax"
	case "treasury":
		return "Treasury"
	default:
		return dept
	}
}
