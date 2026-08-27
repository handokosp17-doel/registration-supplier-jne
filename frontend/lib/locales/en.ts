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
  "atau": "or",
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
  "Daftarkan perusahaan Anda sebagai supplier JNE — data perusahaan, dokumen legalitas, data perpajakan, dan rekening bank — lalu pantau proses verifikasinya sampai selesai.":
    "Register your company as a JNE supplier — company details, legal documents, tax information and bank account — then follow the verification through to completion.",
  "Daftar Sebagai Supplier": "Register as a supplier",
  "Sudah punya akun? Masuk": "Already have an account? Sign in",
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
  "Masuk dengan Google": "Continue with Google",
  "Lupa password?": "Forgot your password?",
  "Daftar sekarang": "Register now",
  "Belum punya akun?": "Don't have an account?",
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
  "Masuk ke portal supplier →": "Go to the supplier portal →",
  "Login gagal": "Sign-in failed",
  "Login gagal. Pastikan backend berjalan.": "Sign-in failed. Check that the backend is running.",
  "Sesi Anda sudah berakhir. Silakan masuk lagi.": "Your session has ended. Please sign in again.",

  // ---------- Portal supplier ----------
  "Registrasi & status verifikasi": "Registrations & verification status",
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
  "Data Anda sudah menjadi data master vendor JNE. Bila ada yang perlu diperbarui, ajukan permintaan perubahan.":
    "Your data is now part of JNE's vendor master data. If something needs updating, submit a change request.",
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
  "Ada data yang ditolak": "Some data was rejected",
  "Perubahan diajukan": "Change requested",
  "Menunggu Procurement": "Awaiting Procurement",
  "{done} dari {total} tim selesai": "{done} of {total} teams done",
  "{total} tim selesai": "{total} teams done",
  "{n} data ditolak": "{n} items rejected",

  // ---------- Status registrasi ----------
  "Draft": "Draft",
  "Menunggu Verifikasi": "Awaiting Verification",
  "Perlu Perbaikan": "Needs Fixing",
  "Menunggu Review": "Awaiting Review",
  "Total Vendor": "Total Vendors",
  "termasuk {n} draft": "including {n} draft",

  // ---------- Dashboard internal ----------
  "Dashboard": "Dashboard",
  "Data registrasi vendor yang masuk": "Incoming vendor registrations",
  "Keluar dari dashboard": "Sign out of the dashboard",
  "Cari vendor / no. registrasi / kategori…": "Search vendor / registration no. / category…",
  "Semua Tim": "All Teams",
  "Menunggu tim": "Awaiting team",
  "Tampilkan hanya yang bagiannya belum diselesaikan tim ini":
    "Show only those this team hasn't finished",
  "Tidak ada registrasi yang cocok dengan filter ini.": "No registrations match this filter.",
  "Reg. No": "Reg. No",
  "Vendor": "Vendor",
  "Status": "Status",
  "Tax Category": "Tax Category",
  "Objek Pajak": "Tax Objects",
  "Terdaftar": "Registered",
  "NPWP belum diisi": "NPWP not filled in",
  "Diverifikasi sebelum pembagian tim berlaku": "Verified before team split applied",
  "{n} objek pajak": "{n} tax objects",
  "{role} — belum diperiksa": "{role} — not yet reviewed",
  "{role} — selesai oleh {who}": "{role} — completed by {who}",
  ", ada penolakan": ", has rejections",

  // ---------- Export ----------
  "Export": "Export",
  "Export Excel": "Export to Excel",
  "Export registrasi yang sudah disetujui ke Excel": "Export approved registrations to Excel",
  "Hanya registrasi yang sudah disetujui, difilter per tanggal persetujuan.":
    "Approved registrations only, filtered by approval date.",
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
  "Kontak Supplier": "Company Contacts",
  "Nama & Kategori Pajak": "Tax Name & Category",
  "Metode Pembayaran": "Payment Method",
  "Dokumen": "Documents",
  "Kirim": "Submit",
  "Memproses…": "Processing…",
  "Masuk…": "Signing in…",
  "Supplier?": "A supplier?",
  "Registrasi": "Registration",
  "Lanjutkan": "Continue",
  "{n} dokumen": "{n} documents",
  "Terima Kasih!": "Thank you!",
  "Draf tersimpan {time}": "Draft saved {time}",
  "Isian Anda dipulihkan": "Your entries were restored",
  "tersimpan otomatis {when}.": "saved automatically {when}.",
  "Mulai dari kosong": "Start from scratch",
  "Berkas tidak ikut tersimpan. Buka kembali langkah Dokumen dan unggah ulang seluruh berkas sebelum mengirim — belum ada berkas yang tersimpan di sistem.":
    "Files were not saved. Return to the Documents step and re-upload every file before submitting — no file is stored in the system yet.",
  "Nomor Registrasi": "Registration Number",
  "Dokumen Terupload": "Documents Uploaded",
  "Gagal Upload": "Upload Failed",
  "Lihat Status Registrasi": "View Registration Status",
  "Daftar Supplier Lain": "Register Another Supplier",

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
  "Masuk di sini": "Sign in here",
  "Masuk dengan email ini": "Sign in with this email",
  "Masukkan kode aktivasi": "Enter the activation code",
  "Sudah punya akun?": "Already have an account?",

  // ---------- Aktivasi ----------
  "Aktivasi Akun": "Account Activation",
  "Aktifkan Akun": "Activate Account",
  "Aktivasi gagal. Silakan coba lagi.": "Activation failed. Please try again.",
  "Kode Aktivasi": "Activation Code",
  "Kode berlaku 24 jam. Salah 5 kali membuat kode hangus dan Anda perlu meminta yang baru.":
    "The code is valid for 24 hours. Five wrong attempts void it and you'll need to request a new one.",
  "Tidak menerima kode? Kirim ulang": "Didn't get the code? Send it again",
  "Kirim kode baru": "Send a new code",
  "Gagal mengirim ulang kode": "Failed to resend the code",
  "email Anda": "your email",
  "Masukkan {n} angka yang kami kirim ke {email}.": "Enter the {n} digits we sent to {email}.",
  "Kode Aktivasi ({n} angka)": "Activation Code ({n} digits)",
  "Sudah aktif?": "Already activated?",
  "Kami sudah mengirim kode aktivasi ke email Anda. Cek inbox, lalu masukkan kodenya di bawah.":
    "We've sent an activation code to your email. Check your inbox, then enter the code below.",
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
  "Minimal 8 karakter, mengandung huruf dan angka.":
    "At least 8 characters, containing both letters and numbers.",
  "Konfirmasi password tidak sama.": "The passwords don't match.",
  "Gagal mengatur ulang password": "Failed to reset the password",
  "Simpan & Masuk": "Save & Sign In",
  "Tautan Tidak Lengkap": "Incomplete Link",
  "Tautan reset password tidak berisi kode yang diperlukan.":
    "The reset link doesn't contain the required code.",
  "Silakan minta tautan baru dari halaman lupa password.":
    "Please request a new link from the forgot-password page.",
  "Minta tautan baru": "Request a new link",

  // ---------- Callback Google ----------
  "Menyelesaikan proses masuk…": "Finishing sign-in…",
  "Token login tidak diterima. Silakan coba masuk lagi.":
    "No sign-in token was received. Please try signing in again.",
  "Kembali ke Halaman Masuk": "Back to Sign In",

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
  "Tipe Supplier": "Company Type",
  "Jenis Alamat": "Address Type",
  "Alamat Lengkap": "Full Address",
  "Kode Pos": "Postal Code",
  "Email Supplier": "Company Email",
  "Fax": "Fax",
  "Nama Kontak": "Contact Name",
  "Tipe Kontak": "Contact Type",
  "Email Kontak": "Contact Email",
  "Nomor Handphone 1": "Mobile Number 1",
  "Nomor Handphone 2": "Mobile Number 2",
  "Nama sesuai NPWP": "Name as on the NPWP",
  "Alamat NPWP": "NPWP Address",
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
  "Centang data yang ingin diubah, isi nilai barunya langsung di baris itu, lalu tulis alasannya.":
    "Tick the data you want to change, enter the new value right on that row, then write your reason.",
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
  "Centang data yang ingin diubah, lalu": "Tick the data you want to change, then",
  "isi langsung nilai barunya": "enter the new value directly",
  "di baris itu. Perubahan belum berlaku sampai Procurement menyetujui — data yang sekarang tetap dipakai selama menunggu.":
    "on that row. Changes don't take effect until Procurement approves — your current data stays in use while you wait.",
  "Baris {docs} ikut tercentang di atas — berkas terbarunya wajib dilampirkan karena perubahan ini harus bisa dibuktikan.":
    "The {docs} row was ticked along with it — the latest file must be attached, because this change has to be provable.",
  "Belum ada isi yang berbeda dari data sekarang.": "Nothing differs from your current data yet.",
  "Belum ada isi yang berbeda dari data sekarang": "Nothing differs from your current data yet",
  "{n} alasan belum diisi.": "{n} reasons still empty.",
  "Setiap paket dijelaskan sendiri-sendiri — kotak alasannya ada di baris pertama tiap paket di atas.":
    "Each package is explained on its own — the reason box sits on the first row of each package above.",
  "Masih ada paket yang belum diberi alasan": "Some packages still have no reason",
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
  "{n} perubahan dalam {groups} paket akan diajukan ke tim {team}, lengkap dengan isi baru dan alasan masing-masing.":
    "{n} changes across {groups} packages will be submitted to the {team} team, each with its new value and reason.",
  "Data Anda yang sekarang tetap berlaku sampai Procurement menyetujui. Setelah disetujui, perubahannya langsung diterapkan dan diverifikasi tim pemilik data.":
    "Your current data stays in effect until Procurement approves. Once approved, the changes apply immediately and are verified by the owning team.",
  "Kirim Permintaan": "Submit Request",
  "← Kembali ke Portal Supplier": "← Back to the Supplier Portal",
  "Sudah diperiksa": "Checked",
  "Belum diperiksa": "Not yet checked",
  "Ikut terbuka": "Opened along with it",
  "Catatan verifikator:": "Reviewer's note:",
  "Ikut terbuka bersama {block} karena isinya saling terkait — harus diperiksa bersama supaya datanya tidak bertentangan.":
    "Opened along with {block} because these values are related — they must be reviewed together so the data doesn't contradict itself.",
  "Wajib unggah ulang {doc}.": "You must re-upload the {doc}.",
  "Dipilih bersama wilayah di atas.": "Selected together with the region above.",
  "Paket {name} membuka {n} data.": "The {name} package opens {n} items.",
  "Belum ada yang berubah": "Nothing changed yet",
  "{n} di antaranya berubah": "{n} of them changed",
  "— yang isinya Anda biarkan sama tidak ikut diajukan. Pindah alamat di kecamatan yang sama? Cukup ubah Alamat Lengkap; Provinsi dan Kota tidak perlu disentuh.":
    "— anything you leave unchanged isn't submitted. Moving within the same district? Just change the Full Address; Province and City don't need touching.",
  "Alasan perubahan {name}": "Reason for changing {name}",
  "mis. Kantor pindah sejak 1 Oktober 2026": "e.g. Office relocated as of 1 October 2026",
  "Sudah sesuai, tidak perlu diubah": "Correct as is, no change needed",
  "Otomatis": "Automatic",
  "Belum dicek": "Not checked",
  "Akan diajukan:": "To be submitted:",
  "Berkas lama tetap berlaku sampai permintaan Anda disetujui.":
    "The old file stays in effect until your request is approved.",
  "Data ini dihitung otomatis. Perbaiki data sumbernya, nilainya ikut menyesuaikan.":
    "This value is computed automatically. Fix the source data and it follows.",
  "File pengganti": "Replacement file",
  "Nomor dokumen": "Document number",
  "Mengunggah…": "Uploading…",
  "Ganti Dokumen": "Replace Document",

  // ---------- Formulir registrasi: judul langkah ----------
  "1. Data Supplier": "1. Company Details",
  "2. Kontak Supplier": "2. Company Contacts",
  "3. Nama & Kategori Pajak": "3. Tax Name & Category",
  "4. Metode Pembayaran": "4. Payment Method",
  "5. Dokumen yang Akan Diupload": "5. Documents to Upload",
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
  "mis. 081234567890": "e.g. 081234567890",
  "Opsional": "Optional",
  "Apakah ada kontak kedua?": "Is there a second contact?",
  "Apakah ada kontak ketiga?": "Is there a third contact?",
  "Iya": "Yes",
  "Tidak": "No",
  "Utama": "Primary",
  "NPWP 16 / NITKU Supplier": "Company NPWP 16 / NITKU",
  "0000000000000000 / 0000000000000000-000000": "0000000000000000 / 0000000000000000-000000",
  "Pilih Status PKP": "Select a VAT (PKP) status",
  "Kategori & Tarif Pajak": "Tax Category & Rate",
  "Kategori Pajak Supplier": "Company Tax Category",
  "Pilih kategori": "Select a category",
  "Kategori": "Category",
  "Kode Pajak dalam BOQ": "Tax Code in the BOQ",
  "mis. 24-100-01": "e.g. 24-100-01",
  "Kode objek pajak untuk penerbitan bukti potong. Bila diisi, wajib melampirkan Surat PKS atau Surat Penawaran Harga di langkah Dokumen.":
    "The tax object code used when issuing withholding slips. If filled in, a PKS Letter or Price Quotation must be attached at the Documents step.",
  "Tarif PPh": "Withholding Tax Rate",
  "Tarif & kategori PPh akan muncul otomatis setelah pilihan di atas lengkap.":
    "The rate and tax category appear automatically once the selections above are complete.",
  "Tambah Objek Pajak": "Add Tax Object",
  "Hapus objek pajak": "Remove tax object",
  "Pilih Metode Pembayaran": "Select a payment method",
  "Transfer Bank": "Bank Transfer",
  "Tunai": "Cash",
  "Nomor Rekening Bank": "Bank Account Number",
  "Nomor rekening bank": "Bank account number",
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
  "Opsional bila vendor tidak memberi nomor surat":
    "Optional if the vendor doesn't provide a letter number",
  "15 atau 16 digit": "15 or 16 digits",
  "16 digit alfanumerik": "16 alphanumeric digits",
  "1234567890": "1234567890",
  "NTPN / NTPB": "NTPN / NTPB",
  "SKB-xxx/...": "SKB-xxx/...",
  "KET-xxx/KPP...": "KET-xxx/KPP...",
  "mis. No. Akta ... / AHU-XXXXX...": "e.g. Deed No. ... / AHU-XXXXX...",
  "Tanggal Berlaku SUKET": "SUKET Valid From",
  "Tanggal Berakhir SUKET": "SUKET Valid Until",
  "Tanggal Terbit {doc}": "{doc} Issue Date",
  "Wajib": "Required",
  "Jenis Surat": "Letter Type",
  "Pilih jenis surat": "Select a letter type",
  "Upload {doc}": "Upload {doc}",
  "Apakah ada surat kedua ({doc})?": "Is there a second letter ({doc})?",
  "Nomor Surat ({doc})": "Letter Number ({doc})",
  "Surat PKS / Surat Penawaran Harga — per Objek Pajak (BOQ)":
    "PKS Letter / Price Quotation — per Tax Object (BOQ)",
  "Setiap objek pajak yang Kode BOQ-nya diisi wajib dilampiri Surat PKS":
    "Every tax object with a BOQ code must be accompanied by a PKS Letter",
  "Surat Penawaran Harga miliknya sendiri. Dokumen akan ter-link ke objek pajak tersebut.":
    "or its own Price Quotation. The document is linked to that tax object.",
  "Dokumen wajib:": "Required documents:",
  "Semua dokumen di bawah": "Every document below",
  "wajib diupload": "must be uploaded",
  ". Daftarnya menyesuaikan otomatis dengan Tipe Supplier, Kategori Pajak, Status PKP, dan Kode Pajak dalam BOQ yang Anda isi. Format file: PDF, DOC, DOCX, JPG, JPEG, PNG (maks. 10 MB).":
    ". The list adjusts automatically to the Company Type, Tax Category, VAT status and BOQ tax code you enter. File formats: PDF, DOC, DOCX, JPG, JPEG, PNG (max. 10 MB).",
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
  "Vendor ID final akan di-generate oleh ERP.": "The final Vendor ID is generated by the ERP.",

  // ---------- Formulir registrasi: pesan kesalahan ----------
  "Gagal memuat referensi PPh. Pastikan backend berjalan.":
    "Failed to load tax references. Check that the backend is running.",
  "Gagal memuat data Kecamatan.": "Failed to load district data.",
  "Gagal memuat data Kelurahan/Desa.": "Failed to load village data.",
  "Gagal menyimpan": "Failed to save",
  "{label} wajib dipilih.": "{label} must be selected.",
  "{label} wajib diisi.": "{label} is required.",
  "Jenis Usaha Supplier wajib dipilih.": "Business Type must be selected.",
  "Tipe{suffix} wajib dipilih.": "Type{suffix} must be selected.",
  "Nomor Handphone 1{suffix} wajib diisi.": "Mobile Number 1{suffix} is required.",
  "kontak utama": "primary contact",
  "kontak #{n}": "contact #{n}",
  "Objek Pajak #{n} belum lengkap (pilih kategori & objek pajak).":
    "Tax Object #{n} is incomplete (choose a category and tax object).",
  "Kategori Pajak baris {n} belum lengkap.": "The tax category on row {n} is incomplete.",
  "Dokumen \"{doc}\" wajib diupload.": "The \"{doc}\" document must be uploaded.",
  "Dokumen \"{doc}\" wajib mengisi Tanggal Berakhir/Berlaku Sampai.":
    "The \"{doc}\" document needs an expiry / valid-until date.",
  "{label} untuk dokumen \"{doc}\" wajib diisi.": "{label} for the \"{doc}\" document is required.",
  "Objek Pajak #{n} (BOQ {boq}) wajib mengupload {doc}.":
    "Tax Object #{n} (BOQ {boq}) must have a {doc} uploaded.",
  "Surat kedua ({doc}) untuk Objek Pajak #{n} (BOQ {boq}) belum diupload.":
    "The second letter ({doc}) for Tax Object #{n} (BOQ {boq}) hasn't been uploaded.",
  "Nomor Surat ({doc}) untuk Objek Pajak #{n} (BOQ {boq}) wajib diisi.":
    "The letter number ({doc}) for Tax Object #{n} (BOQ {boq}) is required.",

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
  "Director": "Director",
  "Surat PKS": "PKS Letter",
  "Surat Penawaran Harga": "Price Quotation",
  "NPWP": "NPWP",
  "KTP": "ID Card (KTP)",
  "NIB": "Business ID (NIB)",
  "Akta Pendirian": "Deed of Establishment",
  "Buku Rekening / Rekening Koran": "Bank Book / Statement",
  "Surat Keterangan Non PKP": "Non-PKP Statement Letter",
  "Sertifikat Badan Usaha / Kompetensi Kerja (SBU)":
    "Business Entity / Competency Certificate (SBU)",
  "SUKET PP 23 / PP 55 (Legalisir KPP)": "SUKET PP 23 / PP 55 (KPP-certified)",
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
  "PT Perorangan": "PT Perorangan (Sole-owner PT)",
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
  "No. HP 1": "Mobile 1",
  "No. HP 2": "Mobile 2",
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
  "Cash": "Cash",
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
  "Rentang Tanggal": "Date Range",
  "Saring berdasarkan rentang tanggal": "Filter by date range",
  "Saring berdasarkan": "Filter on",
  "Tanggal masuk": "Date submitted",
  "Tanggal dibuat": "Date created",
  "Tanggal diputuskan": "Date decided",
  "7 hari terakhir": "Last 7 days",
  "Dari": "From",
  "Registrasi yang belum punya tanggal ini tidak ikut ditampilkan.":
    "Registrations without this date are not shown.",
  "Hapus rentang": "Clear range",
  "Selesai": "Done",
  "menunggu {team}": "awaiting {team}",
  "Anda yang memutuskan": "Yours to decide",
  "{n} tercatat di server — daftar ini belum menampilkannya":
    "{n} recorded on the server — this list isn't showing them yet",
  "Menunggu keputusan tim {team}": "Awaiting a decision from the {team} team",
  // ---------- Nama kontak dipecah ----------
  "Nama Depan": "First Name",
  "Nama Belakang": "Last Name",
  "Nama Depan Kontak": "Contact First Name",
  "Nama Belakang Kontak": "Contact Last Name",
  "Budi": "John",
  "Santoso": "Smith",
  "Kosongkan bila hanya punya satu nama": "Leave blank if they have only one name",
  "Nama depan{suffix} wajib diisi.": "First name{suffix} is required.",
  // ---------- Pembayaran tunai ----------
  "Pembayaran tunai tidak memerlukan rekening bank. Kolom Bank Grup, nama pemilik, dan nomor rekening ditiadakan, dan Buku Rekening tidak perlu diunggah di langkah Dokumen.":
    "Cash payments don't need a bank account. The Bank Group, account holder and account number fields are removed, and no bank book is required at the Documents step.",
};
