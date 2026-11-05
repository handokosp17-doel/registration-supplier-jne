package vendor

// Koreksi data registrasi oleh tim internal.
//
// Dari tim verifikator, koreksi tidak langsung berlaku: ia diajukan dan baru
// diterapkan setelah superadmin menyetujuinya — yang mengedit dan yang
// menyetujui dua orang berbeda (lihat correction_request.go). Edit superadmin
// langsung berlaku karena dialah penyetujunya. Aturan di bawah berlaku saat
// koreksinya DITERAPKAN, lewat jalur mana pun.
//
// Berlaku untuk SEMUA registrasi — yang didaftarkan supplier sendiri maupun
// yang masuk lewat impor dan input tim internal. Sebelumnya jalur ini hanya
// terbuka untuk vendor impor, dengan alasan yang terdengar masuk akal: kalau
// tim internal boleh menulis ke kolom yang sama dengan supplier, perbedaan
// antara "yang dinyatakan supplier" dan "yang diperiksa JNE" jadi kabur.
//
// Yang menjaga perbedaan itu ternyata bukan siapa yang boleh mengetik,
// melainkan apa yang tercatat. Setiap koreksi lewat sini masuk ke riwayat
// dengan nama petugasnya dan penanda Tim Internal, jadi "siapa yang menulis
// nilai ini" tetap terjawab persis. Yang hilang bila jalurnya ditutup adalah
// hal lain: salah ketik satu digit rekening memaksa seluruh registrasi ditolak
// dan supplier disuruh mengirim ulang data yang sebenarnya sudah benar
// menurutnya.
//
// Koreksi MENGULANG verifikasi, tetapi hanya untuk data yang benar-benar
// disentuh. Nilai yang sudah dicentang tiga tim lalu diganti diam-diam adalah
// persetujuan atas sesuatu yang tidak pernah mereka lihat — dan itu berlaku
// sama apakah yang mengganti supplier atau tim internal sendiri. Karena itu
// keputusan ketiga tim atas field yang dikoreksi dibatalkan, sign-off tim yang
// bagiannya jadi menggantung dicabut, dan registrasi yang tadinya disetujui
// kembali ke antrean.
//
// Yang TIDAK diulang: field yang tidak disentuh. Satu digit rekening yang
// diperbaiki tidak boleh memaksa tiga tim mencentang ulang dua ratus baris
// lainnya — tuntutan seperti itu dipenuhi dengan mencentang cepat, dan centang
// yang cepat tidak memeriksa apa pun.

import (
	"database/sql"
	"errors"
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
	"backend/internal/storage"
	"backend/internal/workflow"
)

// ActorStaff menandai perubahan yang dilakukan tim internal, bukan supplier.
//
// Riwayat perubahan dibaca belakangan untuk menjawab "siapa yang mengubah ini";
// memakai penanda yang sama dengan supplier akan membuat koreksi tim internal
// tampak seolah suppliernya sendiri yang mengetiknya.
const ActorStaff = "Tim Internal"

// CanCorrect menjawab siapa yang boleh mengedit data registrasi: role yang
// memegang tanggung jawab Edit Internal, serta superadmin. Data mana yang
// boleh diedit dibatasi outsideScope — data milik tim role-nya sendiri.
//
// Yang menilai tidak sekaligus menulis apa yang ia nilai: data yang diedit
// siapa pun kehilangan keputusan KETIGA tim, termasuk tim pengeditnya sendiri,
// editnya menunggu Head Department timnya, dan setiap edit tercatat di riwayat
// atas nama petugasnya.
func CanCorrect(role string) bool { return workflow.Can(role, workflow.PermEditInternal) }

// outsideScope mengembalikan key pertama yang BUKAN bagian akun ini, atau ""
// bila semuanya boleh diedit.
//
// Edit tim internal mengikuti pembagian verifikasi: Procurement mengedit
// Supplier Identity, Tax data perpajakan, Treasury rekening — masing-masing
// data yang memang ia verifikasi. Superadmin memegang semuanya. Key yang tidak
// dikenal dianggap di luar bagian: lebih baik ditolak daripada lolos tanpa
// pemilik.
func outsideScope(v *model.Vendor, role string, keys []string) string {
	if role == workflow.RoleAdmin {
		return ""
	}
	scopeOf := map[string]string{}
	for _, f := range listFields(v) {
		scopeOf[f.Key] = f.Scope
	}
	mine := map[string]bool{}
	for _, s := range workflow.ScopesOf(role) {
		mine[s] = true
	}
	for _, k := range keys {
		if s, ok := scopeOf[reviewKeyOfRequest(k)]; !ok || !mine[s] {
			return k
		}
	}
	return ""
}

// outsideScopeMessage = penjelasan untuk edit di luar bagian tim.
func outsideScopeMessage(v *model.Vendor, key string) string {
	return fmt.Sprintf("%s bukan bagian tim Anda. Tim internal hanya bisa mengedit data yang "+
		"diverifikasinya sendiri; minta tim pemilik data ini yang mengeditnya.", FieldLabel(v, reviewKeyOfRequest(key)))
}

type correctionInput struct {
	Fields map[string]string `json:"fields" binding:"required"`
}

// PUT /api/vendors/:id/correction — koreksi data registrasi oleh tim internal.
//
// Dari tim verifikator, koreksi ini hanya DIAJUKAN: datanya belum berubah
// sampai superadmin menyetujuinya (lihat correction_request.go). Superadmin
// sendiri adalah penyetujunya, jadi editnya langsung berlaku.
func Correct(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	// Izin diperiksa sebelum apa pun dibaca: jawaban "tidak boleh" tidak perlu
	// tahu registrasinya ada atau tidak, dan yang tidak berhak tidak berhak
	// pula memancing keberadaan sebuah id lewat bedanya pesan error.
	if !requirePermission(c, workflow.PermEditInternal, "mengedit data registrasi") {
		return
	}

	v, err := LoadByID(id)
	if err != nil || v == nil {
		httpx.NotFound(c, "Registrasi tidak ditemukan")
		return
	}
	// Selama verifikasi berjalan datanya dikunci, juga untuk tim internal: nilai
	// yang berganti di tengah pemeriksaan membuat tim yang sedang mencentang
	// menilai sesuatu yang sudah tidak ada.
	if v.Status == workflow.StatusSubmitted {
		httpx.Conflict(c, "Registrasi ini sedang dalam proses verifikasi, jadi datanya tidak bisa dikoreksi sekarang.")
		return
	}

	fields, files, ok := readCorrectionInput(c)
	if !ok {
		return
	}

	keys := make([]string, 0, len(fields))
	for k := range fields {
		keys = append(keys, k)
	}
	if k := outsideScope(v, auth.Role(c), keys); k != "" {
		httpx.Forbidden(c, outsideScopeMessage(v, k))
		return
	}

	// Berkas yang wajib ikut (kartu NPWP, buku rekening) tidak diperiksa
	// terhadap ownership: ia akibat edit yang sah, bukan edit tersendiri.
	needs, err := correctionDocNeeds(v, fields)
	if err != nil {
		httpx.Internal(c, "vendor.Correct/docneeds", err)
		return
	}
	docs, ok := saveCorrectionSwaps(c, v, needs, files)
	if !ok {
		return
	}

	staf := auth.Username(c)
	if CorrectionNeedsApproval(auth.Role(c)) {
		proposeCorrection(c, v, fields, docs, staf, auth.Role(c))
		return
	}

	rolesToRedo, err := applyCorrection(v, fields, docs, staf, nil, nil)
	if err != nil {
		removeSwapFiles(docs)
		respondCorrectionError(c, "vendor.Correct", err)
		return
	}
	httpx.OK(c, gin.H{
		"ok":            true,
		"updated":       len(fields) + len(docs),
		"recheck_roles": rolesToRedo,
		"message":       correctionMessage(len(fields)+len(docs), rolesToRedo),
	})
}

// correctionError = koreksi yang ditolak karena isinya (400) atau keadaannya
// (409), dibedakan dari galat server.
type correctionError struct {
	status int
	msg    string
}

func (e *correctionError) Error() string { return e.msg }

func respondCorrectionError(c *gin.Context, where string, err error) {
	var ce *correctionError
	if errors.As(err, &ce) {
		c.JSON(ce.status, gin.H{"error": ce.msg})
		return
	}
	httpx.Internal(c, where, err)
}

// applyCorrection menulis koreksi ke data registrasi, lalu menjalankan
// seluruh akibatnya: verifikasi field yang disentuh diulang, tim yang
// bagiannya terbuka lagi dikabari, dan supplier diberi tahu apa yang berubah.
//
// expectBefore (boleh nil) = isi tiap field saat koreksinya diajukan. Bila
// isinya sudah lain saat disetujui, koreksinya dibatalkan: persetujuan itu
// diberikan atas "sebelum → sesudah" yang sudah tidak berlaku.
//
// docs = berkas pengganti yang wajib ikut (lihat correction_docs.go); sudah
// tersimpan di storage. Bila penerapannya gagal, pemanggil yang memutuskan
// berkas itu dibuang (edit langsung) atau dibiarkan (usulan tetap menunggu).
//
// inTx (boleh nil) dijalankan di transaksi yang sama sebelum commit — dipakai
// persetujuan untuk menandai usulannya, supaya data dan status usulan tidak
// pernah berbeda pendapat.
func applyCorrection(v *model.Vendor, fields map[string]string, docs []docSwap, editor string,
	expectBefore map[string]string, inTx func(*sql.Tx) error) ([]string, error) {
	id := v.ID
	tx, err := database.DB.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	// Registrasi yang sudah disetujui menyimpan isi sebelum editnya: bila
	// verifikasi ulang menolak hasil edit ini, datanya dikembalikan ke sana
	// (lihat staffedit_undo.go).
	simpan := v.Status == workflow.StatusApproved

	// Yang berubah, untuk email pemberitahuan ke supplier sesudah commit.
	berubah := make([]model.EditRequestField, 0, len(fields))
	for key, value := range fields {
		label := labelOfFix(v, key)
		if simpan {
			if err := rememberStaffEdit(tx, id, reviewKeyOf(key), editor); err != nil {
				return nil, err
			}
		}
		before, err := writeField(tx, id, v.Revision, key, value, label, editor+" ("+ActorStaff+")")
		if err != nil {
			return nil, &correctionError{http.StatusBadRequest, err.Error()}
		}
		if expectBefore != nil && strings.TrimSpace(before) != strings.TrimSpace(expectBefore[key]) {
			return nil, &correctionError{http.StatusConflict, fmt.Sprintf(
				"%s sudah berubah sejak koreksi ini diajukan (sekarang: %s). "+
					"Tolak usulan ini dan minta pengusulnya mengajukan ulang dari data terbaru.",
				label, kosongkan(before))}
		}
		lama, baru := correctionChange(key, before, value)
		if lama != baru {
			berubah = append(berubah, model.EditRequestField{
				FieldKey: key, Label: label, OldValue: lama, NewValue: baru, Requested: true,
			})
		}
		// Keputusan SELURUH tim atas field ini dibatalkan — invalidateFieldReview
		// menghapus barisnya tanpa memandang role, dan itu memang yang
		// dikehendaki: yang berubah bukan bagian satu tim saja, melainkan data
		// yang ketiganya pernah lihat.
		if err := invalidateFieldReview(tx, id, reviewKeyOf(key)); err != nil {
			return nil, err
		}
	}

	// Berkas pengganti dipasang di transaksi yang sama. Berkas lamanya baru
	// dibuang setelah commit — sebelum itu, transaksi yang gagal masih harus
	// bisa kembali ke berkas lama.
	buangLama := []string{}
	for _, d := range docs {
		if d.DocumentID <= 0 {
			f, err := insertCorrectionDocument(tx, v, d, editor)
			if err != nil {
				return nil, err
			}
			berubah = append(berubah, f)
			continue
		}
		key := d.key()
		label := FieldLabel(v, key)
		var oldFile, oldStored string
		if err := tx.QueryRow(
			`SELECT file_name, stored_name FROM vendor_documents WHERE id = $1 AND vendor_id = $2`,
			d.DocumentID, id).Scan(&oldFile, &oldStored); err != nil {
			return nil, &correctionError{http.StatusNotFound, label + " tidak ditemukan pada registrasi ini"}
		}
		if expectBefore != nil && oldFile != d.OldFileName {
			return nil, &correctionError{http.StatusConflict, fmt.Sprintf(
				"Berkas %s sudah diganti sejak usulan ini diajukan (sekarang: %s). "+
					"Tolak usulan ini dan minta pengusulnya mengajukan ulang.", label, oldFile)}
		}
		if simpan {
			if err := rememberStaffEdit(tx, id, key, editor); err != nil {
				return nil, err
			}
		}
		LogFieldChange(tx, id, v.Revision, key, label, oldFile, d.FileName, editor+" ("+ActorStaff+")")
		if err := replaceDocumentFile(tx, id, key, d.FileName, d.StoredName, false); err != nil {
			return nil, &correctionError{http.StatusBadRequest, err.Error()}
		}
		if err := applyDocMeta(tx, id, v.Revision, d.DocumentID, label, editor+" ("+ActorStaff+")", d.Meta); err != nil {
			return nil, err
		}
		if !simpan && oldStored != "" && oldStored != d.StoredName {
			buangLama = append(buangLama, oldStored)
		}
		berubah = append(berubah, model.EditRequestField{
			FieldKey: key, Label: label, OldValue: oldFile, NewValue: withMeta(d.FileName, d.Meta), Requested: true,
		})
	}

	// Kolom turunan disegarkan dengan fungsi yang sama seperti jalur supplier:
	// nama kontak utama dan rekening utama yang tersalin ke tabel vendors ikut
	// dipakai export dan staging ke ERP, dan salinan yang basi di sana tidak
	// akan pernah terlihat dari halaman ini.
	if err := syncPrimaryContactFromContacts(tx, id); err != nil {
		return nil, err
	}
	if err := syncPrimaryBankFromAccounts(tx, id); err != nil {
		return nil, err
	}
	if simpan {
		if err := recordStaffEditChanges(tx, id, berubah); err != nil {
			return nil, err
		}
	}
	if inTx != nil {
		if err := inTx(tx); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	for _, s := range buangLama {
		storage.Remove(s)
	}

	// Dibaca ulang dari database: sign-off mana yang masih berlaku dihitung dari
	// keputusan yang tersisa, dan keputusan itu baru saja berubah.
	fresh, err := LoadByID(id)
	if err != nil || fresh == nil {
		return nil, fmt.Errorf("baca ulang vendor %d: %v", id, err)
	}
	rolesToRedo, err := reopenForCorrection(fresh)
	if err != nil {
		return nil, err
	}

	// Catatan riwayat dibaca supplier juga, jadi tidak menyebut tim mana yang
	// harus bekerja lagi — alasannya di vendor.resubmitMessage. Daftar timnya
	// tetap ada di pesan yang dijawab ke layar staf (correctionMessage) dan di
	// email ke verifikatornya.
	catatan := labelList(v, fields)
	for _, d := range docs {
		catatan += ", berkas " + d.Label
	}
	if len(rolesToRedo) > 0 {
		catatan += " — perlu dicek ulang."
	}
	LogEvent(database.DB, id, v.Revision, "Data dikoreksi tim internal", catatan, editor)

	// Tim yang sign-off-nya dicabut diberi tahu. Tanpa ini, pekerjaan yang
	// kembali ke antrean mereka hanya terlihat oleh yang kebetulan membuka
	// dashboard.
	notifyReviewers(fresh, rolesToRedo, editFieldsOf(fresh, fields), editor+" ("+ActorStaff+")")

	// Supplier diberi tahu bahwa datanya diubah dari dalam.
	//
	// Itu datanya sendiri: ia yang menandatangani kebenarannya, ia yang akan
	// ditagih bila rekeningnya salah, dan tanpa kabar ini perubahan itu baru
	// ketahuan saat pembayaran mendarat di rekening yang tidak ia kenali. Emailnya
	// menyebut apa yang berubah — sebelum dan sesudah — tetapi tidak menyebut
	// siapa di dalam JNE yang mengubahnya.
	//
	// Hanya bila ada yang BENAR-BENAR berubah: menyimpan nilai yang sama tidak
	// mengubah apa pun, dan email tentang "perubahan" yang tidak ada hanya
	// mengajari orang untuk mengabaikan email berikutnya.
	if len(berubah) > 0 {
		mailer.DataCorrectedByStaff(NotifyEmail(fresh), fresh, berubah)
	}
	return rolesToRedo, nil
}

// correctionChange menyusun "sebelum → sesudah" sebuah koreksi dalam bentuk
// yang dibaca orang.
func correctionChange(key, before, value string) (string, string) {
	sesudah := describeProposedValue(key, value)
	if IsStaffOnlyField(key) {
		// Tarif/kategori khusus yang kosong berarti ikut tabel — ditulis
		// begitu, bukan "(kosong)", supaya supplier tidak mengira tarifnya
		// dihapus.
		if strings.TrimSpace(before) == "" {
			before = "(ikut tabel)"
		}
		if strings.TrimSpace(sesudah) == "" {
			sesudah = "(ikut tabel)"
		}
	}
	return strings.TrimSpace(before), strings.TrimSpace(sesudah)
}

func kosongkan(s string) string {
	if strings.TrimSpace(s) == "" {
		return "(kosong)"
	}
	return s
}

// reopenForCorrection mengembalikan registrasi ke antrean verifikasi setelah
// datanya dikoreksi, lalu menyebut tim mana saja yang harus bekerja lagi.
//
// Berbeda dari resetReviewForResubmission, fungsi ini TIDAK membuang keputusan
// berstatus "ditolak". Penolakan adalah daftar pekerjaan supplier; menghapusnya
// karena tim internal memperbaiki satu kolom lain akan menghilangkan alasan
// penolakan dari layar supplier yang sedang mengerjakannya.
func reopenForCorrection(v *model.Vendor) ([]string, error) {
	if err := lockCarriedApprovals(v.ID); err != nil {
		return nil, err
	}
	decided, err := decidedFieldKeys(v.ID)
	if err != nil {
		return nil, err
	}

	fields := listFields(v)
	rolesToRedo := []string{}
	for _, role := range workflow.Roles() {
		if roleFullyDecided(fields, workflow.ScopesOf(role), decided) {
			continue
		}
		rolesToRedo = append(rolesToRedo, role)
		if _, err := database.DB.Exec(
			`DELETE FROM vendor_review_signoffs WHERE vendor_id = $1 AND role = $2`,
			v.ID, role); err != nil {
			return nil, err
		}
	}
	if len(rolesToRedo) == 0 {
		return rolesToRedo, nil
	}

	var kept int
	if err := database.DB.QueryRow(
		`SELECT COUNT(*) FROM vendor_review_signoffs WHERE vendor_id = $1`, v.ID).Scan(&kept); err != nil {
		return nil, err
	}

	// Registrasi yang sudah disetujui kembali berstatus "menunggu verifikasi".
	// Membiarkannya "disetujui" sementara tiga tim masih harus mencentang berarti
	// dashboard menampilkan pekerjaan yang statusnya bilang sudah selesai.
	//
	// Yang TIDAK diubah: revision dan submitted_at. Keduanya menceritakan riwayat
	// supplier — "perbaikan ke-2", "dikirim tanggal sekian" — dan koreksi tim
	// internal bukan kiriman supplier. Registrasi yang masih ditolak juga
	// dibiarkan berstatus ditolak: supplier masih punya daftar pekerjaannya
	// sendiri, dan mengubahnya jadi "menunggu verifikasi" menyembunyikan daftar
	// itu dari layarnya.
	if v.Status == workflow.StatusApproved {
		if _, err := database.DB.Exec(`UPDATE vendors
			SET status = $1, review_stage = $2, reviewed_at = NULL
			WHERE id = $3`, workflow.StatusSubmitted, kept, v.ID); err != nil {
			return nil, err
		}
	}

	log.Printf("koreksi vendor=%d: %d bagian tetap disetujui, perlu dicek ulang: %v",
		v.ID, kept, rolesToRedo)
	return rolesToRedo, nil
}

// editFieldsOf merangkai data yang dikoreksi menjadi bentuk yang dipakai email
// pemberitahuan — label dan nilai barunya, bukan key mentah.
func editFieldsOf(v *model.Vendor, fields map[string]string) []model.EditRequestField {
	out := make([]model.EditRequestField, 0, len(fields))
	for key, value := range fields {
		out = append(out, model.EditRequestField{
			FieldKey: key,
			Label:    labelOfFix(v, key),
			NewValue: strings.TrimSpace(value),
		})
	}
	return out
}

func correctionMessage(n int, roles []string) string {
	if len(roles) == 0 {
		return fmt.Sprintf("%d data diedit.", n)
	}
	return fmt.Sprintf("%d data diedit, dan registrasi kembali menunggu verifikasi %s.",
		n, strings.Join(roleLabelsOf(roles), " dan "))
}

// labelList merangkai nama data yang berubah menjadi satu kalimat riwayat.
func labelList(v *model.Vendor, fields map[string]string) string {
	labels := make([]string, 0, len(fields))
	for key := range fields {
		labels = append(labels, labelOfFix(v, key))
	}
	sortStrings(labels)
	return strings.Join(labels, ", ")
}
