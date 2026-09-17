package model

// Nama kolom yang berubah menurut asal supplier.
//
// Satu kolom, dua arti: supplier Indonesia mengisi NPWP, supplier luar negeri
// mengisi TIN negaranya. Formulir registrasi sudah lama membedakan keduanya,
// dan setiap layar yang menampilkan kembali isian itu harus memakai kata yang
// sama — supplier yang mengetik "Tax Identification Number (TIN)" lalu diminta
// memperbaiki "NPWP 16 Digit" harus menebak sendiri bahwa keduanya satu kolom.
//
// Ketiganya tinggal di package model, bukan di review atau vendor, justru
// karena kedua package itu memerlukannya: review menyusun daftar field untuk
// halaman detail, vendor menyusun aturan isian untuk form perbaikan, dan
// vendor tidak boleh mengimpor review (review sudah mengimpor vendor). Tanpa
// tempat bersama, jawabannya akan disalin — dan salinan itulah yang nanti
// berbeda sendiri saat salah satunya diperbarui.
//
// Argumennya kode negara ISO seperti tersimpan di kolom vendors.country;
// kosong berarti belum diisi dan diperlakukan sebagai Indonesia, sama seperti
// bawaan formulirnya.

// IsForeign menjawab apakah supplier ini bukan supplier Indonesia.
func IsForeign(country string) bool { return country != "" && country != "ID" }

// NpwpNameLabel = nama kolom "nama sesuai dokumen pajak".
func NpwpNameLabel(country string) string {
	if IsForeign(country) {
		return "Nama sesuai TIN"
	}
	return "Nama sesuai NPWP"
}

// NpwpNumberLabel = nama kolom nomor pajaknya.
func NpwpNumberLabel(country string) string {
	if IsForeign(country) {
		return "Tax Identification Number (TIN)"
	}
	return "NPWP 16 Digit"
}

// NpwpAddressLabel = nama kolom alamat terdaftarnya.
func NpwpAddressLabel(country string) string {
	if IsForeign(country) {
		return "Alamat Terdaftar"
	}
	return "Alamat NPWP"
}
