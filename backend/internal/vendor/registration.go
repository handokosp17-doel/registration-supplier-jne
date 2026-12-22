package vendor

// Endpoint portal supplier: melihat registrasi sendiri, memperbaiki data yang
// ditolak, dan mengirim (ulang) registrasi untuk diverifikasi.

import (
	"database/sql"
	"fmt"
	"log"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"backend/internal/auth"
	"backend/internal/database"
	"backend/internal/httpx"
	"backend/internal/mailer"
	"backend/internal/model"
	"backend/internal/workflow"
)

// RequireOwnership memastikan registrasi ini milik akun yang sedang login.
// Bila tidak, respons error sudah ditulis dan pemanggil cukup return.
func RequireOwnership(c *gin.Context, vendorID int) bool {
	userID := auth.VendorID(c)
	if userID == 0 {
		httpx.Unauthorized(c, "")
		return false
	}

	owner, err := OwnerOf(vendorID)
	if err != nil {
		httpx.NotFound(c, "Registrasi tidak ditemukan")
		return false
	}
	if owner == nil || *owner != userID {
		httpx.Forbidden(c, "Registrasi ini bukan milik akun Anda")
		return false
	}
	return true
}

// loadOwned memuat registrasi lengkap milik pemanggil.
func loadOwned(c *gin.Context, vendorID int) *model.Vendor {
	if !RequireOwnership(c, vendorID) {
		return nil
	}
	v, err := LoadByID(vendorID)
	if err != nil {
		httpx.Internal(c, "vendor.loadOwned", err)
		return nil
	}
	if v == nil {
		httpx.NotFound(c, "Registrasi tidak ditemukan")
		return nil
	}
	return v
}

// GET /api/vendor/registrations — daftar registrasi milik supplier.
func ListMine(c *gin.Context) {
	mine, err := LoadOwnedBy(auth.VendorID(c))
	if err != nil {
		httpx.Internal(c, "vendor.ListMine", err)
		return
	}

	// RejectedCount dipakai portal untuk badge "n data perlu diperbaiki".
	// EditRequestStatus dipakai untuk memberi tahu supplier bahwa permintaan
	// perubahannya masih menunggu keputusan — tanpa itu, registrasi tetap
	// terlihat "Disetujui" seolah tidak ada apa-apa yang sedang berjalan.
	type listItem struct {
		model.Vendor
		RejectedCount     int    `json:"rejected_count"`
		EditRequestStatus string `json:"edit_request_status,omitempty"`

		// Permintaan ubah data yang TERAKHIR sudah diputuskan, beserta kapan.
		//
		// Dipakai linimasa portal sebagai langkah kelima. Tanpa keduanya,
		// keputusan atas sebuah permintaan membuat linimasa mundur ke "Disetujui"
		// — seolah pengajuannya tidak pernah ada, padahal itu justru babak yang
		// paling ingin diketahui supplier.
		LastChangeStatus string `json:"last_change_status,omitempty"`
		LastChangeAt     string `json:"last_change_at,omitempty"`
	}

	items := make([]listItem, 0, len(mine))
	for i := range mine {
		count := 0
		if mine[i].Status == workflow.StatusRejected {
			_ = database.DB.QueryRow(`SELECT COUNT(*) FROM vendor_field_reviews
				WHERE vendor_id = $1 AND status = $2`,
				mine[i].ID, workflow.DecisionRejected).Scan(&count)
		}

		// Hanya permintaan yang masih menggantung yang ditandai. Yang sudah
		// disetujui langsung diterapkan dan registrasinya berubah status,
		// jadi menandainya terus-menerus justru menyesatkan.
		requestStatus := ""
		_ = database.DB.QueryRow(`SELECT status FROM vendor_edit_requests
			WHERE vendor_id = $1 AND status = $2
			ORDER BY id DESC LIMIT 1`,
			mine[i].ID, model.EditRequestPending).Scan(&requestStatus)

		// Keputusan terakhir atas permintaan ubah data. "applied" ikut dihitung
		// sebagai diputuskan: statusnya berubah begitu perubahannya diterapkan,
		// dan bagi supplier keduanya satu peristiwa yang sama.
		lastStatus, lastAt := "", ""
		_ = database.DB.QueryRow(`SELECT status, COALESCE(to_char(decided_at, 'YYYY-MM-DD HH24:MI'), '')
			FROM vendor_edit_requests
			WHERE vendor_id = $1 AND status <> $2
			ORDER BY id DESC LIMIT 1`,
			mine[i].ID, model.EditRequestPending).Scan(&lastStatus, &lastAt)

		// Angka kemajuan per tim tidak ikut ke supplier.
		//
		// Verifikasi paralel tiga tim adalah cara JNE bekerja di dalam, bukan
		// janji kepada suppliernya. "2 dari 3 bagian selesai" hanya menimbulkan
		// pertanyaan yang tidak bisa dijawab dari luar — bagian mana, siapa, dan
		// kenapa yang satu lebih lama. Dikosongkan di sini, bukan hanya
		// disembunyikan di layar, karena jawaban API pun dibaca orang.
		v := mine[i]
		v.ReviewStage = 0

		items = append(items, listItem{
			Vendor:            v,
			RejectedCount:     count,
			EditRequestStatus: requestStatus,
			LastChangeStatus:  lastStatus,
			LastChangeAt:      lastAt,
		})
	}
	httpx.OK(c, items)
}

// FieldLister disuntikkan dari main untuk menghindari import cycle:
// daftar field yang bisa direview didefinisikan di package review,
// sementara package review sendiri membutuhkan package vendor.
type FieldLister func(*model.Vendor) []model.FieldRef

var listFields FieldLister = func(*model.Vendor) []model.FieldRef { return nil }

// listSupplierFields sama, plus kolom opsional yang masih kosong.
//
// Dua daftar, bukan satu, karena keduanya menjawab pertanyaan yang berbeda:
// "apa yang perlu diputuskan reviewer" tidak sama dengan "apa yang boleh
// diisi supplier". Menyatukannya berarti salah satunya jadi keliru — entah
// reviewer diminta menyetujui kolom kosong, atau supplier kehilangan jalan
// untuk melengkapinya.
var listSupplierFields FieldLister = func(*model.Vendor) []model.FieldRef { return nil }

// SetFieldLister dipanggil sekali saat startup.
func SetFieldLister(f FieldLister) { listFields = f }

// SetSupplierFieldLister dipanggil sekali saat startup.
func SetSupplierFieldLister(f FieldLister) { listSupplierFields = f }

// GET /api/vendor/registrations/:id — detail registrasi + status tiap field.
func GetMine(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	v := loadOwned(c, id)
	if v == nil {
		return
	}

	reviews, err := latestFieldReviews(id)
	if err != nil {
		httpx.Internal(c, "vendor.GetMine/reviews", err)
		return
	}

	unlocked, allOpen, err := EditableFields(v)
	if err != nil {
		httpx.Internal(c, "vendor.GetMine/unlocked", err)
		return
	}
	touched, err := TouchedKeys(id)
	if err != nil {
		httpx.Internal(c, "vendor.GetMine/touched", err)
		return
	}
	openRequest, err := OpenEditRequest(id)
	if err != nil {
		httpx.Internal(c, "vendor.GetMine/request", err)
		return
	}

	lastStatus, lastAt := "", ""
	_ = database.DB.QueryRow(`SELECT status, COALESCE(to_char(decided_at, 'YYYY-MM-DD HH24:MI'), '')
		FROM vendor_edit_requests
		WHERE vendor_id = $1 AND status <> $2
		ORDER BY id DESC LIMIT 1`,
		id, model.EditRequestPending).Scan(&lastStatus, &lastAt)

	lastChange, err := lastEditRequestTrack(id)
	if err != nil {
		httpx.Internal(c, "vendor.GetMine/track", err)
		return
	}

	// Berkas yang wajib diunggah ulang karena perbaikan yang sudah disimpan.
	fixDocs, err := FixDocNeeds(v)
	if err != nil {
		httpx.Internal(c, "vendor.GetMine/fixdocs", err)
		return
	}

	// Angka kemajuan per tim tidak ikut ke supplier — alasannya di ListMine.
	v.ReviewStage = 0

	httpx.OK(c, gin.H{
		"vendor":  v,
		"fields":  listSupplierFields(v),
		"reviews": reviews,

		// Field mana yang boleh disentuh sekarang. Dulu frontend menyimpulkannya
		// sendiri dari status "rejected"; sekarang server yang menentukan, supaya
		// isian tidak lagi menghilang begitu perubahannya disimpan.
		"unlocked": unlocked,
		"all_open": allOpen,
		"touched":  touched,
		"editable": allOpen || len(unlocked) > 0,

		// Kolom yang ikut dibuka karena kolom lain ditolak → nama kolom yang
		// ditolak itu, untuk kalimat "ikut diisi ulang karena ...".
		"dependent_of": DependentReasons(v, unlocked),
		// Berkas yang wajib diunggah karena isian yang diubah (fixdocs.go).
		"fix_doc_needs": fixDocs,

		// Blok field yang saling bergantung, dipakai untuk menjelaskan kenapa
		// sebuah kolom ikut terbuka padahal tidak diminta.
		"blocks": workflow.Blocks,

		"open_request": openRequest,
		"can_request":  v.Status == workflow.StatusApproved && openRequest == nil,

		// Permintaan terakhir yang sudah diputuskan — langkah kelima linimasa.
		"last_change_status": lastStatus,
		"last_change_at":     lastAt,

		// Permintaan ubah data TERAKHIR (menunggu atau sudah diputuskan) untuk
		// tracker permintaan di portal: kapan diajukan, kapan diputuskan,
		// alasan bila ditolak, dan apakah perubahannya diverifikasi ulang.
		"edit_track": lastChange,
	})
}

// editTrack = satu permintaan ubah data dari sudut pandang supplier. Nama
// pemutus dan tim tidak ikut — sama dengan linimasa.
type editTrack struct {
	ID           int    `json:"id"`
	Status       string `json:"status"`
	Reason       string `json:"reason"`
	DecisionNote string `json:"decision_note"`
	CreatedAt    string `json:"created_at"`
	DecidedAt    string `json:"decided_at"`
	Reverify     bool   `json:"reverify"`
	FieldCount   int    `json:"field_count"`
}

func lastEditRequestTrack(vendorID int) (*editTrack, error) {
	var t editTrack
	err := database.DB.QueryRow(`SELECT r.id, r.status, r.reason, r.decision_note,
			to_char(r.created_at, 'YYYY-MM-DD HH24:MI'),
			COALESCE(to_char(r.decided_at, 'YYYY-MM-DD HH24:MI'), ''),
			r.reverify,
			(SELECT COUNT(*) FROM vendor_edit_request_fields f WHERE f.request_id = r.id)
		FROM vendor_edit_requests r
		WHERE r.vendor_id = $1
		ORDER BY r.id DESC LIMIT 1`, vendorID).Scan(
		&t.ID, &t.Status, &t.Reason, &t.DecisionNote, &t.CreatedAt, &t.DecidedAt, &t.Reverify, &t.FieldCount)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &t, nil
}

// latestFieldReviews mengambil keputusan TERAKHIR per field. Supplier tidak perlu
// melihat riwayat tiap stage, dan nama reviewer internal tidak dibagikan.
func latestFieldReviews(vendorID int) ([]model.FieldReview, error) {
	rows, err := database.DB.Query(`
		SELECT DISTINCT ON (field_key) field_key, stage, status, note,
		       to_char(updated_at, 'YYYY-MM-DD HH24:MI')
		FROM vendor_field_reviews
		WHERE vendor_id = $1
		ORDER BY field_key, stage DESC`, vendorID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.FieldReview{}
	for rows.Next() {
		var r model.FieldReview
		if err := rows.Scan(&r.FieldKey, &r.Stage, &r.Status, &r.Note, &r.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// POST /api/vendor/registrations/:id/submit — kirim atau kirim ulang untuk diverifikasi.
func SubmitMine(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	v := loadOwned(c, id)
	if v == nil {
		return
	}

	unlocked, allOpen, err := EditableFields(v)
	if err != nil {
		httpx.Internal(c, "vendor.SubmitMine/unlocked", err)
		return
	}

	switch v.Status {
	case workflow.StatusSubmitted:
		httpx.Conflict(c, "Registrasi ini sedang dalam proses verifikasi")
		return
	case workflow.StatusApproved:
		// Registrasi yang sudah disetujui hanya boleh dikirim ulang bila
		// Procurement memang membuka field tertentu lewat permintaan ubah data.
		if len(unlocked) == 0 {
			httpx.Conflict(c, "Registrasi ini sudah disetujui. "+
				"Ajukan permintaan ubah data bila ada yang perlu diperbarui.")
			return
		}
	}
	// Sama seperti saat registrasi dibuat: objek pajak wajib untuk supplier
	// Indonesia, tidak untuk vendor luar negeri.
	//
	// Pemeriksaan ini kembar dengan yang di handler.Create, dan itu memang
	// perlu — keduanya menjaga pintu yang berbeda. Yang tidak boleh terjadi
	// adalah keduanya berbeda pendapat, seperti sempat terjadi: pembuatan
	// sudah membolehkan vendor luar negeri, tetapi pengirimannya masih menolak,
	// sehingga registrasinya tersimpan sebagai draf yang tidak bisa dikirim.
	if len(v.Mappings) == 0 && countryOr(v.Country) == DefaultCountry {
		httpx.BadRequest(c, "Minimal satu objek pajak wajib diisi")
		return
	}

	// Objek pajak penampung wajib punya keterangan, dan itu diperiksa DI SINI —
	// di gerbang kirim, bukan hanya saat registrasi dibuat.
	//
	// Datanya bisa berubah lewat tiga pintu: pembuatan, perbaikan setelah
	// penolakan, dan permintaan ubah data yang disetujui. Memasang penjaganya
	// di tiap pintu berarti tiga tempat yang harus selalu sepakat; memasangnya
	// di gerbang berarti satu tempat yang tidak bisa dilewati siapa pun.
	if kosong := mappingsMissingNote(v); len(kosong) > 0 {
		httpx.BadRequest(c, fmt.Sprintf(
			"Objek pajak yang bersifat lain-lain wajib diberi keterangan: %s. "+
				"Tuliskan biaya apa yang sebenarnya dimaksud.", strings.Join(kosong, ", ")))
		return
	}

	// Setiap field yang terbuka wajib sudah ditinjau. Inilah yang mencegah kota
	// berubah sementara kecamatan dan kode posnya tertinggal — anggota satu blok
	// dibuka bersama, jadi harus diperiksa bersama juga.
	if !allOpen {
		pending, err := UnreviewedKeys(id)
		if err != nil {
			httpx.Internal(c, "vendor.SubmitMine/pending", err)
			return
		}
		if len(pending) > 0 {
			labels := fieldLabels(v, pending)
			c.JSON(http.StatusBadRequest, gin.H{
				"error": fmt.Sprintf(
					"Masih ada %d data yang belum Anda periksa: %s. "+
						"Data ini terbuka bersama karena isinya saling terkait, jadi harus diperiksa bersama juga.",
					len(pending), strings.Join(labels, ", ")),
				"pending_review": labels,
			})
			return
		}

		if err := requireSupportingDocuments(c, v, unlocked); err != nil {
			return
		}

		// Perbaikan yang mengubah isi berkas (nomor NPWP, Status PKP, nomor
		// atau nama rekening, objek pajak) wajib disertai berkas barunya —
		// aturan yang sama dengan permintaan ubah data (lihat fixdocs.go).
		needs, err := FixDocNeeds(v)
		if err != nil {
			httpx.Internal(c, "vendor.SubmitMine/fixdocs", err)
			return
		}
		if kurang := pendingFixDocs(needs); kurang != "" {
			c.JSON(http.StatusBadRequest, gin.H{
				"error": "Perubahan yang Anda simpan mewajibkan berkas terbaru: " + kurang +
					". Unggah berkasnya di bagian \"Berkas wajib karena perubahan\" sebelum mengirim ulang.",
				"fix_doc_needs": needs,
			})
			return
		}
	}

	// Kirim ulang setelah perbaikan: hanya keputusan yang sudah tidak berlaku
	// yang dibuang. Bagian yang sudah disetujui dan tidak disentuh tetap sah,
	// jadi reviewer tidak memeriksa ulang data yang sama (lihat resubmit.go).
	isResubmission := v.Status == workflow.StatusRejected || v.Status == workflow.StatusApproved
	signoffsKept, rolesToRedo := 0, []string{}
	rejectedBy := map[string]string{}
	if isResubmission {
		reset, err := resetReview(v, true)
		signoffsKept, rolesToRedo, rejectedBy = reset.kept, reset.redo, reset.rejectedBy
		if err != nil {
			httpx.Internal(c, "vendor.SubmitMine/reset", err)
			return
		}
	}

	revisionStep := 0
	if isResubmission {
		revisionStep = 1
	}
	if _, err := database.DB.Exec(`UPDATE vendors
		SET status = $1, review_stage = $2, revision = revision + $3,
		    submitted_at = now(), reviewed_at = NULL
		WHERE id = $4`,
		workflow.StatusSubmitted, signoffsKept, revisionStep, id); err != nil {
		httpx.Internal(c, "vendor.SubmitMine/update", err)
		return
	}

	// Mulai sekarang datanya menjadi urusan reviewer lagi, jadi seluruh field
	// yang tadi terbuka ditutup kembali.
	if err := ClearUnlocks(database.DB, id); err != nil {
		httpx.Internal(c, "vendor.SubmitMine/clear-unlocks", err)
		return
	}

	if isResubmission {
		LogEvent(database.DB, id, v.Revision+1, "Dikirim ulang untuk diverifikasi",
			resubmitMessage(rolesToRedo), ActorSupplier)
	} else {
		LogEvent(database.DB, id, v.Revision, "Registrasi dikirim untuk diverifikasi", "", ActorSupplier)
	}

	v.Status = workflow.StatusSubmitted
	if isResubmission {
		// Kiriman ulang: supplier mendapat konfirmasi perbaikannya, dan tim
		// yang masih punya pekerjaan dikabari data apa yang menunggu mereka.
		// Tanpa email ini tim baru tahu dari ringkasan harian keesokan harinya.
		mailer.RegistrationResubmitted(NotifyEmail(v), v, len(rolesToRedo) > 0)
		notifyResubmission(v, rolesToRedo, rejectedBy)
	} else {
		mailer.RegistrationSubmitted(NotifyEmail(v), v)
	}

	response := gin.H{"ok": true, "status": workflow.StatusSubmitted}
	if isResubmission {
		response["revision"] = v.Revision + 1
		response["roles_to_recheck"] = rolesToRedo
		response["message"] = resubmitMessage(rolesToRedo)
	}
	httpx.OK(c, response)
}

// requireSupportingDocuments menahan pengiriman bila blok data sensitif diubah
// tanpa bukti terbaru.
//
// Nomor rekening dan NPWP adalah dua data yang paling merugikan bila salah:
// pembayaran bisa masuk ke rekening orang lain, dan potongan pajak bisa
// dihitung atas nama yang keliru.
//
// TETAPI hanya berlaku pada perubahan yang DIAJUKAN SUPPLIER SENDIRI.
//
// Bedanya bukan soal seberapa sensitif datanya, melainkan siapa yang sudah
// melihat buktinya:
//
//	requested — supplier mengubah data yang sudah disetujui. Belum ada satu
//	            pun mata internal yang melihat rekening barunya. Dokumen itu
//	            satu-satunya bukti, dan wajar diwajibkan.
//
//	rejected  — verifikator BARU SAJA memegang buku rekeningnya, lalu berkata
//	            "nomor yang Anda ketik tidak cocok". Menyuruh supplier
//	            mengunggah ulang berkas yang sama tidak menambah bukti apa
//	            pun — ia hanya menuntut supplier membuktikan ulang hal yang
//	            sudah dipakai verifikator sebagai dasar penolakannya.
//
// Aturan lama tidak membedakan keduanya, dan akibatnya buntu: nomor rekening
// ditolak, buku rekeningnya justru DISETUJUI, dan supplier tidak bisa mengirim
// ulang karena diminta mengunggah dokumen yang sudah dinyatakan benar.
//
// Sisi rawannya diakui: supplier bisa mengganti nomornya ke rekening yang
// sama sekali lain, bukan sekadar membetulkan salah ketik. Yang menangkap itu
// tetap verifikator pada putaran berikutnya — ia melihat nilai barunya
// berdampingan dengan buku rekening yang ada, dan boleh menolak lagi sambil
// meminta dokumennya. Menahan di sini tidak menambah keamanan, hanya
// memindahkan kebuntuan ke pihak yang tidak bisa menyelesaikannya.
//
// PEMBARUAN 2026-12: atas permintaan tim, data yang DITOLAK dan tercetak di
// sebuah berkas kini mewajibkan berkasnya diunggah ulang juga — atau
// dinyatakan sesuai oleh supplier, dan pernyataan itu terlihat verifikator.
// Aturannya tinggal di FixDocNeeds (fixdocs_rejected.go), bukan di sini; fungsi
// ini tetap hanya mengurus blok yang dibuka permintaan ubah data.
//
// Error sudah ditulis ke response; pemanggil cukup return.
func requireSupportingDocuments(c *gin.Context, v *model.Vendor, unlocked map[string]string) error {
	keys := make([]string, 0, len(unlocked))
	for k, reason := range unlocked {
		if reason == UnlockRejected {
			continue
		}
		keys = append(keys, k)
	}
	if len(keys) == 0 {
		return nil
	}

	for _, block := range workflow.RequiredDocsFor(keys) {
		var fresh int
		if err := database.DB.QueryRow(`
			SELECT COUNT(*) FROM vendor_documents d
			WHERE d.vendor_id = $1 AND d.doc_type = $2
			  AND d.uploaded_at >= COALESCE(
			      (SELECT MIN(u.created_at) FROM vendor_edit_unlocks u WHERE u.vendor_id = $1),
			      d.uploaded_at)`,
			v.ID, block.RequiredDoc).Scan(&fresh); err != nil {
			httpx.Internal(c, "vendor.SubmitMine/docs", err)
			return err
		}
		if fresh == 0 {
			err := fmt.Errorf("dokumen %q belum diunggah ulang", block.RequiredDoc)
			c.JSON(http.StatusBadRequest, gin.H{
				"error": fmt.Sprintf(
					"Perubahan %s wajib disertai dokumen %q yang terbaru. %s",
					block.Label, block.RequiredDoc, block.DocHint),
				"required_doc": block.RequiredDoc,
			})
			return err
		}
	}
	return nil
}

// resubmitMessage menjelaskan ke supplier bahwa yang diperiksa ulang hanya
// yang berubah — tanpa menyebut bagian mana di dalam JNE yang mengerjakannya.
//
// Nama tim sengaja tidak masuk. Pesan ini tersimpan di riwayat yang dibaca
// supplier, dan pembagian kerja tiga tim adalah cara JNE bekerja di dalam,
// bukan janji kepada suppliernya. Yang bisa ia tindaklanjuti cuma satu hal:
// apakah ia masih perlu mengerjakan sesuatu. Daftar tim tetap ada di log
// server dan di email ke verifikatornya.
// notifyResubmission mengabari siapa saja yang harus memeriksa ulang.
//
// Data yang tadinya DITOLAK dikabarkan ke PIC yang menolaknya, ke alamat email
// akunnya sendiri (UAT 2026-11-26): dialah yang tahu apa yang ia minta
// diperbaiki. Sisanya — data baru, atau yang penolaknya tidak beremail / sudah
// nonaktif — tetap dikabarkan ke alamat tim seperti sebelumnya.
func notifyResubmission(v *model.Vendor, roles []string, rejectedBy map[string]string) {
	if len(roles) == 0 {
		return
	}
	emails, err := auth.StaffEmailsByRole()
	if err != nil {
		log.Printf("kirim ulang vendor=%d: email tim tidak terbaca: %v", v.ID, err)
		return
	}
	accounts, err := auth.StaffAccountsWithEmail()
	if err != nil {
		log.Printf("kirim ulang vendor=%d: email PIC tidak terbaca: %v", v.ID, err)
	}
	emailOf := map[string]string{}
	for _, a := range accounts {
		emailOf[a.Username] = a.Email
	}
	decided, err := decidedFieldKeys(v.ID)
	if err != nil {
		log.Printf("kirim ulang vendor=%d: keputusan tidak terbaca: %v", v.ID, err)
		return
	}
	fields := model.DecidableFields(listFields(v))
	for _, role := range roles {
		inScope := map[string]bool{}
		for _, sc := range workflow.ScopesOf(role) {
			inScope[sc] = true
		}
		// PIC penolak → data yang ia tolak; urutan PIC mengikuti urutan field.
		perPIC := map[string][]string{}
		pics := []string{}
		teamLabels := []string{}
		for _, f := range fields {
			if !inScope[f.Scope] || decided[f.Key] {
				continue
			}
			if who := rejectedBy[f.Key]; who != "" && emailOf[who] != "" {
				if _, ok := perPIC[who]; !ok {
					pics = append(pics, who)
				}
				perPIC[who] = append(perPIC[who], f.Label)
				continue
			}
			teamLabels = append(teamLabels, f.Label)
		}
		for _, who := range pics {
			mailer.ResubmissionFixedForReviewer(emailOf[who], v, workflow.RoleLabel(role), who, perPIC[who])
		}
		// Alamat tim hanya bila masih ada yang belum dikabarkan ke PIC mana pun
		// — atau tidak ada PIC sama sekali (mis. sign-off dicabut tanpa field
		// yang tertinggal, kasus lama).
		if to := emails[role]; to != "" && (len(teamLabels) > 0 || len(pics) == 0) {
			mailer.ResubmissionReviewNeeded(to, v, workflow.RoleLabel(role), teamLabels)
		}
		log.Printf("kirim ulang vendor=%d: %s dikabari — PIC %v, alamat tim %d data", v.ID, role, pics, len(teamLabels))
	}
}

func resubmitMessage(rolesToRedo []string) string {
	if len(rolesToRedo) == 0 {
		return "Registrasi terkirim. Seluruh data sudah pernah disetujui sebelumnya."
	}
	return "Registrasi terkirim. Yang diperiksa ulang hanya data yang berubah — " +
		"yang sudah disetujui tidak diulang."
}

// PUT /api/vendor/registrations/:id — perbaiki field yang ditolak.
//
// Body: { "fields": { "vendor.address": "...", "contact.7.phone": "...",
//
//	"mapping.3.kode_boq": "..." } }
func UpdateMine(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}

	var in model.VendorFixInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid: "+err.Error())
		return
	}

	v := loadOwned(c, id)
	if v == nil {
		return
	}

	// Yang menentukan boleh-tidaknya sebuah field diubah adalah daftar field yang
	// terbuka, bukan status keputusan reviewer. Daftar itu bertahan sampai
	// registrasi dikirim ulang, jadi supplier yang salah pencet bisa membetulkan
	// isiannya berkali-kali tanpa kehilangan kolomnya.
	unlocked, allOpen, err := EditableFields(v)
	if err != nil {
		httpx.Internal(c, "vendor.UpdateMine/unlocked", err)
		return
	}
	if !allOpen && len(unlocked) == 0 {
		httpx.Conflict(c, "Tidak ada data yang sedang terbuka untuk diubah. "+
			"Ajukan permintaan perubahan lebih dulu bila registrasi Anda sudah disetujui.")
		return
	}

	tx, err := database.DB.Begin()
	if err != nil {
		httpx.Internal(c, "vendor.UpdateMine/begin", err)
		return
	}
	defer tx.Rollback()

	updated := 0
	// Yang dihitung untuk pesan adalah DATA, bukan kolom: satu rekening yang
	// disimpan tujuh kolomnya tetap satu perubahan (uji 2026-12-22).
	perData := map[string]bool{}
	for _, key := range OrderedFixKeys(in.Fields) {
		value := in.Fields[key]
		if !CanEditField(unlocked, allOpen, key) {
			httpx.Forbidden(c, "Data ini tidak sedang terbuka untuk diubah: "+labelOfFix(v, key))
			return
		}
		if err := applyFieldFix(tx, id, v.Revision, key, value, labelOfFix(v, key)); err != nil {
			httpx.BadRequest(c, err.Error())
			return
		}
		updated++
		if rk := reviewKeyOf(key); rk != "" {
			perData[rk] = true
		} else {
			perData[key] = true
		}
	}

	if err := syncPrimaryContactFromContacts(tx, id); err != nil {
		httpx.Internal(c, "vendor.UpdateMine/sync", err)
		return
	}
	if err := syncPrimaryBankFromAccounts(tx, id); err != nil {
		httpx.Internal(c, "vendor.UpdateMine/bank-sync", err)
		return
	}
	if err := tx.Commit(); err != nil {
		httpx.Internal(c, "vendor.UpdateMine/commit", err)
		return
	}

	pending, err := UnreviewedKeys(id)
	if err != nil {
		httpx.Internal(c, "vendor.UpdateMine/pending", err)
		return
	}

	httpx.OK(c, gin.H{
		"ok":      true,
		"updated": updated,
		// Sisa field yang masih harus ditinjau — supaya frontend bisa berkata
		// "tinggal 2 lagi" alih-alih membiarkan supplier menebak.
		"pending_review": fieldLabels(v, pending),
		"message":        savedMessage(len(perData), len(pending)),
	})
}

// savedMessage menegaskan bahwa menyimpan tidak mengunci apa pun.
func savedMessage(updated, pending int) string {
	base := fmt.Sprintf("%d perubahan tersimpan dan masih bisa Anda ubah lagi.", updated)
	if pending > 0 {
		return fmt.Sprintf("%s Masih ada %d data yang perlu Anda periksa sebelum bisa dikirim.", base, pending)
	}
	return base + " Silakan kirim bila sudah yakin."
}

// labelOfFix menerjemahkan key perbaikan menjadi label yang dikenal supplier.
func labelOfFix(v *model.Vendor, fixKey string) string {
	return FieldLabel(v, reviewKeyOf(fixKey))
}

// DELETE /api/vendor/registrations/:id — hapus registrasi yang masih draft.
func DeleteMine(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	v := loadOwned(c, id)
	if v == nil {
		return
	}
	if v.Status != workflow.StatusDraft {
		httpx.Conflict(c, "Hanya registrasi berstatus draft yang bisa dihapus")
		return
	}
	if _, err := database.DB.Exec(`DELETE FROM vendors WHERE id = $1`, id); err != nil {
		httpx.Internal(c, "vendor.DeleteMine", err)
		return
	}
	httpx.Done(c)
}

// NotifyEmail memilih alamat tujuan notifikasi: email akun pemilik registrasi,
// lalu email di form, lalu email contact person.
// mappingsMissingNote mendaftar objek pajak penampung yang keterangannya masih
// kosong. Kosong berarti tidak ada yang kurang.
func mappingsMissingNote(v *model.Vendor) []string {
	out := []string{}
	for i, m := range v.Mappings {
		if !RequiresNote(m.ObjectCategory, m.ObjectType, m.Qualification) {
			continue
		}
		if strings.TrimSpace(m.Note) != "" {
			continue
		}
		label := fmt.Sprintf("Objek Pajak #%d", i+1)
		if m.KodeBoq != "" {
			label += " (BOQ " + m.KodeBoq + ")"
		}
		out = append(out, label)
	}
	return out
}

func NotifyEmail(v *model.Vendor) string {
	for _, candidate := range []string{v.OwnerEmail, v.Email} {
		if strings.TrimSpace(candidate) != "" {
			return candidate
		}
	}
	for _, ct := range v.Contacts {
		if strings.TrimSpace(ct.Email) != "" {
			return ct.Email
		}
	}
	return ""
}
