package review

// Endpoint verifikasi untuk staf JNE.
//
// Verifikasi berjalan PARALEL. Setiap role hanya boleh memutuskan field yang
// masuk bagiannya (lihat workflow.ScopesOf), dan tidak perlu menunggu role lain.
//
// Saat sebuah role mengunci keputusannya:
//   - semua field bagiannya wajib sudah diputuskan
//   - dicatat sebagai sign-off; kalau ada penolakan, ditandai
//
// Registrasi baru diputuskan setelah SEMUA role mengunci:
//   - ada penolakan dari role mana pun → status "rejected", satu email berisi
//     seluruh daftar perbaikan dari ketiga role
//   - semuanya setuju                  → status "approved", email pemberitahuan
//
// Selama masih ada role yang belum mengunci, status tetap "submitted" dan tidak
// ada email yang dikirim — supplier cukup memperbaiki satu kali.

import (
	"database/sql"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"

	"backend/internal/auth"
	"backend/internal/database"
	"backend/internal/httpx"
	"backend/internal/mailer"
	"backend/internal/model"
	"backend/internal/vendor"
	"backend/internal/workflow"
)

// GET /api/vendors/:id/review
//
// Mengembalikan seluruh field beserta keputusan yang sudah ada. Frontend
// menampilkan semuanya sebagai konteks, tetapi hanya mengaktifkan checkbox pada
// field yang masuk bagian role pemanggil.
func Get(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}

	v, err := vendor.LoadByID(id)
	if err != nil {
		httpx.Internal(c, "review.Get", err)
		return
	}
	if v == nil {
		httpx.NotFound(c, "Registrasi tidak ditemukan")
		return
	}

	// Ikut menandai permintaan ubah yang menggantung, supaya lencana status di
	// halaman ini sama dengan yang terbaca di dashboard. Tanpa ini registrasi
	// tampil "Disetujui" padahal ada usulan yang menunggu tepat di bawahnya.
	one := []model.Vendor{*v}
	if err := vendor.AttachEditRequestStatus(one); err != nil {
		httpx.Internal(c, "review.Get/editRequest", err)
		return
	}
	*v = one[0]

	reviews, err := LoadAll(id)
	if err != nil {
		httpx.Internal(c, "review.Get/reviews", err)
		return
	}
	signoffs, err := LoadSignoffs(id)
	if err != nil {
		httpx.Internal(c, "review.Get/signoffs", err)
		return
	}
	history, err := LoadHistory(id)
	if err != nil {
		httpx.Internal(c, "review.Get/history", err)
		return
	}

	changed, err := ChangesSinceDecision(id, reviews)
	if err != nil {
		httpx.Internal(c, "review.Get/changes", err)
		return
	}

	role := auth.Role(c)
	fields := Fields(v)
	rc := contextFor(role)
	alreadySigned := rc.allSignedIn(signoffs)

	missingDocs := []vendor.DocSlot{}
	docsPending := false
	if v.Status == workflow.StatusSubmitted && vendor.IsInternalCreated(v) {
		missingDocs = vendor.MissingRequiredDocs(v)
		docsPending = len(missingDocs) > 0
	}

	httpx.OK(c, gin.H{
		"vendor": v,
		// Dokumen wajib menurut isian vendornya — dipakai kartu Dokumen Vendor
		// untuk vendor hasil impor, yang dokumennya diunggah tim internal.
		"required_documents":         vendor.RequiredDocSlots(v),
		"missing_required_documents": missingDocs,
		"docs_pending_upload":        docsPending,
		"fields":                     fields,
		"reviews":                    reviews,
		// Seluruh keputusan yang pernah disimpan per field, termasuk yang sudah
		// ditimpa — mengubah Setuju jadi Tolak tidak menghapus jejak yang lama.
		"decision_history": history,
		// Isi lama field yang berubah sejak terakhir diputuskan — yang
		// diperbaiki supplier saat kirim ulang, atau diubah tim internal.
		"changes_since_decision": changed,
		"signoffs":               signoffs,
		"progress":               buildProgress(fields, reviews, signoffs),

		"roles":         workflow.Roles(),
		"role_count":    workflow.RoleCount(),
		"my_role":       role,
		"my_role_label": workflow.AccountRoleLabel(role),
		// Tim akun ini — progres dan keputusan dicatat atas nama tim.
		"my_team":        workflow.DepartmentOf(role),
		"my_permissions": workflow.PermissionsOf(role),
		"my_scopes":      rc.Scopes,
		"my_scope_label": scopeLabels(rc.Scopes),
		"acting_roles":   rc.ActingRoles,
		"scope_labels":   workflow.ScopeLabel,

		"status":     v.Status,
		"signed_off": alreadySigned,
		"completed":  len(signoffs),
		// Mengunci bagian sendiri BUKAN keputusan permanen: selama registrasi
		// belum final, reviewer masih boleh memperbaiki keputusannya.
		// Untuk vendor input internal, verifikasi terkunci sampai seluruh
		// dokumen wajib diunggah Procurement.
		"can_review":    v.Status == workflow.StatusSubmitted && len(rc.Scopes) > 0 && !docsPending,
		"my_field_keys": keysInScope(fields, rc.Scopes),
		// Boleh mengedit data (tombol Edit di panel). Dihitung di sini supaya
		// layar dan server memakai satu aturan yang sama.
		"can_correct": vendor.CanCorrect(role) && vendor.CorrectionBlocked(v) == "",
		// Edit dari akun ini menunggu persetujuan superadmin dulu (lihat
		// vendor/correction_request.go); layar menyebutnya sebelum Simpan.
		"correction_needs_approval": vendor.CorrectionNeedsApproval(role),
		// Field yang punya usulan edit tim internal yang belum diputuskan.
		"pending_correction_keys": vendor.PendingCorrectionKeys(v.ID),
		// Data yang sedang dicek ulang karena edit tim internal → pengeditnya.
		// Menolaknya membatalkan edit itu (lihat vendor/staffedit_undo.go),
		// jadi panel menyebutnya sebelum verifikator memutuskan.
		"staff_edit_keys": vendor.StaffEditKeys(v.ID),
		// Dokumen yang berkas lamanya dinyatakan sesuai oleh supplier saat
		// perbaikan, tanpa diunggah ulang (vendor/fixdocs_rejected.go) —
		// "document.<id>" → kapan. Panel menandainya di baris dokumennya.
		"doc_confirmations": vendor.DocConfirmations(v.ID),
		// Kolom yang ikut dibuka untuk supplier bila sebuah field/kolom
		// ditolak (kota → kecamatan, kelurahan, kode pos). Lihat
		// vendor/dependents.go.
		"field_dependents": vendor.DependentsPreview(v, fields),

		// Kunci field yang sedang diajukan perubahannya dan belum diputuskan.
		//
		// Tanpa ini seluruh panel tampak hijau saat ada permintaan ubah — status
		// registrasinya memang masih "disetujui" — sehingga approver harus
		// mencocokkan sendiri daftar usulan di atas dengan daftar field di
		// bawah untuk tahu mana yang sedang ditunggu keputusannya.
		"pending_edit_keys": pendingEditKeys(v.ID),

		// Sedang langkah 2 permintaan ubah data: panel mengingatkan sebelum
		// keluar halaman selama bagian akun ini belum selesai.
		"edit_reverify": vendor.InEditReverify(v),
	})
}

// pendingEditKeys membaca kunci field pada permintaan ubah yang belum
// diputuskan. Daftar kosong bila tidak ada permintaan yang menggantung.
//
// Kegagalan dijawab dengan daftar kosong, bukan dengan menggagalkan seluruh
// respons: yang hilang cuma penanda, dan halaman tanpa penanda masih jauh
// lebih berguna daripada halaman yang tidak terbuka.
func pendingEditKeys(vendorID int) []string {
	req, err := vendor.OpenEditRequest(vendorID)
	if err != nil || req == nil {
		return []string{}
	}
	keys := make([]string, 0, len(req.Fields))
	for _, f := range req.Fields {
		keys = append(keys, f.FieldKey)
	}
	return keys
}

// reviewerContext merangkum hak sebuah akun staf atas proses verifikasi.
//
// ActingRoles = role yang diwakilinya. Verifikator biasa hanya mewakili dirinya;
// akun admin penyelia mewakili semua role sekaligus (lihat workflow.ActingRolesOf).
type reviewerContext struct {
	Role        string
	ActingRoles []string
	Scopes      []string
}

func contextFor(role string) reviewerContext {
	acting := workflow.ActingRolesOf(role)

	seen := map[string]bool{}
	scopes := []string{}
	for _, r := range acting {
		for _, s := range workflow.ScopesOf(r) {
			if !seen[s] {
				seen[s] = true
				scopes = append(scopes, s)
			}
		}
	}
	return reviewerContext{Role: role, ActingRoles: acting, Scopes: scopes}
}

// allSignedIn menjawab apakah seluruh role yang diwakili sudah mengunci bagiannya.
func (rc reviewerContext) allSignedIn(signoffs []model.ReviewSignoff) bool {
	if len(rc.ActingRoles) == 0 {
		return false
	}
	done := map[string]bool{}
	for _, s := range signoffs {
		done[s.Role] = true
	}
	for _, r := range rc.ActingRoles {
		if !done[r] {
			return false
		}
	}
	return true
}

// POST /api/vendors/:id/review
//
// Body: { "action": "save" | "submit", "decisions": [{field_key, status, note}] }
//
//	save   — simpan keputusan sementara (boleh sebagian)
//	submit — kunci bagian role ini; seluruh field bagiannya wajib sudah diputuskan
func Submit(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}

	var in model.ReviewSubmitInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid: "+err.Error())
		return
	}

	v, err := vendor.LoadByID(id)
	if err != nil {
		httpx.Internal(c, "review.Submit/load", err)
		return
	}
	if v == nil {
		httpx.NotFound(c, "Registrasi tidak ditemukan")
		return
	}
	if v.Status != workflow.StatusSubmitted {
		httpx.Conflict(c, "Registrasi ini tidak sedang menunggu verifikasi (status: "+v.Status+")")
		return
	}

	// Registrasi hasil input internal: selama dokumen wajib belum lengkap
	// diunggah Procurement, tidak ada tim (Procurement, Tax, maupun Treasury)
	// yang boleh menyetujui, menolak, atau menyelesaikan verifikasi.
	if vendor.IsInternalCreated(v) {
		if missingDocs := vendor.MissingRequiredDocs(v); len(missingDocs) > 0 {
			httpx.Conflict(c, missingDocsError(missingDocs))
			return
		}
	}

	// Registrasi hasil input internal: dokumen yang diunggah setelah
	// registrasinya dibuat ikut dianggap disetujui Procurement.
	vendor.AutoApproveInternal(v)

	role := auth.Role(c)
	reviewer := auth.Username(c)
	rc := contextFor(role)
	if len(rc.ActingRoles) == 0 {
		httpx.Forbidden(c, fmt.Sprintf(
			"Role %q bukan verifikator pada konfigurasi saat ini", workflow.RoleLabel(role)))
		return
	}

	// Sengaja tidak ada penolakan bila role ini sudah pernah mengunci: selama
	// registrasi masih berstatus "submitted", keputusan boleh diperbarui.
	// saveSignoff bersifat upsert, jadi penandanya cukup ditimpa.
	signoffs, err := LoadSignoffs(id)
	if err != nil {
		httpx.Internal(c, "review.Submit/signoffs", err)
		return
	}
	revising := rc.allSignedIn(signoffs)

	// Field yang jadi tanggung jawab akun ini.
	allFields := Fields(v)
	myFields := fieldsInScope(allFields, rc.Scopes)
	if len(myFields) == 0 {
		httpx.Conflict(c, "Tidak ada data pada registrasi ini yang menjadi bagian Anda.")
		return
	}
	if err := validateDecisions(in.Decisions, myFields, role); err != nil {
		httpx.BadRequest(c, err.Error())
		return
	}

	tx, err := database.DB.Begin()
	if err != nil {
		httpx.Internal(c, "review.Submit/begin", err)
		return
	}
	defer tx.Rollback()

	// Keputusan dicatat atas nama role pemegang scope field tersebut, bukan atas
	// nama akun yang mengetik. Jadi ketika admin penyelia mengerjakan bagian Tax,
	// barisnya tetap tercatat sebagai keputusan Tax — dengan nama pengerjanya.
	scopeByField := make(map[string]string, len(myFields))
	for _, f := range myFields {
		scopeByField[f.Key] = f.Scope
	}
	for _, d := range in.Decisions {
		ownerRole := workflow.OwnerOfScope(scopeByField[d.FieldKey])
		if err := saveDecision(tx, id, workflow.RoleIndex(ownerRole), ownerRole,
			d.FieldKey, d.Status, strings.TrimSpace(d.Note), reviewer, d.Columns); err != nil {
			var le *LockedError
			if errors.As(err, &le) {
				httpx.Conflict(c, fmt.Sprintf("%s sudah disetujui pada putaran verifikasi sebelumnya dan datanya "+
					"tidak berubah, jadi keputusannya terkunci.", labelOf(myFields, le.FieldKey)))
				return
			}
			httpx.Internal(c, "review.Submit/save", err)
			return
		}
	}

	// Pernyataan supplier "berkas lama sudah sesuai" selesai tugasnya begitu
	// tim pemiliknya memutuskan berkas itu — penandanya tidak boleh terbawa
	// ke putaran verifikasi berikutnya. Draf ("save") belum menghabiskannya.
	if in.Action == "submit" {
		if err := vendor.ConsumeDocConfirmations(tx, id, decidedKeys(in.Decisions)); err != nil {
			httpx.Internal(c, "review.Submit/confirmations", err)
			return
		}
	}

	// Aksi "save": cukup simpan, tidak ada yang dikunci.
	if in.Action != "submit" {
		if err := tx.Commit(); err != nil {
			httpx.Internal(c, "review.Submit/commit", err)
			return
		}
		httpx.OK(c, gin.H{"ok": true, "saved": len(in.Decisions), "status": v.Status})
		return
	}

	// ===== Kunci bagian role ini =====
	decisions, err := decisionsByField(tx, id)
	if err != nil {
		httpx.Internal(c, "review.Submit/decisions", err)
		return
	}

	missing, myRejections := summarize(myFields, decisions)
	if len(missing) > 0 {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   fmt.Sprintf("Masih ada %d data bagian Anda yang belum diputuskan", len(missing)),
			"missing": missing,
		})
		return
	}

	// Satu sign-off per role yang diwakili, dengan penanda penolakan dihitung
	// dari field milik role itu sendiri.
	for _, actingRole := range rc.ActingRoles {
		roleFields := fieldsInScope(allFields, workflow.ScopesOf(actingRole))
		_, roleRejections := summarize(roleFields, decisions)
		if err := saveSignoff(tx, id, actingRole, reviewer, len(roleRejections) > 0); err != nil {
			httpx.Internal(c, "review.Submit/signoff", err)
			return
		}
	}

	done, err := signedRoles(tx, id)
	if err != nil {
		httpx.Internal(c, "review.Submit/signed-roles", err)
		return
	}
	waiting := rolesStillWorking(done)

	// Masih ada role yang belum selesai: simpan progres, jangan kirim email.
	if len(waiting) > 0 {
		if err := updateProgress(tx, id, len(done)); err != nil {
			httpx.Internal(c, "review.Submit/progress", err)
			return
		}
		if err := tx.Commit(); err != nil {
			httpx.Internal(c, "review.Submit/commit", err)
			return
		}
		action := "dikunci"
		if revising {
			action = "diperbarui"
		}
		log.Printf("verifikasi: vendor=%d bagian %v %s oleh %s, menunggu %v",
			id, rc.ActingRoles, action, reviewer, waiting)

		prefix := "Bagian Anda tersimpan."
		if revising {
			prefix = "Keputusan Anda diperbarui."
		}
		httpx.OK(c, gin.H{
			"ok":       true,
			"status":   workflow.StatusSubmitted,
			"final":    false,
			"revising": revising,
			"waiting":  waiting,
			"rejected": myRejections,
			"message": fmt.Sprintf("%s Menunggu %s menyelesaikan bagiannya.",
				prefix, strings.Join(roleLabels(waiting), " dan ")),
		})
		return
	}

	// ===== Semua role selesai: tentukan hasil akhir =====
	hasil, err := settleFinal(tx, v, allFields, decisions, done)
	if err != nil {
		httpx.Internal(c, "review.Submit/final", err)
		return
	}
	if err := tx.Commit(); err != nil {
		httpx.Internal(c, "review.Submit/commit", err)
		return
	}
	announceFinal(v, hasil, reviewer)

	httpx.OK(c, gin.H{
		"ok":       true,
		"status":   hasil.status,
		"final":    true,
		"rejected": hasil.rejections,
		"undone":   len(hasil.undone),
		"message":  finalMessage(hasil.status, len(hasil.rejections)) + undoneMessage(len(hasil.undone)),
	})
}

// finalResult = hasil akhir verifikasi setelah seluruh tim selesai.
type finalResult struct {
	status     string
	rejections []model.RejectedField
	undone     []vendor.UndoneStaffEdit
	buang      []string
}

// settleFinal menentukan hasil akhir registrasi yang seluruh timnya sudah
// mengunci bagiannya. Berjalan di dalam transaksi pemanggil; email dan riwayat
// dikirim announceFinal SETELAH commit.
func settleFinal(tx *sql.Tx, v *model.Vendor, allFields []model.FieldRef,
	decisions map[string]decision, done map[string]bool) (finalResult, error) {
	id := v.ID
	// Field otomatis dikeluarkan: tidak pernah punya keputusan, jadi tidak
	// boleh terhitung sebagai data yang belum diputuskan.
	_, allRejections := summarize(model.DecidableFields(allFields), decisions)

	// Penolakan atas hasil edit tim internal membatalkan editnya: datanya
	// kembali ke isi sebelum edit dan keputusannya jadi disetujui. Hanya
	// penolakan sisanya yang dikembalikan ke supplier.
	ditolak := map[string]string{}
	for k, d := range decisions {
		if d.Status == workflow.DecisionRejected {
			ditolak[k] = d.Note
		}
	}
	undone, buang, err := vendor.SettleStaffEdits(tx, id, v.Revision, ditolak)
	if err != nil {
		return finalResult{}, err
	}
	if len(undone) > 0 {
		if decisions, err = decisionsByField(tx, id); err != nil {
			return finalResult{}, err
		}
		_, allRejections = summarize(model.DecidableFields(allFields), decisions)
		for role := range done {
			_, rej := summarize(fieldsInScope(allFields, workflow.ScopesOf(role)), decisions)
			if err := setRejectionFlag(tx, id, role, len(rej) > 0); err != nil {
				return finalResult{}, err
			}
		}
	}

	finalStatus := workflow.StatusApproved
	if len(allRejections) > 0 {
		finalStatus = workflow.StatusRejected
	}
	if err := finalize(tx, id, finalStatus, len(done)); err != nil {
		return finalResult{}, err
	}

	// Field yang ditolak dibuka untuk supplier, bersama kolom yang isinya
	// bergantung padanya (kota ditolak → kecamatan, kelurahan, kode pos ikut
	// diisi ulang; lihat vendor.DependentsOf). Daftar ini yang menentukan kolom
	// mana yang bisa diisi di portal supplier — dan bertahan sampai registrasi
	// dikirim ulang, jadi supplier boleh menyimpan perbaikannya berkali-kali
	// tanpa kolomnya menghilang.
	if finalStatus == workflow.StatusRejected {
		opened, err := vendor.UnlockForRejection(tx, v, rejectedKeys(allFields, decisions))
		if err != nil {
			return finalResult{}, err
		}
		log.Printf("verifikasi: vendor=%d %d field dibuka untuk diperbaiki supplier", id, len(opened))
	}
	return finalResult{status: finalStatus, rejections: allRejections, undone: undone, buang: buang}, nil
}

// announceFinal mencatat riwayat dan mengirim email hasil akhir.
func announceFinal(v *model.Vendor, r finalResult, reviewer string) {
	log.Printf("verifikasi selesai: vendor=%d oleh=%s → status=%s (%d penolakan, %d edit internal dibatalkan)",
		v.ID, reviewer, r.status, len(r.rejections), len(r.undone))
	vendor.AfterStaffEditsSettled(v, r.undone, r.buang, reviewer)

	// Masuk riwayat supaya supplier bisa menelusuri kapan datanya dikembalikan
	// dan berapa banyak yang harus diperbaiki, bukan hanya melihat status akhir.
	if r.status == workflow.StatusApproved {
		vendor.LogEvent(database.DB, v.ID, v.Revision, "Registrasi disetujui",
			"Seluruh bagian sudah diverifikasi.", reviewer)
	} else {
		vendor.LogEvent(database.DB, v.ID, v.Revision, "Dikembalikan untuk diperbaiki",
			fmt.Sprintf("%d data perlu diperbaiki supplier.", len(r.rejections)), reviewer)
	}

	notify(v, r.status, r.rejections)
}

// CompleteIfAllSigned menuntaskan registrasi yang seluruh timnya sudah
// mengunci bagiannya tetapi belum diputuskan — terjadi bila bagian
// Procurement diselesaikan otomatis setelah tim lain selesai lebih dulu.
func CompleteIfAllSigned(vendorID int, actor string) error {
	v, err := vendor.LoadByID(vendorID)
	if err != nil || v == nil || v.Status != workflow.StatusSubmitted {
		return err
	}
	if vendor.IsInternalCreated(v) && len(vendor.MissingRequiredDocs(v)) > 0 {
		return nil
	}
	tx, err := database.DB.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	done, err := signedRoles(tx, vendorID)
	if err != nil {
		return err
	}
	if len(rolesStillWorking(done)) > 0 {
		return nil
	}
	decisions, err := decisionsByField(tx, vendorID)
	if err != nil {
		return err
	}
	hasil, err := settleFinal(tx, v, Fields(v), decisions, done)
	if err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	announceFinal(v, hasil, actor)
	return nil
}

func undoneMessage(n int) string {
	if n == 0 {
		return ""
	}
	return fmt.Sprintf(" %d data hasil edit tim internal ditolak dan sudah dikembalikan ke isi sebelum edit.", n)
}

func finalMessage(status string, rejections int) string {
	if status == workflow.StatusApproved {
		return "Seluruh bagian sudah diverifikasi. Registrasi disetujui dan email pemberitahuan dikirim."
	}
	return fmt.Sprintf(
		"Seluruh bagian sudah diverifikasi. Registrasi dikembalikan ke supplier dengan %d perbaikan.",
		rejections)
}

// ================= Helper =================

// fieldsInScope menyaring field yang menjadi tanggung jawab sebuah role.
//
// Field bertanda System (nilainya dihitung sistem) tidak pernah masuk — tidak
// ada yang perlu diverifikasi dari nilai yang dibuat sistem sendiri, dan kalau
// ikut terhitung, kelengkapan bagian itu tidak akan pernah tercapai.
func fieldsInScope(fields []model.FieldRef, scopes []string) []model.FieldRef {
	allowed := make(map[string]bool, len(scopes))
	for _, s := range scopes {
		allowed[s] = true
	}
	out := make([]model.FieldRef, 0, len(fields))
	for _, f := range fields {
		if allowed[f.Scope] && f.Decidable() {
			out = append(out, f)
		}
	}
	return out
}

func keysInScope(fields []model.FieldRef, scopes []string) []string {
	mine := fieldsInScope(fields, scopes)
	keys := make([]string, 0, len(mine))
	for _, f := range mine {
		keys = append(keys, f.Key)
	}
	return keys
}

// validateDecisions memastikan setiap keputusan menunjuk field yang memang
// bagian role ini, memakai status yang dikenal, dan menyertakan alasan bila menolak.
func validateDecisions(decisions []model.ReviewDecisionInput, myFields []model.FieldRef, role string) error {
	mine := make(map[string]bool, len(myFields))
	for _, f := range myFields {
		mine[f.Key] = true
	}

	for _, d := range decisions {
		if !mine[d.FieldKey] {
			return fmt.Errorf(
				"Field %s bukan bagian role %s, atau nilainya dihitung sistem sehingga tidak perlu diputuskan",
				d.FieldKey, workflow.RoleLabel(role))
		}
		if d.Status != workflow.DecisionApproved && d.Status != workflow.DecisionRejected {
			return fmt.Errorf("Status keputusan harus 'approved' atau 'rejected'")
		}
		if d.Status == workflow.DecisionRejected && strings.TrimSpace(d.Note) == "" {
			return fmt.Errorf("Alasan wajib diisi untuk field yang ditolak: %s", d.FieldKey)
		}
	}
	return nil
}

// rejectedKeys mengumpulkan key field yang ditolak, untuk dibuka kembali bagi
// supplier. Berbeda dari summarize yang mengembalikan label untuk isi email,
// di sini yang dibutuhkan adalah key-nya.
// rejectedKeys menyusun key yang dibuka untuk supplier dari keputusan menolak.
//
// Untuk baris majemuk — rekening, kontak — verifikator boleh menyebut kolom
// mana yang salah. Bila ia menyebutnya, yang dibuka hanya kolom itu:
//
//	bank.4          ditolak, columns = [bank_account_number]
//	  → dibuka: bank.4.bank_account_number
//
// Tanpa penyempitan ini, menolak nomor rekening membuka seluruh kartu — nama
// pemilik, mata uang, dan negara bank ikut wajib ditinjau supplier padahal
// tidak ada yang salah padanya. Itu keluhan yang benar-benar muncul dari
// verifikator saat uji coba.
//
// Daftar kolom kosong tetap berarti seluruh baris. Itu perilaku lama, dan tetap
// benar untuk field bernilai tunggal yang memang tidak punya kolom.
func rejectedKeys(fields []model.FieldRef, decisions map[string]decision) []string {
	out := []string{}
	for _, f := range model.DecidableFields(fields) {
		d, ok := decisions[f.Key]
		if !ok || d.Status != workflow.DecisionRejected {
			continue
		}
		if len(d.Columns) == 0 {
			out = append(out, f.Key)
			continue
		}
		for _, col := range d.Columns {
			out = append(out, f.Key+"."+col)
		}
	}
	return out
}

// summarize memisahkan field yang belum diputuskan dari yang ditolak.
func summarize(fields []model.FieldRef, decisions map[string]decision) (missing []string, rejected []model.RejectedField) {
	for _, f := range fields {
		d, decided := decisions[f.Key]
		if !decided {
			missing = append(missing, f.Label)
			continue
		}
		if d.Status == workflow.DecisionRejected {
			rejected = append(rejected, model.RejectedField{
				Group: f.Group,
				Label: f.Label,
				Note:  d.Note,
			})
		}
	}
	return missing, rejected
}

// rolesStillWorking mengembalikan role yang belum mengunci bagiannya.
func rolesStillWorking(done map[string]bool) []string {
	waiting := []string{}
	for _, role := range workflow.Roles() {
		if !done[role] {
			waiting = append(waiting, role)
		}
	}
	return waiting
}

func roleLabels(roles []string) []string {
	out := make([]string, 0, len(roles))
	for _, r := range roles {
		out = append(out, workflow.RoleLabel(r))
	}
	return out
}

func scopeLabels(scopes []string) string {
	out := make([]string, 0, len(scopes))
	for _, s := range scopes {
		if label, ok := workflow.ScopeLabel[s]; ok {
			out = append(out, label)
		}
	}
	return strings.Join(out, ", ")
}

// buildProgress merangkum kemajuan tiap role untuk ditampilkan di panel review.
func buildProgress(fields []model.FieldRef, reviews []model.FieldReview, signoffs []model.ReviewSignoff) []model.RoleProgress {
	decided := map[string]string{}
	for _, r := range reviews {
		decided[r.FieldKey] = r.Status
	}
	signedBy := map[string]model.ReviewSignoff{}
	for _, s := range signoffs {
		signedBy[s.Role] = s
	}

	out := make([]model.RoleProgress, 0, workflow.RoleCount())
	for _, role := range workflow.Roles() {
		scopes := workflow.ScopesOf(role)
		mine := fieldsInScope(fields, scopes)

		p := model.RoleProgress{
			Role:       role,
			RoleLabel:  workflow.RoleLabel(role),
			Scopes:     scopes,
			ScopeLabel: scopeLabels(scopes),
			Total:      len(mine),
		}
		for _, f := range mine {
			switch decided[f.Key] {
			case workflow.DecisionApproved:
				p.Decided++
			case workflow.DecisionRejected:
				p.Decided++
				p.Rejected++
			}
		}
		if s, ok := signedBy[role]; ok {
			p.Done = true
			p.Reviewer = s.Reviewer
			p.SignedAt = s.SignedAt
		}
		out = append(out, p)
	}
	return out
}

// notify mengirim email hasil akhir. Hanya dipanggil saat seluruh role selesai,
// dengan v yang dimuat SEBELUM statusnya berubah (masih submitted).
//
// Verifikasi ulang permintaan ubah data memakai kalimatnya sendiri (poin k
// dan l UAT 2026-11-26): "perubahan data sudah sesuai dan tersimpan" /
// "ada data perubahan yang ditolak", bukan email registrasi baru.
func notify(v *model.Vendor, status string, rejected []model.RejectedField) {
	to := vendor.NotifyEmail(v)
	if to == "" {
		log.Printf("notifikasi dilewati: registrasi %s tidak punya alamat email", v.RegistrationNo)
		return
	}
	if vendor.InEditReverify(v) {
		switch status {
		case workflow.StatusApproved:
			mailer.EditReverifyApproved(to, v)
		case workflow.StatusRejected:
			mailer.EditReverifyRejected(to, v, rejected)
		}
		return
	}
	switch status {
	case workflow.StatusApproved:
		mailer.RegistrationApproved(to, v)
	case workflow.StatusRejected:
		mailer.RegistrationRejected(to, v, rejected)
	}
}

func pathID(c *gin.Context) (int, bool) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		httpx.BadRequest(c, "ID registrasi tidak valid")
		return 0, false
	}
	return id, true
}

// labelOf mengembalikan label tampilan sebuah field, atau key-nya bila tidak
// ditemukan.
func missingDocsError(missing []vendor.DocSlot) string {
	names := make([]string, 0, len(missing))
	for _, s := range missing {
		if s.BankLabel != "" {
			names = append(names, s.DocType+" ("+s.BankLabel+")")
		} else {
			names = append(names, s.DocType)
		}
	}
	return fmt.Sprintf(
		"Dokumen wajib belum lengkap (%d belum diunggah: %s). "+
			"Procurement harus mengunggah seluruh dokumen wajib terlebih dahulu sebelum verifikasi dapat dilanjutkan.",
		len(missing), strings.Join(names, ", "))
}

func labelOf(fields []model.FieldRef, key string) string {
	for _, f := range fields {
		if f.Key == key {
			return f.Label
		}
	}
	return key
}

// decidedKeys = key field yang diputuskan dalam satu kiriman.
func decidedKeys(ds []model.ReviewDecisionInput) []string {
	out := make([]string, 0, len(ds))
	for _, d := range ds {
		out = append(out, d.FieldKey)
	}
	return out
}
