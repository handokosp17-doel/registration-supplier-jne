package main

// Pengiriman email notifikasi hasil review ke supplier.
//
// Kalau SMTP_HOST belum diset, email tidak dikirim tapi isinya tetap dicetak ke log
// supaya alurnya bisa dites lokal tanpa server SMTP.
//
// Environment:
//   SMTP_HOST      — mis. smtp.gmail.com
//   SMTP_PORT      — default 587
//   SMTP_USERNAME  — user SMTP (kosongkan bila relay internal tanpa auth)
//   SMTP_PASSWORD  — password / app password
//   SMTP_FROM      — alamat pengirim, default sama dengan SMTP_USERNAME
//   SMTP_FROM_NAME — nama pengirim, default "JNE Vendor Registration"

import (
	"fmt"
	"log"
	"net"
	"net/smtp"
	"os"
	"strings"
)

func env(key, def string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return def
}

func smtpConfigured() bool { return env("SMTP_HOST", "") != "" }

func mailFrom() (addr, name string) {
	addr = env("SMTP_FROM", env("SMTP_USERNAME", "no-reply@jne.co.id"))
	name = env("SMTP_FROM_NAME", "JNE Vendor Registration")
	return
}

// sendMail mengirim satu email teks biasa. Tidak fatal bila gagal —
// kegagalan email tidak boleh membatalkan keputusan review yang sudah tersimpan.
func sendMail(to, subject, body string) {
	from, fromName := mailFrom()

	if !smtpConfigured() {
		log.Printf("[EMAIL - SMTP belum dikonfigurasi, hanya dicatat]\nTo: %s\nSubject: %s\n%s\n", to, subject, body)
		return
	}

	host := env("SMTP_HOST", "")
	port := env("SMTP_PORT", "587")
	user := env("SMTP_USERNAME", "")
	pass := env("SMTP_PASSWORD", "")

	msg := strings.Join([]string{
		fmt.Sprintf("From: %s <%s>", fromName, from),
		"To: " + to,
		"Subject: " + subject,
		"MIME-Version: 1.0",
		`Content-Type: text/plain; charset="utf-8"`,
		"",
		body,
	}, "\r\n")

	var auth smtp.Auth
	if user != "" {
		auth = smtp.PlainAuth("", user, pass, host)
	}
	if err := smtp.SendMail(net.JoinHostPort(host, port), auth, from, []string{to}, []byte(msg)); err != nil {
		log.Printf("EMAIL GAGAL dikirim ke %s (%s): %v", to, subject, err)
		return
	}
	log.Printf("Email terkirim ke %s: %s", to, subject)
}

// vendorNotifyEmail memilih alamat tujuan notifikasi:
// email akun Google pemilik registrasi, kalau tidak ada pakai email di form.
func vendorNotifyEmail(v *Vendor) string {
	if strings.TrimSpace(v.OwnerEmail) != "" {
		return v.OwnerEmail
	}
	if strings.TrimSpace(v.Email) != "" {
		return v.Email
	}
	for _, ct := range v.Contacts {
		if strings.TrimSpace(ct.Email) != "" {
			return ct.Email
		}
	}
	return ""
}

// notifyVendorDecision mengirim email hasil akhir review.
func notifyVendorDecision(v *Vendor, status string, rejected []RejectedField) {
	to := vendorNotifyEmail(v)
	if to == "" {
		log.Printf("Notifikasi dilewati: vendor %d (%s) tidak punya alamat email", v.ID, v.RegistrationNo)
		return
	}

	portal := strings.TrimRight(frontendURL(), "/") + "/vendor"

	if status == statusApproved {
		body := fmt.Sprintf(`Halo %s,

Registrasi supplier Anda telah DISETUJUI.

Nomor Registrasi : %s
Nama Supplier    : %s

Seluruh data yang Anda kirimkan sudah diverifikasi dan disetujui oleh tim JNE.
Tim kami akan menghubungi Anda untuk proses selanjutnya.

Anda dapat melihat status registrasi kapan saja di:
%s

Terima kasih,
Tim Vendor Management JNE

--
Email ini dikirim otomatis, mohon tidak membalas.`,
			v.VendorName, v.RegistrationNo, v.VendorName, portal)
		sendMail(to, fmt.Sprintf("[JNE] Registrasi %s Disetujui", v.RegistrationNo), body)
		return
	}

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

	body := fmt.Sprintf(`Halo %s,

Registrasi supplier Anda PERLU DIPERBAIKI sebelum dapat kami proses lebih lanjut.

Nomor Registrasi : %s
Nama Supplier    : %s

Berikut data yang perlu diperbaiki (%d item):

%s
Silakan masuk ke portal supplier untuk memperbaiki data di atas,
lalu kirim ulang registrasi Anda:
%s

Data yang sudah disetujui tidak perlu diubah.

Terima kasih,
Tim Vendor Management JNE

--
Email ini dikirim otomatis, mohon tidak membalas.`,
		v.VendorName, v.RegistrationNo, v.VendorName, len(rejected), sb.String(), portal)

	sendMail(to, fmt.Sprintf("[JNE] Registrasi %s Perlu Diperbaiki", v.RegistrationNo), body)
}

// notifyVendorSubmitted = konfirmasi ke supplier bahwa registrasi sudah masuk antrean review.
func notifyVendorSubmitted(v *Vendor) {
	to := vendorNotifyEmail(v)
	if to == "" {
		return
	}
	body := fmt.Sprintf(`Halo %s,

Registrasi supplier Anda telah kami terima dan sedang menunggu proses verifikasi.

Nomor Registrasi : %s
Nama Supplier    : %s

Anda akan menerima email berikutnya setelah proses verifikasi selesai.
Status registrasi dapat dipantau di:
%s

Terima kasih,
Tim Vendor Management JNE

--
Email ini dikirim otomatis, mohon tidak membalas.`,
		v.VendorName, v.RegistrationNo, v.VendorName, strings.TrimRight(frontendURL(), "/")+"/vendor")
	sendMail(to, fmt.Sprintf("[JNE] Registrasi %s Diterima", v.RegistrationNo), body)
}
