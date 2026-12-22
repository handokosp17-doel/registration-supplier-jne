package audit

// Nama aksi untuk setiap rute yang dicatat.
//
// Kuncinya "METODE /pola/rute" persis seperti yang dikenal gin (c.FullPath),
// jadi rute baru yang belum dipetakan tetap tercatat — hanya namanya jatuh ke
// bentuk mentah "POST /api/…" sampai baris di sini ditambahkan.

import "strings"

type action struct {
	Name  string // kode stabil, dipakai filter & CSV
	Label string // yang dibaca superadmin
}

var actions = map[string]action{
	// ---- Akun & sesi ----
	"POST /api/auth/login":           {"auth.staff.login", "Login staf"},
	"POST /api/auth/logout":          {"auth.logout", "Logout"},
	"POST /api/auth/vendor/register": {"auth.vendor.register", "Daftar akun supplier"},
	"POST /api/auth/vendor/login":    {"auth.vendor.login", "Login supplier"},
	"POST /api/auth/vendor/verify":   {"auth.vendor.verify", "Aktivasi akun supplier"},
	"POST /api/auth/vendor/resend":   {"auth.vendor.resend", "Minta ulang kode aktivasi"},
	"POST /api/auth/vendor/forgot":   {"auth.vendor.forgot", "Minta reset password"},
	"POST /api/auth/vendor/reset":    {"auth.vendor.reset", "Reset password supplier"},
	"POST /api/vendor/password":      {"auth.vendor.change_password", "Ganti password supplier"},
	"POST /api/auth/staff/activate":  {"auth.staff.activate", "Aktivasi akun staf"},
	"POST /api/auth/password":        {"auth.staff.change_password", "Ganti password staf"},

	// ---- Supplier ----
	"POST /api/vendors":                                           {"vendor.create", "Buat registrasi"},
	"POST /api/vendors/:id/documents":                             {"vendor.document.upload", "Unggah dokumen"},
	"PUT /api/vendor/registrations/:id":                           {"vendor.update", "Simpan registrasi"},
	"POST /api/vendor/registrations/:id/submit":                   {"vendor.submit", "Kirim registrasi"},
	"POST /api/vendor/registrations/:id/documents/:docId/confirm": {"vendor.document.confirm", "Nyatakan berkas lama sesuai"},
	"DELETE /api/vendor/registrations/:id":                        {"vendor.draft.delete", "Hapus draf"},
	"POST /api/vendor/registrations/:id/edit-requests":            {"vendor.edit_request.create", "Ajukan ubah data"},
	"GET /api/vendor/files/:name":                                 {"document.view.vendor", "Supplier membuka dokumen"},

	// ---- Staf ----
	"POST /api/vendors/:id/review":              {"review.decide", "Keputusan verifikasi"},
	"PUT /api/vendors/:id/validity":             {"vendor.validity", "Atur masa berlaku"},
	"PUT /api/vendors/:id/relationship":         {"vendor.relationship", "Atur relasi bisnis"},
	"PUT /api/vendors/:id/payment-terms":        {"vendor.payment_terms", "Ubah Payment Terms"},
	"PUT /api/vendors/:id/correction":           {"vendor.correct", "Edit data oleh staf"},
	"POST /api/vendors/:id/correction/document": {"vendor.correct_document", "Edit dokumen oleh staf"},
	"POST /api/admin/corrections/:id/decision":  {"correction.decide", "Putuskan edit tim internal"},
	"POST /api/corrections/:id/decision":        {"correction.decide", "Putuskan edit tim internal"},
	"POST /api/vendors/:id/staff-documents":     {"vendor.staff_document.upload", "Staf unggah dokumen"},
	"POST /api/edit-requests/:id/decision":      {"edit_request.decide", "Putuskan ubah data"},
	"POST /api/internal/vendors":                {"vendor.create_by_staff", "Input registrasi oleh staf"},
	"POST /api/import/preview":                  {"import.preview", "Pratinjau impor"},
	"POST /api/import/commit":                   {"import.commit", "Impor massal"},
	"POST /api/import/failures":                 {"import.failures", "Unduh baris gagal impor"},
	"GET /api/import/template":                  {"import.template", "Unduh templat impor"},
	"GET /api/export":                           {"export.download", "Export Excel"},
	"GET /api/files/:name":                      {"document.view.staff", "Staf membuka dokumen"},
	"POST /api/email-queue/retry":               {"email.retry", "Kirim ulang email"},

	// ---- Superadmin ----
	"POST /api/admin/users":                   {"admin.user.create", "Buat akun staf"},
	"PUT /api/admin/users/:id":                {"admin.user.update", "Ubah akun staf"},
	"DELETE /api/admin/users/:id":             {"admin.user.delete", "Hapus akun staf"},
	"POST /api/admin/users/:id/activation":    {"admin.user.resend_activation", "Kirim ulang aktivasi akun staf"},
	"POST /api/admin/users/:id/password-link": {"admin.user.password_link", "Kirim tautan reset password staf"},
	"POST /api/admin/pph":                     {"admin.pph.create", "Tambah tarif PPh"},
	"PUT /api/admin/pph/:id":                  {"admin.pph.update", "Ubah tarif PPh"},
	"DELETE /api/admin/pph/:id":               {"admin.pph.delete", "Hapus tarif PPh"},
	"POST /api/admin/provisions":              {"admin.provision.create", "Tambah sertifikat khusus"},
	"PUT /api/admin/provisions/:id":           {"admin.provision.update", "Ubah sertifikat khusus"},
	"DELETE /api/admin/provisions/:id":        {"admin.provision.delete", "Hapus sertifikat khusus"},
	"POST /api/admin/provisions/reorder":      {"admin.provision.reorder", "Urutkan sertifikat khusus"},
	"POST /api/admin/options/:list":           {"admin.option.create", "Tambah pilihan dropdown"},
	"PUT /api/admin/options/:list/:id":        {"admin.option.update", "Ubah pilihan dropdown"},
	"POST /api/admin/roles":                   {"admin.role.create", "Tambah role staf"},
	"PUT /api/admin/roles/:key":               {"admin.role.update", "Ubah role staf"},
	"DELETE /api/admin/roles/:key":            {"admin.role.delete", "Hapus role staf"},
	"PUT /api/admin/field-ownership":          {"admin.ownership.update", "Ubah field ownership"},
	"DELETE /api/admin/options/:list/:id":     {"admin.option.delete", "Hapus pilihan dropdown"},
	"GET /api/admin/audit/export":             {"audit.export", "Export audit log"},
}

// ActionPurge = pembersihan otomatis catatan yang melewati masa simpan.
const ActionPurge = "audit.purge"

// readOnlyPOST = rute POST yang tidak mengubah apa pun. POST hanya karena
// isiannya — usulan perubahan, bisa memuat nomor rekening — tidak pantas
// ditaruh di URL. Dipanggil setiap kali supplier mengetik usulan; mencatatnya
// menenggelamkan yang penting, persis seperti GET biasa.
var readOnlyPOST = map[string]bool{
	"/api/vendor/registrations/:id/edit-requests/doc-needs": true,
	"/api/vendors/:id/correction/doc-needs":                 true,
}

// watchedGET = rute GET yang ikut dicatat. GET lain hanya membaca daftar &
// formulir; mencatat semuanya menenggelamkan yang penting.
func watchedGET(route string) bool {
	_, ok := actions["GET "+route]
	return ok
}

// actionFor memberi nama aksi untuk sebuah permintaan.
func actionFor(method, route string) action {
	if a, ok := actions[method+" "+route]; ok {
		return a
	}
	raw := method + " " + route
	return action{Name: raw, Label: raw}
}

// Labels = kode aksi → label, untuk pilihan filter di layar.
func Labels() map[string]string {
	out := make(map[string]string, len(actions)+1)
	for _, a := range actions {
		out[a.Name] = a.Label
	}
	out[ActionPurge] = "Pembersihan otomatis audit log"
	return out
}

// targetOf menebak objek yang disentuh dari pola rutenya.
func targetOf(route string, param func(string) string) (typ, id string) {
	switch {
	case containsAny(route, "/vendors/:id", "/vendor/registrations/:id"):
		return "vendor", param("id")
	case containsAny(route, "/edit-requests/:id"):
		return "edit_request", param("id")
	case containsAny(route, "/admin/users/:id"):
		return "staff_user", param("id")
	case containsAny(route, "/admin/pph/:id"):
		return "pph", param("id")
	case containsAny(route, "/admin/provisions/:id"):
		return "provision", param("id")
	case containsAny(route, "/admin/options/:list"):
		return "option:" + param("list"), param("id")
	case containsAny(route, "/files/:name"):
		return "document", param("name")
	}
	return "", ""
}

func containsAny(s string, subs ...string) bool {
	for _, x := range subs {
		if strings.Contains(s, x) {
			return true
		}
	}
	return false
}
