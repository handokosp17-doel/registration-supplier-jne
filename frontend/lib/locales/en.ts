// Terjemahan Inggris, berkunci kalimat Bahasa Indonesia aslinya.
//
// Kalimat yang tidak ada di sini tampil dalam Bahasa Indonesia. Itu bukan
// kegagalan diam-diam melainkan perilaku yang dipilih: halaman campur masih
// bisa dipakai, halaman penuh kunci yang tidak terselesaikan tidak.
//
// Menambah terjemahan: salin kalimat Indonesia PERSIS seperti di komponen,
// termasuk tanda baca. `npm run check:i18n` mendaftar kunci yang sudah tidak
// dipakai dan kalimat ber-t() yang belum punya pasangan.

export const en: Record<string, string> = {
  // ---------- Umum ----------
  "Memuat…": "Loading…",
  "Menghitung…": "Calculating…",
  "Menyimpan…": "Saving…",
  "Mengirim…": "Sending…",
  "Mengantre…": "Queueing…",
  "Batal": "Cancel",
  "Simpan": "Save",
  "Tutup": "Close",
  "Kebijakan Privasi": "Privacy Policy",
  "Beranda": "Home",
  "Masuk": "Sign in",
  "Daftar": "Register",
  "Keluar": "Sign out",
  "Logout": "Sign out",
  "Refresh": "Refresh",
  "Muat ulang daftar": "Reload list",
  "Lihat Detail": "View details",
  "Detail": "Details",
  "Review": "Review",
  "Halo,": "Hello,",
  "Password": "Password",
  "Username": "Username",
  "Email": "Email",
  "Terjadi kesalahan pada server": "A server error occurred",

  // ---------- Navigasi publik & beranda ----------
  "Registrasi Supplier": "Supplier Registration",
  "Registrasi Supplier JNE": "JNE Supplier Registration",
  "Portal pendaftaran dan verifikasi supplier JNE Express.":
    "Registration and verification portal for JNE Express suppliers.",
  "Portal Registrasi Supplier": "Supplier Registration Portal",
  "Portal Registrasi Supplier JNE": "JNE Supplier Registration Portal",
  "Daftar Sebagai Supplier": "Register as a supplier",
  "Sudah punya akun? Masuk": "Already have an account? Sign in",
  "Tiga langkah sampai terdaftar": "Three steps to get registered",
  "Buat akun": "Create an account",
  "Daftar dengan email perusahaan, lalu aktifkan akun dengan kode yang kami kirim.":
    "Register with your company email, then activate the account using the code we send you.",
  "Isi registrasi": "Complete the form",
  "Lengkapi data perusahaan, objek pajak, rekening bank, dan unggah dokumennya.":
    "Fill in company details, tax objects and bank account, then upload the supporting documents.",
  "Pantau verifikasi": "Track verification",
  "Tim JNE memeriksa data Anda. Hasilnya dikirim ke email dan tampil di portal.":
    "JNE teams review your data. The outcome is emailed to you and shown in the portal.",

  // ---------- Autentikasi supplier ----------
  "Portal Supplier": "Supplier Portal",
  "Masuk untuk mendaftar sebagai supplier JNE dan memantau status registrasi Anda.":
    "Sign in to register as a JNE supplier and track your registration status.",
  "Buat password lewat Lupa password": "Set a password via Forgot password",
  "Lupa password?": "Forgot your password?",
  "Belum punya akun?": "Don't have an account?",
  "Daftar sekarang": "Register now",
  "Gagal masuk. Silakan coba lagi.": "Sign-in failed. Please try again.",
  "Pendaftaran berhasil. Silakan masuk dengan email dan password Anda.":
    "Registration successful. Please sign in with your email and password.",
  "Akun Anda sudah aktif. Silakan masuk dengan email dan password Anda.":
    "Your account is active. Please sign in with your email and password.",
  "nama@perusahaan.co.id": "name@company.com",

  // ---------- Autentikasi staf ----------
  "Dashboard Staf JNE": "JNE Staff Dashboard",
  "Verifikasi registrasi supplier. Khusus akun internal JNE.":
    "Supplier registration verification. JNE internal accounts only.",
  "Login gagal": "Sign-in failed",
  "Login gagal. Pastikan backend berjalan.": "Sign-in failed. Check that the backend is running.",
  "Sesi Anda sudah berakhir. Silakan masuk lagi.": "Your session has ended. Please sign in again.",

  // ---------- Portal supplier ----------
  "Registrasi & status verifikasi": "Registrations & verification status",
  "Rekening boleh lebih dari satu. Rekening pertama menjadi rekening utama.":
    "You may add more than one account. The first is the primary account.",
  "Registrasi Saya": "My Registrations",
  "+ Registrasi Baru": "+ New Registration",
  "Mulai Registrasi": "Start Registration",
  "Anda belum punya registrasi.": "You don't have a registration yet.",
  "Perbaiki Data": "Fix Data",
  "Ajukan Perubahan": "Request a Change",
  "objek pajak": "tax objects",
  "dokumen": "documents",
  "Registrasi ini belum dikirim. Lanjutkan pengisiannya lalu kirim untuk diverifikasi.":
    "This registration hasn't been submitted. Continue filling it in, then submit it for verification.",
  "Tiga tim JNE memeriksa bagiannya masing-masing secara bersamaan. Anda akan menerima email begitu semuanya selesai.":
    "Three JNE teams review their own sections in parallel. You'll receive an email once all of them are done.",
  "Ada data yang perlu Anda perbaiki. Buka detail — kolom isiannya sudah tersedia langsung pada data yang bersangkutan.":
    "Some data needs fixing. Open the details — the input fields are already available on the affected items.",
  "Data Anda sudah terverifikasi. Bila ada yang perlu diperbarui, ajukan permintaan perubahan data.":
    "Your data has been verified. If anything needs updating, submit a change request.",
  "Permintaan perubahan Anda sedang menunggu keputusan tim Procurement. Data yang sekarang tetap berlaku selama menunggu.":
    "Your change request is awaiting a decision from the Procurement team. Your current data remains in effect until then.",

  // ---------- Linimasa registrasi ----------
  "Dibuat": "Created",
  "Dikirim": "Submitted",
  "Terkirim": "Submitted",
  "Diverifikasi": "Under review",
  "Disetujui": "Approved",
  "Belum dikirim": "Not yet submitted",
  "Menunggu giliran": "Waiting its turn",
  "Perlu diperbaiki": "Needs fixing",
  "Ditolak": "Rejected",
  "Ada data yang ditolak": "Some data was rejected",
  "Perubahan diajukan": "Change requested",
  "Perubahan selesai": "Change resolved",
  "Perubahan diterapkan": "Change applied",
  "Perubahan ditolak": "Change declined",
  // Tidak satu pun menyebut tim: pembagian kerja tiga tim adalah cara JNE
  // bekerja di dalam, bukan janji kepada suppliernya.
  "Sedang diperiksa": "Being reviewed",
  // "Selesai" sudah ada di bagian penyaringan tanggal di bawah — satu kunci
  // hanya boleh muncul sekali, dan TypeScript menolak berkasnya kalau kembar.
  "Menunggu keputusan": "Awaiting a decision",
  "Sudah diputuskan": "Decided",
  "Belum ada": "None yet",
  "Tidak disetujui": "Not approved",
  "{n} data ditolak": "{n} items rejected",

  // ---------- Status registrasi ----------
  "Draft": "Draft",
  "Menunggu Verifikasi": "Awaiting Verification",
  "Menunggu Supplier": "Waiting on Supplier",

  // ---------- Dashboard internal ----------
  "Dashboard": "Dashboard",
  "Keluar dari dashboard": "Sign out of the dashboard",
  "Pengaturan": "Settings",
  "Semua Tim": "All Teams",
  "Tidak ada registrasi yang cocok dengan filter ini.": "No registrations match this filter.",
  "Vendor": "Vendor",
  "Status": "Status",
  "Tax Category": "Tax Category",
  "Objek Pajak": "Tax Objects",
  "Filter Tanggal": "Filter by date",
  "Urutkan": "Sort",
  "Terbaru": "Newest",
  "Terlama": "Oldest",
  "Hapus filter": "Clear filter",
  "Registrasi yang belum pernah dikirim tidak punya tanggal masuk, jadi tidak ikut ditampilkan.":
    "Registrations that were never submitted have no submission date, so they are left out.",
  "Mulai dari yang terlama menunggu": "Start with the longest waiting",
  "Terlama menunggu {n} hari": "Longest wait: {n} days",
  "Terdaftar": "Registered",
  "Impor": "Imported",
  "Nonaktif": "Deactivated",
  "+ Supplier": "+ Supplier",
  "Input Supplier oleh Tim Internal": "Supplier Entry by Internal Team",
  "← Dashboard": "← Dashboard",
  "Supplier Tercatat": "Supplier Recorded",
  "Data supplier tercatat sebagai data master dan ditandai sebagai input tim internal. Dokumen yang belum lengkap bisa ditambahkan dari halaman detailnya.":
    "The supplier is recorded as master data and marked as internal-team entry. Any missing documents can be added from its detail page.",
  "Buka Detail Supplier": "Open Supplier Details",
  "Diimpor {oleh}{kapan}": "Imported by {oleh}{kapan}",
  "Hubungan Bisnis": "Business Relationship",
  "Apakah vendor sudah boleh ditransaksikan": "Whether this vendor may be transacted with yet",
  "Klik untuk menetapkan hubungan bisnis vendor ini": "Click to set this vendor's business relationship",
  "Menentukan apakah vendor ini sudah boleh ditransaksikan. Ikut terkirim ke ERP pada export.":
    "Determines whether this vendor may be transacted with. Included in the ERP export.",
  "Tekan pilihan yang menyala untuk mencabutnya.": "Press the highlighted option to unset it.",
  "{n} objek pajak": "{n} tax objects",

  // ---------- Export ----------
  "Export": "Export",
  "Export Excel": "Export to Excel",
  "Export registrasi yang sudah disetujui ke Excel": "Export approved registrations to Excel",
  "Hanya registrasi yang sudah disetujui. Keempat tanggalnya ikut tertulis di berkas.":
    "Approved registrations only. All four dates are included in the file.",
  "Saring berdasarkan": "Filter by",
  "Tanggal pengajuan": "Submission date",
  "Tanggal disetujui": "Approval date",
  "Diajukan dari": "Submitted from",
  "Tanggal supplier pertama kali menekan Kirim. Tidak berubah meskipun registrasinya dikirim ulang setelah perbaikan.":
    "When the supplier first pressed Submit. It does not change when the registration is resubmitted after corrections.",
  "Tanggal tim terakhir selesai memverifikasi, sehingga registrasinya berstatus Disetujui.":
    "When the last team finished verifying, making the registration Approved.",
  "Bulan ini": "This month",
  "Bulan lalu": "Last month",
  "Tahun ini": "This year",
  "Semua": "All",
  "Disetujui dari": "Approved from",
  "Sampai": "To",
  "Unduh Excel": "Download Excel",
  "Tidak ada registrasi disetujui pada rentang ini ({range}).":
    "No approved registrations in this range ({range}).",
  "{n} registrasi disetujui akan diekspor ({range}).":
    "{n} approved registrations will be exported ({range}).",

  // ---------- Antrean email ----------
  "Antrean Email": "Email Queue",
  "{n} gagal": "{n} failed",
  "{n} menunggu": "{n} waiting",
  "Ada email yang berhenti dicoba setelah beberapa kali gagal — penerimanya belum menerima apa pun. Perbaiki penyebabnya, lalu kirim ulang.":
    "Some emails stopped being retried after repeated failures — their recipients have received nothing. Fix the cause, then send them again.",
  "Email berikut sedang menunggu giliran kirim. Sistem mencoba ulang sendiri.":
    "These emails are waiting their turn. The system retries them automatically.",
  "Kirim ulang": "Send again",
  "Kirim ulang {n} email gagal": "Send {n} failed emails again",
  "Gagal mengirim ulang": "Failed to send again",
  "Dimasukkan kembali ke antrean.": "Put back in the queue.",
  "percobaan {n}/{max}": "attempt {n}/{max}",
  "Berhenti dicoba — masuk antrean {at}": "Retries stopped — queued {at}",
  "Dicoba lagi {at}": "Retry at {at}",
  "Menunggu kirim": "Waiting to send",
  "Sedang dikirim": "Sending",
  "Gagal permanen": "Permanently failed",

  // ---------- Formulir registrasi ----------
  "Pendaftaran Supplier": "Supplier Registration",
  "Formulir registrasi": "Registration form",
  "← Portal Supplier": "← Supplier Portal",
  "← Kembali": "← Back",
  "Lanjut →": "Next →",
  "Kirim Pendaftaran": "Submit Registration",
  "Data Supplier": "Company Details",
  "Metode Pembayaran": "Payment Method",
  "Dokumen": "Documents",
  "Kirim": "Submit",
  "Memproses…": "Processing…",
  "Masuk…": "Signing in…",
  "Registrasi": "Registration",
  "Lanjutkan": "Continue",
  "Terima Kasih!": "Thank you!",
  "Draf tersimpan {time}": "Draft saved {time}",
  "Kosongkan Isian": "Clear the form",
  "Isian Anda dipulihkan": "Your entries were restored",
  "tersimpan otomatis {when}.": "saved automatically {when}.",
  "Berkas tidak ikut tersimpan. Buka kembali langkah Dokumen dan unggah ulang seluruh berkas sebelum mengirim — belum ada berkas yang tersimpan di sistem.":
    "Files were not saved. Return to the Documents step and re-upload every file before submitting — no file is stored in the system yet.",
  "Nomor Registrasi": "Registration Number",
  "Dokumen Terupload": "Documents Uploaded",
  "Gagal Upload": "Upload Failed",
  "Lihat Status Registrasi": "View Registration Status",

  // ---------- Riwayat perubahan ----------
  "Riwayat Perubahan": "Change History",
  "Sisa {n} data": "{n} items left",
  "Lihat riwayat": "View history",
  "Supplier": "Supplier",

  // ---------- Daftar akun ----------
  "Daftar Akun Supplier": "Create a Supplier Account",
  "Buat akun untuk mulai mengisi formulir registrasi supplier.":
    "Create an account to start filling in the supplier registration form.",
  "Nama / Nama Perusahaan": "Name / Company Name",
  "PT Contoh Sejahtera": "PT Example Company",
  "Pendaftaran gagal. Silakan coba lagi.": "Registration failed. Please try again.",
  "Masuk dengan email ini": "Sign in with this email",
  "Masukkan kode aktivasi": "Enter the activation code",
  "Sudah punya akun?": "Already have an account?",
  "Masuk di sini": "Sign in here",

  // ---------- Aktivasi ----------
  "Aktivasi Akun": "Account Activation",
  "Aktifkan Akun": "Activate Account",
  "Aktivasi gagal. Silakan coba lagi.": "Activation failed. Please try again.",
  "Kode Aktivasi": "Activation Code",
  "Kirim ulang kode dalam {n} detik": "Resend the code in {n}s",
  "Tidak menerima kode? Kirim ulang": "Didn't get the code? Send it again",
  "Kirim kode baru": "Send a new code",
  "Gagal mengirim ulang kode": "Failed to resend the code",
  "email Anda": "your email",
  "Masukkan {n} angka yang kami kirim ke {email}.": "Enter the {n} digits we sent to {email}.",
  "Kode Aktivasi ({n} angka)": "Activation Code ({n} digits)",
  "Sudah aktif?": "Already activated?",
  "Akun Anda belum aktif. Masukkan kode aktivasi dari email untuk melanjutkan.":
    "Your account isn't active yet. Enter the activation code from your email to continue.",
  "Minimal {n} karakter, mengandung huruf dan angka.":
    "At least {n} characters, containing both letters and numbers.",

  // ---------- Lupa & reset password ----------
  "Lupa Password": "Forgot Password",
  "Masukkan email Anda. Kami akan mengirim tautan untuk membuat password baru.":
    "Enter your email. We'll send you a link to create a new password.",
  "Kirim Tautan Reset": "Send Reset Link",
  "Gagal mengirim tautan reset": "Failed to send the reset link",
  "← Kembali ke halaman masuk": "← Back to sign in",
  "Buat Password Baru": "Create a New Password",
  "Masukkan password baru untuk akun Portal Supplier Anda.":
    "Enter a new password for your Supplier Portal account.",
  "Password Baru": "New Password",
  "Ulangi Password Baru": "Repeat New Password",
  "Password yang diubah adalah milik akun:": "You're changing the password for the account:",
  "Password Anda sudah diganti. Silakan masuk memakai password yang baru.":
    "Your password has been changed. Please sign in with the new one.",
  "Konfirmasi password tidak sama.": "The passwords don't match.",
  "Gagal mengatur ulang password": "Failed to reset the password",
  "Simpan Password Baru": "Save New Password",
  "Tautan Tidak Lengkap": "Incomplete Link",
  "Tautan reset password tidak berisi kode yang diperlukan.":
    "The reset link doesn't contain the required code.",
  "Silakan minta tautan baru dari halaman lupa password.":
    "Please request a new link from the forgot-password page.",
  "Minta tautan baru": "Request a new link",

  // ---------- Pilihan & wilayah ----------
  "Cari…": "Search…",
  "Tidak ditemukan": "Nothing found",
  "Lainnya… (ketik manual)": "Other… (type manually)",
  "Provinsi": "Province",
  "Kota/Kabupaten": "City / Regency",
  "Kecamatan": "District",
  "Kelurahan/Desa": "Village",
  "Pilih Provinsi": "Select a province",
  "Pilih Kota/Kabupaten": "Select a city / regency",
  "Pilih Kecamatan": "Select a district",
  "Pilih Kelurahan/Desa": "Select a village",
  "Pilih provinsi dulu": "Select a province first",
  "Pilih kota dulu": "Select a city first",
  "Pilih kecamatan dulu": "Select a district first",
  "Pilih Bank": "Select a bank",
  "Format email tidak valid": "Invalid email format",
  "Isi data yang benar": "Enter valid data",

  // ---------- Pratinjau dokumen ----------
  "Lihat isi dokumen": "View document",
  "Sembunyikan isi": "Hide document",
  "Buka di tab baru": "Open in a new tab",
  "Buka di tab baru →": "Open in a new tab →",
  "Buka gambar →": "Open image →",
  "Unduh berkas →": "Download file →",
  "Klik untuk memperbesar": "Click to enlarge",
  "Klik di luar gambar atau tekan Esc untuk menutup":
    "Click outside the image or press Esc to close",
  "Kirim data supplier ini?": "Submit this supplier's data?",
  "Kirim pendaftaran?": "Submit registration?",
  "Data akan masuk antrean verifikasi tim JNE, dan akun supplier dibuatkan bila emailnya belum terdaftar. Pastikan seluruh isian dan dokumen sudah benar.":
    "The data will enter JNE's verification queue, and a supplier account is created if the email isn't registered yet. Make sure all fields and documents are correct.",
  "Setelah dikirim, data tidak bisa diubah sampai selesai diverifikasi tim JNE. Pastikan seluruh isian dan dokumen sudah benar.":
    "Once submitted, the data can't be changed until JNE has finished verifying it. Make sure all fields and documents are correct.",
  "Ya, Kirim": "Yes, Submit",
  "Coba muat ulang": "Try again",
  "Memuat dokumen…": "Loading document…",
  "Isi tidak tampil? Gunakan \"Buka di tab baru\".": "Content not showing? Use \"Open in new tab\".",
  "(pratinjau gagal dimuat)": "(preview failed to load)",
  "(tidak bisa dipratinjau di browser)": "(cannot be previewed in the browser)",
  "Tutup ✕": "Close ✕",

  // ---------- Pesan validasi ----------
  "{label} wajib diisi": "{label} is required",
  "{label} maksimal {n} karakter": "{label} must be at most {n} characters",
  "{label} minimal {n} karakter": "{label} must be at least {n} characters",
  "{label} hanya boleh angka": "{label} may contain digits only",
  "{label} harus dipilih dari daftar": "{label} must be chosen from the list",
  "Pilih {label}": "Select {label}",

  // ---------- Label data (dikirim server) ---------- @dinamis
  //
  // Server mengirim label dalam Bahasa Indonesia; komponen melewatkannya lewat
  // t(), jadi cukup didaftarkan di sini tanpa mengubah apa pun di backend.
  //
  // Ditandai @dinamis: kalimatnya tidak pernah muncul sebagai literal di kode
  // frontend, jadi pemeriksa tidak bisa membuktikan pemakaiannya dan harus
  // berhenti melaporkannya sebagai tidak terpakai.
  "Nama Supplier": "Company Name",
  "Alamat Tambahan": "Additional Address",
  "Alamat Baru": "New Address",
  "Kantor Utama": "Main Office",
  "Kantor Penagihan": "Billing Office",
  "Kantor Pengiriman": "Shipping Office",
  "Kantor Pajak": "Tax Office",
  "Kantor Pembayaran": "Remittance Office",
  "Kantor Korespondensi": "Correspondence Office",
  "Kantor Terdaftar": "Registered Office",
  "Tipe Supplier": "Company Type",
  "Jenis Alamat": "Address Type",
  "Alamat Lengkap": "Full Address",
  "Kode Pos": "Postal Code",
  "Email Supplier": "Company Email",
  "Fax": "Fax",
  "Nama Kontak": "Contact Name",
  "Tipe Kontak": "Contact Type",
  "Email Kontak": "Contact Email",
  "Nomor Kontak 1": "Contact Number 1",
  // Label lama — masih ada di riwayat perubahan yang tercatat sebelum 2026-11-25.
  "Nomor Handphone 1": "Contact Number 1",
  "Nomor Handphone 2": "Contact Number 2",
  "Nomor Kontak 2": "Contact Number 2",
  "Tampilkan nomor": "Show number",
  "Sembunyikan nomor": "Hide number",
  "Nama sesuai NPWP": "Name as on the NPWP",
  "Alamat NPWP": "NPWP Address",
  "Sama dengan Alamat Lengkap": "Same as Full Address",
  "Otomatis mengikuti Alamat Lengkap. Klik lagi tombol ini jika ingin mengubah manual.":
    "Automatically follows Full Address. Click this button again to edit manually.",
  "NPWP 16 / NITKU": "NPWP 16 / NITKU",
  "NPWP / NITKU": "NPWP / NITKU",
  "Status PKP": "VAT (PKP) Status",
  "Bank Grup": "Bank Group",
  "Nama Bank": "Bank Name",
  "Nama Pemilik Rekening": "Account Holder Name",
  "Nomor Rekening": "Account Number",
  "Mata Uang": "Currency",
  "Kode BOQ": "BOQ Code",
  "Contact Person": "Contact Person",
  "Treasury": "Treasury",
  "Alamat": "Address",
  "Nama": "Name",
  "Nama Berkas": "File Name",
  "Diunggah": "Uploaded",
  "Berlaku Dari": "Valid From",
  "Berlaku Sampai": "Valid Until",
  "Berlaku Dari / Terbit": "Valid From / Issued",
  "Berlaku Dari wajib diisi untuk dokumen ini.": "Valid From is required for this document.",
  "Tanggal Terbit wajib diisi untuk dokumen ini.": "Issue Date is required for this document.",
  "Berlaku Sampai wajib diisi untuk dokumen ini.": "Valid Until is required for this document.",
  "Berlaku Sampai tidak boleh sebelum Berlaku Dari.": "Valid Until cannot be earlier than Valid From.",
  "Kosongkan tanggal bila dokumennya tidak punya masa berlaku.": "Leave the dates empty if the document has no validity period.",
  "Kategori Objek Pajak": "Tax Object Category",
  "Kualifikasi / Kondisi": "Qualification / Condition",
  "Jenis PPh": "Withholding Tax Type",
  "Kategori PPh": "Withholding Tax Category",
  "Dokumen Wajib": "Required Document",

  // ---------- Paket data ---------- @dinamis
  "Alamat Supplier": "Company Address",
  "Identitas Pajak": "Tax Identity",
  "Rekening Bank": "Bank Account",

  // ---------- Petunjuk pengisian ---------- @dinamis
  "Ditulis lengkap dengan jenis usahanya, mis. PT Maju Jaya.":
    "Write it in full including the business type, e.g. PT Maju Jaya.",
  "Nama jalan, nomor, RT/RW. Kelurahan dan kecamatan diisi di kolomnya sendiri.":
    "Street name, number, RT/RW. Village and district go in their own fields.",
  "Contoh: 0000000000000000 atau 0000000000000000-000000":
    "Example: 0000000000000000 or 0000000000000000-000000",
  "Ditulis persis seperti di buku tabungan.": "Write it exactly as printed in the bank book.",
  "Kosongkan bila objek pajak ini tidak terikat BOQ tertentu.":
    "Leave blank if this tax object isn't tied to a specific BOQ.",

  // ---------- Detail registrasi supplier ----------
  "Registrasi tidak ditemukan": "Registration not found",
  "Perubahan tersimpan dan masih bisa Anda ubah lagi.": "Saved. You can still change it again.",
  "Gagal menyimpan perubahan": "Failed to save the changes",
  "Registrasi berhasil dikirim. Anda akan menerima email setelah verifikasi selesai.":
    "Registration submitted. You'll receive an email once verification is complete.",
  "Gagal mengirim registrasi": "Failed to submit the registration",
  "Gagal mengirim permintaan": "Failed to submit the request",
  "Permintaan terkirim.": "Request submitted.",
  "Gagal mengunggah dokumen": "Failed to upload the document",
  "Permintaan perubahan Anda sedang menunggu keputusan tim {team}. Anda akan menerima email begitu ada hasilnya.":
    "Your change request is awaiting a decision from the {team} team. You'll receive an email as soon as there's an outcome.",
  "Semua data Anda sudah diverifikasi dan disetujui. Bila ada yang perlu diperbarui, ajukan permintaan perubahan.":
    "All your data has been verified and approved. If something needs updating, submit a change request.",
  "Registrasi Anda sedang diverifikasi. Anda akan menerima email begitu proses selesai.":
    "Your registration is being verified. You'll receive an email once the process is done.",
  "Ada {n} data yang perlu Anda periksa. Kolom isiannya ada langsung di baris datanya.":
    "{n} items need your attention. The input fields are right on the affected rows.",
  "Registrasi ini belum dikirim. Lengkapi data lalu kirim untuk diverifikasi.":
    "This registration hasn't been submitted. Complete the data, then submit it for verification.",
  "Alasan yang Anda tulis:": "The reason you wrote:",
  "Belum ada isi yang berbeda dari data sekarang": "Nothing differs from your current data yet",
  "Masih ada cluster yang belum diberi alasan": "Some clusters still have no reason",
  "Ajukan {n} Perubahan": "Submit {n} Changes",
  "{n} data belum diperiksa": "{n} items not yet checked",
  "{n} perubahan belum disimpan": "{n} changes not yet saved",
  "Semua data sudah diperiksa": "All data has been checked",
  "Simpan Perubahan": "Save Changes",
  "Periksa dulu seluruh data yang terbuka": "Check every open item first",
  "Kirim untuk Verifikasi": "Submit for Verification",
  "Kirim Ulang Registrasi": "Resubmit Registration",
  "Data yang sudah disetujui tidak bisa diubah langsung — tim {team} yang memutuskan.":
    "Approved data can't be changed directly — the {team} team decides.",
  "Pilih Data yang Ingin Diubah": "Choose What to Change",
  "Kirim untuk verifikasi?": "Submit for verification?",
  "Kirim ulang registrasi?": "Resubmit registration?",
  "Ada {n} perubahan yang belum disimpan. Perubahan itu akan disimpan lebih dulu, lalu registrasi Anda dikirim ke tim JNE untuk diverifikasi.":
    "You have {n} unsaved changes. They'll be saved first, then your registration goes to the JNE teams for verification.",
  "Setelah dikirim, data tidak bisa diubah lagi sampai ada hasil verifikasi.":
    "Once submitted, the data can't be changed until verification returns a result.",
  "Simpan & Kirim": "Save & Submit",
  "Periksa Lagi": "Review Again",
  "Kirim permintaan perubahan?": "Submit the change request?",
  "{n} perubahan dalam {groups} cluster akan diajukan ke tim {team}, lengkap dengan isi baru dan alasan masing-masing.":
    "{n} changes across {groups} clusters will be submitted to the {team} team, each with its new value and reason.",
  "Data Anda yang sekarang tetap berlaku sampai Procurement menyetujui. Setelah disetujui, perubahannya langsung diterapkan dan diverifikasi tim pemilik data.":
    "Your current data stays in effect until Procurement approves. Once approved, the changes apply immediately and are verified by the owning team.",
  "Kirim Permintaan": "Submit Request",
  "← Kembali ke Portal Supplier": "← Back to the Supplier Portal",
  "Sudah Anda tinjau": "Reviewed by you",
  // Unggah ulang berkas saat perbaikan (uji 2026-12)
  "Berkas yang wajib diunggah ulang": "Documents that must be re-uploaded",
  "Data di bawah ini tercetak di berkasnya, jadi berkasnya wajib diunggah ulang — juga bila isinya sama. Tanpa itu registrasi tidak bisa dikirim ulang.":
    "The data below is printed on these documents, so they must be re-uploaded — even if their content is the same. Without them the registration cannot be resubmitted.",
  "Wajib diunggah ulang": "Must be re-uploaded",
  "Sudah diunggah ulang": "Re-uploaded",
  "Dinyatakan sesuai": "Declared correct",
  "Siap diunggah": "Ready to upload",
  "Karena {fields} ditolak verifikator.": "Because {fields} was rejected by the reviewer.",
  "Unggah berkas terbarunya — juga bila isinya sama.": "Upload the latest file — even if its content is the same.",
  "Unggah berkas terbarunya. Bila berkas yang ada sudah benar, tekan \"Berkas lama sudah sesuai\" — verifikator akan melihat pernyataan Anda.":
    "Upload the latest file. If the existing file is already correct, press \"Existing file is correct\" — the reviewer will see your statement.",
  "Anda menyatakan berkas lama sudah sesuai. Verifikator akan memeriksanya lagi; Anda tetap bisa mengunggah berkas baru di bawah.":
    "You declared the existing file correct. The reviewer will check it again; you can still upload a new file below.",
  "Berkas lama sudah sesuai": "Existing file is correct",
  "Tanpa mengunggah ulang. Pernyataan ini dicatat.": "Without re-uploading. This statement is recorded.",
  "Dicatat: berkas lama dinyatakan sudah sesuai.": "Recorded: the existing file was declared correct.",
  "Ikut terkirim saat Anda menekan Simpan atau Kirim:": "Will be sent when you press Save or Submit:",
  "Unggah di baris dokumennya ↓": "Upload it in the document's row ↓",
  "{n} berkas terunggah.": "{n} file(s) uploaded.",
  "Tinggalkan halaman ini?": "Leave this page?",
  "NPWP: nomor kartu ({a}) tidak sama dengan NPWP 16 Digit ({b}).":
    "NPWP: the card number ({a}) does not match the 16-digit NPWP ({b}).",
  "Ada isian atau berkas yang belum disimpan. Bila halaman ini ditinggalkan, semuanya hilang dan harus diisi ulang.":
    "There are entries or files that have not been saved. If you leave this page, they will be lost and must be filled in again.",
  "Tinggalkan": "Leave",
  "Tetap di sini": "Stay here",
  "Belum Anda tinjau": "Not yet reviewed by you",
  "Ikut terbuka": "Opened along with it",
  "Catatan verifikator:": "Reviewer's note:",
  "Ikut terbuka bersama {block} karena isinya saling terkait — harus diperiksa bersama supaya datanya tidak bertentangan.":
    "Opened along with {block} because these values are related — they must be reviewed together so the data doesn't contradict itself.",
  "Dipilih bersama wilayah di atas.": "Selected together with the region above.",
  "mis. Kantor pindah sejak 1 Oktober 2026": "e.g. Office relocated as of 1 October 2026",
  "Tandai sudah sesuai": "Mark as correct",
  "Kolom ini tidak termasuk yang perlu diperbaiki":
    "This field is not among the ones that need fixing",
  "Isinya sudah benar — tandai sudah Anda tinjau tanpa mengubah apa pun":
    "The value is already correct — mark it reviewed without changing anything",
  "Otomatis": "Automatic",
  "Menunggu keputusan perubahan": "Awaiting change decision",
  "Belum dicek": "Not checked",
  "Akan diajukan:": "To be submitted:",
  "Berkas lama tetap berlaku sampai permintaan Anda disetujui.":
    "The old file stays in effect until your request is approved.",
  "Data ini dihitung otomatis. Perbaiki data sumbernya, nilainya ikut menyesuaikan.":
    "This value is computed automatically. Fix the source data and it follows.",
  "File pengganti": "Replacement file",
  "Nomor dokumen": "Document number",
  "Mengunggah…": "Uploading…",

  // ---------- Formulir registrasi: judul langkah ----------
  "1. Data Supplier": "1. Company Details",
  "2. Contact Person": "2. Contact Person",
  "3. Nama & Identitas Pajak": "3. Tax Name & Category",
  "4. Data Bank": "4. Payment Method",
  "5. Upload Document": "5. Documents to Upload",
  "6. Ringkasan & Kirim": "6. Summary & Submit",

  // ---------- Formulir registrasi: label & pilihan ----------
  "Jenis Usaha & Nama Supplier": "Business Type & Company Name",
  "Jenis Usaha": "Business type",
  "Jenis usaha": "Business type",
  "Nama Supplier — mis. Maju Jaya Logistik": "Company name — e.g. Maju Jaya Logistik",
  "Pilih Tipe Supplier": "Select a company type",
  "Pilih Jenis Alamat": "Select an address type",
  "Kantor Pusat": "Head Office",
  "Personal": "Personal",
  "Jl. Gatot Subroto No. 88, RT/RW, Kelurahan, Kecamatan":
    "88 Gatot Subroto St., RT/RW, Village, District",
  "Ketik kota/kabupaten": "Type the city / regency",
  "Ketik kecamatan": "Type the district",
  "Ketik kelurahan/desa": "Type the village",
  "Pilih kota/kabupaten dulu": "Select a city / regency first",
  "mis. 12930": "e.g. 12930",
  "nama@supplier.co.id": "name@supplier.com",
  "Kontak Utama": "Primary Contact",
  "Kontak Kedua": "Second Contact",
  "Kontak Ketiga": "Third Contact",
  "Tipe Kontak Utama": "Primary Contact Type",
  "Pilih tipe kontak": "Select a contact type",
  "Nama orang atau contact person": "A person's name or contact person",
  "Departemen": "Department",
  "Kategori Bisnis": "Business Category",
  "Pilih Kategori Bisnis": "Select a business category",
  "Web": "Website",
  "mis. www.supplier.co.id": "e.g. www.supplier.co.id",
  "Jabatan": "Job Title",
  "mis. 081234567890": "e.g. 081234567890",
  "Opsional": "Optional",
  "Apakah ada kontak kedua?": "Is there a second contact?",
  "Apakah ada kontak ketiga?": "Is there a third contact?",
  "Iya": "Yes",
  "Tidak": "No",
  "Utama": "Primary",
  "Pilih Status PKP": "Select a VAT (PKP) status",
  "Kategori & Jenis Transaksi Pajak": "Tax Category & Rate",
  "Jenis Transaksi Pajak": "Transaction Type",
  "Pilih bila supplier punya salah satu surat berikut. Dokumennya wajib dilampirkan — tanpa itu tarif yang berlaku tetap tarif umum.":
    "Pick one if the supplier holds any of the letters below. The document is mandatory — without it the normal rate applies.",
  "SKB — Surat Keterangan Bebas, membebaskan supplier dari pemotongan PPh untuk transaksi tertentu.":
    "SKB — a Tax Exemption Certificate, releasing the supplier from PPh withholding on certain transactions.",
  "SKET — Surat Keterangan dari KPP untuk supplier UMKM, menurunkan tarif menjadi PPh final 0,5%.":
    "SKET — a letter from the tax office for small businesses, lowering the rate to a final 0.5% PPh.",
  "Bukti setor PPh 0,5% atau surat pernyataan royalti, sesuai keadaan supplier.":
    "Proof of 0.5% PPh payment or a royalty declaration, depending on the supplier's situation.",
  "Pilih Subjek Pajak Supplier dan Jenis Transaksi Pajak yang sesuai — Tarif & kategori PPh akan terisi otomatis. Klik":
    "Pick the supplier tax subject and transaction type — the rate and PPh category fill in automatically. Click",
  "Objek Pajak Supplier": "Supplier Tax Object",
  "Subjek Pajak Supplier": "Company Tax Category",
  "Pilih kategori": "Select a category",
  "Kategori": "Category",
  "Kode Bukti Potong Pajak / Kode Pajak BOQ": "Withholding Slip Tax Code / BOQ Tax Code",
  "Tarif PPh": "Withholding Tax Rate",
  "Tarif & kategori PPh akan muncul otomatis setelah pilihan di atas lengkap.":
    "The rate and tax category appear automatically once the selections above are complete.",
  "Tambah Jenis Transaksi": "Add Tax Object",
  "Hapus objek pajak": "Remove tax object",
  "Pilih Metode Pembayaran": "Select a payment method",
  "Transfer Bank": "Bank Transfer",
  "Nomor Rekening Bank": "Bank Account Number",
  "Sesuai buku tabungan": "As printed in the bank book",
  "Nama Bank (otomatis)": "Bank Name (automatic)",
  "Nomor Dokumen": "Document Number",
  "Nomor Surat": "Letter Number",
  "Nomor Surat (bila ada)": "Letter Number (if any)",
  "Nomor Surat Keterangan": "Statement Letter Number",
  "Nomor Sertifikat / Nomor Registrasi": "Certificate / Registration Number",
  "Nomor Akta / SK Kemenkumham": "Deed / Ministry Decree Number",
  "Nomor SKB": "SKB Number",
  "Nomor NPWP": "NPWP Number",
  "Nomor sertifikat SBU": "SBU certificate number",
  "Nomor surat PKS / Penawaran Harga": "PKS / Price Quotation letter number",
  "Nomor surat keterangan Non PKP": "Non-PKP statement letter number",
  "Surat Pengukuhan PKP (SPPKP)": "PKP Confirmation Letter (SPPKP)",
  "Nomor surat pengukuhan PKP": "PKP confirmation letter number",
  "Opsional bila vendor tidak memberi nomor surat":
    "Optional if the vendor doesn't provide a letter number",
  "16 digit alfanumerik": "16 alphanumeric digits",
  "1234567890": "1234567890",
  "NTPN / NTPB": "NTPN / NTPB",
  "SKB-xxx/...": "SKB-xxx/...",
  "KET-xxx/KPP...": "KET-xxx/KPP...",
  "mis. No. Akta ... / AHU-XXXXX...": "e.g. Deed No. ... / AHU-XXXXX...",
  "Wajib": "Required",
  "Jenis Surat": "Letter Type",
  "Pilih jenis surat": "Select a letter type",
  "Apakah ada surat kedua ({doc})?": "Is there a second letter ({doc})?",
  "Nomor Surat ({doc})": "Letter Number ({doc})",
  "Berkas ({doc})": "File ({doc})",
  "Surat untuk {objek}.": "Letter for {objek}.",
  "Setiap objek pajak wajib melampirkan Surat PKS atau Surat Penawaran Harga — salah satu atau keduanya.":
    "Every tax object must include a PKS Letter or a Price Quotation — either one, or both.",
  "Dokumen wajib:": "Required documents:",
  "wajib diupload": "must be uploaded",
  "Periksa kembali data berikut sebelum mengirim.": "Check the following before submitting.",
  "Belum diisi": "Not filled in",
  "Belum lengkap": "Incomplete",
  "Belum ada dokumen dilampirkan.": "No documents attached yet.",
  "Nama tersimpan:": "Stored name:",
  "Terisi otomatis dari": "Filled automatically from",
  "Otomatis dari data yang sudah diisi sebelumnya & tidak bisa diubah di sini.":
    "Taken from data entered earlier and not editable here.",
  "— pilih —": "— select —",
  "← pilih dari daftar": "← choose from the list",
  "Memuat referensi PPh…": "Loading tax references…",
  "Pendaftaran Anda sudah masuk antrean verifikasi. Hasilnya akan dikirim ke email Anda.":
    "Your registration is in the verification queue. The outcome will be emailed to you.",
  "Data Anda tersimpan, tetapi belum berhasil dikirim untuk verifikasi. Buka Portal Supplier untuk mengirimnya.":
    "Your data is saved but wasn't submitted for verification. Open the Supplier Portal to submit it.",

  // ---------- Formulir registrasi: pesan kesalahan ----------
  "Gagal memuat referensi PPh. Pastikan backend berjalan.":
    "Failed to load tax references. Check that the backend is running.",
  "Gagal memuat data Provinsi.": "Failed to load province data.",
  "Gagal memuat data Kota/Kabupaten.": "Failed to load city/regency data.",
  "Gagal memuat data Kecamatan.": "Failed to load district data.",
  "Gagal memuat data Kelurahan/Desa.": "Failed to load village data.",
  "Gagal menyimpan": "Failed to save",
  "{label} wajib dipilih.": "{label} must be selected.",
  "{label} wajib diisi.": "{label} is required.",
  "Jenis Usaha Supplier wajib dipilih.": "Business Type must be selected.",
  "Tipe{suffix} wajib dipilih.": "Type{suffix} must be selected.",
  "Nomor Kontak 1{suffix} wajib diisi.": "Contact Number 1{suffix} is required.",
  "kontak utama": "primary contact",
  "kontak #{n}": "contact #{n}",
  "Objek Pajak #{n} belum lengkap (pilih kategori & objek pajak).":
    "Tax Object #{n} is incomplete (choose a category and tax object).",
  "Kategori Pajak baris {n} belum lengkap.": "The tax category on row {n} is incomplete.",
  "Dokumen \"{doc}\" wajib diupload.": "The \"{doc}\" document must be uploaded.",
  "Dokumen \"{doc}\" wajib mengisi Tanggal Berakhir/Berlaku Sampai.":
    "The \"{doc}\" document needs an expiry / valid-until date.",
  "Dokumen \"{doc}\" wajib mengisi Berlaku Dari.": "The \"{doc}\" document needs a valid-from date.",
  "Dokumen \"{doc}\" wajib mengisi Tanggal Terbit.": "The \"{doc}\" document needs an issue date.",
  "Dokumen \"{doc}\": Berlaku Sampai tidak boleh sebelum Berlaku Dari.":
    "The \"{doc}\" document: valid-until cannot be before valid-from.",
  "{label} untuk dokumen \"{doc}\" wajib diisi.": "{label} for the \"{doc}\" document is required.",
  "Surat kedua ({doc}) untuk {objek} belum diupload.":
    "The second letter ({doc}) for {objek} hasn't been uploaded.",
  "Nomor Surat ({doc}) untuk {objek} wajib diisi.":
    "The letter number ({doc}) for {objek} is required.",
  "Tanggal Terbit ({doc}) untuk {objek} wajib diisi.":
    "The issue date ({doc}) for {objek} is required.",
  "Objek Pajak #{n} (BOQ {boq})": "Tax Object #{n} (BOQ {boq})",

  // ---------- Nilai pilihan ---------- @dinamis
  "Corporate": "Corporate",
  "Individual": "Individual",
  "Badan": "Corporate entity",
  "Orang Pribadi": "Individual person",
  "PKP": "PKP (VAT-registered)",
  "Non-PKP": "Non-PKP",
  "Finance": "Finance",
  "Sales": "Sales",
  "Legal": "Legal",
  "Operational": "Operational",
  "Marketing": "Marketing",
  "Director": "Director",
  "Surat PKS": "PKS Letter",
  "Surat Penawaran Harga": "Price Quotation",
  "NPWP": "NPWP",
  "KTP": "ID Card (KTP)",
  "NIB": "Business ID (NIB)",
  "Akta Pendirian": "Deed of Establishment",
  "Surat Pernyataan Rekening dari Bank (Bermaterai)": "Bank Account Statement Letter (with duty stamp)",
  "Buku Rekening / Rekening Koran": "Bank Book / Statement",
  "Surat pernyataan/keterangan rekening yang diterbitkan bank untuk {rekening}, atas nama pemilik rekening, dan bermaterai.":
    "Account statement/reference letter issued by the bank for {rekening}, in the account holder's name, with a duty stamp (meterai).",
  "Surat Keterangan Non PKP": "Non-PKP Statement Letter",
  "Sertifikat Badan Usaha / Kompetensi Kerja (SBU)":
    "Business Entity / Competency Certificate (SBU)",
  "SKET Legalisir KPP": "SKET (KPP-certified)",
  "Bukti Setor PPh 0,5%": "0.5% Withholding Tax Payment Receipt",
  "SKB PPh 23 (Legalisir KPP)": "Article 23 Withholding Exemption (KPP-certified)",
  "Surat Pernyataan Software License": "Software Licence Declaration",
  ": 3 huruf pertama bank": ": the first 3 letters of the bank",
  "5. Dokumen": "5. Documents",
  "Pilih Kategori Pajak Supplier dan Kategori Objek Pajak yang sesuai — Tarif & kategori PPh akan terisi otomatis. Klik":
    "Choose the Company Tax Category and Tax Object Category that apply — the rate and tax category fill in automatically. Click",
  "bila supplier memiliki lebih dari satu objek pajak.":
    "if the company has more than one tax object.",
  "Surat PKS / Surat Penawaran Harga": "PKS Letter / Price Quotation",

  // ---------- Bentuk badan usaha & nomor identitas ---------- @dinamis
  //
  // Bentuk badan usaha Indonesia (PT, CV, UD, …) tidak diterjemahkan: keduanya
  // adalah nama badan hukum, bukan kata benda biasa, dan "PT" tetap "PT" pada
  // dokumen resmi berbahasa Inggris sekalipun.
  "PT": "PT",
  "CV": "CV",
  "UD": "UD",
  "Firma": "Firma",
  "Koperasi": "Koperasi (Cooperative)",
  "Yayasan": "Yayasan (Foundation)",
  "Perorangan": "Sole proprietor",
  "PO": "PO",
  "NIK (Nomor Induk Kependudukan)": "NIK (National Identity Number)",
  "Nomor Induk Berusaha (NIB)": "Business Identification Number (NIB)",
  "13 digit": "13 digits",
  "16 digit": "16 digits",

  // ---------- Judul kelompok & label dari review.Fields ---------- @dinamis
  "Pajak": "Taxation",
  "Pembayaran & Bank": "Payment & Bank",
  "Dokumen Perpajakan": "Tax Documents",
  "Dokumen Bank": "Bank Documents",
  "Dokumen Identitas & Legalitas": "Identity & Legal Documents",
  "Record Type": "Record Type",
  "Nama NPWP": "NPWP Name",
  "Vendor Tax Category": "Vendor Tax Category",
  "Kontak #{n}": "Contact #{n}",
  "Kontak #{n} (utama)": "Contact #{n} (primary)",
  "Objek Pajak #{n}": "Tax Object #{n}",
  "Objek Pajak #{n} · BOQ {boq}": "Tax Object #{n} · BOQ {boq}",
  "Tarif": "Rate",
  "Dirangkum otomatis dari objek pajak yang dipilih supplier.":
    "Summarised automatically from the tax objects the supplier selected.",
  "Disusun otomatis dari Bank Grup dan 5 digit terakhir nomor rekening.":
    "Composed automatically from the Bank Group and the last 5 digits of the account number.",

  // ---------- Nilai tersimpan yang muncul sebagai isi field ---------- @dinamis
  //
  // Nilai field dilewatkan lewat t() juga. Sebagian memang pilihan tetap dan
  // pantas diterjemahkan; sisanya isian bebas seperti alamat, dan itu otomatis
  // tampil apa adanya karena tidak ada di kamus.
  "Head Office": "Head Office",
  "Bank Transfer": "Bank Transfer",
  "IDR": "IDR",
  "(kosong)": "(empty)",
  "revisi {n}": "revision {n}",

  // ---------- Peristiwa riwayat perubahan ---------- @dinamis
  "Registrasi dikirim untuk diverifikasi": "Registration submitted for verification",
  "Dikirim ulang untuk diverifikasi": "Resubmitted for verification",
  "Dikembalikan untuk diperbaiki": "Returned for corrections",
  "Registrasi disetujui": "Registration approved",
  "Permintaan ubah data diajukan": "Change request submitted",
  "Permintaan ubah data disetujui": "Change request approved",
  "Permintaan ubah data ditolak": "Change request rejected",

  // ---------- Permintaan ubah & filter tanggal ----------
  "Menunggu Persetujuan Perubahan": "Change Awaiting Approval",
  "Permintaan Ubah": "Change Requests",
  "menunggu Procurement": "awaiting Procurement",
  "Saring berdasarkan rentang tanggal": "Filter by date range",
  "Tanggal masuk": "Date submitted",
  "7 hari terakhir": "Last 7 days",
  "Dari": "From",
  "Selesai": "Done",
  // ---------- Nama kontak dipecah ----------
  "Nama Depan": "First Name",
  "Nama Belakang": "Last Name",
  "Budi": "John",
  "Santoso": "Smith",
  "Kosongkan bila hanya punya satu nama": "Leave blank if they have only one name",
  "Nama depan{suffix} wajib diisi.": "First name{suffix} is required.",

  // ---------- Desain baru: beranda, autentikasi, dashboard ----------
  // ---------- Beranda ----------
  "Lengkapi data perusahaan dan dokumen Anda, lalu pantau proses verifikasi supplier JNE sampai selesai — semuanya di satu halaman.":
    "Complete your company data and documents, then track your JNE supplier verification through to the end — all in one place.",

  // ---------- Panel brand halaman autentikasi ----------


  "Aktivasi akun": "Activate account",


  // ---------- Dashboard internal ----------
  "Verifikasi Registrasi": "Registration Review",
  "Semua registrasi yang masuk": "Every registration received",
  "Tim {team}": "{team} team",
  "Sistem": "System",
  "Antrean email bersih — tidak ada yang gagal atau menunggu kirim.":
    "Email queue is clear — nothing failed, nothing waiting to send.",
  "Antrean email hanya dapat dilihat dengan akun admin.":
    "The email queue is visible to admin accounts only.",

  "Menunggu bagian {team}": "Waiting on {team}",
  "Menunggu verifikasi": "Awaiting verification",
  "Tim Anda": "Your team",
  "registrasi": "registrations",
  "Tampilan": "View",
  "Pilih daftar yang ditampilkan": "Choose which list is shown",

  "Permintaan ubah": "Change requests",
  "Dari supplier": "From supplier",
  "Edit internal": "Internal edits",
  "Menunggu supplier": "Waiting on supplier",
  "Registrasi yang menunggu diverifikasi tim JNE.": "Registrations waiting for JNE verification.",
  "Bagian tim Anda sudah selesai, tim lain masih memeriksa.":
    "Your team's part is done; other teams are still reviewing.",
  "Ada data yang ditolak — registrasi dikembalikan dan supplier sedang memperbaikinya.":
    "Some data was rejected — the registration is back with the supplier for fixes.",
  "Sudah disetujui ketiga tim.": "Approved by all three teams.",
  "Seluruh registrasi, apa pun statusnya.": "Every registration, whatever its status.",
  "Supplier minta mengubah data yang sudah disetujui; menunggu keputusan.":
    "The supplier asked to change approved data; awaiting a decision.",
  "Edit dari PIC yang menunggu persetujuan Head Department.":
    "Edits by a PIC awaiting Head Department approval.",

  "Antrean saya": "My queue",
  "Sudah diverifikasi": "Verified",
  "Belum ada registrasi yang sudah diverifikasi tim Anda.":
    "No registrations verified by your team yet.",
  "Semua registrasi": "All registrations",
  "Cari vendor / no. registrasi…": "Search vendor / registration no…",

  "Posisi verifikasi": "Review position",
  "hari ini": "today",
  "{n} hari": "{n} days",

  // Kolom Aging: umur antrean untuk yang masih diverifikasi, sisa masa berlaku
  // untuk yang sudah disetujui. Lihat lib/aging.ts.
  "Aging": "Aging",
  "Umur antrean, atau sisa masa berlaku supplier": "Time in queue, or supplier validity remaining",
  "Masa berlaku": "Validity",
  "Kedaluwarsa": "Expired",
  "Belum diatur": "Not set",
  "Klik untuk menetapkan masa berlaku supplier ini": "Click to set this supplier's validity period",
  "Masa Berlaku Supplier": "Supplier Validity",
  "Belum ditetapkan.": "Not set yet.",
  "Atau pilih tanggal berakhir": "Or pick an end date",
  "Kedaluwarsa {n} hari": "Expired {n} days ago",
  "Hapus": "Remove",
  "Berlaku sampai {tanggal}": "Valid until {tanggal}",
  "berakhir hari ini": "ends today",
  "lewat {n} hari": "{n} days past",
  "{n} hari lagi": "{n} days left",
  "· perbaikan ke-{n}": "· revision {n}",
  "· Anda": "· you",
  "belum diperiksa": "not reviewed yet",
  "Tidak ada yang menunggu Anda. Antrean bersih.": "Nothing is waiting on you. Queue is clear.",

  // ---------- Dipulihkan: registrasi, rekening, dokumen, permintaan ubah ----------
  "Negara": "Country",
  "Negara Bank": "Bank Country",
  "Pilih Negara": "Select a country",
  "Pilih Negara Bank": "Select a bank country",
  "Pilih Mata Uang": "Select a currency",
  "State / Province": "State / Province",
  "City": "City",
  "District / Area": "District / Area",
  "Sub-district / Locality": "Sub-district / Locality",
  "mis. Central Region": "e.g. Central Region",
  "mis. Singapore": "e.g. Singapore",
  "mis. Downtown Core": "e.g. Downtown Core",
  "mis. 048623": "e.g. 048623",
  "mis. DBS Bank Ltd": "e.g. DBS Bank Ltd",
  "mis. SG12DBSS1234567890": "e.g. SG12DBSS1234567890",
  "Rekening": "Bank Account",
  "Rekening Utama": "Primary Account",
  "Rekening #{n}": "Account #{n}",
  "Rekening #{n} (utama)": "Account #{n} (primary)",
  "(rekening #{n})": "(account #{n})",
  "Tambah Rekening": "Add Account",
  "Hapus rekening": "Remove account",
  "Rekening {no} diisi lebih dari sekali.": "Account {no} was entered more than once.",
  "Bukti kepemilikan {rekening}.": "Proof of ownership for {rekening}.",
  "NPWP 16 Digit": "NPWP (16 digits)",
  "NITKU": "NITKU",
  "22 digit, nomor identitas tempat kegiatan usaha.":
    "22 digits, the identity number of the place of business.",
  "Tax Identification Number (TIN)": "Tax Identification Number (TIN)",
  "Nomor pajak dari negara supplier": "Tax number issued by the supplier's country",
  "Nama sesuai TIN": "Name as shown on the TIN",
  "Alamat Terdaftar": "Registered Address",
  "{n} dari {total} digit.": "{n} of {total} digits.",
  "{label} harus tepat {n} digit.": "{label} must be exactly {n} digits.",
  "Sertifikat Khusus": "Special Provision",
  "Tidak ada — tarif normal": "None — standard rate",
  "dari Sertifikat Khusus (tarif umum {rate})":
    "from the special provision (standard rate {rate})",
  "Dokumen Sertifikat Khusus:": "Special provision document:",
  "mis. {kode}": "e.g. {kode}",
  "Sesuai kode bukti potong yang dimiliki supplier.": "The withholding slip code the supplier uses.",
  "Sesuai kode bukti potong yang dimiliki supplier. Contoh untuk objek pajak ini: {kode}.":
    "The withholding slip code the supplier uses. Example for this tax object: {kode}.",
  "Swift Code": "SWIFT Code",
  "Cabang Bank": "Bank Branch",
  "mis. CENAIDJA": "e.g. CENAIDJA",
  "Kode SWIFT/BIC bank, 8 atau 11 karakter: 4 huruf kode bank + 2 huruf kode negara + 2 karakter lokasi (+ 3 karakter cabang, opsional). Tertera di buku rekening atau situs bank.":
    "The bank's SWIFT/BIC code, 8 or 11 characters: 4-letter bank code + 2-letter country code + 2-character location (+ optional 3-character branch). Shown in the passbook or on the bank's website.",
  "{label} harus 8 atau 11 karakter, sekarang {n} karakter (mis. CENAIDJA atau CENAIDJAXXX).":
    "{label} must be 8 or 11 characters, currently {n} (e.g. CENAIDJA or CENAIDJAXXX).",
  "{label}: 6 karakter pertama harus huruf — 4 huruf kode bank + 2 huruf kode negara (mis. CENA + ID). Angka hanya boleh mulai karakter ke-7.":
    "{label}: the first 6 characters must be letters — 4-letter bank code + 2-letter country code (e.g. CENA + ID). Digits are only allowed from the 7th character.",
  "{label} untuk Objek Pajak #{n} wajib diisi.": "{label} for Tax Object #{n} is required.",
  "Mengikuti Objek Pajak #1 — satu supplier hanya punya satu kategori pajak.":
    "Follows Tax Object #1 — a supplier has only one tax category.",
  "Berlaku untuk seluruh {n} objek pajak. Menggantinya mengosongkan pilihan objek di bawahnya.":
    "Applies to all {n} tax objects. Changing it clears the object selections below.",
  "Untuk transaksi jasa, pilih \"Honorarium, Komisi, atau Pembayaran Lain Sebagai Imbalan Sehubungan dengan Jasa Orang Pribadi Bukan Pegawai\".":
    "For service transactions, choose \"Honorarium, Commission, or Other Payment as Remuneration for Services of a Non-Employee Individual\".",
  "{objek} wajib melampirkan Surat PKS atau Surat Penawaran Harga.":
    "{objek} must include either a PKS Letter or a Price Quotation.",
  "Berkas": "File",
  "Terpilih": "Selected",
  "Tanggal Terbit": "Issue Date",
  "Tanggal Terbit ({doc})": "Issue Date ({doc})",
  "Terlampir": "Attached",
  "berlaku s.d. {tgl}": "valid until {tgl}",
  "Buka ukuran penuh": "Open full size",
  "Boleh dilewati bila Anda tidak memilikinya.": "Can be skipped if you don't have one.",
  "Dokumen bertanda": "Documents marked",
  "harus diunggah; yang bertanda Opsional boleh dilewati. Daftarnya menyesuaikan otomatis dengan Tipe Supplier, Kategori Pajak, Status PKP, negara supplier, dan Sertifikat Khusus yang Anda pilih. Format file: PDF, DOC, DOCX, JPG, JPEG, PNG (maks. 10 MB).":
    "must be uploaded; those marked Optional may be skipped. The list adjusts automatically to your Supplier Type, Tax Category, PKP Status, country, and the special provision you select. File formats: PDF, DOC, DOCX, JPG, JPEG, PNG (max 10 MB).",
  "KTP PIC atau Direksi yang menandatangani atas nama perusahaan — bukan KTP perusahaan.":
    "ID card of the PIC or director signing on the company's behalf — not a company ID.",
  "KTP pemilik usaha, yaitu orang yang namanya terdaftar sebagai supplier.":
    "ID card of the business owner, the person registered as the supplier.",
  "Belum diisi — opsional": "Not filled in — optional",
  "Belum diunggah — opsional": "Not uploaded — optional",
  "Dokumen ini tidak wajib dan belum pernah diunggah. Centang bila ingin melampirkannya sekarang.":
    "This document is not required and has never been uploaded. Tick it if you want to attach it now.",
  "Wajib diunggah": "Upload required",
  "Perubahan yang Anda ajukan mewajibkan dokumen ini. Lampirkan berkasnya supaya permintaan bisa dikirim.":
    "The change you are requesting makes this document mandatory. Attach the file so the request can be sent.",
  "Rekening baru": "New bank account",
  "Ada dokumen baru yang berkasnya belum dilampirkan": "A new document has no file attached yet",
  "Dokumen Perpajakan Luar Negeri": "Foreign Tax Documents",
  "Form DGT": "Form DGT",
  "SKD / Certificate of Residence (COR)": "SKD / Certificate of Residence (COR)",
  "Apakah supplier memiliki Form DGT?": "Does the supplier have a Form DGT?",
  "Apakah supplier memiliki SKD / Certificate of Residence (COR)?":
    "Does the supplier have an SKD / Certificate of Residence (COR)?",
  "Jawab dulu: apakah supplier memiliki Form DGT?":
    "Please answer first: does the supplier have a Form DGT?",
  "Jawab dulu: apakah supplier memiliki SKD / Certificate of Residence (COR)?":
    "Please answer first: does the supplier have an SKD / Certificate of Residence (COR)?",
  "Berkasnya wajib diunggah di langkah Dokumen.":
    "The file must be uploaded in the Documents step.",
  "Tanpa Form DGT dan SKD/COR yang sah, pemotongan mengikuti tarif umum PPh Pasal 26 sebesar 20%. Keduanya adalah jalan menurunkan tarif itu mengikuti tax treaty negara Anda — bukan syarat pendaftaran.":
    "Without a valid Form DGT and SKD/COR, withholding follows the standard Article 26 rate of 20%. Both are the way to lower that rate under your country's tax treaty — they are not a registration requirement.",
  "Ada": "Yes",
  "Tidak ada": "No",
  "Pilih data": "Select data",
  "Isi nilai baru": "Enter new values",
  "Tulis alasan": "Write a reason",
  "{n} dipilih": "{n} selected",
  "{n} berubah": "{n} changed",
  "{done}/{total} data": "{done}/{total} packages",
  "Centang kotak di kiri data yang ingin diubah.":
    "Tick the box to the left of the data you want to change.",
  "Kotak isian muncul di baris yang dicentang; anggota cluster lain tekan Ubah data ini.":
    "The input box appears on the row you ticked; for other cluster members, press Change this item.",
  "Satu alasan per cluster, di bawah anggota terakhirnya.":
    "One reason per cluster, below its last member.",
  "Centang dulu data yang ingin diubah": "Tick the data you want to change first",
  "Mode ajukan perubahan. Data yang bisa diubah punya kotak centang di sebelah kirinya; ikuti tiga langkah di bilah bawah.":
    "Change-request mode. Changeable data has a checkbox on its left; follow the three steps in the bar below.",
  "Perubahan belum berlaku sampai Procurement menyetujui — data yang sekarang tetap dipakai selama menunggu.":
    "Changes don't take effect until Procurement approves — your current data stays in use until then.",
  "Cluster": "Cluster",
  "Alasan terisi": "Reason filled",
  "Alasan wajib": "Reason required",
  "Isi baru terisi": "New value entered",
  "Menunggu diisi": "Awaiting input",
  "Kenapa data ini perlu diubah?": "Why does this need to change?",
  "Kenapa data ini perlu ditambahkan?": "Why does this need to be added?",
  "Kenapa dokumen ini ditambahkan?": "Why is this document being added?",
  "mis. Ada PIC penagihan baru": "e.g. There is a new billing contact",
  "mis. Pembayaran dipindah ke rekening baru": "e.g. Payments are moving to a new account",
  "mis. Melengkapi dokumen yang belum pernah diunggah": "e.g. Completing a document that was never uploaded",
  "Perubahan ini wajib disertai unggah ulang {docs}.": "This change requires re-uploading {docs}.",
  "Unggah berkas terbarunya di baris dokumen yang ditandai Wajib — juga bila berkasnya sama. Tanpa itu permintaan tidak bisa diajukan.":
    "Upload the latest file on the document row marked Required — even if the file is the same. The request can't be submitted without it.",
  "Ke baris {doc}": "Go to {doc} row",
  "Wajib unggah ulang: {docs}. Unggah berkas terbarunya di baris dokumen yang ditandai Wajib — juga bila berkasnya sama. Tanpa itu permintaan tidak bisa diajukan.":
    "Re-upload required: {docs}. Upload the latest file on the document row marked Required — even if the file is the same. The request can't be submitted without it.",
  "Perubahan yang Anda ajukan mewajibkan berkas terbaru untuk dokumen ini. Unggah ulang berkasnya — juga bila isinya sama. Tanpa itu permintaan tidak bisa dikirim.":
    "Your proposed change requires the latest file for this document. Re-upload it — even if the content is the same. The request can't be sent without it.",
  "Ubah data ini": "Change this item",
  "Ikut tercentang karena satu cluster. Biarkan saja bila isinya sudah benar.":
    "Ticked along because it belongs to the same cluster. Leave it as is if it's already correct.",
  "{changed} dari {size} data di cluster ini berubah.":
    "{changed} of {size} items in this cluster changed.",
  "Yang isinya Anda biarkan sama tidak ikut diajukan.":
    "Anything you leave unchanged is not submitted.",
  "Bisa ditambahkan": "Can be added",
  "Tambah Kontak": "Add Contact",
  "Data baru": "New data",
  "Batalkan penambahan ini": "Cancel this addition",
  "Isi kolom di bawah. Data ini baru berlaku setelah Procurement menyetujui.":
    "Fill in the fields below. This data only takes effect once Procurement approves.",
  "{n} data baru belum lengkap": "{n} new items incomplete",
  "Masih ada data baru yang kolom wajibnya belum lengkap":
    "Some new items still have required fields empty",
  "Kontak Baru": "New Contact",
  "Rekening Baru": "New Bank Account",
  "Selesaikan langkah sebelumnya dulu — ada isian yang berubah dan memengaruhi langkah ini.":
    "Finish the earlier steps first — something changed there that affects this step.",
  "Jenis Transaksi": "Procurement Type",
  "Semua Jenis": "All Types",
  "Saring menurut jenis pengadaan vendor": "Filter by the vendor's procurement type",
  "Barang": "Goods",
  "Jasa": "Services",
  "Penghasilan Lain": "Other Income",
  // ---------- Objek pajak dipilih ulang saat perbaikan ----------
  "Pilih Jenis Transaksi Pajak": "Select a Transaction Type",
  "Pilih Objek Pajak Supplier": "Select a Supplier Tax Object",
  "Pilih Kualifikasi / Kondisi": "Select a Qualification / Condition",
  "Tanpa kualifikasi khusus": "No specific qualification",
  "Pilih Sertifikat Khusus": "Select a Special Provision",
  "Tanpa Sertifikat Khusus": "No Special Provision",
  // ---------- Keterangan objek pajak & panjang nomor dokumen ----------
  "Keterangan Objek Pajak": "Tax Object Description",
  "Tuliskan biaya apa yang dimaksud — \"Lain-lain\" saja tidak bisa diverifikasi.":
    "Describe which charge this is — \"Other\" on its own cannot be verified.",
  "mis. Biaya cargo handling di gudang transit": "e.g. Cargo handling fee at the transit warehouse",
  "{label} harus {n} angka, tanpa spasi atau tanda baca.":
    "{label} must be {n} digits, with no spaces or punctuation.",
  // ---------- Konfirmasi password & lihat/sembunyikan ----------
  "Konfirmasi Password": "Confirm Password",
  "Ketik ulang password yang sama untuk memastikan tidak ada salah ketik.":
    "Type the same password again to make sure there's no typo.",
  "Konfirmasi password tidak sama dengan password di atas.":
    "The confirmation doesn't match the password above.",
  "Lihat password": "Show password",
  "Sembunyikan password": "Hide password",
  "Ukuran berkas {size} melebihi batas. Maksimal {max}.":
    "This file is {size}, over the limit. Maximum {max}.",
  "{total} digit, angka saja.": "{total} digits, numbers only.",

  // ---------- Payment Terms ----------
  "Ubah": "Change",
  "Jumlah hari": "Number of days",
  "Nomor dokumen wajib diisi.": "Document number is required.",
  'Nomor dokumen untuk "{doc}" wajib diisi.': 'Document number for "{doc}" is required.',
  "Nomor Referensi": "Reference Number",
  "Nomor surat pernyataan": "Statement letter number",
  "Nomor referensi Form DGT": "Form DGT reference number",
  "Nomor referensi SKD / COR": "SKD / COR reference number",
  "Diajukan": "Submitted",
  "Ditinjau JNE": "Reviewed by JNE",
  "Keputusan": "Decision",
  "Berlaku": "In effect",
  "Verifikasi ulang": "Re-verification",
  "Permintaan Perubahan Data": "Data Change Request",
  "{n} data diajukan": "{n} items requested",
  "Permintaan Anda sedang ditinjau tim JNE. Anda akan menerima email begitu ada keputusan.": "Your request is being reviewed by the JNE team. You will receive an email once there is a decision.",
  "Perubahan sudah disetujui dan langsung berlaku.": "The change has been approved and is now in effect.",
  "Perubahan sudah diterapkan dan sedang diverifikasi ulang. Data lain yang tidak berubah tetap berlaku.": "The change has been applied and is being re-verified. Other unchanged data remains in effect.",
  "Perubahan sudah diverifikasi dan berlaku.": "The change has been verified and is in effect.",
  "Alasan penolakan dari tim JNE:": "Rejection reason from the JNE team:",
  "Data Anda tidak berubah. Anda boleh mengajukan permintaan baru kapan saja.": "Your data has not changed. You may submit a new request at any time.",
  "Kembalikan ke D030": "Reset to D030",
  "Syarat bayar: D + jumlah hari": "Payment terms: D + number of days",

  // ---------- Dokumen Pendukung Lainnya ----------
  "Dokumen Pendukung Lainnya": "Other Supporting Documents",
  "Pilih jenis dokumennya dari daftar. Bila tidak ada, pilih \"Lainnya\" lalu tulis nama dokumennya sendiri, mis. sertifikat ISO atau company profile.":
    "Pick the document type from the list. If it isn't there, choose \"Other\" and type the document name yourself, e.g. an ISO certificate or company profile.",
  "Dokumen Tambahan #{n}": "Additional Document #{n}",
  "Jenis Dokumen": "Document Type",
  "Pilih jenis dokumen…": "Choose a document type…",
  "Lainnya": "Other",
  "Ketik departemen": "Type a department",
  "Ketik jabatan": "Type a job title",
  "Dokumen Lainnya": "Other Document",
  "Nama dokumen, mis. Sertifikat ISO 9001": "Document name, e.g. ISO 9001 Certificate",
  "No. Dokumen": "Document No.",
  "Tanggal Berakhir": "Expiry Date",
  "Kosongkan Tanggal Berakhir bila dokumennya tidak punya masa berlaku.":
    "Leave Expiry Date empty if the document does not expire.",
  "Tambah Dokumen": "Add Document",
  "Jenis dokumen untuk Dokumen Tambahan #{n} wajib dipilih.": "Choose a document type for Additional Document #{n}.",
  "Nama dokumen untuk Dokumen Tambahan #{n} wajib diisi.": "The name of Additional Document #{n} is required.",
  "\"{doc}\" ada di daftar dokumen sistem — pilih dari daftar atau unggah lewat kartunya sendiri, bukan lewat \"Lainnya\".":
    "\"{doc}\" is in the system's document list — pick it from the list or upload it in its own card, not via \"Other\".",
  "Dokumen \"{doc}\": Tanggal Terbit wajib diisi.": "Document \"{doc}\": Issue Date is required.",
  "Dokumen \"{doc}\": Tanggal Berakhir wajib diisi.": "Document \"{doc}\": Expiry Date is required.",
  "Berkas untuk \"{doc}\" belum dipilih.": "No file chosen for \"{doc}\".",
  "Dokumen \"{doc}\": Tanggal Berakhir tidak boleh sebelum Tanggal Terbit.":
    "Document \"{doc}\": Expiry Date cannot be before Issue Date.",
  // Email Perusahaan & Email CP (Data Model 2026-12)
  "Email Perusahaan": "Company Email",
  "Email CP": "Contact Email",
  "Email CP belum diisi": "Contact email not filled in yet",
  "Email CP{suffix} wajib diisi.": "Contact email{suffix} is required.",
  "Format Email CP{suffix} tidak valid.": "Contact email{suffix} is not a valid email address.",
  "Format {label} tidak valid.": "{label} is not a valid email address.",
  "Sama dengan Email Perusahaan": "Same as Company Email",
  "Otomatis mengikuti Email Perusahaan. Klik lagi tombol ini jika ingin mengubah manual.":
    "Automatically follows Company Email. Click this button again to edit manually.",
  "mis. budi.santoso@supplier.co.id": "e.g. budi.santoso@supplier.co.id",
  "mis. info@supplier.co.id": "e.g. info@supplier.co.id",
  // Alamat lebih dari satu + Peruntukan Alamat (Data Model 2026-12)
  "Alamat Utama": "Primary Address",
  "Alamat #{n}": "Address #{n}",
  "Alamat #{n}: Kode Pos harus 5 angka.": "Address #{n}: Postal Code must be 5 digits.",
  "Alamat #{n}: {label} wajib diisi.": "Address #{n}: {label} is required.",
  "Hapus alamat": "Remove address",
  "Peruntukan Alamat": "Address Purpose",
  "Tambah Alamat": "Add Address",
  "Tambahkan bila ada kantor lain atas nama perusahaan yang sama, mis. alamat penagihan yang berbeda dari alamat pengiriman PO.":
    "Add one if the same company has another office, e.g. a billing address that differs from the PO delivery address.",
  // Kolom yang ikut diisi ulang & berkas wajib karena perbaikan (UAT 2026-12)
  "Ikut diisi ulang": "Refill required",
  "Ikut diisi ulang karena {field} ditolak — isinya bergantung pada data itu, jadi periksa dan pilih ulang bila perlu.":
    "Reopened because {field} was rejected — its value depends on that data, so check it and choose again if needed.",
  "Karena {fields} diubah.": "Because {fields} was changed.",
  "Sudah diunggah": "Uploaded",
  "Unggah dulu berkas wajib karena perubahan": "Upload the documents required by your changes first",
  "{n} berkas wajib belum diunggah": "{n} required document(s) not uploaded yet",
  "Menunggu {n} dokumen wajib": "Waiting for {n} required document(s)",
  "Dokumen wajib belum lengkap diunggah Procurement. Tax dan Treasury belum dapat memverifikasi.":
    "Required documents have not all been uploaded by Procurement yet. Tax and Treasury cannot verify yet.",
  "menunggu Procurement mengunggah seluruh dokumen wajib":
    "waiting for Procurement to upload all required documents",
  "Lengkapi Dokumen": "Upload Documents",
  "Perubahan yang Anda ajukan": "Change you requested",
  "Ikut diperiksa": "Checked along",
  // ---------- Autentikasi supplier: pesan server & ganti password ----------
  "Akun Anda belum aktif. Masukkan kode aktivasi yang kami kirim ke email Anda.": "Your account is not active yet. Enter the activation code we sent to your email.",
  "Akun ini belum punya password. Gunakan \"Lupa password\" untuk membuat password.": "This account has no password yet. Use \"Forgot password\" to create one.",
  "Akun ini dibuatkan oleh tim JNE dengan password sementara yang dikirim lewat email. Buat password Anda sendiri untuk melanjutkan.": "This account was created by the JNE team with a temporary password sent by email. Create your own password to continue.",
  "Akun ini sudah aktif. Silakan langsung masuk.": "This account is already active. Please sign in.",
  "Akun tidak ditemukan": "Account not found",
  "Domain email {domain} tidak diizinkan mendaftar": "Email domain {domain} is not allowed to register",
  "Domain yang diizinkan: {domains}": "Allowed domains: {domains}",
  "Email atau password salah": "Incorrect email or password",
  "Email dan kode aktivasi wajib diisi": "Email and activation code are required",
  "Email dan password wajib diisi": "Email and password are required",
  "Email ini belum terdaftar. Silakan daftar terlebih dahulu.": "This email is not registered yet. Please register first.",
  "Email ini sudah terdaftar tetapi akunnya belum diaktifkan. Masukkan kode aktivasi dari email Anda, atau minta kode baru.": "This email is already registered but the account is not active yet. Enter the activation code from your email, or request a new code.",
  "Email ini sudah terdaftar tetapi belum punya password. Gunakan \"Lupa password\" untuk membuat password.": "This email is already registered but has no password yet. Use \"Forgot password\" to create one.",
  "Email ini sudah terdaftar. Silakan masuk, atau gunakan \"Lupa password\" bila Anda lupa passwordnya.": "This email is already registered. Please sign in, or use \"Forgot password\" if you forgot it.",
  "Email terlalu panjang": "Email is too long",
  "Email wajib diisi": "Email is required",
  "Gagal mengganti password": "Failed to change password",
  "Ganti Password": "Change Password",
  "Ganti Password Anda": "Change Your Password",
  "Ganti password Anda lebih dulu sebelum melanjutkan.": "Change your password before continuing.",
  "Jika email ini terdaftar, kami sudah mengirim tautan untuk membuat password baru. Cek juga folder spam. Tautan berlaku {n} jam.": "If this email is registered, we have sent a link to create a new password. Check your spam folder too. The link is valid for {n} hour(s).",
  "Jika email ini terdaftar, kami sudah mengirim tautan untuk membuat password baru. Cek juga folder spam. Tautan berlaku {n} menit.": "If this email is registered, we have sent a link to create a new password. Check your spam folder too. The link is valid for {n} minutes.",
  "Kirim ulang dalam {n} detik": "Resend in {n} seconds",
  "Kode aktivasi baru sudah dikirim ke {email}. Silakan cek inbox Anda.": "A new activation code has been sent to {email}. Please check your inbox.",
  "Kode aktivasi salah. Silakan periksa kembali kode di email Anda.": "Incorrect activation code. Please check the code in your email.",
  "Kode aktivasi salah. Sisa {n} kesempatan sebelum kode dihanguskan.": "Incorrect activation code. {n} attempt(s) left before the code is voided.",
  "Kode aktivasi sudah kedaluwarsa. Silakan minta kode baru.": "The activation code has expired. Please request a new code.",
  "Kode aktivasi terdiri dari {n} angka": "The activation code has {n} digits",
  "Kode baru bisa diminta lagi dalam {n} detik.": "You can request a new code in {n} seconds.",
  "Kode berlaku {n} menit. Setelah 5 kali salah, kode tidak bisa dipakai lagi dan Anda perlu meminta kode baru.": "The code is valid for {n} minutes. After 5 wrong attempts it can no longer be used and you need to request a new one.",
  "Kode ini sudah tidak berlaku karena salah {n} kali. Silakan minta kode baru.": "This code is no longer valid after {n} wrong attempts. Please request a new code.",
  "Masukkan {n} angka yang kami kirim ke {email}. Cek juga folder spam.": "Enter the {n} digits we sent to {email}. Check your spam folder too.",
  "Minimal {n} karakter, mengandung huruf dan angka, dan harus berbeda dari password lama Anda.": "At least {n} characters, containing letters and numbers, and different from your old password.",
  "Minimal {n} karakter, mengandung huruf dan angka, dan harus berbeda dari password saat ini.": "At least {n} characters, containing letters and numbers, and different from your current password.",
  "Nama terlalu panjang (maksimal 120 karakter)": "Name is too long (maximum 120 characters)",
  "Password Saat Ini": "Current Password",
  "Password Sementara": "Temporary Password",
  "Password baru harus berbeda dari password saat ini.": "The new password must be different from your current password.",
  "Password baru tidak boleh sama dengan password lama Anda. Pilih password yang berbeda.": "The new password cannot be the same as your old password. Choose a different password.",
  "Password harus mengandung huruf dan angka": "Password must contain letters and numbers",
  "Password minimal {n} karakter": "Password must be at least {n} characters",
  "Password saat ini dan password baru wajib diisi": "Current password and new password are required",
  "Password saat ini yang Anda masukkan salah.": "The current password you entered is incorrect.",
  "Password terlalu panjang (maksimal 200 karakter)": "Password is too long (maximum 200 characters)",
  "Password tidak boleh diawali atau diakhiri spasi": "Password cannot start or end with a space",
  "Password yang kami kirim ke email Anda.": "The password we sent to your email.",
  "Permintaan ditolak: header keamanan tidak ada. Muat ulang halaman lalu coba lagi.": "Request rejected: security header missing. Reload the page and try again.",
  "Sesi Anda tidak valid atau sudah berakhir. Silakan masuk lagi.": "Your session is invalid or has ended. Please sign in again.",
  "Setelah password diganti, Anda perlu masuk lagi di semua perangkat.": "After changing your password, you will need to sign in again on all devices.",
  "Tautan Tidak Berlaku": "Link No Longer Valid",
  "Tautan dan password baru wajib diisi": "Link and new password are required",
  "Tautan ini sudah dipakai, sudah kedaluwarsa, atau sudah diganti tautan yang lebih baru.": "This link has already been used, has expired, or was replaced by a newer link.",
  "Tautan reset tidak berlaku atau sudah kedaluwarsa. Silakan minta tautan baru.": "The reset link is invalid or has expired. Please request a new link.",
  "Terjadi kesalahan pada server. Silakan coba lagi.": "A server error occurred. Please try again.",
  "Terlalu banyak percobaan masuk. Coba lagi dalam {n} menit, atau atur ulang password lewat \"Lupa password\".": "Too many sign-in attempts. Try again in {n} minute(s), or reset your password via \"Forgot password\".",
  "Terlalu banyak percobaan. Coba lagi dalam {n} menit.": "Too many attempts. Try again in {n} minute(s).",
  "← Kembali ke portal": "← Back to portal",
};
