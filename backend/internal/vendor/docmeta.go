package vendor

// Nomor dan masa berlaku yang ikut setiap berkas yang diunggah.
//
// Sebelumnya hanya kartu Dokumen Vendor (staffdoc.go) dan formulir registrasi
// yang menanyakannya. Jalur lain — kotak edit tim internal, ganti berkas oleh
// tim internal, permintaan ubah data supplier, dan ganti berkas saat supplier
// memperbaiki registrasi — hanya membawa berkasnya. Dokumen BARU dari jalur
// itu (mis. SPPKP saat Non-PKP → PKP) lahir tanpa nomor dan tanpa masa
// berlaku, dan SKB atau SKET yang wajib bertanggal tetap kosong di export.
// Dokumen yang hanya diganti berkasnya memegang nomor dan masa berlaku milik
// berkas lama — padahal kartu NPWP baru bisa saja bernomor lain.
//
// Sekarang keempatnya mengirim isian yang sama, diperiksa dengan aturan yang
// sama dengan kartu Dokumen Vendor (ValidateDocNumber, CheckValidity,
// ValidToRequired). Isiannya opsional di sisi protokol: pemanggil lama yang
// belum mengirimnya membuat dokumen yang diganti mempertahankan nomor dan masa
// berlaku lamanya, persis seperti dulu.

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/gin-gonic/gin"

	"backend/internal/database"
	"backend/internal/model"
)

// docMeta = nomor dan masa berlaku satu berkas. Tanggal YYYY-MM-DD, kosong =
// tidak punya masa berlaku.
type docMeta struct {
	Number    string `json:"doc_number"`
	ValidFrom string `json:"valid_from"`
	ValidTo   string `json:"valid_to"`
}

// readDocMeta membaca isian berkas berkey key dari kolom form "meta.<key>"
// (JSON docMeta). nil = tidak dikirim.
func readDocMeta(c *gin.Context, key string) (*docMeta, error) {
	raw, sent := c.GetPostForm("meta." + key)
	if !sent {
		return nil, nil
	}
	var m docMeta
	if err := json.Unmarshal([]byte(raw), &m); err != nil {
		return nil, errors.New("Isian nomor dan masa berlaku dokumen tidak terbaca. Muat ulang halamannya lalu coba lagi.")
	}
	m.Number = strings.TrimSpace(m.Number)
	m.ValidFrom = strings.TrimSpace(m.ValidFrom)
	m.ValidTo = strings.TrimSpace(m.ValidTo)
	return &m, nil
}

// readPlainDocMeta membaca isian dari kolom form doc_number, valid_from, dan
// valid_to (bentuk yang dipakai unggahan satu dokumen). nil = doc_number tidak
// dikirim sama sekali.
func readPlainDocMeta(c *gin.Context) *docMeta {
	nomor, sent := c.GetPostForm("doc_number")
	if !sent {
		return nil
	}
	return &docMeta{
		Number:    strings.TrimSpace(nomor),
		ValidFrom: strings.TrimSpace(c.PostForm("valid_from")),
		ValidTo:   strings.TrimSpace(c.PostForm("valid_to")),
	}
}

// check memeriksa isian untuk dokumen berjenis docType. toRequired: perubahan
// yang sedang diajukan mewajibkan tanggal berakhir (mis. objek pajak baru yang
// bermasa berlaku), di luar yang sudah dituntut data vendornya sekarang.
func (m docMeta) check(v *model.Vendor, docType string, toRequired bool) error {
	if err := RequireDocNumber(docType, m.Number); err != nil {
		return err
	}
	if v != nil {
		if err := NpwpCardMismatch(v, v.Npwp16, docType, m.Number); err != nil {
			return err
		}
	}
	if _, err := parseDate(m.ValidFrom); err != nil {
		return fmt.Errorf("Tanggal Berlaku Dari %s tidak valid (YYYY-MM-DD)", docType)
	}
	if _, err := parseDate(m.ValidTo); err != nil {
		return fmt.Errorf("Tanggal Berlaku Sampai %s tidak valid (YYYY-MM-DD)", docType)
	}
	if msg := CheckValidity(docType, m.ValidFrom, m.ValidTo); msg != "" {
		return errors.New(msg)
	}
	if m.ValidTo == "" && (toRequired || (v != nil && ValidToRequired(v, docType))) {
		return fmt.Errorf("Berlaku Sampai wajib diisi untuk %s — objek pajaknya mensyaratkan masa berlaku", docType)
	}
	if m.ValidFrom != "" && m.ValidTo != "" && m.ValidTo < m.ValidFrom {
		return fmt.Errorf("Berlaku Sampai %s tidak boleh sebelum Berlaku Dari", docType)
	}
	return nil
}

// dates = tanggal siap ditulis ke kolom DATE (nil untuk yang kosong).
func (m docMeta) dates() (from, to any) {
	from, _ = parseDate(m.ValidFrom)
	to, _ = parseDate(m.ValidTo)
	return from, to
}

// summary = "No. 123 · 2026-01-01 – 2027-01-01", untuk riwayat dan panel
// keputusan. Kosong bila tidak ada isinya sama sekali.
func (m docMeta) summary() string {
	parts := []string{}
	if m.Number != "" {
		parts = append(parts, "No. "+m.Number)
	}
	if m.ValidFrom != "" || m.ValidTo != "" {
		dari, sampai := m.ValidFrom, m.ValidTo
		if dari == "" {
			dari = "…"
		}
		if sampai == "" {
			sampai = "…"
		}
		parts = append(parts, dari+" – "+sampai)
	}
	return strings.Join(parts, " · ")
}

// withMeta menempelkan ringkasan isian ke nama berkas untuk ditampilkan.
func withMeta(fileName string, m *docMeta) string {
	if m == nil {
		return fileName
	}
	if s := m.summary(); s != "" {
		return fileName + " (" + s + ")"
	}
	return fileName
}

// currentDocMeta = isian tersimpan satu baris dokumen.
func currentDocMeta(q interface {
	QueryRow(string, ...any) *sql.Row
}, vendorID, docID int) (docMeta, error) {
	var m docMeta
	err := q.QueryRow(`SELECT doc_number, COALESCE(to_char(valid_from, 'YYYY-MM-DD'), ''),
			COALESCE(to_char(valid_to, 'YYYY-MM-DD'), '')
		FROM vendor_documents WHERE id = $1 AND vendor_id = $2`, docID, vendorID).
		Scan(&m.Number, &m.ValidFrom, &m.ValidTo)
	return m, err
}

// applyDocMeta menulis isian ke baris dokumen dan mencatat perubahannya di
// riwayat. m nil = tidak dikirim, isian lama dipertahankan.
func applyDocMeta(tx *sql.Tx, vendorID, revision, docID int, label, actor string, m *docMeta) error {
	if m == nil {
		return nil
	}
	lama, err := currentDocMeta(tx, vendorID, docID)
	if err != nil {
		return err
	}
	if lama == *m {
		return nil
	}
	from, to := m.dates()
	if _, err := tx.Exec(`UPDATE vendor_documents SET doc_number = $1, valid_from = $2, valid_to = $3
		WHERE id = $4 AND vendor_id = $5`, m.Number, from, to, docID, vendorID); err != nil {
		return err
	}
	LogFieldChange(tx, vendorID, revision, fmt.Sprintf("document.%d", docID),
		label+" — nomor & masa berlaku", lama.summary(), m.summary(), actor)
	return nil
}

// docTypeOf = jenis dokumen tersimpan, "" bila tidak ditemukan.
func docTypeOf(v *model.Vendor, docID int) string {
	for _, d := range v.Documents {
		if d.ID == docID {
			return d.DocType
		}
	}
	return ""
}

// metaJSON / parseMetaJSON = bentuk simpan isian di kolom teks
// (vendor_edit_request_fields.doc_meta). "" = tidak dikirim.
func metaJSON(m *docMeta) string {
	if m == nil {
		return ""
	}
	raw, _ := json.Marshal(m)
	return string(raw)
}

func parseMetaJSON(s string) *docMeta {
	if strings.TrimSpace(s) == "" {
		return nil
	}
	var m docMeta
	if json.Unmarshal([]byte(s), &m) != nil {
		return nil
	}
	return &m
}

// dateText = tanggal tersimpan (YYYY-MM-DD) atau "".
func dateText(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// NpwpCardMismatch menolak kartu NPWP yang nomornya berbeda dari NPWP 16 Digit
// registrasinya (uji 2026-12-22): nomor NPWP diganti, kartunya diunggah ulang,
// tetapi nomor dokumennya masih nomor lama.
//
// Yang dibandingkan hanya angkanya — titik dan strip pada kartu lama tidak
// dihitung — dan NPWP 15 digit lama dianggap sama dengan bentuk 16 digitnya
// ("0" + 15 digit). Hanya untuk vendor Indonesia: luar negeri mengisi TIN
// dengan bentuknya sendiri. Kosong di salah satu sisi tidak diperiksa di sini.
func NpwpCardMismatch(v *model.Vendor, npwp, docType, number string) error {
	if v == nil || !strings.EqualFold(strings.TrimSpace(docType), DocNPWP) {
		return nil
	}
	if c := strings.TrimSpace(v.Country); c != "" && !strings.EqualFold(c, "ID") && !strings.EqualFold(c, "Indonesia") {
		return nil
	}
	a, b := onlyDigits(npwp), onlyDigits(number)
	if a == "" || b == "" || a == b || "0"+a == b || "0"+b == a {
		return nil
	}
	return fmt.Errorf("Nomor kartu NPWP (%s) tidak sama dengan NPWP 16 Digit (%s). "+
		"Samakan nomor kartunya, atau perbaiki NPWP 16 Digit lebih dulu", strings.TrimSpace(number), strings.TrimSpace(npwp))
}

func onlyDigits(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// checkNpwpCardOf = NpwpCardMismatch untuk jalur yang hanya memegang id vendor.
func checkNpwpCardOf(vendorID int, docType, number string) error {
	if !strings.EqualFold(strings.TrimSpace(docType), DocNPWP) {
		return nil
	}
	var v model.Vendor
	if err := database.DB.QueryRow(`SELECT coalesce(country,''), coalesce(npwp_16,'') FROM vendors WHERE id = $1`,
		vendorID).Scan(&v.Country, &v.Npwp16); err != nil {
		return nil
	}
	return NpwpCardMismatch(&v, v.Npwp16, docType, number)
}
