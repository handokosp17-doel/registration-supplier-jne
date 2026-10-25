package vendor

// Koreksi data registrasi oleh tim internal.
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
	"fmt"
	"log"
	"strings"

	"github.com/gin-gonic/gin"

	"backend/internal/auth"
	"backend/internal/database"
	"backend/internal/httpx"
	"backend/internal/mailer"
	"backend/internal/model"
	"backend/internal/workflow"
)

// ActorStaff menandai perubahan yang dilakukan tim internal, bukan supplier.
//
// Riwayat perubahan dibaca belakangan untuk menjawab "siapa yang mengubah ini";
// memakai penanda yang sama dengan supplier akan membuat koreksi tim internal
// tampak seolah suppliernya sendiri yang mengetiknya.
const ActorStaff = "Tim Internal"

// CanCorrect menjawab siapa yang boleh mengedit data registrasi: seluruh tim
// verifikator (Procurement, Tax, Treasury) serta akun penyelia yang mewakili
// semuanya.
//
// Dulu hanya Procurement, dengan alasan yang menilai tidak sekaligus menulis
// apa yang ia nilai. Yang menjaga itu kini aturan cek ulang: data yang diedit
// siapa pun kehilangan keputusan KETIGA tim, termasuk tim pengeditnya sendiri,
// dan setiap edit tercatat di riwayat atas nama petugasnya.
func CanCorrect(role string) bool { return len(workflow.ActingRolesOf(role)) > 0 }

type correctionInput struct {
	Fields map[string]string `json:"fields" binding:"required"`
}

// PUT /api/vendors/:id/correction — koreksi data registrasi oleh tim internal.
func Correct(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	// Izin diperiksa sebelum apa pun dibaca: jawaban "tidak boleh" tidak perlu
	// tahu registrasinya ada atau tidak, dan yang tidak berhak tidak berhak
	// pula memancing keberadaan sebuah id lewat bedanya pesan error.
	if !CanCorrect(auth.Role(c)) {
		httpx.Forbidden(c, "Hanya tim verifikator internal yang boleh mengedit data registrasi.")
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

	var in correctionInput
	if err := c.ShouldBindJSON(&in); err != nil || len(in.Fields) == 0 {
		httpx.BadRequest(c, "Tidak ada data yang dikirim untuk diubah")
		return
	}

	tx, err := database.DB.Begin()
	if err != nil {
		httpx.Internal(c, "vendor.Correct/begin", err)
		return
	}
	defer tx.Rollback()

	staf := auth.Username(c)
	// Yang berubah, untuk email pemberitahuan ke supplier sesudah commit.
	berubah := make([]model.EditRequestField, 0, len(in.Fields))
	for key, value := range in.Fields {
		label := labelOfFix(v, key)
		before, err := writeField(tx, id, v.Revision, key, value, label, staf+" ("+ActorStaff+")")
		if err != nil {
			httpx.BadRequest(c, err.Error())
			return
		}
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
		if strings.TrimSpace(before) != strings.TrimSpace(sesudah) {
			berubah = append(berubah, model.EditRequestField{
				FieldKey: key, Label: label, OldValue: before, NewValue: sesudah, Requested: true,
			})
		}
		// Keputusan SELURUH tim atas field ini dibatalkan — invalidateFieldReview
		// menghapus barisnya tanpa memandang role, dan itu memang yang
		// dikehendaki: yang berubah bukan bagian satu tim saja, melainkan data
		// yang ketiganya pernah lihat.
		if err := invalidateFieldReview(tx, id, reviewKeyOf(key)); err != nil {
			httpx.Internal(c, "vendor.Correct/invalidate", err)
			return
		}
	}

	// Kolom turunan disegarkan dengan fungsi yang sama seperti jalur supplier:
	// nama kontak utama dan rekening utama yang tersalin ke tabel vendors ikut
	// dipakai export dan staging ke ERP, dan salinan yang basi di sana tidak
	// akan pernah terlihat dari halaman ini.
	if err := syncPrimaryContactFromContacts(tx, id); err != nil {
		httpx.Internal(c, "vendor.Correct/sync-contact", err)
		return
	}
	if err := syncPrimaryBankFromAccounts(tx, id); err != nil {
		httpx.Internal(c, "vendor.Correct/sync-bank", err)
		return
	}
	if err := tx.Commit(); err != nil {
		httpx.Internal(c, "vendor.Correct/commit", err)
		return
	}

	// Dibaca ulang dari database: sign-off mana yang masih berlaku dihitung dari
	// keputusan yang tersisa, dan keputusan itu baru saja berubah.
	fresh, err := LoadByID(id)
	if err != nil || fresh == nil {
		httpx.Internal(c, "vendor.Correct/reload", err)
		return
	}
	rolesToRedo, err := reopenForCorrection(fresh)
	if err != nil {
		httpx.Internal(c, "vendor.Correct/reopen", err)
		return
	}

	// Catatan riwayat dibaca supplier juga, jadi tidak menyebut tim mana yang
	// harus bekerja lagi — alasannya di vendor.resubmitMessage. Daftar timnya
	// tetap ada di pesan yang dijawab ke layar staf (correctionMessage) dan di
	// email ke verifikatornya.
	catatan := labelList(v, in.Fields)
	if len(rolesToRedo) > 0 {
		catatan += " — perlu dicek ulang."
	}
	LogEvent(database.DB, id, v.Revision, "Data dikoreksi tim internal", catatan, staf)

	// Tim yang sign-off-nya dicabut diberi tahu. Tanpa ini, pekerjaan yang
	// kembali ke antrean mereka hanya terlihat oleh yang kebetulan membuka
	// dashboard.
	notifyReviewers(fresh, rolesToRedo, editFieldsOf(fresh, in.Fields), staf+" ("+ActorStaff+")")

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

	httpx.OK(c, gin.H{
		"ok":            true,
		"updated":       len(in.Fields),
		"recheck_roles": rolesToRedo,
		"message":       correctionMessage(len(in.Fields), rolesToRedo),
	})
}

// reopenForCorrection mengembalikan registrasi ke antrean verifikasi setelah
// datanya dikoreksi, lalu menyebut tim mana saja yang harus bekerja lagi.
//
// Berbeda dari resetReviewForResubmission, fungsi ini TIDAK membuang keputusan
// berstatus "ditolak". Penolakan adalah daftar pekerjaan supplier; menghapusnya
// karena tim internal memperbaiki satu kolom lain akan menghilangkan alasan
// penolakan dari layar supplier yang sedang mengerjakannya.
func reopenForCorrection(v *model.Vendor) ([]string, error) {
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
