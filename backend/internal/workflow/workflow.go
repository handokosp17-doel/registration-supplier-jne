package workflow

// Aturan alur persetujuan registrasi supplier.
//
// Model kerjanya PARALEL: setiap role memverifikasi bagiannya sendiri dan tidak
// perlu menunggu role lain, karena bagian mereka tidak tumpang tindih.
//
//	procurement → identitas supplier, contact person, dokumen umum
//	tax         → data pajak, objek pajak, dokumen perpajakan
//	treasury    → metode pembayaran & rekening bank, buku rekening
//
// Registrasi baru diputuskan setelah SEMUA role menyelesaikan bagiannya.
// Bila ada penolakan dari role mana pun, supplier menerima satu email berisi
// daftar lengkap perbaikan — cukup sekali memperbaiki, sekali kirim ulang.
//
// Package ini sengaja hanya bergantung pada config supaya bisa dipakai baik oleh
// package vendor maupun review tanpa membuat import cycle.

import (
	"log"

	"backend/internal/config"
)

// Status registrasi.
const (
	StatusDraft     = "draft"     // dibuat vendor, dokumen masih bisa diubah, belum masuk antrean
	StatusSubmitted = "submitted" // menunggu verifikasi; sebagian role mungkin sudah selesai
	StatusApproved  = "approved"  // semua role menyetujui seluruh bagiannya
	StatusRejected  = "rejected"  // ada field ditolak, vendor perlu memperbaiki
)

// Keputusan reviewer terhadap satu field.
const (
	DecisionApproved = "approved"
	DecisionRejected = "rejected"
)

// RoleAdmin adalah superuser: memegang semua scope sekaligus.
const RoleAdmin = "admin"

// Scope = kelompok data yang menjadi tanggung jawab satu role.
const (
	ScopeIdentity = "identity" // data supplier, contact person, dokumen umum
	ScopeTax      = "tax"      // NPWP, status PKP, objek pajak, dokumen perpajakan
	ScopeBank     = "bank"     // metode pembayaran, rekening, buku rekening
)

// AllScopes dipakai saat satu role harus memegang seluruh tanggung jawab.
var AllScopes = []string{ScopeIdentity, ScopeTax, ScopeBank}

// ScopeLabel = nama bagian dalam bahasa Indonesia, untuk tampilan.
var ScopeLabel = map[string]string{
	ScopeIdentity: "Identitas & Dokumen",
	ScopeTax:      "Perpajakan",
	ScopeBank:     "Pembayaran & Bank",
}

// roleScopes memetakan role bawaan ke scope-nya.
// Role di luar daftar ini akan memegang semua scope (lihat ScopesOf).
var roleScopes = map[string][]string{
	"procurement": {ScopeIdentity},
	"tax":         {ScopeTax},
	"treasury":    {ScopeBank},
	RoleAdmin:     AllScopes,
}

// Roles mengembalikan daftar role verifikator sesuai REVIEW_STAGES.
func Roles() []string { return config.Get().Review.Stages }

// RoleCount = jumlah role verifikator yang aktif.
func RoleCount() int { return len(Roles()) }

// RoleIndex mengembalikan posisi role dalam daftar, atau -1 bila bukan verifikator.
// Dipakai sebagai kolom "stage" pada tabel keputusan agar nilainya stabil.
func RoleIndex(role string) int {
	for i, r := range Roles() {
		if r == role {
			return i
		}
	}
	return -1
}

// RoleLabel = nama tim (role verifikator) untuk tampilan: "Procurement",
// "Tax", "Treasury", "Admin". Untuk nama role sebuah AKUN — "PIC Tax",
// "Head Department Tax" — pakai AccountRoleLabel.
//
// Keduanya dipisah karena keputusan verifikasi dicatat atas nama tim:
// progres "Tax: selesai" tetap "Tax", siapa pun di tim itu yang mengerjakannya.
func RoleLabel(role string) string {
	switch role {
	case "procurement", "tax", "treasury":
		return DepartmentLabel(role)
	case RoleAdmin:
		return "Admin"
	}
	if d, ok := RoleDefOf(role); ok {
		return d.Name
	}
	return role
}

// AccountRoleLabel = nama role sebuah akun staf, mis. "Head Department Tax".
func AccountRoleLabel(role string) string {
	if d, ok := RoleDefOf(role); ok {
		return d.Name
	}
	return RoleLabel(role)
}

// ScopesOf mengembalikan scope yang menjadi tanggung jawab sebuah role.
//
// Kalau hanya ada satu role verifikator, role itu memegang semuanya — apa pun
// namanya. Ini yang membuat konfigurasi `REVIEW_STAGES=admin` berperilaku persis
// seperti sebelum pembagian role ada.
func ScopesOf(role string) []string {
	if RoleCount() <= 1 {
		return AllScopes
	}
	if scopes, ok := roleScopes[role]; ok {
		return scopes
	}
	// Role akun (PIC/Head): bagiannya bagian timnya.
	if d, ok := RoleDefOf(role); ok {
		if scopes, ok := roleScopes[d.Department]; ok {
			return scopes
		}
		return nil
	}
	// Role tak dikenal: beri semua scope supaya tidak ada data yang terlewat
	// tanpa pemeriksa. Peringatannya sudah dicetak oleh ValidateRoles().
	return AllScopes
}

// CanReviewScope menjawab: bolehkah role ini memutuskan field pada scope tersebut?
func CanReviewScope(role, scope string) bool {
	for _, s := range ScopesOf(role) {
		if s == scope {
			return true
		}
	}
	return false
}

// RolesForScope mengembalikan role yang bertanggung jawab atas sebuah scope.
func RolesForScope(scope string) []string {
	out := []string{}
	for _, role := range Roles() {
		if CanReviewScope(role, scope) {
			out = append(out, role)
		}
	}
	return out
}

// OwnerOfScope mengembalikan role utama pemegang sebuah scope, atau string kosong
// bila tidak ada. Dipakai untuk mencatat keputusan atas nama role yang tepat.
func OwnerOfScope(scope string) string {
	if owners := RolesForScope(scope); len(owners) > 0 {
		return owners[0]
	}
	return ""
}

// ActingRolesOf mengembalikan role verifikator (tim) yang boleh diwakili oleh
// sebuah akun dalam verifikasi.
//
// PIC dan Head mewakili timnya — bila role-nya memegang izin Verifikasi. Akun
// admin yang TIDAK terdaftar di REVIEW_STAGES berperan sebagai penyelia: ia
// boleh menyelesaikan bagian semua tim sekaligus — jalan keluar bila salah
// satu verifikator berhalangan. Kalau "admin" memang terdaftar sebagai
// verifikator, ia diperlakukan sebagai verifikator biasa.
//
// Nil berarti akun tersebut tidak berhak memverifikasi apa pun.
func ActingRolesOf(role string) []string {
	if role == RoleAdmin {
		if RoleIndex(role) >= 0 {
			return []string{role}
		}
		return Roles()
	}
	if d, ok := RoleDefOf(role); ok {
		if !d.Has(PermVerify) || RoleIndex(d.Department) < 0 {
			return nil
		}
		return []string{d.Department}
	}
	if RoleIndex(role) >= 0 {
		return []string{role}
	}
	return nil
}

// ValidateRoles memeriksa konfigurasi saat startup dan mencetak peringatan bila
// ada scope tanpa pemeriksa, atau satu scope dipegang lebih dari satu role.
func ValidateRoles() {
	roles := Roles()
	log.Printf("workflow: %d role verifikator aktif: %v", len(roles), roles)

	if len(roles) <= 1 {
		log.Printf("workflow: satu role memegang seluruh bagian (%v)", AllScopes)
		return
	}

	for _, role := range roles {
		if _, known := roleScopes[role]; !known {
			log.Printf("workflow: PERINGATAN — role %q tidak dikenal, diberi semua bagian. "+
				"Role bawaan: procurement, tax, treasury.", role)
		}
		log.Printf("workflow: role %q memeriksa %v", role, ScopesOf(role))
	}

	for _, scope := range AllScopes {
		owners := RolesForScope(scope)
		switch len(owners) {
		case 0:
			log.Printf("workflow: PERINGATAN — bagian %q tidak ada pemeriksanya, "+
				"registrasi tidak akan pernah selesai diverifikasi", scope)
		case 1:
			// kondisi normal
		default:
			log.Printf("workflow: PERINGATAN — bagian %q dipegang lebih dari satu role: %v", scope, owners)
		}
	}
}

// EditableByVendor: hanya draft dan rejected yang boleh diubah supplier.
func EditableByVendor(status string) bool {
	return status == StatusDraft || status == StatusRejected
}
