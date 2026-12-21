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
	// Menit, bukan jam: masa berlakunya kini 15 menit, dan pembulatan ke jam
	// membuat email menulis "berlaku 0 jam".
	minutes := int(config.Get().VendorAccount.VerificationTTL.Minutes())

	body := fmt.Sprintf(`Halo %s,

Terima kasih sudah mendaftar di Portal Supplier JNE.

Kode aktivasi Anda:

        %s

Masukkan kode ini di halaman aktivasi untuk mengaktifkan akun. Kode berlaku
%d menit dan hanya bisa dipakai sekali. Kalau sudah lewat, minta kode baru dari
halaman aktivasi — boleh berkali-kali, cukup tunggu jedanya.

Setelah akun aktif, silakan masuk memakai email dan password yang Anda daftarkan:
%s

Kalau Anda merasa tidak pernah mendaftar, abaikan saja email ini — jangan
berikan kode ini kepada siapa pun.%s`,
		greeting(name), code, minutes, portalURL(), signature)

	SendAsyncKind(to, KindVerify, fmt.Sprintf("[JNE] Kode aktivasi: %s", code), body)
}

// AccountCreatedEmail dikirim saat tim internal mendaftarkan sebuah vendor dan
// membuatkan akun portal untuk emailnya.
//
// Password acaknya dikirim dalam bentuk terbaca — tidak ada cara lain, karena
// penerimanya belum punya apa pun untuk membuktikan dirinya. Yang membatasi
// akibatnya: akun ini WAJIB mengganti password pada login pertama, jadi yang
// pernah melewati inbox berhenti berlaku begitu pemiliknya masuk sekali.
func AccountCreatedEmail(to, name, password string) {
	body := fmt.Sprintf(`Halo %s,

Tim JNE sudah mendaftarkan perusahaan Anda di Portal Supplier, dan membuatkan
akun untuk email ini supaya Anda bisa melihat serta melengkapi datanya.

        Email    : %s
        Password : %s

Masuk di:
%s

Password di atas hanya untuk sekali masuk — begitu berhasil, Anda akan diminta
membuat password sendiri. Jangan berikan email ini kepada siapa pun.

Data Anda sedang diverifikasi tim JNE. Anda akan menerima email lagi begitu ada
hasilnya, dan bisa memantau statusnya kapan saja di portal.%s`,
		greeting(name), to, password, portalURL(), signature)

	SendAsync(to, "[JNE] Akun Portal Supplier Anda sudah dibuat", body)
}

// RegistrationLinkedEmail dikirim saat tim internal mendaftarkan sebuah vendor
// yang emailnya SUDAH punya akun portal.
//
// Tidak memuat password — pemiliknya sudah punya cara masuk, dan mengiriminya
// password baru justru membingungkan. Yang perlu ia tahu cuma satu: ada
// registrasi baru atas namanya, dan ia tidak akan pernah tahu kalau tidak
// diberi tahu. Tanpa email ini, data miliknya diverifikasi diam-diam.
func RegistrationLinkedEmail(to, name string) {
	body := fmt.Sprintf(`Halo %s,

Tim JNE sudah mendaftarkan perusahaan Anda di Portal Supplier. Datanya
ditautkan ke akun yang sudah Anda punya, jadi Anda bisa langsung melihatnya
dengan email dan password Anda yang sekarang.

Masuk di:
%s

Data Anda sedang diverifikasi tim JNE. Anda akan menerima email lagi begitu ada
hasilnya, dan bisa memantau statusnya kapan saja di portal.

Kalau ada yang keliru, ajukan permintaan ubah data lewat portal — tim JNE
yang akan memutuskannya.%s`,
		greeting(name), portalURL(), signature)

	SendAsync(to, "[JNE] Registrasi baru atas nama Anda", body)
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

	SendAsyncKind(to, KindReset, "[JNE] Atur Ulang Password Portal Supplier", body)
}

// ================= Akun staf JNE =================

// StaffActivationEmail dikirim saat superadmin menambahkan akun staf baru, dan
// lagi setiap kali ia menekan "Kirim ulang aktivasi".
//
// Tidak ada password di email ini. Pemiliknya membuat passwordnya sendiri di
// halaman yang dibuka tautan ini — tautan itu hanya ada di inbox ini, jadi
// rekan yang tahu username-nya tidak bisa mendahului pemiliknya.
func StaffActivationEmail(to, username, roleLabel, link string) {
	hours := int(config.Get().Accounts.ActivationTTL.Hours())

	body := fmt.Sprintf(`Halo,

Admin sudah membuatkan akun Dashboard Staf JNE untuk Anda.

        Username : %s
        Role     : %s

Aktifkan akun dan buat password Anda sendiri lewat tautan ini
(berlaku %d jam, sekali pakai):

%s

Sesudah itu, masuk dengan username di atas dan password yang Anda buat.

Kalau Anda merasa tidak seharusnya menerima email ini, abaikan saja dan beri
tahu admin — akun yang tidak diaktivasi tidak bisa dipakai masuk.%s`,
		username, roleLabel, hours, link, signature)

	// Jenisnya sama dengan email reset password staf: keduanya menimpa token
	// yang sama, jadi yang lebih baru membatalkan yang belum terkirim.
	SendAsyncKind(to, KindStaffActivation, "[JNE] Aktivasi akun Dashboard Staf", body)
}

// StaffPasswordResetEmail dikirim saat superadmin menekan "Kirim tautan reset
// password" untuk staf yang lupa passwordnya. Superadmin tidak pernah melihat
// atau menetapkan password orang lain; ia hanya mengirim tautan ini.
func StaffPasswordResetEmail(to, username, link string) {
	hours := int(config.Get().Accounts.PasswordLinkTTL.Hours())

	body := fmt.Sprintf(`Halo,

Admin mengirimkan tautan untuk membuat password baru akun Dashboard Staf JNE
Anda (username: %s).

Buat password baru lewat tautan ini (berlaku %d jam, sekali pakai):

%s

Password lama Anda tetap berlaku sampai password baru disimpan. Sesudah itu,
semua sesi yang masih terbuka di perangkat lain ikut berakhir.

Kalau Anda tidak meminta ini, abaikan email ini dan beri tahu admin.%s`,
		username, hours, link, signature)

	SendAsyncKind(to, KindStaffActivation, "[JNE] Buat password baru Dashboard Staf", body)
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

// RegistrationResubmitted = konfirmasi ke supplier bahwa perbaikannya sudah
// diterima. Dulu kiriman ulang memakai email RegistrationSubmitted yang sama
// persis dengan kiriman pertama, sehingga supplier tidak bisa membedakan
// "perbaikan saya sudah masuk" dari email lama di kotak masuknya.
func RegistrationResubmitted(to string, v *model.Vendor, perluDicek bool) {
	lanjut := "Yang diperiksa ulang hanya data yang Anda perbaiki. Data yang sudah disetujui\n" +
		"sebelumnya tetap berlaku dan tidak diperiksa lagi."
	if !perluDicek {
		lanjut = "Seluruh data Anda sudah pernah disetujui, jadi registrasi tinggal diselesaikan."
	}
	body := fmt.Sprintf(`Halo %s,

Perbaikan registrasi supplier Anda sudah kami terima dan kembali masuk proses
verifikasi.

Nomor Registrasi : %s
Nama Supplier    : %s

%s

Anda akan menerima email berikutnya setelah verifikasi selesai. Status
registrasi bisa dipantau kapan saja di:
%s%s`,
		greeting(v.VendorName), v.RegistrationNo, v.VendorName, lanjut, portalURL(), signature)

	SendAsync(to, fmt.Sprintf("[JNE] Perbaikan Registrasi %s Diterima", v.RegistrationNo), body)
}

// ResubmissionReviewNeeded mengabari satu tim bahwa supplier sudah mengirim
// ulang perbaikannya dan ada data bagian tim itu yang menunggu diperiksa.
// ResubmissionFixedForReviewer mengabari PIC yang menolak sebuah data bahwa
// supplier sudah memperbaikinya. Dikirim ke email akun PIC itu sendiri,
// hanya menyebut data yang ia tolak (UAT 2026-11-26).
func ResubmissionFixedForReviewer(to string, v *model.Vendor, roleLabel, reviewer string, labels []string) {
	daftar := ""
	for _, l := range labels {
		daftar += "  - " + l + "\n"
	}
	body := fmt.Sprintf(`Halo %s (tim %s),

Supplier sudah MEMPERBAIKI data yang Anda tolak dan mengirim ulang
registrasinya.

Nomor Registrasi : %s
Nama Supplier    : %s

Data yang Anda tolak dan kini menunggu Anda periksa ulang (%d):

%s
Buka dashboard untuk memverifikasi:
%s%s`,
		reviewer, roleLabel, v.RegistrationNo, v.VendorName, len(labels), daftar, staffURL(), signature)

	SendAsync(to, fmt.Sprintf("[JNE] Perbaikan %s masuk — data yang Anda tolak sudah diperbaiki",
		v.RegistrationNo), body)
}

func ResubmissionReviewNeeded(to string, v *model.Vendor, roleLabel string, labels []string) {
	daftar := ""
	for _, l := range labels {
		daftar += "  - " + l + "\n"
	}
	if daftar == "" {
		daftar = "  (lihat dashboard)\n"
	}
	body := fmt.Sprintf(`Halo tim %s,

Supplier sudah MENGIRIM ULANG perbaikan registrasinya. Ada data bagian Anda
yang menunggu diverifikasi.

Nomor Registrasi : %s
Nama Supplier    : %s

Data yang perlu Anda periksa (%d):

%s
Data yang sudah Anda setujui sebelumnya dan tidak diubah supplier tetap
berlaku — tidak perlu diperiksa lagi.

Buka dashboard untuk memverifikasi:
%s%s`,
		roleLabel, v.RegistrationNo, v.VendorName, len(labels), daftar, staffURL(), signature)

	SendAsync(to, fmt.Sprintf("[JNE] Perbaikan %s masuk — menunggu verifikasi %s",
		v.RegistrationNo, roleLabel), body)
}

// ================= Permintaan ubah data setelah disetujui =================

// changeList menyusun daftar "sebelum → sesudah", dikelompokkan per cluster.
//
// Satu permintaan bisa memuat dua peristiwa yang tidak berhubungan — pindah
// kantor sekaligus ganti bank. Mengelompokkannya membuat alasan masing-masing
// menempel pada perubahan yang dijelaskannya.
func changeList(fields []model.EditRequestField) string {
	var sb strings.Builder

	order := []string{}
	byGroup := map[string][]model.EditRequestField{}
	for _, f := range fields {
		if _, seen := byGroup[f.GroupKey]; !seen {
			order = append(order, f.GroupKey)
		}
		byGroup[f.GroupKey] = append(byGroup[f.GroupKey], f)
	}

	for _, g := range order {
		group := byGroup[g]
		if reason := strings.TrimSpace(group[0].Reason); reason != "" {
			sb.WriteString("  Alasan: " + reason + "\n")
		}
		for _, f := range group {
			sb.WriteString("  - " + f.Label + "\n")
			sb.WriteString("      sebelum : " + orDash(f.OldValue) + "\n")
			if f.NewFileName != "" {
				sb.WriteString("      sesudah : berkas baru \"" + f.NewFileName + "\"\n")
			} else {
				sb.WriteString("      sesudah : " + orDash(f.NewValue) + "\n")
			}
			if !f.Requested {
				sb.WriteString("      (ikut berubah karena terkait dengan data di atas)\n")
			}
		}
		sb.WriteString("\n")
	}
	return sb.String()
}

func orDash(s string) string {
	if strings.TrimSpace(s) == "" {
		return "(kosong)"
	}
	return s
}

// EditRequestSubmitted dikirim ke SELURUH tim internal begitu supplier
// mengajukan perubahan.
//
// Tim selain Procurement tidak bisa memutuskan apa pun di sini, tetapi perlu
// tahu bahwa ada perubahan yang mungkin menyentuh bagiannya sebentar lagi —
// menunggu ringkasan harian terlalu lambat untuk hal yang menahan pekerjaan.
func EditRequestSubmitted(to string, v *model.Vendor, fields []model.EditRequestField, decider string) {
	body := fmt.Sprintf(`Halo tim JNE,

Ada supplier yang mengajukan perubahan data pada registrasi yang sudah disetujui.

Nomor Registrasi : %s
Nama Supplier    : %s

Perubahan yang diusulkan (%d data), beserta alasan tiap cluster-nya:

%s
Status: MENUNGGU PERSETUJUAN %s.

Perubahan ini BELUM berlaku. Data yang sekarang masih dipakai sampai
%s menyetujuinya. Bila disetujui, bagian yang berubah akan masuk
antrean verifikasi tim pemiliknya dan Anda akan menerima email lanjutan.

Buka dashboard untuk melihat rinciannya:
%s%s`,
		v.RegistrationNo, v.VendorName, len(fields), changeList(fields),
		strings.ToUpper(decider), decider,
		staffURL(), signature)

	SendAsync(to, fmt.Sprintf("[JNE] Permintaan Ubah Data %s — menunggu %s",
		v.RegistrationNo, decider), body)
}

// EditRequestReviewNeeded mengajak satu tim meninjau perubahan yang sudah
// diterapkan.
func EditRequestReviewNeeded(to string, v *model.Vendor, roleLabel string, fields []model.EditRequestField, decidedBy string) {
	body := fmt.Sprintf(`Halo tim %s,

Permintaan perubahan data dari supplier sudah DISETUJUI oleh Procurement (%s),
dan perubahannya sudah diterapkan. Registrasi ini kembali menunggu verifikasi —
termasuk bagian Anda.

Nomor Registrasi : %s
Nama Supplier    : %s

Perubahan yang diterapkan (%d data):

%s
Yang perlu Anda periksa hanya data yang berubah. Bagian yang sudah Anda setujui
sebelumnya dan tidak tersentuh perubahan ini tetap berlaku.

Buka dashboard untuk memverifikasi:
%s%s`,
		roleLabel, decidedBy, v.RegistrationNo, v.VendorName, len(fields),
		changeList(fields), staffURL(), signature)

	SendAsync(to, fmt.Sprintf("[JNE] Silakan tinjau perubahan data %s", v.RegistrationNo), body)
}

// EditRequestCancelled mengabari tim internal bahwa permintaannya ditolak,
// jadi tidak ada yang perlu ditinjau.
func EditRequestCancelled(to string, v *model.Vendor, note, decidedBy string) {
	body := fmt.Sprintf(`Halo tim JNE,

Permintaan perubahan data dari supplier DITOLAK oleh Procurement (%s).
Tidak ada yang perlu Anda tinjau.

Nomor Registrasi : %s
Nama Supplier    : %s

Alasan penolakan:
%s

Data supplier tidak berubah sama sekali. Supplier boleh mengajukan permintaan
baru kapan saja.%s`,
		decidedBy, v.RegistrationNo, v.VendorName, note, signature)

	SendAsync(to, fmt.Sprintf("[JNE] Permintaan Ubah Data %s Ditolak — tidak perlu ditinjau",
		v.RegistrationNo), body)
}

// EditRequestApplied dikirim ke supplier setelah perubahannya diterapkan.
//
// perluVerifikasi=false: seluruh perubahannya data Procurement, yang sudah
// diverifikasi lewat keputusan permintaan itu sendiri — registrasi tetap
// disetujui.
func EditRequestApplied(to string, v *model.Vendor, fields []model.EditRequestField, perluVerifikasi bool) {
	lanjut := `Registrasi Anda sekarang kembali menunggu verifikasi tim JNE untuk bagian yang
berubah saja. Data yang tidak Anda ubah tidak perlu diverifikasi ulang.`
	if !perluVerifikasi {
		lanjut = `Perubahan ini langsung berlaku dan registrasi Anda tetap berstatus Disetujui.`
	}
	body := fmt.Sprintf(`Halo %s,

Permintaan perubahan data Anda DISETUJUI dan sudah diterapkan.

Nomor Registrasi : %s
Nama Supplier    : %s

Perubahan yang diterapkan (%d data):

%s
%s

Pantau statusnya di:
%s%s`,
		greeting(v.VendorName), v.RegistrationNo, v.VendorName, len(fields),
		changeList(fields), lanjut, portalURL(), signature)

	SendAsync(to, fmt.Sprintf("[JNE] Perubahan Data %s Disetujui", v.RegistrationNo), body)
}

// DataCorrectedByStaff mengabari supplier bahwa datanya dikoreksi tim internal.
//
// Isinya apa yang berubah, sebelum dan sesudah — memakai changeList yang sama
// dengan email "permintaan perubahan disetujui", supaya dua email tentang
// perubahan data terbaca dengan bentuk yang sama. Nama petugasnya TIDAK ikut:
// supplier berhak tahu apa yang berubah pada datanya, bukan siapa di dalam JNE
// yang mengetiknya.
//
// Diakhiri dengan jalan keluar yang konkret. Koreksi yang keliru hanya bisa
// ditangkap oleh pemilik datanya sendiri, dan ia perlu tahu harus berbuat apa
// kalau menemukannya.
func DataCorrectedByStaff(to string, v *model.Vendor, fields []model.EditRequestField) {
	body := fmt.Sprintf(`Halo %s,

Sebagai informasi, tim JNE baru saja memperbarui sebagian data registrasi Anda.

Nomor Registrasi : %s
Nama Supplier    : %s

Data yang diperbarui (%d):

%s
Biasanya ini perbaikan kecil, seperti salah ketik, yang ditemukan saat
pemeriksaan. Anda tidak perlu melakukan apa pun kalau datanya sudah benar.

Kalau ada yang TIDAK sesuai dengan data Anda, ajukan permintaan ubah data lewat
portal supplier — tim JNE akan meninjaunya:
%s%s`,
		greeting(v.VendorName), v.RegistrationNo, v.VendorName, len(fields),
		changeList(fields), portalURL(), signature)

	SendAsync(to, fmt.Sprintf("[JNE] Data %s diperbarui oleh tim JNE", v.RegistrationNo), body)
}

// CorrectionApprovalNeeded dikirim ke superadmin: ada edit tim internal yang
// menunggu persetujuannya.
func CorrectionApprovalNeeded(to string, v *model.Vendor, fields []model.EditRequestField, proposer string) {
	body := fmt.Sprintf(`Halo Head Department,

%s (tim internal) mengajukan edit data registrasi berikut.

Nomor Registrasi : %s
Nama Supplier    : %s

Perubahan yang diusulkan (%d data):

%s
Status: MENUNGGU PERSETUJUAN HEAD DEPARTMENT.

Perubahan ini BELUM berlaku. Bila disetujui, data yang berubah akan
diverifikasi ulang oleh tim pemiliknya dan suppliernya dikabari.

Buka Pengaturan → Persetujuan Edit untuk memutuskan:
%s%s`,
		proposer, v.RegistrationNo, v.VendorName, len(fields), changeList(fields),
		staffURL(), signature)

	SendAsync(to, fmt.Sprintf("[JNE] Edit Data %s — menunggu persetujuan Head Department", v.RegistrationNo), body)
}

// CorrectionDecided dikirim ke pengusul edit tim internal setelah Head
// Department (atau superadmin) memutuskan.
func CorrectionDecided(to string, v *model.Vendor, fields []model.EditRequestField, approved bool, note, decidedBy string) {
	hasil, lanjut := "DITOLAK", "Data registrasi tidak berubah."
	if approved {
		hasil, lanjut = "DISETUJUI", "Perubahannya sudah diterapkan dan langsung berlaku — tidak perlu verifikasi ulang."
	}
	catatan := ""
	if strings.TrimSpace(note) != "" {
		catatan = "\nCatatan Head Department:\n" + note + "\n"
	}
	body := fmt.Sprintf(`Halo,

Usulan edit Anda untuk registrasi berikut %s oleh %s.

Nomor Registrasi : %s
Nama Supplier    : %s

Data yang diusulkan (%d):

%s%s
%s

%s%s`,
		hasil, decidedBy, v.RegistrationNo, v.VendorName, len(fields), changeList(fields), catatan,
		lanjut, staffURL(), signature)

	SendAsync(to, fmt.Sprintf("[JNE] Edit Data %s %s", v.RegistrationNo, strings.ToLower(hasil)), body)
}

// StaffEditRejectedInReview dikirim ke pengedit: hasil edit tim internal
// ditolak saat verifikasi ulang, dan datanya sudah dikembalikan.
func StaffEditRejectedInReview(to string, v *model.Vendor, fields []model.EditRequestField, note, reviewer string) {
	catatan := ""
	if strings.TrimSpace(note) != "" {
		catatan = "\nAlasan dari verifikator:\n" + note + "\n"
	}
	body := fmt.Sprintf(`Halo,

Edit data Anda untuk registrasi berikut DITOLAK saat verifikasi ulang oleh %s.

Nomor Registrasi : %s
Nama Supplier    : %s

Data yang diedit (%d):

%s%s
Datanya sudah dikembalikan ke isi sebelum edit, dan supplier tidak diminta
memperbaiki apa pun. Ajukan edit baru bila masih ada yang perlu dibetulkan:
%s%s`,
		reviewer, v.RegistrationNo, v.VendorName, len(fields), changeList(fields), catatan,
		staffURL(), signature)

	SendAsync(to, fmt.Sprintf("[JNE] Edit Data %s ditolak verifikator", v.RegistrationNo), body)
}

// EditRequestRejected dikirim ke supplier saat Procurement menolak permintaan.
func EditRequestRejected(to string, v *model.Vendor, note string) {
	body := fmt.Sprintf(`Halo %s,

Permintaan perubahan data Anda BELUM DAPAT DISETUJUI.

Nomor Registrasi : %s
Nama Supplier    : %s

Alasan dari tim JNE:
%s

Data Anda yang sudah disetujui tetap berlaku dan tidak berubah. Anda boleh
mengajukan permintaan baru kapan saja lewat portal supplier:
%s%s`,
		greeting(v.VendorName), v.RegistrationNo, v.VendorName, note, portalURL(), signature)

	SendAsync(to, fmt.Sprintf("[JNE] Permintaan Perubahan Data %s Ditolak", v.RegistrationNo), body)
}

// ================= Masa berlaku supplier =================

// ValidityExpiring mengingatkan supplier bahwa masa berlakunya akan habis.
//
// daysLeft negatif berarti sudah lewat. Satu fungsi untuk keduanya, bukan dua:
// yang berbeda hanya kalimat pembukanya, dan memisahkannya membuat dua redaksi
// yang harus dijaga tetap sejalan.
func ValidityExpiring(to string, v *model.Vendor, validUntil time.Time, daysLeft int) {
	var pembuka, tindakan string
	if daysLeft < 0 {
		pembuka = fmt.Sprintf(
			"Masa berlaku supplier Anda SUDAH BERAKHIR pada %s.", formatDate(validUntil))
		tindakan = "Silakan hubungi tim JNE untuk memperbarui data dan dokumen Anda.\n" +
			"Selama belum diperbarui, data Anda tidak dapat dipakai untuk transaksi baru."
	} else {
		pembuka = fmt.Sprintf(
			"Masa berlaku supplier Anda akan berakhir dalam %d hari, yaitu pada %s.",
			daysLeft, formatDate(validUntil))
		tindakan = "Mohon periksa kembali dokumen Anda yang akan kedaluwarsa dan hubungi\n" +
			"tim JNE bila ada yang perlu diperbarui."
	}

	body := fmt.Sprintf(`Halo %s,

%s

Nomor Registrasi : %s
Nama Supplier    : %s
Berlaku sampai   : %s

%s

Data registrasi Anda bisa dilihat kapan saja di:
%s%s`,
		greeting(v.VendorName), pembuka,
		v.RegistrationNo, v.VendorName, formatDate(validUntil),
		tindakan, portalURL(), signature)

	subjek := fmt.Sprintf("[JNE] Masa Berlaku Supplier %s Berakhir dalam %d Hari",
		v.RegistrationNo, daysLeft)
	if daysLeft < 0 {
		subjek = fmt.Sprintf("[JNE] Masa Berlaku Supplier %s Sudah Berakhir", v.RegistrationNo)
	}
	SendAsync(to, subjek, body)
}

// ExpiringItem = satu vendor dalam ringkasan pengingat untuk tim internal.
type ExpiringItem struct {
	Name           string
	RegistrationNo string
	ValidUntil     time.Time
	DaysLeft       int // negatif = sudah lewat
}

// ValidityDigestInternal mengabarkan tim Procurement sekaligus, bukan satu email
// per vendor.
//
// Supplier menerima pengingatnya masing-masing karena itu memang urusannya
// sendiri. Procurement memegang seluruh daftar; dua puluh email terpisah pada
// pagi yang sama akan dibaca sebagai gangguan, bukan sebagai pekerjaan.
func ValidityDigestInternal(to string, items []ExpiringItem) {
	if len(items) == 0 {
		return
	}

	var daftar strings.Builder
	for _, it := range items {
		keterangan := fmt.Sprintf("%d hari lagi", it.DaysLeft)
		if it.DaysLeft < 0 {
			keterangan = fmt.Sprintf("LEWAT %d hari", -it.DaysLeft)
		} else if it.DaysLeft == 0 {
			keterangan = "berakhir hari ini"
		}
		daftar.WriteString(fmt.Sprintf("  - %s (%s) — %s, %s\n",
			it.Name, it.RegistrationNo, formatDate(it.ValidUntil), keterangan))
	}

	body := fmt.Sprintf(`Halo tim %s,

Ada %d data supplier yang masa berlakunya perlu diperhatikan:

%s
Masa berlaku ditetapkan oleh tim Procurement setelah registrasi disetujui, dan
bisa diperpanjang dari halaman registrasi masing-masing supplier:
%s%s`,
		workflowProcurementLabel, len(items), daftar.String(),
		staffURL(), signature)

	SendAsync(to, fmt.Sprintf("[JNE] %d data supplier mendekati/melewati masa berlaku", len(items)), body)
}

// workflowProcurementLabel ditulis apa adanya, bukan diambil dari package
// workflow: mailer sengaja tidak mengimpor workflow supaya tidak ada lingkaran
// impor lewat model yang dipakai keduanya.
const workflowProcurementLabel = "Procurement"

// ================= Ringkasan harian untuk tim internal =================

// DigestData adalah isi satu email ringkasan harian.
type DigestData struct {
	RoleLabel   string    // "Procurement", "Tax", "Treasury"
	ScopeLabel  string    // bagian yang jadi tanggung jawabnya
	From        time.Time // hari pertama yang dirangkum (Senin: Jumat)
	Date        time.Time // hari terakhir yang dirangkum
	NewToday    int       // registrasi yang masuk dalam rentang itu
	Names       []string  // sebagian nama supplier, untuk gambaran cepat
	MoreNames   int       // sisa nama yang tidak ditulis
	PendingMine int       // total antrean yang menunggu bagian tim ini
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

Ringkasan pendaftaran supplier %s:

Registrasi masuk : %d
%s

Supplier yang mendaftar:
%s
Bagian Anda: %s

Buka dashboard untuk memverifikasi:
%s%s`,
		d.RoleLabel,
		digestPeriod(d.From, d.Date),
		d.NewToday,
		antrean,
		names.String(),
		d.ScopeLabel,
		staffURL(),
		signature)

	SendAsync(to, fmt.Sprintf("[JNE] %d registrasi supplier baru — %s",
		d.NewToday, digestDates(d.From, d.Date)), body)
}

// digestPeriod = rentang ringkasan dalam kalimat: "untuk 20 Oktober 2026",
// atau "untuk 17–19 Oktober 2026 (Jumat–Minggu)" pada ringkasan Senin.
func digestPeriod(from, to time.Time) string {
	if from.IsZero() || sameDay(from, to) {
		return "untuk " + formatDate(to)
	}
	return fmt.Sprintf("untuk %s (%s–%s)", digestDates(from, to), hari(from), hari(to))
}

// digestDates = tanggal ringkasan untuk subjek email.
func digestDates(from, to time.Time) string {
	switch {
	case from.IsZero() || sameDay(from, to):
		return formatDate(to)
	case from.Year() == to.Year() && from.Month() == to.Month():
		return fmt.Sprintf("%d–%s", from.Day(), formatDate(to))
	default:
		return formatDate(from) + " – " + formatDate(to)
	}
}

func sameDay(a, b time.Time) bool {
	return a.Year() == b.Year() && a.YearDay() == b.YearDay()
}

func hari(t time.Time) string {
	return [...]string{"Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"}[t.Weekday()]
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

// ================= Catatan UAT 2026-11-26 =================

// EditRequestReceived = konfirmasi ke supplier bahwa permintaan ubah datanya
// sudah terkirim dan menunggu keputusan Procurement (poin h).
func EditRequestReceived(to string, v *model.Vendor, fields []model.EditRequestField) {
	body := fmt.Sprintf(`Halo %s,

Pengajuan perubahan data Anda BERHASIL TERKIRIM dan sedang menunggu
persetujuan tim JNE.

Nomor Registrasi : %s
Nama Supplier    : %s

Perubahan yang Anda ajukan (%d data):

%s
Selama belum diputuskan, data Anda yang sekarang tetap berlaku. Anda akan
menerima email berikutnya begitu ada keputusan. Status pengajuan bisa
dipantau kapan saja di:
%s%s`,
		greeting(v.VendorName), v.RegistrationNo, v.VendorName, len(fields),
		changeList(fields), portalURL(), signature)

	SendAsync(to, fmt.Sprintf("[JNE] Pengajuan Perubahan Data %s Terkirim", v.RegistrationNo), body)
}

// EditReverifyApproved = verifikasi ulang permintaan ubah data selesai dan
// seluruh perubahannya disetujui (poin l). Menggantikan email "Registrasi
// Disetujui" yang dulu ikut terkirim, seolah-olah registrasinya baru.
func EditReverifyApproved(to string, v *model.Vendor) {
	body := fmt.Sprintf(`Halo %s,

Perubahan data Anda sudah diverifikasi tim JNE, dinyatakan SESUAI, dan
sudah TERSIMPAN.

Nomor Registrasi : %s
Nama Supplier    : %s

Data terbaru inilah yang kini berlaku, dan registrasi Anda kembali berstatus
Disetujui. Anda bisa melihatnya kapan saja di:
%s%s`,
		greeting(v.VendorName), v.RegistrationNo, v.VendorName, portalURL(), signature)

	SendAsync(to, fmt.Sprintf("[JNE] Perubahan Data %s Sudah Sesuai dan Tersimpan", v.RegistrationNo), body)
}

// EditReverifyRejected = saat verifikasi ulang permintaan ubah data, ada
// isian yang ditolak (poin k). Daftar dan catatannya sama dengan email
// penolakan registrasi, kalimatnya bicara soal perubahan data.
func EditReverifyRejected(to string, v *model.Vendor, rejected []model.RejectedField) {
	body := fmt.Sprintf(`Halo %s,

Perubahan data Anda sudah disetujui untuk diproses, tetapi saat diverifikasi
ADA DATA YANG DITOLAK. Silakan revisi sesuai catatan berikut.

Nomor Registrasi : %s
Nama Supplier    : %s

Data yang perlu direvisi (%d item):

%s
Masuk ke portal supplier untuk merevisinya, lalu kirim ulang:
%s

Data yang sudah disetujui tidak perlu diubah.%s`,
		greeting(v.VendorName), v.RegistrationNo, v.VendorName, len(rejected),
		formatRejectedList(rejected), portalURL(), signature)

	SendAsync(to, fmt.Sprintf("[JNE] Perubahan Data %s Perlu Direvisi", v.RegistrationNo), body)
}

// InternalVendorReadyForReview mengabari PIC tim selain Procurement bahwa
// vendor hasil input internal (manual atau impor massal) sudah lengkap
// dokumen wajibnya dan siap diverifikasi (poin a). Sebelum lengkap, vendor
// itu tidak dikabarkan — tidak ada yang bisa diperiksa tanpa dokumennya.
func InternalVendorReadyForReview(to string, v *model.Vendor, roleLabel string) {
	body := fmt.Sprintf(`Halo tim %s,

Supplier yang diinput tim internal JNE sudah LENGKAP dokumen wajibnya dan
siap diverifikasi.

Nomor Registrasi : %s
Nama Supplier    : %s

Bagian Procurement sudah dianggap terverifikasi karena datanya diinput
Procurement. Silakan periksa data bagian %s:
%s%s`,
		roleLabel, v.RegistrationNo, v.VendorName, roleLabel, staffURL(), signature)

	SendAsync(to, fmt.Sprintf("[JNE] %s siap diverifikasi %s — dokumen sudah lengkap",
		v.RegistrationNo, roleLabel), body)
}
