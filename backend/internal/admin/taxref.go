package admin

// Pengelolaan data pajak oleh superadmin: tabel objek pajak (pph_reference)
// dan Sertifikat Khusus (special_provisions).
//
// Keduanya menentukan apa yang bisa dipilih supplier di langkah Objek Pajak,
// dan berapa tarif yang menempel padanya. Sampai sekarang isinya hanya bisa
// diubah dengan menyunting berkas seed lalu me-restart backend — artinya
// perubahan tarif dari DJP menunggu deployment.
//
// HAPUS ADA, TETAPI BERSYARAT.
//
// vendor_tax_mappings menunjuk pph_reference(id), dan special_provision_id
// menunjuk special_provisions(id). Menghapus baris yang sedang ditunjuk berarti
// menghapus arti dari registrasi yang sudah disetujui: tarif dan kategori PPh
// yang tercatat pada vendor itu menjadi kosong, di dashboard maupun di export
// ke ERP. Karena itu pemakaiannya dihitung lebih dulu — yang belum pernah
// dipakai boleh hilang sepenuhnya (biasanya baris yang baru saja salah
// dibuat), yang sudah dipakai hanya bisa dinonaktifkan.

import (
	"database/sql"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/lib/pq"

	"backend/internal/database"
	"backend/internal/httpx"
	"backend/internal/vendor"
)

// ---------- Objek pajak ----------

// ListPph — GET /api/admin/pph. Termasuk yang nonaktif: layar ini satu-satunya
// tempat baris nonaktif bisa dinyalakan lagi, jadi ia harus bisa melihatnya.
func ListPph(c *gin.Context) {
	refs, err := vendor.PphReferences(false)
	if err != nil {
		httpx.Internal(c, "admin.ListPph", err)
		return
	}
	httpx.OK(c, refs)
}

type pphInput struct {
	TaxCategory      string   `json:"tax_category"`
	ObjectCategory   string   `json:"object_category"`
	ObjectType       string   `json:"object_type"`
	Qualification    string   `json:"qualification"`
	Rate             *float64 `json:"rate"`
	RateNote         string   `json:"rate_note"`
	PphCategory      string   `json:"pph_category"`
	RequiredDoc      string   `json:"required_doc"`
	RequiresValidity bool     `json:"requires_validity"`
	Active           bool     `json:"active"`
	// Contoh Kode Bukti Potong Pajak / Kode Pajak BOQ (Masterfile PPh) yang
	// ditampilkan di samping isian supplier. Bukan nilai yang diisikan sistem.
	KodeBoq string `json:"kode_boq"`
}

func (in *pphInput) trim() {
	in.KodeBoq = strings.TrimSpace(in.KodeBoq)
	in.TaxCategory = strings.TrimSpace(in.TaxCategory)
	in.ObjectCategory = strings.TrimSpace(in.ObjectCategory)
	in.ObjectType = strings.TrimSpace(in.ObjectType)
	in.Qualification = strings.TrimSpace(in.Qualification)
	in.RateNote = strings.TrimSpace(in.RateNote)
	in.PphCategory = strings.TrimSpace(in.PphCategory)
	in.RequiredDoc = strings.TrimSpace(in.RequiredDoc)
}

// check mengembalikan keluhan pertama, atau "" bila isinya sah.
func (in pphInput) check() string {
	if in.TaxCategory == "" {
		return "Subjek Pajak wajib diisi."
	}
	if in.ObjectCategory == "" {
		return "Kategori Objek Pajak wajib diisi."
	}
	if in.ObjectType == "" {
		return "Jenis Objek Pajak wajib diisi."
	}
	// Tarif boleh kosong — sebagian objek memang tidak bertarif tetap dan
	// keterangannya ditulis di Catatan Tarif. Yang tidak boleh adalah angka
	// yang mustahil.
	if in.Rate != nil && (*in.Rate < 0 || *in.Rate > 100) {
		return "Tarif harus antara 0 dan 100 persen."
	}
	return ""
}

// CreatePph — POST /api/admin/pph
func CreatePph(c *gin.Context) {
	var in pphInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid: "+err.Error())
		return
	}
	in.trim()
	if msg := in.check(); msg != "" {
		httpx.BadRequest(c, msg)
		return
	}

	var id int
	err := database.DB.QueryRow(`
		INSERT INTO pph_reference
			(tax_category, object_category, object_type, qualification, rate, rate_note,
			 pph_category, required_doc, requires_validity, active, kode_boq)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
		in.TaxCategory, in.ObjectCategory, in.ObjectType, in.Qualification, in.Rate,
		in.RateNote, in.PphCategory, in.RequiredDoc, in.RequiresValidity, in.Active,
		in.KodeBoq).Scan(&id)
	if isDuplicate(err) {
		httpx.BadRequest(c, "Kombinasi Subjek Pajak, Kategori, Jenis, dan Kualifikasi itu sudah ada.")
		return
	}
	if err != nil {
		httpx.Internal(c, "admin.CreatePph", err)
		return
	}
	httpx.OK(c, gin.H{"id": id, "message": "Objek pajak ditambahkan."})
}

// UpdatePph — PUT /api/admin/pph/:id
func UpdatePph(c *gin.Context) {
	id, ok := refID(c)
	if !ok {
		return
	}

	var in pphInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid: "+err.Error())
		return
	}
	in.trim()
	if msg := in.check(); msg != "" {
		httpx.BadRequest(c, msg)
		return
	}

	res, err := database.DB.Exec(`
		UPDATE pph_reference SET
			tax_category = $1, object_category = $2, object_type = $3, qualification = $4,
			rate = $5, rate_note = $6, pph_category = $7, required_doc = $8,
			requires_validity = $9, active = $10, kode_boq = $12
		WHERE id = $11`,
		in.TaxCategory, in.ObjectCategory, in.ObjectType, in.Qualification, in.Rate,
		in.RateNote, in.PphCategory, in.RequiredDoc, in.RequiresValidity, in.Active, id,
		in.KodeBoq)
	if isDuplicate(err) {
		httpx.BadRequest(c, "Kombinasi Subjek Pajak, Kategori, Jenis, dan Kualifikasi itu sudah ada.")
		return
	}
	if err != nil {
		httpx.Internal(c, "admin.UpdatePph", err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		httpx.NotFound(c, "Objek pajak tidak ditemukan")
		return
	}
	httpx.OK(c, gin.H{"message": "Objek pajak disimpan."})
}

// ---------- Sertifikat Khusus ----------

// ListProvisions — GET /api/admin/provisions, termasuk yang nonaktif.
func ListProvisions(c *gin.Context) {
	list, err := vendor.SpecialProvisions(false)
	if err != nil {
		httpx.Internal(c, "admin.ListProvisions", err)
		return
	}
	httpx.OK(c, list)
}

type provisionInput struct {
	Code             string   `json:"code"`
	Label            string   `json:"label"`
	Rate             *float64 `json:"rate"`
	PphCategory      string   `json:"pph_category"`
	RequiredDoc      string   `json:"required_doc"`
	RequiresValidity bool     `json:"requires_validity"`
	AppliesTo        string   `json:"applies_to"`
	SortOrder        int      `json:"sort_order"`
	Active           bool     `json:"active"`
	// Contoh Kode Bukti Potong Pajak untuk sertifikat ini (Masterfile PPh);
	// hanya ditampilkan sebagai rujukan.
	KodeBoq string `json:"kode_boq"`
}

func (in *provisionInput) trim() {
	in.KodeBoq = strings.TrimSpace(in.KodeBoq)
	in.Code = strings.TrimSpace(in.Code)
	in.Label = strings.TrimSpace(in.Label)
	in.PphCategory = strings.TrimSpace(in.PphCategory)
	in.RequiredDoc = strings.TrimSpace(in.RequiredDoc)
	in.AppliesTo = strings.TrimSpace(in.AppliesTo)
}

func (in provisionInput) check() string {
	if in.Code == "" {
		return "Kode wajib diisi."
	}
	if in.Label == "" {
		return "Nama Sertifikat Khusus wajib diisi."
	}
	if in.Rate != nil && (*in.Rate < 0 || *in.Rate > 100) {
		return "Tarif harus antara 0 dan 100 persen."
	}
	// Kosong = berlaku untuk semua supplier. Satu-satunya pembatasan yang
	// dikenal alur registrasi adalah "Individual"; nilai lain akan diam-diam
	// tidak pernah cocok dengan siapa pun.
	if in.AppliesTo != "" && in.AppliesTo != "Individual" {
		return "Berlaku untuk hanya boleh kosong (semua supplier) atau \"Individual\"."
	}
	return ""
}

// CreateProvision — POST /api/admin/provisions
func CreateProvision(c *gin.Context) {
	var in provisionInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid: "+err.Error())
		return
	}
	in.trim()
	if msg := in.check(); msg != "" {
		httpx.BadRequest(c, msg)
		return
	}

	// edited = TRUE sejak lahir: baris ini tidak berasal dari provision_seed.json,
	// jadi seeder tidak punya apa pun untuk disamakan dengannya.
	var id int
	err := database.DB.QueryRow(`
		INSERT INTO special_provisions
			(code, label, rate, pph_category, required_doc, requires_validity,
			 applies_to, sort_order, active, kode_boq, edited)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,TRUE) RETURNING id`,
		in.Code, in.Label, in.Rate, in.PphCategory, in.RequiredDoc,
		in.RequiresValidity, in.AppliesTo, in.SortOrder, in.Active, in.KodeBoq).Scan(&id)
	if isDuplicate(err) {
		httpx.BadRequest(c, "Kode \""+in.Code+"\" sudah dipakai Sertifikat Khusus lain.")
		return
	}
	if err != nil {
		httpx.Internal(c, "admin.CreateProvision", err)
		return
	}
	httpx.OK(c, gin.H{"id": id, "message": "Sertifikat Khusus ditambahkan."})
}

// UpdateProvision — PUT /api/admin/provisions/:id
func UpdateProvision(c *gin.Context) {
	id, ok := refID(c)
	if !ok {
		return
	}

	var in provisionInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid: "+err.Error())
		return
	}
	in.trim()
	if msg := in.check(); msg != "" {
		httpx.BadRequest(c, msg)
		return
	}

	// edited = TRUE menghentikan seeder menimpakan provision_seed.json ke baris
	// ini pada restart berikutnya. Tanpa penanda itu, suntingan di layar ini
	// hilang diam-diam — dan hilangnya baru ketahuan saat ada yang bertanya
	// kenapa tarifnya kembali ke angka lama.
	res, err := database.DB.Exec(`
		UPDATE special_provisions SET
			code = $1, label = $2, rate = $3, pph_category = $4, required_doc = $5,
			requires_validity = $6, applies_to = $7, sort_order = $8, active = $9,
			kode_boq = $11, edited = TRUE
		WHERE id = $10`,
		in.Code, in.Label, in.Rate, in.PphCategory, in.RequiredDoc,
		in.RequiresValidity, in.AppliesTo, in.SortOrder, in.Active, id, in.KodeBoq)
	if isDuplicate(err) {
		httpx.BadRequest(c, "Kode \""+in.Code+"\" sudah dipakai Sertifikat Khusus lain.")
		return
	}
	if err != nil {
		httpx.Internal(c, "admin.UpdateProvision", err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		httpx.NotFound(c, "Sertifikat Khusus tidak ditemukan")
		return
	}
	httpx.OK(c, gin.H{"message": "Sertifikat Khusus disimpan."})
}

// ---------- Hapus ----------
//
// Hapus permanen tersedia, TETAPI hanya untuk baris yang belum pernah dipakai.
//
// vendor_tax_mappings.pph_reference_id adalah foreign key tanpa ON DELETE, jadi
// menghapus baris yang sedang ditunjuk akan ditolak Postgres — permintaannya
// gagal dengan pesan yang tidak memberi tahu apa pun. special_provision_id
// lebih buruk lagi: ia ON DELETE SET NULL, jadi hapusnya BERHASIL dan
// diam-diam mengosongkan Sertifikat Khusus pada registrasi yang sudah
// disetujui — tarif yang tercatat di sana kehilangan alasannya.
//
// Maka pemakaiannya dihitung lebih dulu, dan yang masih dipakai dijawab dengan
// kalimat yang menyebut angkanya sekaligus menawarkan jalan yang benar.

// DeletePph — DELETE /api/admin/pph/:id
func DeletePph(c *gin.Context) {
	id, ok := refID(c)
	if !ok {
		return
	}

	var used int
	if err := database.DB.QueryRow(
		`SELECT count(*) FROM vendor_tax_mappings WHERE pph_reference_id = $1`, id).Scan(&used); err != nil {
		httpx.Internal(c, "admin.DeletePph/count", err)
		return
	}
	if refuseIfUsed(c, used, "Objek pajak") {
		return
	}

	res, err := database.DB.Exec(`DELETE FROM pph_reference WHERE id = $1`, id)
	finishDelete(c, res, err, "admin.DeletePph", "Objek pajak")
}

// DeleteProvision — DELETE /api/admin/provisions/:id
func DeleteProvision(c *gin.Context) {
	id, ok := refID(c)
	if !ok {
		return
	}

	var used int
	if err := database.DB.QueryRow(
		`SELECT count(*) FROM vendor_tax_mappings WHERE special_provision_id = $1`, id).Scan(&used); err != nil {
		httpx.Internal(c, "admin.DeleteProvision/count", err)
		return
	}
	if refuseIfUsed(c, used, "Sertifikat Khusus") {
		return
	}

	res, err := database.DB.Exec(`DELETE FROM special_provisions WHERE id = $1`, id)
	finishDelete(c, res, err, "admin.DeleteProvision", "Sertifikat Khusus")
}

// refuseIfUsed menjawab permintaan hapus atas baris yang masih ditunjuk.
// Mengembalikan true bila sudah menjawab, sehingga pemanggil berhenti.
//
// Kedua query di atas ditulis utuh, bukan dirakit dari nama kolom, supaya tiap
// literal SQL di berkas ini bisa diurai parser Postgres oleh scripts/check.py.
// Perakitan string membuat pemeriksa itu buta pada satu-satunya tempat yang
// paling perlu dilihatnya.
func refuseIfUsed(c *gin.Context, used int, label string) bool {
	if used == 0 {
		return false
	}
	httpx.BadRequest(c, label+" ini sudah dipakai "+strconv.Itoa(used)+
		" objek pajak pada registrasi supplier, jadi tidak bisa dihapus. "+
		"Nonaktifkan saja — ia hilang dari pilihan supplier baru, dan registrasi lama tetap utuh.")
	return true
}

func finishDelete(c *gin.Context, res sql.Result, err error, where, label string) {
	if err != nil {
		httpx.Internal(c, where, err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		httpx.NotFound(c, label+" tidak ditemukan")
		return
	}
	httpx.OK(c, gin.H{"message": label + " dihapus."})
}

// ReorderProvisions — POST /api/admin/provisions/reorder, body {"ids": [3,1,2]}
//
// Satu permintaan untuk seluruh urutan, bukan satu per baris.
//
// Menyeret satu baris ke atas mengubah nomor urut SEMUA baris di antaranya.
// Mengirimkannya sebagai belasan PUT berarti belasan kesempatan gagal di
// tengah, dan yang tertinggal adalah urutan yang setengah berubah — keadaan
// yang tidak pernah diminta siapa pun. Di sini seluruh daftar dikirim sekali
// dan ditulis dalam satu UPDATE.
//
// Rutenya POST, dan berada di kedalaman yang berbeda dari PUT /provisions/:id,
// jadi tidak ada segmen statis yang bersaing dengan parameter di pohon rute gin.
func ReorderProvisions(c *gin.Context) {
	var in struct {
		IDs []int64 `json:"ids"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid: "+err.Error())
		return
	}
	if len(in.IDs) == 0 {
		httpx.BadRequest(c, "Daftar urutan kosong.")
		return
	}

	// WITH ORDINALITY memberi nomor urut sesuai posisi di array yang dikirim,
	// jadi urutan barisnya persis seperti yang dilihat superadmin saat melepas
	// seretannya. edited = TRUE supaya seeder tidak mengembalikan urutan lama
	// pada restart berikutnya.
	if _, err := database.DB.Exec(`
		UPDATE special_provisions AS sp
		SET sort_order = t.pos, edited = TRUE
		FROM (
			SELECT id, ordinality AS pos
			FROM unnest($1::bigint[]) WITH ORDINALITY AS u(id, ordinality)
		) AS t
		WHERE sp.id = t.id`, pq.Array(in.IDs)); err != nil {
		httpx.Internal(c, "admin.ReorderProvisions", err)
		return
	}

	httpx.OK(c, gin.H{"message": "Urutan disimpan."})
}

func refID(c *gin.Context) (int, bool) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		httpx.BadRequest(c, "ID tidak valid")
		return 0, false
	}
	return id, true
}
