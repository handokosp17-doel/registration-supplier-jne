package vendor

// Permintaan ubah data untuk registrasi yang sudah disetujui.
//
// Alurnya satu langkah:
//
//	supplier memilih data DAN langsung mengisi nilai barunya
//	         ↓
//	Procurement menyetujui  →  nilainya diterapkan saat itu juga
//	         ↓                 registrasi masuk antrean verifikasi
//	tim pemilik data memverifikasi bagiannya
//
// Sebelumnya alurnya dua langkah: disetujui dulu, baru supplier boleh mengetik.
// Akibatnya Procurement memutuskan tanpa tahu isi perubahannya, dan supplier
// menunggu satu putaran hanya untuk bisa mulai mengisi. Sekarang usulannya ikut
// dikirim sejak awal, jadi keputusannya diambil di atas isi yang sebenarnya.
//
// Nilai usulan disimpan terpisah di vendor_edit_request_fields dan tidak
// menyentuh data asli sampai disetujui — data yang berlaku tetap utuh selama
// permintaannya masih dipertimbangkan.
//
// Hanya Procurement yang memutuskan. Untuk data milik Procurement keputusan
// itu sekaligus verifikasinya — satu langkah, registrasi tetap disetujui bila
// hanya data Procurement yang berubah. Data tim lain tetap mengikuti pembagian
// scope biasa: ubah rekening diperiksa Treasury, ubah NPWP oleh Tax.

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"mime/multipart"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"backend/internal/auth"
	"backend/internal/database"
	"backend/internal/httpx"
	"backend/internal/mailer"
	"backend/internal/model"
	"backend/internal/scanner"
	"backend/internal/storage"
	"backend/internal/workflow"
)

// maxRequestFields membatasi satu permintaan supaya tidak berubah menjadi
// "ubah semuanya". Perubahan sebesar itu lebih tepat ditangani sebagai
// registrasi baru.
const maxRequestFields = 12

// RoleProcurement = tim yang secara bawaan memutuskan permintaan ubah data
// dan menerima pengingat masa berlaku. Siapa yang BOLEH memutuskannya
// ditentukan tanggung jawab role-nya (lihat CanDecideEditRequest).
const RoleProcurement = "procurement"

// CanDecideEditRequest menjawab apakah sebuah akun boleh memutuskan permintaan
// (tanggung jawab Approve Request to Edit). Superadmin selalu berhak.
func CanDecideEditRequest(role string) bool {
	return workflow.Can(role, workflow.PermApproveEditRequest)
}

// ================= Query =================

const selectEditRequests = `
SELECT r.id, r.vendor_id, v.vendor_name, v.registration_no, r.reason, r.status,
       r.decided_by, r.decision_note,
       to_char(r.decided_at, 'YYYY-MM-DD HH24:MI'),
       to_char(r.created_at, 'YYYY-MM-DD HH24:MI')
FROM vendor_edit_requests r
JOIN vendors v ON v.id = r.vendor_id`

func scanEditRequests(rows *sql.Rows) ([]model.EditRequest, error) {
	defer rows.Close()

	out := []model.EditRequest{}
	ids := []int{}
	for rows.Next() {
		var r model.EditRequest
		var decidedAt sql.NullString
		if err := rows.Scan(&r.ID, &r.VendorID, &r.VendorName, &r.RegistrationNo,
			&r.Reason, &r.Status, &r.DecidedBy, &r.DecisionNote, &decidedAt, &r.CreatedAt); err != nil {
			return nil, err
		}
		r.DecidedAt = decidedAt.String
		r.Fields = []model.EditRequestField{}
		out = append(out, r)
		ids = append(ids, r.ID)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(out) == 0 {
		return out, nil
	}

	// Field seluruh permintaan diambil sekali, bukan satu query per permintaan.
	byID := map[int]*model.EditRequest{}
	for i := range out {
		byID[out[i].ID] = &out[i]
	}
	frows, err := database.DB.Query(`
		SELECT request_id, field_key, requested, old_value, new_value, new_file_name,
		       reason, group_key, doc_meta
		FROM vendor_edit_request_fields
		WHERE request_id = ANY($1::int[])
		ORDER BY requested DESC, field_key`, intArray(ids))
	if err != nil {
		return nil, err
	}
	defer frows.Close()

	for frows.Next() {
		var reqID int
		var f model.EditRequestField
		var meta string
		if err := frows.Scan(&reqID, &f.FieldKey, &f.Requested,
			&f.OldValue, &f.NewValue, &f.NewFileName, &f.Reason, &f.GroupKey, &meta); err != nil {
			return nil, err
		}
		if m := parseMetaJSON(meta); m != nil {
			f.NewDocMeta = m.summary()
		}
		if r, ok := byID[reqID]; ok {
			r.Fields = append(r.Fields, f)
		}
	}
	if err := frows.Err(); err != nil {
		return nil, err
	}

	for i := range out {
		labelEditRequest(&out[i])
	}
	return out, nil
}

// intArray membungkus []int menjadi literal array Postgres, supaya tidak perlu
// menambah dependensi pq.Array hanya untuk satu query.
func intArray(ids []int) string {
	parts := make([]string, 0, len(ids))
	for _, id := range ids {
		parts = append(parts, strconv.Itoa(id))
	}
	return "{" + strings.Join(parts, ",") + "}"
}

// labelEditRequest melengkapi label dan daftar dokumen wajib.
func labelEditRequest(r *model.EditRequest) {
	v, err := LoadByID(r.VendorID)
	if err != nil || v == nil {
		return
	}
	keys := make([]string, 0, len(r.Fields))
	for i := range r.Fields {
		r.Fields[i].Label = FieldLabel(v, r.Fields[i].FieldKey)
		r.Fields[i].NewValue = describeProposedValue(r.Fields[i].FieldKey, r.Fields[i].NewValue)
		keys = append(keys, reviewKeyOfRequest(r.Fields[i].FieldKey))
	}
	for _, b := range workflow.RequiredDocsFor(keys) {
		r.RequiredDocs = append(r.RequiredDocs, b.RequiredDoc)
	}
}

// describeProposedValue menerjemahkan usulan yang berupa id menjadi kalimat.
//
// Dua kolom objek pajak menyimpan id baris referensi, bukan kata-katanya —
// itulah yang membuat satu pilihan bisa mengubah enam kolom sekaligus tanpa
// kemungkinan saling bertentangan. Tetapi yang membaca permintaan ini adalah
// Procurement, dan "Objek Pajak Supplier: 41 → 58" tidak memberi tahu siapa pun
// apa yang sebenarnya diusulkan.
//
// Yang diterjemahkan hanya SALINAN yang dikirim ke layar dan email. Penerapan
// permintaan membaca tabelnya langsung (lihat approveEditRequest), jadi id yang
// tersimpan tetap utuh dan tetap id.
func describeProposedValue(key, value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return value
	}
	p := strings.Split(key, ".")
	if len(p) != 3 || p[0] != "mapping" {
		return value
	}
	// Tarif khusus diketik dalam persen; riwayat & email menulisnya dengan
	// tanda %, sama seperti yang dibaca dari mappingFieldBefore.
	if p[2] == "rate_override" {
		if r, err := ParseRatePercent(value); err == nil && r != nil {
			return formatPercent(*r)
		}
		return value
	}
	id, err := strconv.Atoi(value)
	if err != nil {
		return value
	}

	switch p[2] {
	case "pph_reference_id":
		refs, err := PphReferences(false)
		if err != nil {
			return value
		}
		for _, r := range refs {
			if r.ID == id {
				return joinNonEmpty(" · ", r.ObjectCategory, r.ObjectType, r.Qualification)
			}
		}
	case "special_provision_id":
		provs, err := SpecialProvisions(false)
		if err != nil {
			return value
		}
		for _, sp := range provs {
			if sp.ID == id {
				return sp.Label
			}
		}
	}
	return value
}

// reviewKeyOfRequest menerjemahkan key permintaan menjadi key field review.
//
//	vendor.address       → vendor.address
//	contact.7.phone      → contact.7
//	mapping.3.kode_boq   → mapping.3
//	document.9           → document.9
func reviewKeyOfRequest(key string) string {
	if strings.HasPrefix(key, "document.") {
		return key
	}
	if rk := reviewKeyOf(key); rk != "" {
		return rk
	}
	return key
}

// OpenEditRequest mengembalikan permintaan yang masih menunggu keputusan, atau
// nil bila tidak ada.
func OpenEditRequest(vendorID int) (*model.EditRequest, error) {
	rows, err := database.DB.Query(selectEditRequests+`
		WHERE r.vendor_id = $1 AND r.status = $2`,
		vendorID, model.EditRequestPending)
	if err != nil {
		return nil, err
	}
	list, err := scanEditRequests(rows)
	if err != nil || len(list) == 0 {
		return nil, err
	}
	return &list[0], nil
}

// ================= Pengajuan oleh supplier =================

// POST /api/vendor/registrations/:id/edit-requests
//
// Dikirim sebagai multipart karena satu permintaan bisa memuat nilai teks dan
// berkas pengganti sekaligus:
//
//	payload            → JSON { "fields": [{key, new_value, reason}] }
//	file.<document.9>  → berkas pengganti untuk dokumen tersebut
//
// Alasan dikirim per data, dan seluruh anggota satu cluster mengirim alasan yang
// sama — pengelompokannya dikerjakan di sini, bukan dipercayakan ke pemanggil.
func CreateEditRequest(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}

	var in model.EditRequestInput
	if raw := c.PostForm("payload"); raw != "" {
		if err := json.Unmarshal([]byte(raw), &in); err != nil {
			httpx.BadRequest(c, "Data tidak valid: "+err.Error())
			return
		}
	} else if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid: "+err.Error())
		return
	}

	v := loadOwned(c, id)
	if v == nil {
		return
	}
	if v.Status != workflow.StatusApproved {
		httpx.Conflict(c, "Permintaan ubah data hanya untuk registrasi yang sudah disetujui. "+
			"Registrasi ini masih bisa Anda ubah langsung.")
		return
	}
	open, err := OpenEditRequest(id)
	if err != nil {
		httpx.Internal(c, "vendor.CreateEditRequest/open", err)
		return
	}
	if open != nil {
		httpx.Conflict(c, "Masih ada permintaan ubah data yang menunggu keputusan Procurement. "+
			"Tunggu keputusannya sebelum mengajukan yang baru.")
		return
	}

	proposals, err := collectProposals(c, v, in)
	if err != nil {
		httpx.BadRequest(c, err.Error())
		return
	}

	// Kolom reason pada permintaan diisi rangkuman alasan tiap cluster, supaya
	// daftar ringkas dan email tetap punya satu baris yang bisa dibaca sekilas.
	reason := reasonSummary(proposals)

	tx, err := database.DB.Begin()
	if err != nil {
		httpx.Internal(c, "vendor.CreateEditRequest/begin", err)
		return
	}
	defer tx.Rollback()

	var requestID int
	if err := tx.QueryRow(`
		INSERT INTO vendor_edit_requests (vendor_id, requested_by, reason, status)
		VALUES ($1, $2, $3, $4) RETURNING id`,
		id, auth.VendorID(c), reason, model.EditRequestPending,
	).Scan(&requestID); err != nil {
		httpx.Internal(c, "vendor.CreateEditRequest/insert", err)
		return
	}

	for _, p := range proposals {
		if _, err := tx.Exec(`
			INSERT INTO vendor_edit_request_fields
				(request_id, field_key, requested, old_value, new_value,
				 new_file_name, new_stored_name, reason, group_key, owner_key, doc_meta)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
			requestID, p.Key, p.Requested, p.OldValue, p.NewValue,
			p.FileName, p.StoredName, p.Reason, p.GroupKey, p.Owner, metaJSON(p.Meta)); err != nil {
			httpx.Internal(c, "vendor.CreateEditRequest/fields", err)
			return
		}
	}
	if err := tx.Commit(); err != nil {
		httpx.Internal(c, "vendor.CreateEditRequest/commit", err)
		return
	}

	summary := proposalSummary(proposals)

	LogEvent(database.DB, id, v.Revision, "Permintaan ubah data diajukan",
		fmt.Sprintf("%d data diusulkan berubah. Alasan: %s", len(proposals), reason), ActorSupplier)

	// Hanya Procurement yang dikabari (UAT 2026-11-26): tim lain baru
	// mendapat email setelah Procurement menyetujui, dan hanya tim yang
	// datanya berubah (notifyReviewers).
	notifyProcurement(func(to string) {
		mailer.EditRequestSubmitted(to, v, summary, workflow.RoleLabel(RoleProcurement))
	})
	// Supplier menerima konfirmasi bahwa pengajuannya terkirim (poin h).
	if to := NotifyEmail(v); to != "" {
		mailer.EditRequestReceived(to, v, summary)
	}

	log.Printf("permintaan ubah data: vendor=%d request=%d, %d data diusulkan", id, requestID, len(proposals))

	httpx.OK(c, gin.H{
		"ok":     true,
		"id":     requestID,
		"fields": summary,
		"message": "Permintaan terkirim beserta isi perubahannya dan menunggu persetujuan Procurement. " +
			"Anda akan menerima email begitu ada keputusan.",
	})
}

// proposal = satu data beserta nilai usulannya, siap disimpan.
//
// Key-nya memakai format perbaikan (vendor.address, contact.7.phone,
// mapping.3.kode_boq, document.9) supaya saat disetujui nilainya bisa langsung
// diterapkan lewat jalur yang sama dengan alur perbaikan biasa.
type proposal struct {
	Key        string
	Label      string
	Requested  bool
	OldValue   string
	NewValue   string
	FileName   string // nama asli berkas pengganti (dokumen)
	StoredName string // nama berkas di direktori unggahan
	// Owner: pemilik dokumen baru — "" (vendor), "bank.<id>", atau
	// "bank.baru<N>" untuk rekening yang ditambahkan permintaan yang sama.
	Owner    string
	Reason   string // alasan cluster yang memuat data ini
	GroupKey string // id blok, atau key datanya sendiri
	// Meta = nomor & masa berlaku berkas yang diunggah (docmeta.go). nil =
	// tidak dikirim; dokumen yang diganti mempertahankan isian lamanya.
	Meta *docMeta
}

// collectProposals memvalidasi seluruh data yang diajukan beserta isinya.
//
// Anggota blok ikut ditarik dan sama-sama wajib diisi: mengubah kota tanpa
// menyesuaikan kecamatan dan kode pos akan membuat alamatnya tidak konsisten,
// dan sekarang ketidakkonsistenan itu harus dicegah sejak pengajuan — tidak ada
// lagi kesempatan memperbaikinya setelah disetujui.
func collectProposals(c *gin.Context, v *model.Vendor, in model.EditRequestInput) (hasil []proposal, gagal error) {
	// Berkas yang sudah tersimpan dibuang bila permintaannya akhirnya ditolak
	// — tanpa ini setiap pengajuan yang gagal meninggalkan berkas yatim.
	tersimpan := []string{}
	defer func() {
		if gagal != nil {
			for _, s := range tersimpan {
				storage.Remove(s)
			}
		}
	}()
	if len(in.Fields) == 0 {
		return nil, errors.New("Pilih minimal satu data yang ingin Anda ubah")
	}

	known := map[string]model.FieldRef{}
	for _, f := range listSupplierFields(v) {
		known[f.Key] = f
	}

	// Nilai yang dikirim supplier, dikunci pada key perbaikannya.
	sent := map[string]string{}
	owners := map[string]string{}
	askedReview := []string{}
	seenReview := map[string]bool{}

	// Alasan dikumpulkan per cluster, bukan satu untuk seluruh permintaan.
	// in.Reason lama dipakai sebagai cadangan bagi pemanggil yang belum
	// dibarui — tanpa itu, permintaan lama akan ditolak tanpa sebab jelas.
	fallbackReason := strings.TrimSpace(in.Reason)
	reasons := map[string]string{}

	for _, f := range in.Fields {
		key := strings.TrimSpace(f.Key)
		reviewKey := reviewKeyOfRequest(key)

		// Data baru belum ada di registrasi ini — memang itu maksudnya. Ia
		// diperiksa dengan cara lain: kelengkapan kolomnya diuji setelah semua
		// isian terkumpul (lihat ValidateNewRow di bawah).
		if !IsNewRowKey(key) && !IsNewDocKey(key) {
			ref, ok := known[reviewKey]
			if !ok {
				return nil, fmt.Errorf("Data tidak ditemukan pada registrasi ini: %s", key)
			}
			if ref.System {
				return nil, fmt.Errorf("%s dihitung otomatis oleh sistem, jadi tidak bisa diubah", ref.Label)
			}
		}

		sent[key] = f.NewValue
		if IsNewDocKey(key) {
			owners[key] = strings.TrimSpace(f.Owner)
		}
		if r := strings.TrimSpace(f.Reason); r != "" {
			reasons[groupKeyOf(key)] = r
		}
		if !seenReview[reviewKey] {
			seenReview[reviewKey] = true
			askedReview = append(askedReview, reviewKey)
		}
	}

	// Data baru diperiksa sebagai satu kesatuan: kolom wajibnya harus lengkap
	// dan isinya sah. Diperiksa di sini, bukan saat Procurement menyetujui,
	// supaya persetujuan tidak pernah gagal di tengah jalan.
	{
		kunci := make([]string, 0, len(sent))
		for k := range sent {
			kunci = append(kunci, k)
		}
		sortStrings(kunci)
		urut, perBaris := groupNewRows(kunci, func(k string) string { return sent[k] })
		for _, row := range urut {
			if err := ValidateNewRow(row, perBaris[row]); err != nil {
				return nil, err
			}
		}
	}

	// Blok hanya memuat kolom vendor.*, yang key perbaikannya sama persis
	// dengan key review-nya — jadi hasil perluasan bisa dipakai apa adanya.
	_, added := workflow.ExpandBlocks(askedReview)

	fromBlock := map[string]bool{}
	for _, k := range added {
		fromBlock[k] = true
	}

	for _, key := range added {
		if _, exists := sent[key]; exists {
			continue
		}
		if _, visible := known[key]; !visible {
			// Anggota blok yang tidak punya isi pada registrasi ini dilewati —
			// registrasi lama belum punya kecamatan & kelurahan.
			continue
		}
		sent[key] = "" // wajib diisi; ketiadaan isi ditangkap di bawah
	}

	// Dokumen pendukungnya ikut ditarik supaya terlihat dan mudah diganti.
	// Yang WAJIB diganti dihitung terpisah oleh DocNeedsForChange (lihat
	// requireNewMandatoryDocs): kartu NPWP bila nama/alamat/nomornya berubah,
	// buku rekening bila nomor rekeningnya berubah. Sisanya hanya ditawarkan —
	// mis. Status PKP yang berganti tidak membuat kartu NPWP-nya kartu lain.
	for _, b := range workflow.BlocksTouched(askedReview) {
		if strings.TrimSpace(b.RequiredDoc) == "" {
			continue
		}
		for key, ref := range known {
			if !strings.HasPrefix(key, "document.") || ref.Label != b.RequiredDoc {
				continue
			}
			if _, exists := sent[key]; exists {
				continue
			}
			sent[key] = ""
			fromBlock[key] = true
		}
	}

	keys := make([]string, 0, len(sent))
	for k := range sent {
		keys = append(keys, k)
	}
	sortStrings(keys)

	out := make([]proposal, 0, len(keys))
	for _, key := range keys {
		if len(out) >= maxRequestFields {
			return nil, fmt.Errorf(
				"Maksimal %d data per permintaan. Untuk perubahan yang lebih besar, hubungi tim Procurement langsung",
				maxRequestFields)
		}

		group := groupKeyOf(key)
		reason := reasons[group]
		if reason == "" {
			reason = fallbackReason
		}

		label := FieldLabel(v, key)
		if IsNewRowKey(key) {
			// FieldLabel mencari di daftar field yang ada; data baru belum ada
			// di sana, jadi namanya dirakit dari jenis dan kolomnya.
			label = NewRowLabel(key) + " — " + columnLabel(key)
		}
		if IsNewDocKey(key) {
			// Jenis dokumennya dikirim sebagai nilai, bukan sebagai bagian key:
			// nama jenis memuat spasi, garis miring, dan tanda kurung.
			jenis := strings.TrimSpace(sent[key])
			if jenis == "" {
				return nil, errors.New("Jenis dokumen baru belum dipilih")
			}
			label = "Dokumen Baru — " + jenis
		}

		p := proposal{
			Key:       key,
			Label:     label,
			Requested: !fromBlock[key],
			// Data baru tidak punya isi sebelumnya; itu yang membedakannya dari
			// perubahan, dan panel Procurement menampilkannya sebagai "(kosong)".
			OldValue: currentValueOf(v, key),
			Reason:   reason,
			GroupKey: group,
		}

		if strings.HasPrefix(key, "document.") {
			// Nomor & masa berlaku diperiksa sebelum berkasnya disimpan.
			jenis := strings.TrimSpace(sent[key])
			if !IsNewDocKey(key) {
				id, _ := strconv.Atoi(strings.TrimPrefix(key, "document."))
				jenis = docTypeOf(v, id)
			}
			// Hanya untuk berkas yang benar-benar dilampirkan: dokumen yang ikut
			// karena bloknya tanpa berkas memang tidak diganti.
			if _, ferr := c.FormFile("file." + key); ferr == nil {
				meta, err := readDocMeta(c, key)
				if err != nil {
					return nil, err
				}
				if meta == nil && IsNewDocKey(key) {
					meta = &docMeta{}
				}
				if meta != nil {
					// Kartu NPWP dibandingkan dengan NPWP yang DIAJUKAN bila
					// nomornya ikut diubah dalam permintaan ini.
					vv := *v
					if x, ada := sent["vendor.npwp_16"]; ada {
						vv.Npwp16 = x
					}
					if err := meta.check(&vv, jenis, false); err != nil {
						return nil, err
					}
				}
				p.Meta = meta
			}

			file, stored, err := saveProposedFile(c, v.ID, key)
			if stored != "" {
				tersimpan = append(tersimpan, stored)
			}
			if errors.Is(err, errNoProposedFile) && IsNewDocKey(key) {
				// Dokumen baru tanpa berkas tidak ada isinya sama sekali —
				// berbeda dari dokumen lama yang berkasnya memang tidak diganti.
				return nil, fmt.Errorf("Berkas untuk %s belum dilampirkan", p.Label)
			}
			if errors.Is(err, errNoProposedFile) {
				// Dokumen yang ikut karena bloknya: tanpa berkas berarti memang
				// tidak diganti, jadi barisnya dibuang — persis seperti anggota
				// blok yang isinya tidak berubah.
				if !p.Requested {
					continue
				}
				// Dokumen yang dipilih sendiri: supplier bermaksud menggantinya
				// tetapi berkasnya belum terlampir. Itu memang perlu dikatakan.
				return nil, fmt.Errorf("Berkas pengganti untuk %s belum dilampirkan", p.Label)
			}
			if err != nil {
				return nil, err
			}
			p.FileName, p.StoredName = file, stored
			if IsNewDocKey(key) {
				// Jenis dokumen harus bertahan sampai penerapan — itulah yang
				// menentukan baris apa yang dibuat nanti.
				p.NewValue = strings.TrimSpace(sent[key])
				owner, err := checkDocOwner(v, owners[key], sent)
				if err != nil {
					return nil, err
				}
				p.Owner = owner
				// Buku rekening tanpa rekeningnya tidak bisa dibedakan satu
				// sama lain di panel Procurement.
				switch {
				case IsNewRowReviewKey(owner):
					p.Label += " (" + NewRowLabel(owner) + ")"
				case owner != "":
					p.Label += " (" + FieldLabel(v, owner) + ")"
				}
			} else {
				p.NewValue = file
			}
		} else {
			value := strings.TrimSpace(sent[key])

			// Anggota blok yang ternyata tidak berubah cukup dilewati.
			// Blok memaksa supplier MELIHAT data terkait, bukan memaksanya
			// berbeda — pindah kota di provinsi yang sama tetap sah.
			if !p.Requested && (value == "" || value == p.OldValue) {
				continue
			}
			if value == "" {
				return nil, fmt.Errorf("Isi baru untuk %s belum diisi", p.Label)
			}
			// Ditolak sejak diajukan, bukan baru saat disetujui: permintaan yang
			// pasti tidak bisa diterapkan hanya membuang waktu Procurement.
			if IsStaffOnlyField(key) {
				return nil, fmt.Errorf("%s hanya bisa diubah tim JNE", p.Label)
			}
			if err := ValidateFieldValue(key, value); err != nil {
				return nil, err
			}
			if value == p.OldValue {
				return nil, fmt.Errorf("%s masih sama dengan isi yang sekarang — tidak ada yang perlu diubah", p.Label)
			}
			p.NewValue = value
		}

		out = append(out, p)
	}

	if len(out) == 0 {
		return nil, errors.New("Tidak ada data yang bisa diubah dari pilihan Anda")
	}
	if err := requireNewMandatoryDocs(v, out); err != nil {
		return nil, err
	}

	// Setiap cluster yang benar-benar berubah harus punya alasannya sendiri.
	// Diperiksa setelah penyaringan, supaya cluster yang ternyata tidak jadi
	// berubah tidak menuntut alasan untuk sesuatu yang tidak diajukan.
	for _, p := range out {
		if strings.TrimSpace(p.Reason) == "" {
			return nil, fmt.Errorf(
				"Alasan perubahan %s belum diisi — Procurement memakainya untuk menilai permintaan Anda",
				groupTitle(p))
		}
	}
	return out, nil
}

// requireNewMandatoryDocs menolak perubahan yang menambah dokumen wajib tanpa
// membawa berkasnya. Kasusnya dihitung DocNeedsForChange: Non-PKP → PKP,
// objek pajak atau Sertifikat Khusus yang mewajibkan dokumen, rekening baru,
// nomor rekening yang diganti, dan seterusnya.
func requireNewMandatoryDocs(v *model.Vendor, ps []proposal) error {
	usul := map[string]string{}
	for _, p := range ps {
		if !strings.HasPrefix(p.Key, "document.") {
			usul[p.Key] = p.NewValue
		}
	}

	needs, err := docNeedsOf(v, usul)
	if err != nil {
		return err
	}
	kurang := []string{}
	for _, n := range needs {
		p := docNeedMet(n, ps)
		if p == nil {
			kurang = append(kurang, n.Name())
			continue
		}
		// Objek pajak baru bisa mewajibkan masa berlaku yang belum dituntut
		// data sekarang — collectProposals hanya tahu aturan yang lama.
		if n.ValidToRequired && (p.Meta == nil || p.Meta.ValidTo == "") {
			return fmt.Errorf("Berlaku Sampai wajib diisi untuk %s — objek pajaknya mensyaratkan masa berlaku", n.Name())
		}
	}
	if len(kurang) == 0 {
		return nil
	}
	return fmt.Errorf("Perubahan ini mewajibkan dokumen %s. Unggah berkasnya di baris dokumen tersebut "+
		"pada kelompok Dokumen, lalu ajukan lagi", strings.Join(kurang, ", "))
}

// docNeedMet = usulan yang memenuhi kebutuhan n: berkas pengganti untuk baris
// dokumen yang ditunjuk, atau dokumen baru berjenis sama untuk pemilik yang
// sama. nil = belum dipenuhi.
func docNeedMet(n DocNeed, ps []proposal) *proposal {
	for i := range ps {
		p := &ps[i]
		if p.StoredName == "" {
			continue
		}
		if n.ReplaceDocID > 0 && p.Key == fmt.Sprintf("document.%d", n.ReplaceDocID) {
			return p
		}
		if IsNewDocKey(p.Key) && p.Owner == n.Owner &&
			strings.EqualFold(strings.TrimSpace(p.NewValue), strings.TrimSpace(n.DocType)) {
			return p
		}
	}
	return nil
}

// groupKeyOf menentukan cluster sebuah data: id blok bila ia anggota blok,
// atau key BARIS-nya bila berdiri sendiri.
//
// Key baris (mapping.3), bukan key kolom (mapping.3.kode_boq). Sebelumnya yang
// dikembalikan key kolomnya, sehingga mengubah dua kolom pada SATU objek pajak
// menghasilkan dua cluster: alasan yang sama tercetak dua kali di email, dan
// panel Procurement menampilkannya sebagai dua peristiwa terpisah. Sisi
// supplier sudah lama memakai key baris — di layar keduanya memang satu kotak
// alasan — jadi yang salah adalah sisi ini, dan akibatnya baru terlihat di
// email.
func groupKeyOf(key string) string {
	review := reviewKeyOfRequest(key)
	if b := workflow.BlockOf(review); b != nil {
		return b.ID
	}
	return review
}

// sortStrings mengurutkan tanpa menarik package sort hanya untuk satu tempat.
func sortStrings(s []string) {
	for i := 1; i < len(s); i++ {
		for j := i; j > 0 && s[j] < s[j-1]; j-- {
			s[j], s[j-1] = s[j-1], s[j]
		}
	}
}

// currentValueOf membaca isi yang berlaku untuk sebuah key perbaikan.
func currentValueOf(v *model.Vendor, key string) string {
	p := strings.Split(key, ".")

	switch {
	case len(p) == 2 && (p[0] == "vendor" || p[0] == "document"):
		for _, f := range listSupplierFields(v) {
			if f.Key == key {
				return f.Value
			}
		}

	case len(p) == 3 && p[0] == "contact":
		id, err := strconv.Atoi(p[1])
		if err != nil {
			return ""
		}
		for _, ct := range v.Contacts {
			if ct.ID != id {
				continue
			}
			switch p[2] {
			case "first_name":
				return ct.FirstName
			case "last_name":
				return ct.LastName
			case "contact_type":
				return ct.ContactType
			case "department":
				return ct.Department
			case "job_title":
				return ct.JobTitle
			case "phone":
				return ct.Phone
			case "phone2":
				return ct.Phone2
			case "email":
				return ct.Email
			}
		}

	case len(p) == 3 && p[0] == "address":
		id, err := strconv.Atoi(p[1])
		if err != nil {
			return ""
		}
		for _, a := range v.Addresses {
			if a.ID != id {
				continue
			}
			switch p[2] {
			case "address_type":
				return a.AddressType
			case "address_purpose":
				return a.AddressPurpose
			case "country":
				return a.Country
			case "province":
				return a.Province
			case "city":
				return a.City
			case "district":
				return a.District
			case "village":
				return a.Village
			case "postal_code":
				return a.PostalCode
			case "address":
				return a.Address
			}
		}

	case len(p) == 3 && p[0] == "mapping":
		id, err := strconv.Atoi(p[1])
		if err != nil {
			return ""
		}
		for _, m := range v.Mappings {
			if m.ID != id {
				continue
			}
			switch p[2] {
			case "pph_reference_id":
				// Kalimatnya, bukan id-nya. Yang membaca baris ini adalah
				// Procurement, dan "41 → 58" tidak menjelaskan apa pun.
				return joinNonEmpty(" · ", m.ObjectCategory, m.ObjectType, m.Qualification)
			case "special_provision_id":
				return m.ProvisionLabel
			case "kode_boq":
				return m.KodeBoq
			}
		}
	}
	return ""
}

func joinNonEmpty(sep string, parts ...string) string {
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if s := strings.TrimSpace(p); s != "" {
			out = append(out, s)
		}
	}
	return strings.Join(out, sep)
}

// saveProposedFile menyimpan berkas pengganti sebuah dokumen.
//
// Berkasnya sudah masuk direktori unggahan sejak diajukan, tetapi belum
// menggantikan apa pun. Kalau permintaannya ditolak, berkas ini dihapus.
// errNoProposedFile menandai "tidak ada berkas dilampirkan" sebagai keadaan
// biasa, bukan kesalahan. Pemanggilnya yang memutuskan artinya: dokumen yang
// dipilih sendiri berarti supplier memang mau menggantinya, sedangkan dokumen
// yang ikut karena bloknya cukup dilewati.
var errNoProposedFile = errors.New("tidak ada berkas pengganti")

func saveProposedFile(c *gin.Context, vendorID int, key string) (fileName, storedName string, err error) {
	file, ferr := c.FormFile("file." + key)
	if ferr != nil {
		return "", "", errNoProposedFile
	}
	if file.Size > maxDocumentSize {
		return "", "", fmt.Errorf("Ukuran berkas %s melebihi 10 MB", file.Filename)
	}
	if !allowedExtensions[strings.ToLower(filepath.Ext(file.Filename))] {
		return "", "", fmt.Errorf("Tipe berkas %s tidak diizinkan (hanya PDF, DOC, DOCX, JPG, PNG)", file.Filename)
	}
	// Jalur ini sama terbukanya dengan unggahan biasa: siapa pun yang punya
	// registrasi disetujui bisa memakainya. Ia juga harus melewati pemindai.
	if err := scanProposedFile(file); err != nil {
		return "", "", err
	}

	stored := fmt.Sprintf("usul_%d_%d_%s", vendorID, time.Now().UnixNano(), sanitizeFilename(file.Filename))
	if err := storage.SaveUpload(file, stored); err != nil {
		return "", "", errors.New("Gagal menyimpan berkas pengganti")
	}
	return file.Filename, stored, nil
}

// scanProposedFile memindai berkas usulan.
//
// Bentuknya mengembalikan error, bukan menulis respons seperti scanUpload di
// document.go: pemanggilnya sedang menyusun satu permintaan yang memuat banyak
// berkas sekaligus, dan pesan gagalnya ikut jalur pengumpulan kesalahan yang
// sama dengan validasi lain di sana.
func scanProposedFile(file *multipart.FileHeader) error {
	if !scanner.Enabled() {
		return nil
	}

	src, err := file.Open()
	if err != nil {
		return errors.New("Gagal membaca berkas untuk diperiksa")
	}
	defer src.Close()

	result, err := scanner.Scan(src)
	if err != nil {
		if errors.Is(err, scanner.ErrUnavailable) {
			log.Printf("scanner: berkas usulan %q ditolak karena pemindai tidak siap: %v", file.Filename, err)
			return errors.New(
				"Pemindai virus sedang tidak dapat dihubungi, jadi berkas belum bisa diterima. " +
					"Coba kirim lagi beberapa menit lagi")
		}
		log.Printf("scanner: gagal memindai berkas usulan %q: %v", file.Filename, err)
		return errors.New("Berkas gagal diperiksa, coba lagi")
	}
	if !result.Clean {
		log.Printf("scanner: berkas usulan %q ditolak, terdeteksi %s", file.Filename, result.Signature)
		return fmt.Errorf(
			"Berkas %s terdeteksi mengandung program berbahaya dan tidak dapat diunggah", file.Filename)
	}
	return nil
}

// proposalSummary menyusun ringkasan yang dipakai isi email dan respons.
func proposalSummary(ps []proposal) []model.EditRequestField {
	out := make([]model.EditRequestField, 0, len(ps))
	for _, p := range ps {
		out = append(out, model.EditRequestField{
			FieldKey: p.Key,
			Label:    p.Label,
			OldValue: p.OldValue,
			// Kalimatnya, bukan id-nya. Ringkasan ini yang dipakai email dan
			// respons — dua tempat yang dibaca orang, bukan mesin. Yang
			// tersimpan di tabel tetap id, dan itulah yang diterapkan nanti.
			NewValue:    describeProposedValue(p.Key, p.NewValue),
			NewFileName: p.FileName,
			Reason:      p.Reason,
			GroupKey:    p.GroupKey,
			Requested:   p.Requested,
		})
	}
	return out
}

// reasonSummary merangkai alasan tiap cluster menjadi satu kalimat.
//
// Kolom reason pada tabel permintaan tetap diisi supaya email dan daftar
// ringkas punya satu baris yang bisa dibaca sekilas; rinciannya per paket ada
// pada tiap barisnya.
func reasonSummary(ps []proposal) string {
	seen := map[string]bool{}
	parts := []string{}
	for _, p := range ps {
		if p.Reason == "" || seen[p.GroupKey] {
			continue
		}
		seen[p.GroupKey] = true
		parts = append(parts, groupTitle(p)+": "+p.Reason)
	}
	return strings.Join(parts, " · ")
}

// groupTitle menamai paket sebuah usulan: nama blok, atau label datanya sendiri.
func groupTitle(p proposal) string {
	for _, b := range workflow.Blocks {
		if b.ID == p.GroupKey {
			return b.Label
		}
	}
	return p.Label
}

// GET /api/vendor/registrations/:id/edit-requests — riwayat permintaan supplier.
func ListMyEditRequests(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	if !RequireOwnership(c, id) {
		return
	}

	rows, err := database.DB.Query(selectEditRequests+`
		WHERE r.vendor_id = $1 ORDER BY r.id DESC`, id)
	if err != nil {
		httpx.Internal(c, "vendor.ListMyEditRequests", err)
		return
	}
	list, err := scanEditRequests(rows)
	if err != nil {
		httpx.Internal(c, "vendor.ListMyEditRequests/scan", err)
		return
	}
	httpx.OK(c, list)
}

// ================= Keputusan Procurement =================

// GET /api/edit-requests?status=pending
// GET /api/edit-requests/summary — berapa yang menunggu, dan siapa pemutusnya.
//
// Dihitung langsung dari tabel permintaan, bukan diturunkan dari daftar
// registrasi. Keduanya harus menghasilkan angka yang sama; kalau berbeda, yang
// keliru adalah penandaan di daftar registrasi — dan perbedaan itu justru
// berguna terlihat daripada tersamar jadi "0".
//
// can_decide memberi tahu frontend apakah pembacanya Procurement. Semua staf
// melihat angkanya, tetapi hanya satu tim yang bisa menindaklanjuti, dan
// dashboard perlu bisa membedakan keduanya.
func EditRequestSummary(c *gin.Context) {
	var pending int
	if err := database.DB.QueryRow(
		`SELECT COUNT(*) FROM vendor_edit_requests WHERE status = $1`,
		model.EditRequestPending).Scan(&pending); err != nil {
		httpx.Internal(c, "vendor.EditRequestSummary", err)
		return
	}

	httpx.OK(c, gin.H{
		"pending":    pending,
		"decider":    workflow.RoleLabel(RoleProcurement),
		"can_decide": CanDecideEditRequest(auth.Role(c)),
	})
}

func ListEditRequests(c *gin.Context) {
	query := selectEditRequests
	args := []any{}
	where := []string{}

	if status := c.Query("status"); status != "" {
		args = append(args, status)
		where = append(where, fmt.Sprintf("r.status = $%d", len(args)))
	}
	// ?vendor_id= mempersempit ke satu registrasi.
	//
	// Keputusannya diambil di halaman verifikasi registrasi yang bersangkutan —
	// di sanalah data pembandingnya ada. Dashboard tidak lagi menumpuk seluruh
	// permintaan dari semua supplier menjadi satu daftar panjang.
	if raw := c.Query("vendor_id"); raw != "" {
		id, err := strconv.Atoi(raw)
		if err != nil || id <= 0 {
			httpx.BadRequest(c, "vendor_id tidak valid")
			return
		}
		args = append(args, id)
		where = append(where, fmt.Sprintf("r.vendor_id = $%d", len(args)))
	}

	if len(where) > 0 {
		query += " WHERE " + strings.Join(where, " AND ")
	}
	query += ` ORDER BY r.id DESC`

	rows, err := database.DB.Query(query, args...)
	if err != nil {
		httpx.Internal(c, "vendor.ListEditRequests", err)
		return
	}
	list, err := scanEditRequests(rows)
	if err != nil {
		httpx.Internal(c, "vendor.ListEditRequests/scan", err)
		return
	}

	httpx.OK(c, gin.H{
		"requests":   list,
		"can_decide": CanDecideEditRequest(auth.Role(c)),
		"decider":    workflow.RoleLabel(RoleProcurement),
	})
}

// POST /api/edit-requests/:id/decision
//
// Body: { "action": "approve" | "reject", "note": "..." }
//
// Menyetujui langsung menerapkan seluruh nilai usulan, lalu mengembalikan
// registrasi ke antrean verifikasi. Tidak ada lagi tahap "supplier mengetik".
func DecideEditRequest(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	var in model.EditDecisionInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid: "+err.Error())
		return
	}
	if in.Action != "approve" && in.Action != "reject" {
		httpx.BadRequest(c, "Keputusan harus 'approve' atau 'reject'")
		return
	}

	if !requirePermission(c, workflow.PermApproveEditRequest, "memutuskan permintaan ubah data") {
		return
	}

	req, err := loadEditRequest(id)
	if err != nil {
		httpx.Internal(c, "vendor.DecideEditRequest/load", err)
		return
	}
	if req == nil {
		httpx.NotFound(c, "Permintaan tidak ditemukan")
		return
	}
	if req.Status != model.EditRequestPending {
		httpx.Conflict(c, "Permintaan ini sudah diputuskan (status: "+req.Status+")")
		return
	}

	note := strings.TrimSpace(in.Note)
	if in.Action == "reject" && note == "" {
		httpx.BadRequest(c, "Alasan penolakan wajib diisi supaya supplier tahu apa yang harus diperbaiki")
		return
	}

	v, err := LoadByID(req.VendorID)
	if err != nil || v == nil {
		httpx.Internal(c, "vendor.DecideEditRequest/vendor", err)
		return
	}
	reviewer := auth.Username(c)

	if in.Action == "reject" {
		rejectEditRequest(c, req, v, note, reviewer)
		return
	}
	approveEditRequest(c, req, v, note, reviewer)
}

// rejectEditRequest menutup permintaan tanpa menyentuh data, dan membuang
// berkas usulan yang sudah terlanjur diunggah.
func rejectEditRequest(c *gin.Context, req *model.EditRequest, v *model.Vendor, note, reviewer string) {
	if _, err := database.DB.Exec(`
		UPDATE vendor_edit_requests
		SET status = $1, decided_by = $2, decision_note = $3, decided_at = now()
		WHERE id = $4`,
		model.EditRequestRejected, reviewer, note, req.ID); err != nil {
		httpx.Internal(c, "vendor.DecideEditRequest/reject", err)
		return
	}
	discardProposedFiles(req.ID)

	LogEvent(database.DB, req.VendorID, v.Revision, "Permintaan ubah data ditolak", note, reviewer)
	mailer.EditRequestRejected(NotifyEmail(v), v, note)
	notifyProcurement(func(to string) {
		mailer.EditRequestCancelled(to, v, note, reviewer)
	})

	log.Printf("permintaan ubah data: request=%d vendor=%d ditolak oleh %s", req.ID, req.VendorID, reviewer)

	httpx.OK(c, gin.H{
		"ok":      true,
		"status":  model.EditRequestRejected,
		"message": "Permintaan ditolak. Data supplier tidak berubah, dan supplier sudah dikabari alasannya.",
	})
}

// approveEditRequest menerapkan seluruh nilai usulan lalu mengembalikan
// registrasi ke antrean verifikasi.
func approveEditRequest(c *gin.Context, req *model.EditRequest, v *model.Vendor, note, reviewer string) {
	tx, err := database.DB.Begin()
	if err != nil {
		httpx.Internal(c, "vendor.DecideEditRequest/begin", err)
		return
	}
	defer tx.Rollback()

	type applied struct{ key, oldValue, newValue, fileName, storedName, owner, meta string }

	rows, err := tx.Query(`
		SELECT field_key, old_value, new_value, new_file_name, new_stored_name, owner_key, doc_meta
		FROM vendor_edit_request_fields WHERE request_id = $1 ORDER BY field_key`, req.ID)
	if err != nil {
		httpx.Internal(c, "vendor.DecideEditRequest/fields", err)
		return
	}
	list := []applied{}
	for rows.Next() {
		var a applied
		if err := rows.Scan(&a.key, &a.oldValue, &a.newValue, &a.fileName, &a.storedName, &a.owner, &a.meta); err != nil {
			rows.Close()
			httpx.Internal(c, "vendor.DecideEditRequest/scan", err)
			return
		}
		list = append(list, a)
	}
	rows.Close()
	// Kode BOQ objek pajak paling akhir — lihat OrderedFixKeys.
	sort.SliceStable(list, func(i, j int) bool {
		return !strings.HasSuffix(list[i].key, ".kode_boq") && strings.HasSuffix(list[j].key, ".kode_boq")
	})

	// Data baru disisipkan lebih dulu, sebagai satu baris utuh.
	//
	// Kolomnya tersimpan terpisah seperti perubahan biasa, tetapi tidak bisa
	// diterapkan satu per satu: sebuah kontak lahir sekali dengan seluruh
	// kolomnya, bukan lima kali sebagian-sebagian.
	//
	// Id barunya dicatat: dokumen milik rekening baru (buku rekening) menunjuk
	// "bank.baru1", dan baru di sini nomor sungguhannya diketahui.
	idBaru := map[string]int{}
	{
		kunci := make([]string, 0, len(list))
		isi := map[string]string{}
		for _, a := range list {
			kunci = append(kunci, a.key)
			isi[a.key] = a.newValue
		}
		urut, perBaris := groupNewRows(kunci, func(k string) string { return isi[k] })
		for _, row := range urut {
			ringkas, newID, err := insertNewRow(tx, v.ID, row, perBaris[row])
			if err != nil {
				httpx.BadRequest(c, err.Error())
				return
			}
			idBaru[row] = newID
			LogFieldChange(tx, v.ID, v.Revision, row, NewRowLabel(row), "", ringkas, ActorSupplier)
		}
	}

	for _, a := range list {
		// Kolom data baru sudah ikut tersisip di atas.
		if IsNewRowKey(a.key) {
			continue
		}

		label := FieldLabel(v, a.key)

		// Dokumen yang belum pernah ada dibuat barisnya, bukan ditukar
		// berkasnya — tidak ada berkas lama untuk ditukar.
		if IsNewDocKey(a.key) {
			bank, err := docOwnerBank(a.owner, idBaru)
			if err != nil {
				httpx.BadRequest(c, err.Error())
				return
			}
			if err := insertNewDocument(tx, v.ID, a.newValue, a.fileName, a.storedName, bank, parseMetaJSON(a.meta)); err != nil {
				httpx.BadRequest(c, err.Error())
				return
			}
			LogFieldChange(tx, v.ID, v.Revision, a.key, "Dokumen Baru — "+a.newValue,
				"", a.fileName, ActorSupplier)
			continue
		}

		if a.storedName != "" {
			if err := replaceDocumentFile(tx, v.ID, a.key, a.fileName, a.storedName, true); err != nil {
				httpx.BadRequest(c, err.Error())
				return
			}
			docID, _ := strconv.Atoi(strings.TrimPrefix(a.key, "document."))
			if err := applyDocMeta(tx, v.ID, v.Revision, docID, label, ActorSupplier, parseMetaJSON(a.meta)); err != nil {
				httpx.Internal(c, "vendor.DecideEditRequest/doc-meta", err)
				return
			}
			LogFieldChange(tx, v.ID, v.Revision, a.key, label, a.oldValue, a.fileName, ActorSupplier)
			continue
		}
		if err := applyFieldFix(tx, v.ID, v.Revision, a.key, a.newValue, label); err != nil {
			httpx.BadRequest(c, err.Error())
			return
		}
	}

	if err := syncPrimaryContactFromContacts(tx, v.ID); err != nil {
		httpx.Internal(c, "vendor.DecideEditRequest/sync", err)
		return
	}
	if err := syncPrimaryBankFromAccounts(tx, v.ID); err != nil {
		httpx.Internal(c, "vendor.DecideEditRequest/bank-sync", err)
		return
	}
	if _, err := tx.Exec(`
		UPDATE vendor_edit_requests
		SET status = $1, decided_by = $2, decision_note = $3, decided_at = now(), applied_at = now()
		WHERE id = $4`,
		model.EditRequestApproved, reviewer, note, req.ID); err != nil {
		httpx.Internal(c, "vendor.DecideEditRequest/update", err)
		return
	}
	if err := tx.Commit(); err != nil {
		httpx.Internal(c, "vendor.DecideEditRequest/commit", err)
		return
	}

	// Keputusan lama atas data yang berubah sudah dibatalkan saat nilainya
	// diterapkan, jadi langkah ini tinggal mencabut sign-off role yang bagiannya
	// kini punya field tanpa keputusan.
	fresh, err := LoadByID(v.ID)
	if err != nil || fresh == nil {
		httpx.Internal(c, "vendor.DecideEditRequest/reload", err)
		return
	}
	// Dua langkah untuk SEMUA tim, termasuk Procurement (UAT 2026-11-26):
	// menyetujui permintaan (langkah 1) belum memverifikasi datanya. Data
	// milik Procurement tetap diperiksa Procurement di panel verifikasi
	// (langkah 2), sama seperti data tim lain diperiksa timnya — jadi tidak
	// ada persetujuan otomatis di sini, juga untuk registrasi hasil input
	// internal.
	reset, err := resetReview(fresh, false)
	if err != nil {
		httpx.Internal(c, "vendor.DecideEditRequest/reset", err)
		return
	}
	signoffsKept, rolesToRedo := reset.kept, reset.redo

	// Tidak ada data terverifikasi yang berubah (mis. hanya isian yang tidak
	// diverifikasi): registrasi tetap disetujui, perubahan langsung berlaku.
	if len(rolesToRedo) == 0 {
		if _, err := database.DB.Exec(`UPDATE vendors
			SET review_stage = $1, revision = revision + 1, reviewed_at = now()
			WHERE id = $2`, signoffsKept, v.ID); err != nil {
			httpx.Internal(c, "vendor.DecideEditRequest/status", err)
			return
		}
		LogEvent(database.DB, v.ID, v.Revision+1, "Permintaan ubah data disetujui",
			"Perubahan diterapkan dan langsung berlaku.", reviewer)
		mailer.EditRequestApplied(NotifyEmail(v), v, req.Fields, false)

		log.Printf("permintaan ubah data: request=%d vendor=%d disetujui oleh %s, %d data diterapkan, tanpa verifikasi ulang",
			req.ID, v.ID, reviewer, len(list))
		httpx.OK(c, gin.H{
			"ok":      true,
			"status":  model.EditRequestApproved,
			"applied": len(list),
			"message": fmt.Sprintf(
				"Permintaan disetujui. %d data langsung diperbarui dan registrasi tetap Disetujui — "+
					"tidak ada data yang perlu diverifikasi ulang.",
				len(list)),
		})
		return
	}

	if _, err := database.DB.Exec(`UPDATE vendors
		SET status = $1, review_stage = $2, revision = revision + 1,
		    submitted_at = now(), reviewed_at = NULL, reverify_source = 'edit_request'
		WHERE id = $3`,
		workflow.StatusSubmitted, signoffsKept, v.ID); err != nil {
		httpx.Internal(c, "vendor.DecideEditRequest/status", err)
		return
	}
	// Tracker supplier menampilkan langkah "Verifikasi ulang" hanya untuk
	// permintaan yang memang melewatinya.
	if _, err := database.DB.Exec(`UPDATE vendor_edit_requests SET reverify = TRUE WHERE id = $1`,
		req.ID); err != nil {
		log.Printf("permintaan ubah data: request=%d penanda verifikasi ulang gagal disimpan: %v", req.ID, err)
	}

	teams := strings.Join(roleLabelsOf(rolesToRedo), " dan ")
	// Catatan riwayat dibaca supplier juga, jadi tidak menyebut tim mana —
	// alasannya di resubmitMessage. Nama timnya tetap muncul di pesan yang
	// dijawab ke layar staf, beberapa baris di bawah.
	LogEvent(database.DB, v.ID, v.Revision+1, "Permintaan ubah data disetujui",
		"Perubahan diterapkan dan registrasi kembali menunggu verifikasi.", reviewer)

	mailer.EditRequestApplied(NotifyEmail(v), v, req.Fields, true)
	notifyReviewers(v, rolesToRedo, req.Fields, reviewer)

	log.Printf("permintaan ubah data: request=%d vendor=%d disetujui oleh %s, %d data diterapkan, dicek ulang: %v",
		req.ID, v.ID, reviewer, len(list), rolesToRedo)

	httpx.OK(c, gin.H{
		"ok":      true,
		"status":  model.EditRequestApproved,
		"applied": len(list),
		"message": fmt.Sprintf(
			"Langkah 1 selesai: permintaan disetujui dan %d data diperbarui. Langkah 2: registrasi kembali "+
				"menunggu verifikasi %s untuk bagiannya — periksa data bagian Anda di panel verifikasi di bawah.",
			len(list), teams),
	})
}

// replaceDocumentFile menukar berkas sebuah dokumen dengan berkas usulan.
//
// Nomor dokumen, masa berlaku, dan keterikatannya pada objek pajak sengaja
// dipertahankan — yang diganti hanya berkasnya. Cara lama menghapus baris lalu
// membuat baris baru dari nol, sehingga ketiganya hilang tanpa disadari.
//
// removeOld=false menahan berkas lama di storage: edit tim internal atas
// registrasi yang sudah disetujui masih bisa dibatalkan verifikasi ulang
// (lihat staffedit_undo.go).
func replaceDocumentFile(tx *sql.Tx, vendorID int, reviewKey, fileName, storedName string, removeOld bool) error {
	docID, err := strconv.Atoi(strings.TrimPrefix(reviewKey, "document."))
	if err != nil {
		return fmt.Errorf("Dokumen tidak valid: %s", reviewKey)
	}

	var oldStored string
	if err := tx.QueryRow(
		`SELECT stored_name FROM vendor_documents WHERE id = $1 AND vendor_id = $2`,
		docID, vendorID).Scan(&oldStored); err != nil {
		return errors.New("Dokumen yang diganti tidak ditemukan")
	}

	if _, err := tx.Exec(`
		UPDATE vendor_documents SET file_name = $1, stored_name = $2, uploaded_at = now()
		WHERE id = $3 AND vendor_id = $4`,
		fileName, storedName, docID, vendorID); err != nil {
		return errors.New("Gagal mengganti berkas dokumen")
	}

	// Keputusan lama atas dokumen ini tidak lagi mewakili berkas barunya.
	if _, err := tx.Exec(
		`DELETE FROM vendor_field_reviews WHERE vendor_id = $1 AND field_key = $2`,
		vendorID, reviewKey); err != nil {
		return errors.New("Gagal memperbarui status verifikasi dokumen ini")
	}

	if removeOld && oldStored != "" && oldStored != storedName {
		storage.Remove(oldStored)
	}
	return nil
}

// discardProposedFiles membuang berkas usulan dari permintaan yang ditolak.
func discardProposedFiles(requestID int) {
	rows, err := database.DB.Query(
		`SELECT new_stored_name FROM vendor_edit_request_fields
		 WHERE request_id = $1 AND new_stored_name <> ''`, requestID)
	if err != nil {
		log.Printf("permintaan ubah data: gagal membaca berkas usulan request=%d: %v", requestID, err)
		return
	}
	defer rows.Close()

	for rows.Next() {
		var stored string
		if err := rows.Scan(&stored); err != nil {
			continue
		}
		storage.Remove(stored)
	}
}

func loadEditRequest(id int) (*model.EditRequest, error) {
	rows, err := database.DB.Query(selectEditRequests+` WHERE r.id = $1`, id)
	if err != nil {
		return nil, err
	}
	list, err := scanEditRequests(rows)
	if err != nil || len(list) == 0 {
		return nil, err
	}
	return &list[0], nil
}

// fieldLabels menerjemahkan key menjadi label yang bisa dibaca supplier.
func fieldLabels(v *model.Vendor, keys []string) []string {
	out := make([]string, 0, len(keys))
	for _, k := range keys {
		out = append(out, FieldLabel(v, k))
	}
	return out
}

func roleLabelsOf(roles []string) []string {
	if len(roles) == 0 {
		return []string{"tim internal"}
	}
	out := make([]string, 0, len(roles))
	for _, r := range roles {
		out = append(out, workflow.RoleLabel(r))
	}
	return out
}

// ================= Pemberitahuan ke tim internal =================

// InEditReverify menjawab apakah registrasi ini sedang diverifikasi ulang
// karena permintaan ubah data yang sudah disetujui (langkah 2). Dipakai panel
// verifikasi untuk mengingatkan sebelum keluar halaman, dan email hasil akhir
// untuk memilih kalimatnya. Gagal membaca = false.
//
// Dibaca dari vendors.reverify_source, bukan dari permintaan terakhir:
// koreksi tim internal sesudahnya juga membuka verifikasi ulang, dan tanpa
// penanda itu ikut terbaca sebagai permintaan ubah data.
func InEditReverify(v *model.Vendor) bool {
	if v == nil || v.Status != workflow.StatusSubmitted {
		return false
	}
	var source string
	err := database.DB.QueryRow(`SELECT reverify_source FROM vendors WHERE id = $1`, v.ID).Scan(&source)
	return err == nil && source == reverifyEditRequest
}

// reverifyEditRequest = isi vendors.reverify_source untuk verifikasi ulang
// yang dibuka persetujuan permintaan ubah data.
const reverifyEditRequest = "edit_request"

// notifyProcurement mengirim satu pesan ke tim Procurement — pemutus
// permintaan ubah data.
//
// Ini pengecualian dari kebiasaan "satu ringkasan per hari": permintaan ubah
// data jarang terjadi tetapi menahan pekerjaan orang lain, jadi menunggu esok
// pagi terlalu lambat.
func notifyProcurement(send func(to string)) {
	emails, err := auth.StaffEmailsByRole()
	if err != nil {
		log.Printf("permintaan ubah data: gagal membaca alamat Procurement: %v", err)
		return
	}
	if to := emails[RoleProcurement]; to != "" {
		send(to)
	}
}

// notifyReviewers mengajak tim pemilik data meninjau perubahannya. Procurement
// tidak dikirimi (poin i UAT 2026-11-26): dialah yang baru menyetujui, dan
// langkah 2-nya sudah menunggu di layar yang sama.
func notifyReviewers(v *model.Vendor, roles []string, fields []model.EditRequestField, decidedBy string) {
	emails, err := auth.StaffEmailsByRole()
	if err != nil {
		return
	}
	for _, role := range roles {
		if role == RoleProcurement {
			continue
		}
		if to, ok := emails[role]; ok && to != "" {
			mailer.EditRequestReviewNeeded(to, v, workflow.RoleLabel(role), fields, decidedBy)
		}
	}
}
