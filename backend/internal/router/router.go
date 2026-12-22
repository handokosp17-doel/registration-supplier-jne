package router

// Seluruh rute HTTP dikumpulkan di satu file supaya permukaan API-nya
// bisa dibaca sekali lihat.

import (
	"github.com/gin-gonic/gin"

	"backend/internal/admin"
	"backend/internal/audit"
	"backend/internal/auth"
	"backend/internal/config"
	"backend/internal/emailqueue"
	"backend/internal/export"
	"backend/internal/httpx"
	"backend/internal/importer"
	"backend/internal/model"
	"backend/internal/options"
	"backend/internal/review"
	"backend/internal/roles"
	"backend/internal/storage"
	"backend/internal/vendor"
)

// ReviewFields diekspor supaya main() bisa menyambungkannya ke package vendor
// tanpa membuat import cycle antara vendor dan review.
func ReviewFields(v *model.Vendor) []model.FieldRef { return review.Fields(v) }

// SupplierFields = daftar yang sama plus kolom opsional yang masih kosong,
// supaya supplier bisa melengkapinya belakangan.
func SupplierFields(v *model.Vendor) []model.FieldRef { return review.FieldsForSupplier(v) }

// New menyusun engine gin lengkap dengan middleware dan seluruh rute.
func New(cfg config.Config) *gin.Engine {
	r := gin.Default()

	// Hanya percaya header X-Forwarded-For dari proxy internal
	// (rewrite Next.js / reverse proxy di jaringan lokal & docker).
	if err := r.SetTrustedProxies([]string{
		"127.0.0.1", "::1", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16",
	}); err != nil {
		panic("gagal mengatur trusted proxies: " + err.Error())
	}

	// audit.Middleware dipasang sebelum penjaga CSRF supaya permintaan yang
	// ditolak penjaga itu pun tercatat.
	r.Use(cors(cfg), audit.Middleware(), securityHeaders(), csrfGuard())
	r.MaxMultipartMemory = 12 << 20

	registerPublicRoutes(r)
	registerVendorRoutes(r)
	registerStaffRoutes(r, cfg)

	return r
}

// ---------- Publik ----------

func registerPublicRoutes(r *gin.Engine) {
	r.GET("/api/ping", func(c *gin.Context) {
		httpx.OK(c, gin.H{"message": "Backend JNE Vendor Registration berjalan"})
	})

	// Referensi tarif PPh dibutuhkan form registrasi sebelum apa pun tersimpan.
	r.GET("/api/reference/pph", vendor.GetPphReference)
	r.GET("/api/reference/special-provisions", vendor.GetSpecialProvisions)

	// Aturan pengisian tiap field beserta blok data yang saling bergantung.
	// Dipakai form registrasi maupun form perbaikan supaya keduanya memakai
	// batasan yang sama persis.
	r.GET("/api/reference/field-rules", vendor.GetFieldRules)

	// Pilihan dropdown (bank, mata uang, negara, wilayah, ...). Isinya diatur
	// superadmin, jadi formulir membacanya di sini, bukan dari daftar bundel.
	r.GET("/api/reference/options/:list", options.GetPublic)

	// Login staf JNE
	r.POST("/api/auth/login", auth.StaffLogin)
	// Aktivasi akun staf baru — dibuka dari tautan di email, belum ada sesi.
	// Tautan yang sama dipakai untuk aktivasi dan untuk reset password yang
	// dikirim superadmin: pemiliknya membuat password sendiri di sana.
	r.GET("/api/auth/staff/activation-info", auth.StaffActivationInfo)
	r.POST("/api/auth/staff/activate", auth.StaffActivate)
	// Keluar: menghapus cookie sesi staf & supplier dan mencabut sesinya.
	r.POST("/api/auth/logout", auth.Logout)

	// Akun supplier — email + password
	r.GET("/api/auth/vendor/options", auth.VendorAuthOptions)
	r.POST("/api/auth/vendor/register", auth.VendorRegister)
	r.POST("/api/auth/vendor/login", auth.VendorLogin)
	r.POST("/api/auth/vendor/verify", auth.VendorVerifyCode)
	r.POST("/api/auth/vendor/resend", auth.VendorResendVerification)
	r.POST("/api/auth/vendor/forgot", auth.VendorForgotPassword)
	r.GET("/api/auth/vendor/reset-info", auth.VendorResetTokenInfo)
	r.POST("/api/auth/vendor/reset", auth.VendorResetPassword)
}

// ---------- Supplier ----------

func registerVendorRoutes(r *gin.Engine) {
	// Dua lapis, berurutan: yang pertama menanyakan siapa pemanggilnya, yang
	// kedua menanyakan apakah ia sudah memilih passwordnya sendiri.
	g := r.Group("/api", auth.VendorOnly(), auth.VendorPasswordGate())

	g.GET("/vendor/me", auth.VendorMe)
	g.POST("/vendor/password", auth.VendorChangePassword)

	// Membuat registrasi & mengunggah dokumennya
	g.POST("/vendors", vendor.Create)
	g.POST("/vendors/:id/documents", vendor.UploadDocument)

	// Portal supplier
	g.GET("/vendor/registrations", vendor.ListMine)
	g.GET("/vendor/registrations/:id", vendor.GetMine)
	g.PUT("/vendor/registrations/:id", vendor.UpdateMine)
	g.POST("/vendor/registrations/:id/submit", vendor.SubmitMine)
	// "Berkas lama sudah sesuai" — lihat vendor/fixdocs_rejected.go.
	g.POST("/vendor/registrations/:id/documents/:docId/confirm", vendor.ConfirmFixDocument)
	g.DELETE("/vendor/registrations/:id", vendor.DeleteMine)
	g.GET("/vendor/files/:name", vendor.ServeOwnedFile)

	// Permintaan ubah data untuk registrasi yang sudah disetujui.
	// Keputusannya ada di tangan Procurement (lihat rute staf di bawah).
	g.POST("/vendor/registrations/:id/edit-requests", vendor.CreateEditRequest)
	g.POST("/vendor/registrations/:id/edit-requests/doc-needs", vendor.PreviewDocNeeds)
	g.GET("/vendor/registrations/:id/edit-requests", vendor.ListMyEditRequests)

	// Riwayat perubahan: satu registrasi, dan gabungan seluruh registrasi milik
	// akun ini untuk ditampilkan di portal.
	g.GET("/vendor/registrations/:id/history", vendor.GetMyHistory)
	g.GET("/vendor/history", vendor.GetMyCombinedHistory)
}

// ---------- Staf JNE ----------

func registerStaffRoutes(r *gin.Engine, cfg config.Config) {
	// Sama seperti supplier: lapis kedua menahan akun yang masih memakai
	// password default sampai pemiliknya menggantinya.
	g := r.Group("/api", auth.StaffOnly(), auth.StaffPasswordGate())

	g.GET("/auth/me", auth.StaffMe)
	g.POST("/auth/password", auth.StaffChangePassword)

	// Staf hanya membaca dan memverifikasi. Mengubah atau menghapus registrasi
	// milik supplier sengaja tidak disediakan: datanya adalah pernyataan
	// supplier, dan jejak verifikasinya harus tetap utuh. Perbaikan data
	// dilakukan supplier sendiri lewat alur penolakan.
	g.GET("/vendors", vendor.List)

	g.GET("/vendors/:id/review", review.Get)
	g.POST("/vendors/:id/review", review.Submit)

	// Riwayat perubahan data — dipakai verifikator untuk melihat apa yang
	// benar-benar berubah sejak kiriman sebelumnya.
	g.GET("/vendors/:id/history", vendor.GetHistory)

	// Masa berlaku data. Satu-satunya hal yang boleh diubah staf pada
	// registrasi supplier — dan itu bukan data supplier, melainkan keputusan
	// pengadaan tentang berapa lama data itu dipakai. Pembatasan Procurement
	// ada di dalam handler, sama seperti keputusan permintaan ubah.
	g.PUT("/vendors/:id/validity", vendor.SetValidity)

	// Hubungan bisnis vendor — Prospective atau Spend Authorized. Aturan
	// aksesnya sama persis dengan masa berlaku, dan alasannya juga sama:
	// keduanya keputusan pengadaan atas data yang sudah dinyatakan benar.
	g.PUT("/vendors/:id/relationship", vendor.SetRelationship)

	// Payment Terms — default D030, ditimpa Procurement/Treasury. Boleh pada
	// status apa pun; penjaganya di dalam handler.
	g.PUT("/vendors/:id/payment-terms", vendor.SetPaymentTerms)

	// Koreksi data oleh tim internal, berlaku untuk semua registrasi. Dari tim
	// verifikator ia menjadi usulan yang menunggu superadmin; alasannya di
	// kepala vendor/correction.go dan vendor/correction_request.go.
	g.PUT("/vendors/:id/correction", vendor.Correct)
	g.POST("/vendors/:id/correction/document", vendor.CorrectDocument)
	g.POST("/vendors/:id/correction/doc-needs", vendor.PreviewCorrectionDocNeeds)
	// Edit dari tim verifikator menunggu persetujuan superadmin. Daftarnya
	// terbuka untuk semua staf (pengusul perlu tahu usulannya sampai di mana);
	// keputusannya di grup /admin.
	g.GET("/corrections", vendor.ListCorrectionRequests)
	// Diputuskan Head Department tim pemilik datanya (izin Approve Edit
	// Internal) atau superadmin; pemeriksaannya di dalam handler.
	g.POST("/corrections/:id/decision", vendor.DecideCorrectionRequest)

	// Registrasi tidak bisa dinonaktifkan maupun dihapus — sengaja tidak ada
	// endpointnya.

	// Unggah/ganti dokumen oleh tim internal, hanya untuk vendor hasil
	// impor master data: registrasi biasa punya suppliernya sendiri yang bisa
	// diminta mengunggah. Alasannya panjang; ada di kepala vendor/staffdoc.go.

	g.POST("/vendors/:id/staff-documents", vendor.StaffUploadDocument)

	// Permintaan ubah data dari supplier. Semua staf boleh melihat daftarnya
	// supaya tahu ada perubahan yang sedang berjalan, tetapi hanya Procurement
	// yang boleh memutuskan — pemeriksaannya ada di dalam handler.
	// /summary aman berdampingan dengan /:id di bawah karena keduanya berbeda
	// metode: yang ini GET, keputusan memakai POST. Pohon rute gin dipisah per
	// metode, jadi tidak ada segmen statis yang bersaing dengan parameter.
	g.GET("/edit-requests/summary", vendor.EditRequestSummary)
	g.GET("/edit-requests", vendor.ListEditRequests)
	g.POST("/edit-requests/:id/decision", vendor.DecideEditRequest)

	// Dokumen supplier untuk staf. Dulu StaticFS atas UPLOAD_DIR; sekarang
	// lewat internal/storage supaya sama saja apakah berkasnya di disk atau di
	// MinIO (signed URL).
	g.GET("/files/:name", func(c *gin.Context) { storage.Serve(c, c.Param("name")) })

	// Export hanya mencakup registrasi yang sudah disetujui; preview dipakai
	// dashboard untuk menampilkan jumlahnya sebelum berkas diunduh.
	g.GET("/export", export.Excel)
	g.GET("/export/preview", export.Preview)

	// Antrean email. Hanya admin — pemeriksaannya ada di dalam handler, sama
	// seperti pembatasan Procurement pada keputusan permintaan ubah data.
	//
	// Kirim ulang satu email dan kirim ulang semuanya memakai satu rute yang
	// dibedakan isi body, bukan dua rute yang salah satunya statis dan satunya
	// berparameter di posisi yang sama. Bentuk seperti itu bergantung pada
	// perilaku pohon rute gin, dan kalau suatu saat berubah, akibatnya adalah
	// panic saat startup — bukan kesalahan yang pantas ditanggung demi URL yang
	// sedikit lebih rapi.
	g.GET("/email-queue", emailqueue.Get)
	g.POST("/email-queue/retry", emailqueue.Retry)

	// Input supplier satu per satu oleh tim internal. Hasilnya sama bentuknya
	// dengan baris impor massal — lihat vendor/internalcreate.go.
	g.POST("/internal/vendors", vendor.CreateByStaff)

	// Impor massal master data vendor. Pratinjau tidak menyentuh database sama
	// sekali; commit menolak berkas yang berbeda dari yang dipratinjau.
	// Pembatasannya di dalam handler, sama seperti masa berlaku.
	g.POST("/import/preview", importer.Preview)
	g.POST("/import/commit", importer.Commit)
	// Baris yang gagal diunduh sebagai .xlsx untuk diperbaiki di Excel lalu
	// diunggah lagi. Berkasnya dikirim ulang, bukan disimpan di server —
	// alasannya sama dengan pratinjau & commit (lihat importer/handler.go).
	g.POST("/import/failures", importer.Failures)
	// Templat kosong beserta petunjuk pengisiannya. GET karena ia tidak
	// membaca apa pun dari permintaannya — isinya sama untuk siapa saja.
	g.GET("/import/template", importer.Template)

	registerAdminRoutes(g)
}

// ---------- Superadmin ----------
//
// Penjaganya middleware untuk seluruh grup, bukan pemeriksaan di tiap handler:
// di sini tidak ada satu pun rute yang boleh disentuh selain admin, dan aturan
// yang berlaku untuk semuanya lebih aman dinyatakan sekali. Lihat admin.Only.
func registerAdminRoutes(g *gin.RouterGroup) {
	a := g.Group("/admin", admin.Only())

	// Akun internal. Password hanya ditetapkan sekali, saat akunnya dibuat.
	// DELETE ada, tetapi menonaktifkan tetap jalan yang dianjurkan — lihat
	// catatan di admin.DeleteUser.
	a.GET("/users", admin.ListUsers)
	a.POST("/users", admin.CreateUser)
	a.PUT("/users/:id", admin.UpdateUser)
	a.DELETE("/users/:id", admin.DeleteUser)
	a.POST("/users/:id/activation", admin.ResendActivation)
	a.POST("/users/:id/password-link", admin.SendPasswordLink)

	// Data pajak yang dilihat supplier saat memilih objek pajak. DELETE-nya
	// menolak baris yang masih ditunjuk registrasi — lihat admin.deleteRef.
	a.GET("/pph", admin.ListPph)
	a.POST("/pph", admin.CreatePph)
	a.PUT("/pph/:id", admin.UpdatePph)
	a.DELETE("/pph/:id", admin.DeletePph)

	a.GET("/provisions", admin.ListProvisions)
	a.POST("/provisions", admin.CreateProvision)
	a.PUT("/provisions/:id", admin.UpdateProvision)
	a.DELETE("/provisions/:id", admin.DeleteProvision)

	// Urutan tampil Sertifikat Khusus, seluruh daftar sekaligus. POST, dan satu
	// segmen lebih dalam dari PUT /provisions/:id — tidak ada segmen statis yang
	// bersaing dengan parameter di pohon rute gin.
	a.POST("/provisions/reorder", admin.ReorderProvisions)

	// Pilihan dropdown selain data pajak. Kode tidak bisa diubah dan pilihan
	// yang dipakai aturan aplikasi dikunci — lihat internal/options.
	a.GET("/options", options.AdminLists)
	a.GET("/options/:list", options.AdminList)
	a.POST("/options/:list", options.AdminCreate)
	a.PUT("/options/:list/:id", options.AdminUpdate)
	a.DELETE("/options/:list/:id", options.AdminDelete)

	// Persetujuan edit data oleh tim internal — lihat vendor/correction_request.go.
	// Rute lama; Head Department memakai /api/corrections/:id/decision.
	a.POST("/corrections/:id/decision", vendor.DecideCorrectionRequest)

	// Role staf (PIC / Head Department per tim, beserta tanggung jawabnya) dan
	// field ownership — lihat internal/roles.
	a.GET("/roles", roles.List)
	a.POST("/roles", roles.Create)
	a.PUT("/roles/:key", roles.Update)
	a.DELETE("/roles/:key", roles.Delete)
	a.GET("/field-ownership", roles.ListOwnership)
	a.PUT("/field-ownership", roles.SaveOwnership)

	// Audit log: hanya superadmin. Export-nya sendiri ikut tercatat.
	a.GET("/audit", audit.List)
	a.GET("/audit/export", audit.Export)
}
