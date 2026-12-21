// Menerjemahkan pesan dari server untuk halaman masuk, daftar, aktivasi, dan
// password supplier, serta halaman masuk, aktivasi, dan password staf.
//
// Server menulis pesannya dalam Bahasa Indonesia, dan halaman autentikasi
// menampilkannya apa adanya. Tanpa ini, layar berbahasa Inggris tetap memuat
// "Email atau password salah" di kotak merahnya.
//
// Pesan tetap diterjemahkan lewat t() dengan kalimatnya sendiri sebagai kunci.
// Pesan yang membawa angka atau email dicocokkan dengan pola lalu disusun ulang
// lewat tf(), supaya angkanya tidak memecah kalimat.
//
// Setiap kalimat ditulis harfiah di dalam panggilan t() / tf(): itulah
// yang dibaca scripts/check-i18n.mjs untuk tahu kalimat mana yang dipakai.
// Pesan yang tidak dikenal dikembalikan apa adanya.

import type { Translate } from "./i18n";

export function translateAuthMessage(msg: string, { t, tf }: Translate): string {
  const exact: Record<string, string> = {
    "Email atau password salah": t("Email atau password salah"),
    "Email dan password wajib diisi": t("Email dan password wajib diisi"),
    "Format email tidak valid": t("Format email tidak valid"),
    "Email terlalu panjang": t("Email terlalu panjang"),
    "Email wajib diisi": t("Email wajib diisi"),
    "Password terlalu panjang (maksimal 200 karakter)": t("Password terlalu panjang (maksimal 200 karakter)"),
    "Password harus mengandung huruf dan angka": t("Password harus mengandung huruf dan angka"),
    "Password tidak boleh diawali atau diakhiri spasi": t("Password tidak boleh diawali atau diakhiri spasi"),
    "Nama terlalu panjang (maksimal 120 karakter)": t("Nama terlalu panjang (maksimal 120 karakter)"),
    "Email ini sudah terdaftar tetapi akunnya belum diaktifkan. Masukkan kode aktivasi dari email Anda, atau minta kode baru.":
      t("Email ini sudah terdaftar tetapi akunnya belum diaktifkan. Masukkan kode aktivasi dari email Anda, atau minta kode baru."),
    'Email ini sudah terdaftar tetapi belum punya password. Gunakan "Lupa password" untuk membuat password.':
      t('Email ini sudah terdaftar tetapi belum punya password. Gunakan "Lupa password" untuk membuat password.'),
    'Email ini sudah terdaftar. Silakan masuk, atau gunakan "Lupa password" bila Anda lupa passwordnya.':
      t('Email ini sudah terdaftar. Silakan masuk, atau gunakan "Lupa password" bila Anda lupa passwordnya.'),
    "Email dan kode aktivasi wajib diisi": t("Email dan kode aktivasi wajib diisi"),
    "Akun ini sudah aktif. Silakan langsung masuk.": t("Akun ini sudah aktif. Silakan langsung masuk."),
    "Email ini belum terdaftar. Silakan daftar terlebih dahulu.": t("Email ini belum terdaftar. Silakan daftar terlebih dahulu."),
    "Kode aktivasi sudah kedaluwarsa. Silakan minta kode baru.": t("Kode aktivasi sudah kedaluwarsa. Silakan minta kode baru."),
    "Kode aktivasi salah. Silakan periksa kembali kode di email Anda.":
      t("Kode aktivasi salah. Silakan periksa kembali kode di email Anda."),
    'Akun ini belum punya password. Gunakan "Lupa password" untuk membuat password.':
      t('Akun ini belum punya password. Gunakan "Lupa password" untuk membuat password.'),
    "Akun Anda belum aktif. Masukkan kode aktivasi yang kami kirim ke email Anda.":
      t("Akun Anda belum aktif. Masukkan kode aktivasi yang kami kirim ke email Anda."),
    "Password saat ini dan password baru wajib diisi": t("Password saat ini dan password baru wajib diisi"),
    "Password saat ini yang Anda masukkan salah.": t("Password saat ini yang Anda masukkan salah."),
    "Password baru harus berbeda dari password saat ini.": t("Password baru harus berbeda dari password saat ini."),
    "Akun tidak ditemukan": t("Akun tidak ditemukan"),
    "Tautan dan password baru wajib diisi": t("Tautan dan password baru wajib diisi"),
    "Password baru tidak boleh sama dengan password lama Anda. Pilih password yang berbeda.":
      t("Password baru tidak boleh sama dengan password lama Anda. Pilih password yang berbeda."),
    "Tautan reset tidak berlaku atau sudah kedaluwarsa. Silakan minta tautan baru.":
      t("Tautan reset tidak berlaku atau sudah kedaluwarsa. Silakan minta tautan baru."),
    "Ganti password Anda lebih dulu sebelum melanjutkan.": t("Ganti password Anda lebih dulu sebelum melanjutkan."),
    "Sesi Anda tidak valid atau sudah berakhir. Silakan masuk lagi.":
      t("Sesi Anda tidak valid atau sudah berakhir. Silakan masuk lagi."),
    "Terjadi kesalahan pada server. Silakan coba lagi.": t("Terjadi kesalahan pada server. Silakan coba lagi."),
    "Terjadi kesalahan pada server": t("Terjadi kesalahan pada server"),
    "Permintaan ditolak: header keamanan tidak ada. Muat ulang halaman lalu coba lagi.":
      t("Permintaan ditolak: header keamanan tidak ada. Muat ulang halaman lalu coba lagi."),
    // Staf
    "Username atau password salah": t("Username atau password salah"),
    "Username dan password wajib diisi": t("Username dan password wajib diisi"),
    "Input terlalu panjang": t("Input terlalu panjang"),
    "Akun Anda belum diaktivasi. Buka tautan aktivasi yang dikirim ke email Anda, atau minta admin mengirim ulang.":
      t("Akun Anda belum diaktivasi. Buka tautan aktivasi yang dikirim ke email Anda, atau minta admin mengirim ulang."),
    "Tautan ini tidak berlaku, sudah dipakai, atau sudah kedaluwarsa. Minta admin mengirim tautan baru.":
      t("Tautan ini tidak berlaku, sudah dipakai, atau sudah kedaluwarsa. Minta admin mengirim tautan baru."),
    "Tautan tidak lengkap. Buka tautan langsung dari email Anda.":
      t("Tautan tidak lengkap. Buka tautan langsung dari email Anda."),
    "Password baru wajib diisi": t("Password baru wajib diisi"),
    "Halaman ini hanya untuk akun admin.": t("Halaman ini hanya untuk akun admin."),
  };
  if (msg in exact) return exact[msg];

  let m: RegExpMatchArray | null;
  if ((m = msg.match(/^Kode aktivasi salah\. Sisa (\d+) kesempatan sebelum kode dihanguskan\.$/)))
    return tf("Kode aktivasi salah. Sisa {n} kesempatan sebelum kode dihanguskan.", { n: m[1] });
  if ((m = msg.match(/^Kode ini sudah tidak berlaku karena salah (\d+) kali\. Silakan minta kode baru\.$/)))
    return tf("Kode ini sudah tidak berlaku karena salah {n} kali. Silakan minta kode baru.", { n: m[1] });
  if ((m = msg.match(/^Kode aktivasi terdiri dari (\d+) angka$/)))
    return tf("Kode aktivasi terdiri dari {n} angka", { n: m[1] });
  if ((m = msg.match(/^Terlalu banyak percobaan\. Coba lagi dalam (\d+) menit\.$/)))
    return tf("Terlalu banyak percobaan. Coba lagi dalam {n} menit.", { n: m[1] });
  if ((m = msg.match(/^Terlalu banyak percobaan masuk\. Coba lagi dalam (\d+) menit, atau atur ulang password lewat "Lupa password"\.$/)))
    return tf('Terlalu banyak percobaan masuk. Coba lagi dalam {n} menit, atau atur ulang password lewat "Lupa password".', { n: m[1] });
  if ((m = msg.match(/^Terlalu banyak percobaan login\. Coba lagi dalam (\d+) menit, atau minta admin mengirim tautan reset password\.$/)))
    return tf("Terlalu banyak percobaan login. Coba lagi dalam {n} menit, atau minta admin mengirim tautan reset password.", { n: m[1] });
  if ((m = msg.match(/^Kode baru bisa diminta lagi dalam (\d+) detik\.$/)))
    return tf("Kode baru bisa diminta lagi dalam {n} detik.", { n: m[1] });
  if ((m = msg.match(/^Kode aktivasi baru sudah dikirim ke (.+)\. Silakan cek inbox Anda\.$/)))
    return tf("Kode aktivasi baru sudah dikirim ke {email}. Silakan cek inbox Anda.", { email: m[1] });
  if ((m = msg.match(/^Password minimal (\d+) karakter$/)))
    return tf("Password minimal {n} karakter", { n: m[1] });
  if ((m = msg.match(/^Domain email (.+) tidak diizinkan mendaftar$/)))
    return tf("Domain email {domain} tidak diizinkan mendaftar", { domain: m[1] });
  if ((m = msg.match(/^Jika email ini terdaftar, kami sudah mengirim tautan untuk membuat password baru\. Cek juga folder spam\. Tautan berlaku (\d+) jam\.$/)))
    return tf("Jika email ini terdaftar, kami sudah mengirim tautan untuk membuat password baru. Cek juga folder spam. Tautan berlaku {n} jam.", { n: m[1] });
  if ((m = msg.match(/^Jika email ini terdaftar, kami sudah mengirim tautan untuk membuat password baru\. Cek juga folder spam\. Tautan berlaku (\d+) menit\.$/)))
    return tf("Jika email ini terdaftar, kami sudah mengirim tautan untuk membuat password baru. Cek juga folder spam. Tautan berlaku {n} menit.", { n: m[1] });

  return msg;
}
