package mailer

// Isi setiap email otomatis dikumpulkan di satu file supaya redaksinya mudah
// ditinjau dan diubah tanpa menyentuh logika bisnis.

import (
	"fmt"
	"strings"
	"time"

	"backend/internal/config"
	"backend/internal/model"
)

// ================= Akun supplier =================

// VerifyEmail dikirim setelah supplier mendaftar dengan email + password.
//
// Berisi kode 6 digit, bukan tautan: pengguna mengetiknya di halaman aktivasi,
// lalu masuk sendiri dengan email dan passwordnya. Kode juga aman kalau emailnya
// diteruskan — tanpa password, kode itu tidak bisa dipakai masuk.
func VerifyEmail(to, name, code string) {
	hours := int(config.Get().VendorAccount.VerificationTTL.Hours())

	body := fmt.Sprintf(`Halo %s,

Terima kasih sudah mendaftar di Portal Supplier JNE.

Kode aktivasi Anda:

        %s

Masukkan kode ini di halaman aktivasi untuk mengaktifkan akun. Kode berlaku
%d jam dan hanya bisa dipakai sekali.

Setelah akun aktif, silakan masuk memakai email dan password yang Anda daftarkan:
%s

Kalau Anda merasa tidak pernah mendaftar, abaikan saja email ini — jangan
berikan kode ini kepada siapa pun.%s`,
		greeting(name), code, hours, portalURL(), signature)

	SendAsync(to, fmt.Sprintf("[JNE] Kode aktivasi: %s", code), body)
}

// ResetPasswordEmail dikirim saat supplier meminta reset password.
func ResetPasswordEmail(to, name, token string) {
	link := fmt.Sprintf("%s/supplier/reset-password?token=%s", config.Get().Server.FrontendURL, token)
	hours := int(config.Get().VendorAccount.PasswordResetTTL.Hours())

	body := fmt.Sprintf(`Halo %s,

Kami menerima permintaan untuk mengatur ulang password akun Portal Supplier Anda.

Klik tautan berikut untuk membuat password baru:

%s

Tautan ini berlaku %d jam dan hanya bisa dipakai sekali.

Kalau Anda tidak meminta ini, abaikan email ini — password lama Anda tetap berlaku.%s`,
		greeting(name), link, hours, signature)

	SendAsync(to, "[JNE] Atur Ulang Password Portal Supplier", body)
}

// ================= Status registrasi =================

// RegistrationSubmitted = konfirmasi registrasi masuk antrean verifikasi.
func RegistrationSubmitted(to string, v *model.Vendor) {
	body := fmt.Sprintf(`Halo %s,

Registrasi supplier Anda sudah kami terima dan sedang menunggu proses verifikasi.

Nomor Registrasi : %s
Nama Supplier    : %s

Anda akan menerima email berikutnya setelah proses verifikasi selesai.
Status registrasi bisa dipantau kapan saja di:
%s%s`,
		v.VendorName, v.RegistrationNo, v.VendorName, portalURL(), signature)

	SendAsync(to, fmt.Sprintf("[JNE] Registrasi %s Diterima", v.RegistrationNo), body)
}

// RegistrationApproved = seluruh stage menyetujui.
func RegistrationApproved(to string, v *model.Vendor) {
	body := fmt.Sprintf(`Halo %s,

Registrasi supplier Anda telah DISETUJUI.

Nomor Registrasi : %s
Nama Supplier    : %s

Seluruh data yang Anda kirimkan sudah diverifikasi dan disetujui oleh tim JNE.
Tim kami akan menghubungi Anda untuk proses selanjutnya.

Anda dapat melihat status registrasi kapan saja di:
%s%s`,
		v.VendorName, v.RegistrationNo, v.VendorName, portalURL(), signature)

	SendAsync(to, fmt.Sprintf("[JNE] Registrasi %s Disetujui", v.RegistrationNo), body)
}

// RegistrationRejected = ada field yang ditolak, berisi daftar perbaikannya.
func RegistrationRejected(to string, v *model.Vendor, rejected []model.RejectedField) {
	body := fmt.Sprintf(`Halo %s,

Registrasi supplier Anda PERLU DIPERBAIKI sebelum dapat kami proses lebih lanjut.

Nomor Registrasi : %s
Nama Supplier    : %s

Berikut data yang perlu diperbaiki (%d item):

%s
Silakan masuk ke portal supplier untuk memperbaiki data di atas, lalu kirim ulang
registrasi Anda:
%s

Data yang sudah disetujui tidak perlu diubah.%s`,
		v.VendorName, v.RegistrationNo, v.VendorName, len(rejected),
		formatRejectedList(rejected), portalURL(), signature)

	SendAsync(to, fmt.Sprintf("[JNE] Registrasi %s Perlu Diperbaiki", v.RegistrationNo), body)
}

// ================= Ringkasan harian untuk tim internal =================

// DigestData adalah isi satu email ringkasan harian.
type DigestData struct {
	RoleLabel  string    // "Procurement", "Tax", "Finance"
	ScopeLabel string    // bagian yang jadi tanggung jawabnya
	Date       time.Time // hari yang dirangkum
	NewToday   int       // registrasi yang masuk hari itu
	Names      []string  // sebagian nama supplier, untuk gambaran cepat
	MoreNames  int       // sisa nama yang tidak ditulis
	PendingMine int      // total antrean yang menunggu bagian tim ini
}

// DailyDigest mengabarkan berapa registrasi yang masuk kemarin.
//
// Dikirim sekali sehari, bukan setiap ada pendaftaran — lihat package digest
// untuk alasannya.
func DailyDigest(to string, d DigestData) {
	var names strings.Builder
	for _, n := range d.Names {
		names.WriteString("  - " + n + "\n")
	}
	if d.MoreNames > 0 {
		names.WriteString(fmt.Sprintf("  … dan %d lainnya\n", d.MoreNames))
	}

	antrean := fmt.Sprintf("Menunggu bagian %s : %d registrasi", d.RoleLabel, d.PendingMine)
	if d.PendingMine == 0 {
		antrean = "Tidak ada registrasi yang menunggu bagian Anda saat ini."
	}

	body := fmt.Sprintf(`Halo tim %s,

Ringkasan pendaftaran supplier untuk %s:

Registrasi masuk : %d
%s

Supplier yang mendaftar:
%s
Bagian Anda: %s

Buka dashboard untuk memverifikasi:
%s%s`,
		d.RoleLabel,
		formatDate(d.Date),
		d.NewToday,
		antrean,
		names.String(),
		d.ScopeLabel,
		config.Get().Server.FrontendURL,
		signature)

	SendAsync(to, fmt.Sprintf("[JNE] %d registrasi supplier baru — %s",
		d.NewToday, formatDate(d.Date)), body)
}

func formatDate(t time.Time) string {
	bulan := [...]string{
		"Januari", "Februari", "Maret", "April", "Mei", "Juni",
		"Juli", "Agustus", "September", "Oktober", "November", "Desember",
	}
	return fmt.Sprintf("%d %s %d", t.Day(), bulan[int(t.Month())-1], t.Year())
}

// ================= Helper =================

func greeting(name string) string {
	if strings.TrimSpace(name) == "" {
		return "Bapak/Ibu"
	}
	return name
}

// formatRejectedList menyusun daftar penolakan dikelompokkan per bagian form.
func formatRejectedList(rejected []model.RejectedField) string {
	var sb strings.Builder
	lastGroup := ""
	for i, r := range rejected {
		if r.Group != lastGroup {
			if i > 0 {
				sb.WriteString("\n")
			}
			sb.WriteString(r.Group + ":\n")
			lastGroup = r.Group
		}
		sb.WriteString("  - " + r.Label + "\n")
		if r.Note != "" {
			sb.WriteString("    Catatan: " + r.Note + "\n")
		}
	}
	return sb.String()
}
