package main

// Mode -api: data UAT masuk sebagai REGISTRASI SUPPLIER sungguhan, bukan impor.
//
// Setiap baris yang lolos pemeriksaan dikirim lewat API yang sama dengan
// formulir registrasi, dengan sesi akun supplier UAT:
//
//	POST /api/auth/vendor/login                  masuk sebagai supplier
//	POST /api/vendors                            draf registrasi (pemiliknya akun itu)
//	POST /api/vendors/:id/documents              tiap dokumen wajib + yang ada di sheet
//	POST /api/vendor/registrations/:id/submit    kirim untuk diverifikasi
//
// Hasilnya tidak bertanda impor (imported_by kosong), punya riwayat "Registrasi
// dikirim untuk diverifikasi", dan berkasnya tersimpan di storage backend yang
// dituju — persis seperti supplier yang mengisi formulirnya sendiri. Email
// "registrasi diterima" terkirim ke pemilik akun (alamat akun UAT), bukan ke
// alamat karangan di berkas.
//
// Berkas dokumennya PDF satu halaman bertuliskan "DOKUMEN DUMMY UAT". Nomor
// dan masa berlakunya diambil dari sheet Vendor Documents bila ada; dokumen
// wajib yang tidak tercantum di sana (buku rekening, Surat PKS per Kode BOQ,
// dst.) diberi nomor yang wajar: nomor rekening untuk dokumen bank, nomor
// karangan untuk sisanya.

import (
	"bytes"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/jpeg"
	"image/png"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/cookiejar"
	"net/textproto"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/xuri/excelize/v2"
	"golang.org/x/crypto/bcrypt"
	"golang.org/x/image/font"
	"golang.org/x/image/font/basicfont"
	"golang.org/x/image/math/fixed"

	"backend/internal/database"
	"backend/internal/importer"
	"backend/internal/model"
	"backend/internal/vendor"
)

type klienAPI struct {
	base string
	http *http.Client
}

func (k *klienAPI) kirim(method, path, contentType string, body io.Reader, out any) error {
	req, err := http.NewRequest(method, k.base+path, body)
	if err != nil {
		return err
	}
	req.Header.Set("X-Requested-With", "jne-portal")
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	res, err := k.http.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	if res.StatusCode >= 300 {
		var e struct {
			Error string `json:"error"`
		}
		_ = json.Unmarshal(raw, &e)
		if e.Error == "" {
			e.Error = strings.TrimSpace(string(raw))
		}
		return fmt.Errorf("%s %s: %d %s", method, path, res.StatusCode, e.Error)
	}
	if out != nil {
		return json.Unmarshal(raw, out)
	}
	return nil
}

func (k *klienAPI) json(path string, in, out any) error {
	b, err := json.Marshal(in)
	if err != nil {
		return err
	}
	return k.kirim(http.MethodPost, path, "application/json", bytes.NewReader(b), out)
}

// dokumenSheet = satu baris sheet Vendor Documents.
type dokumenSheet struct {
	kunci, jenis, nomor, dari, sampai string
	// tautan = link Google Drive berkas aslinya; namaBerkas = nama berkasnya
	// di sheet. Keduanya kosong bila sheet menulis "Dummy" — berkasnya lalu
	// PDF dummy seperti biasa.
	tautan, namaBerkas string
}

// Nama jenis di sheet yang tidak sama huruf demi huruf dengan daftar formulir.
var aliasJenis = map[string]string{
	"sbu / skk": "Sertifikat Badan Usaha / Kompetensi Kerja (SBU)",
	"dokumen upload skb pph 23 (legalisir kpp)": "SKB PPh 23 (Legalisir KPP)",
	"non pkp":                               vendor.DocNonPKP,
	"sppkp":                                 vendor.DocSPPKP,
	"surat keterangan pkp":                  vendor.DocSPPKP,
	"buku rekening/rekening koran":          "Buku Rekening / Rekening Koran",
	"suket pp 23 / pp 55 legalisir kpp":     "SKET Legalisir KPP",
	"suket pp 23 / pp 55 (legalisir kpp)":   "SKET Legalisir KPP",
	"surat pernyataan dari bank bermaterai": "Surat Pernyataan Rekening dari Bank (Bermaterai)",
}

// Nama sheet dokumen: "Vendor Documents" (templat lama) atau "Vendor Dokumen"
// (templat Procurement).
var sheetDokumen = []string{"Vendor Documents", "Vendor Dokumen"}

// isiSheet = isian sel apa adanya, kecuali kata "Dummy" yang berarti kosong.
func isiSheet(v string) string {
	v = strings.TrimSpace(v)
	if strings.EqualFold(v, "dummy") {
		return ""
	}
	return v
}

// bacaDokumenDari membaca sheet dokumen. Sheetnya diabaikan impor, tetapi di
// sini isinya berguna: nomor, tanggal, dan berkas dokumen yang akan
// "diunggah" suppliernya.
func bacaDokumenDari(f *excelize.File) []dokumenSheet {
	var rows [][]string
	for _, nama := range sheetDokumen {
		if r, err := f.GetRows(nama, excelize.Options{RawCellValue: true}); err == nil && len(r) > 0 {
			rows = r
			break
		}
	}
	if len(rows) == 0 {
		return nil
	}
	judulDi := importer.BarisJudul(rows)
	templat := judulDi > 0
	if judulDi < 0 {
		judulDi = 0
	}
	kol := map[string]int{}
	for i, h := range rows[judulDi] {
		kol[strings.TrimSpace(h)] = i
	}
	sel := func(r []string, judul ...string) string {
		for _, j := range judul {
			if i, ok := kol[j]; ok && i < len(r) {
				return isiSheet(r[i])
			}
		}
		return ""
	}
	var out []dokumenSheet
	for _, r := range rows[judulDi+1:] {
		kunci, _ := bulat(sel(r, importer.KolomKunci))
		jenis := sel(r, "Document Type")
		if kunci == "" || jenis == "" || (templat && kunci == importer.KunciContoh) {
			continue
		}
		if a, ok := aliasJenis[strings.ToLower(jenis)]; ok {
			jenis = a
		}
		nomor, _ := bulat(strings.TrimPrefix(sel(r, "Document Number"), "'"))
		tautan := sel(r, "File Link")
		if !strings.HasPrefix(tautan, "http") {
			tautan = ""
		}
		out = append(out, dokumenSheet{
			kunci: kunci, jenis: jenis, nomor: nomor,
			dari:   tanggalExcel(sel(r, "Valid From / Issued")),
			sampai: tanggalExcel(sel(r, "Valid To")),
			tautan: tautan, namaBerkas: sel(r, "File Name"),
		})
	}
	return out
}

// bacaDokumenSheet = bacaDokumenDari per Row Key, dari berkas di path.
func bacaDokumenSheet(path string) (map[string][]dokumenSheet, error) {
	f, err := excelize.OpenFile(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	out := map[string][]dokumenSheet{}
	for _, d := range bacaDokumenDari(f) {
		out[d.kunci] = append(out[d.kunci], d)
	}
	return out, nil
}

// tanggalExcel menerima nomor seri Excel ("43961") atau teks "2020-05-10".
func tanggalExcel(v string) string {
	if v == "" {
		return ""
	}
	if f, err := strconv.ParseFloat(v, 64); err == nil {
		if t, err := excelize.ExcelDateToTime(f, false); err == nil {
			return t.Format("2006-01-02")
		}
	}
	if len(v) >= 10 {
		if t, err := time.Parse("2006-01-02", v[:10]); err == nil {
			return t.Format("2006-01-02")
		}
	}
	return ""
}

// daftarLewatAPI mengirim setiap baris yang lolos sebagai registrasi supplier.
func daftarLewatAPI(base, email, berkas string, res importer.Result) error {
	password := os.Getenv("UAT_AKUN_PASSWORD")
	if strings.TrimSpace(email) == "" || password == "" {
		return fmt.Errorf("mode -api butuh -akun <email> dan UAT_AKUN_PASSWORD")
	}
	dokSheet, err := bacaDokumenSheet(berkas)
	if err != nil {
		return err
	}
	// Akun dibuat bila belum ada (password dari UAT_AKUN_PASSWORD). Berbeda
	// dengan akunUAT, tidak ada vendor lain yang ditautkan: pemilik setiap
	// registrasi di sini ditetapkan oleh POST /api/vendors sendiri.
	if err := pastikanAkun(email, password); err != nil {
		return err
	}
	k, err := masukSupplier(base, email, password)
	if err != nil {
		return err
	}

	bank := bankAlias()
	berhasil := 0
	for _, row := range res.Rows {
		if !row.OK() || (len(hanyaKunci) > 0 && !hanyaKunci[row.Key]) {
			continue
		}
		regNo, nDok, err := daftarSatu(k, row, bank, dokSheet[row.Key])
		if err != nil {
			return fmt.Errorf("berhenti di #%d %s (%d sudah terkirim): %w",
				row.Line, row.Data["Vendor Name"], berhasil, err)
		}
		berhasil++
		fmt.Printf("TERKIRIM  #%-3d %s  %-45s %d dokumen\n", row.Line, regNo, row.Data["Vendor Name"], nDok)
	}
	fmt.Printf("\n%d registrasi terkirim untuk diverifikasi, pemiliknya %s.\n", berhasil, email)
	return nil
}

// susunInput menyusun isian registrasi dari satu baris berkas UAT, dalam
// bentuk yang sama dengan yang dikirim formulir registrasi.
func susunInput(row importer.Row, bank map[string][2]string) model.VendorInput {
	d := row.Data
	in := model.VendorInput{
		VendorName: d["Vendor Name"], RecordType: d["Record Type"],
		AddressType: d["Address Type"], Address: d["Address"], Country: d["Country"],
		Province: d["Province"], City: d["City"], District: d["District"], Village: d["Village"],
		PostalCode: d["Postal Code"], Email: d["Email"], Fax: d["Fax"],
		NpwpName: d["NPWP Name"], NpwpAddress: d["NPWP Address"],
		Npwp16: d["NPWP 16 / TIN"], NpwpNitku: d["NITKU"], PkpStatus: d["PKP Status"],
		PaymentMethod: d["Payment Method"],
	}

	kontak := row.Contacts
	if len(kontak) == 0 && strings.TrimSpace(d["Contact Name"]) != "" {
		kontak = []map[string]string{{"First Name": d["Contact Name"], "Contact Type": d["Contact Type"], "Phone": d["Phone"]}}
	}
	for _, ct := range kontak {
		in.Contacts = append(in.Contacts, model.ContactInput{
			FirstName: ct["First Name"], LastName: ct["Last Name"], ContactType: ct["Contact Type"],
			Phone: ct["Phone"], Phone2: ct["Phone 2"],
		})
	}
	// Kolom kontak lama diisi dari kontak pertama, sama dengan formulir.
	if len(in.Contacts) > 0 {
		c0 := in.Contacts[0]
		in.ContactName = vendor.ContactFullName(c0.FirstName, c0.LastName)
		in.ContactType, in.Phone, in.Mobile, in.PrimaryContact = c0.ContactType, c0.Phone, c0.Phone2, c0.Phone
	}

	rekening := row.Banks
	if len(rekening) == 0 && strings.TrimSpace(d["Bank Account Number"]) != "" {
		rekening = []map[string]string{d}
	}
	for _, b := range rekening {
		kode := ""
		if a, ok := bank[strings.ToLower(b["Bank Group"])]; ok {
			kode = a[0]
		}
		in.BankAccounts = append(in.BankAccounts, model.BankAccountInput{
			BankGroup: b["Bank Group"], Code3: kode, AccountName: b["Bank Account Name"],
			AccountNo: b["Bank Account Number"], Currency: currencyOr(b["Bank Currency"]), Country: b["Bank Country"],
			SwiftCode: b["Swift Code"],
		})
	}

	for i, t := range row.Taxes {
		in.Mappings = append(in.Mappings, model.TaxMappingInput{
			PphReferenceID: row.TaxRefs[i], KodeBoq: t["Kode Pajak BOQ"],
			Note: strings.TrimSpace(t["Keterangan"]), IsDefault: i == 0,
		})
	}
	return in
}

func daftarSatu(k *klienAPI, row importer.Row, bank map[string][2]string, dok []dokumenSheet) (string, int, error) {
	in := susunInput(row, bank)

	var dibuat struct {
		ID             int    `json:"id"`
		RegistrationNo string `json:"registration_no"`
		MappingIDs     []int  `json:"mapping_ids"`
		BankAccountIDs []int  `json:"bank_account_ids"`
	}
	if err := k.json("/api/vendors", in, &dibuat); err != nil {
		return "", 0, err
	}

	slot, err := slotWajib(in, dibuat.MappingIDs, dibuat.BankAccountIDs)
	if err != nil {
		return dibuat.RegistrationNo, 0, err
	}
	n := 0
	unggah := func(jenis, nomor, dari, sampai string, mappingID, rekeningID int, sumber *dokumenSheet) error {
		n++
		// Jeda kecil: instance backend yang kecil sempat berhenti merespons
		// (502) saat diberi unggahan beruntun tanpa jeda.
		time.Sleep(300 * time.Millisecond)
		return k.ulangi(func() error {
			return unggahDokumen(k, dibuat.ID, in.VendorName, jenis, nomor, dari, sampai, mappingID, rekeningID, sumber)
		}, func() bool { return dokumenAda(dibuat.ID, jenis, mappingID, rekeningID) })
	}

	// Dokumen wajib lebih dulu, dengan isian dari sheet bila tercantum.
	terpakai := map[int]bool{}
	ambil := func(jenis string) *dokumenSheet {
		for i := range dok {
			if !terpakai[i] && strings.EqualFold(dok[i].jenis, jenis) {
				terpakai[i] = true
				return &dok[i]
			}
		}
		return nil
	}
	for _, s := range slot.dokumen {
		nomor, dari, sampai := "", "", ""
		x := ambil(s.DocType)
		if x != nil {
			nomor, dari, sampai = x.nomor, x.dari, x.sampai
		}
		nomor = nomorDokumen(s.DocType, nomor, in)
		if s.ValidToRequired && sampai == "" {
			sampai = time.Now().AddDate(1, 0, 0).Format("2006-01-02")
		}
		if vendor.IssuedDateRequired(s.DocType) && dari == "" {
			dari = time.Now().Format("2006-01-02")
		}
		if err := unggah(s.DocType, nomor, dari, sampai, 0, 0, x); err != nil {
			return dibuat.RegistrationNo, n, err
		}
	}
	for i, b := range in.BankAccounts {
		if i >= len(dibuat.BankAccountIDs) {
			break
		}
		// Berkas bank di sheet dipakai menurut urutannya: baris pertama untuk
		// rekening pertama, dan seterusnya.
		for _, jenis := range vendor.BankDocTypes {
			if err := unggah(jenis, b.AccountNo, "", "", 0, dibuat.BankAccountIDs[i], ambil(jenis)); err != nil {
				return dibuat.RegistrationNo, n, err
			}
		}
		for _, jenis := range vendor.BankOptionalDocTypes {
			if x := ambil(jenis); x != nil {
				if err := unggah(jenis, b.AccountNo, "", "", 0, dibuat.BankAccountIDs[i], x); err != nil {
					return dibuat.RegistrationNo, n, err
				}
			}
		}
	}
	// Surat PKS / Penawaran Harga per objek pajak — wajib di formulir untuk
	// setiap objek, termasuk Pembelian Barang. Isiannya dari sheet bila ada.
	for i, m := range in.Mappings {
		if i >= len(dibuat.MappingIDs) {
			continue
		}
		jenis, nomor, dari := "Surat PKS", "", ""
		x := ambil("Surat PKS")
		if x == nil {
			x = ambil("Surat Penawaran Harga")
		}
		if x != nil {
			jenis, nomor, dari = x.jenis, x.nomor, x.dari
		}
		if nomor == "" {
			kode := strings.TrimSpace(m.KodeBoq)
			if kode == "" {
				kode = strconv.Itoa(i + 1)
			}
			nomor = "PKS/" + kode + "/2026"
		}
		if dari == "" {
			dari = time.Now().Format("2006-01-02")
		}
		if err := unggah(jenis, nomor, dari, "", dibuat.MappingIDs[i], 0, x); err != nil {
			return dibuat.RegistrationNo, n, err
		}
	}
	// Sisa sheet yang bukan dokumen wajib (mis. SKB) ikut sebagai dokumen
	// tambahan, seperti supplier yang melampirkan lebih dari yang diminta.
	for i, x := range dok {
		if terpakai[i] {
			continue
		}
		if err := unggah(x.jenis, nomorDokumen(x.jenis, x.nomor, in), x.dari, x.sampai, 0, 0, &dok[i]); err != nil {
			return dibuat.RegistrationNo, n, err
		}
	}

	kirimVerifikasi := func() error {
		return k.json(fmt.Sprintf("/api/vendor/registrations/%d/submit", dibuat.ID), map[string]any{}, nil)
	}
	if err := k.ulangi(kirimVerifikasi, func() bool { return statusVendor(dibuat.ID) == "submitted" }); err != nil {
		return dibuat.RegistrationNo, n, err
	}
	return dibuat.RegistrationNo, n, nil
}

// ulangi menjalankan kirim; bila backendnya tidak merespons (502/503/504 atau
// waktu habis), ditunggu sampai /api/ping kembali, lalu sudahAda ditanyakan
// ke database: permintaan yang tampak gagal bisa saja sudah tersimpan sebelum
// backendnya berhenti, dan mengirimnya lagi berarti dokumen ganda.
func (k *klienAPI) ulangi(kirim func() error, sudahAda func() bool) error {
	var err error
	for coba := 1; coba <= 4; coba++ {
		if err = kirim(); err == nil || !tidakMerespons(err) {
			return err
		}
		fmt.Printf("          backend tidak merespons (%v) — menunggu…\n", err)
		if !k.tungguHidup(5 * time.Minute) {
			return fmt.Errorf("backend tidak kembali dalam 5 menit: %w", err)
		}
		if sudahAda() {
			return nil
		}
	}
	return err
}

func tidakMerespons(err error) bool {
	m := err.Error()
	for _, tanda := range []string{": 502 ", ": 503 ", ": 504 ", "Client.Timeout", "connection reset", "EOF", "connection refused"} {
		if strings.Contains(m, tanda) {
			return true
		}
	}
	return false
}

func (k *klienAPI) tungguHidup(batas time.Duration) bool {
	akhir := time.Now().Add(batas)
	for time.Now().Before(akhir) {
		time.Sleep(10 * time.Second)
		res, err := k.http.Get(k.base + "/api/ping")
		if err == nil {
			res.Body.Close()
			if res.StatusCode == http.StatusOK {
				return true
			}
		}
	}
	return false
}

func dokumenAda(vendorID int, jenis string, mappingID, rekeningID int) bool {
	var n int
	_ = database.DB.QueryRow(`SELECT count(*) FROM vendor_documents
		WHERE vendor_id = $1 AND doc_type = $2
		  AND COALESCE(mapping_id, 0) = $3 AND COALESCE(bank_account_id, 0) = $4`,
		vendorID, jenis, mappingID, rekeningID).Scan(&n)
	return n > 0
}

func statusVendor(id int) string {
	var s string
	_ = database.DB.QueryRow(`SELECT status FROM vendors WHERE id = $1`, id).Scan(&s)
	return s
}

type slotDokumen struct{ dokumen []vendor.DocSlot }

// slotWajib menghitung dokumen wajib non-bank dengan aturan yang sama dengan
// formulir (vendor.RequiredDocSlots). Dokumen bank dan Surat PKS diunggah
// terpisah karena masing-masing menempel pada rekening / objek pajaknya.
func slotWajib(in model.VendorInput, mappingIDs, bankIDs []int) (slotDokumen, error) {
	v := &model.Vendor{Country: countryOr(in.Country), RecordType: in.RecordType, PkpStatus: in.PkpStatus}
	kategori := []string{}
	for i, m := range in.Mappings {
		var tm model.TaxMapping
		var kat string
		if err := database.DB.QueryRow(`SELECT tax_category, COALESCE(required_doc, ''), COALESCE(requires_validity, FALSE)
			FROM pph_reference WHERE id = $1`, m.PphReferenceID).Scan(&kat, &tm.RequiredDoc, &tm.RequiresValidity); err != nil {
			return slotDokumen{}, err
		}
		if i < len(mappingIDs) {
			tm.ID = mappingIDs[i]
		}
		kategori = append(kategori, kat)
		v.Mappings = append(v.Mappings, tm)
	}
	if len(kategori) > 0 {
		v.VendorTaxCategory = kategori[0]
	}
	out := slotDokumen{}
	for _, s := range vendor.RequiredDocSlots(v) {
		if s.BankAccountID == nil {
			out.dokumen = append(out.dokumen, s)
		}
	}
	return out, nil
}

// nomorDokumen menyesuaikan nomor ke aturan formulir: NPWP sama dengan NPWP
// registrasinya, NIB 13 angka, sisanya apa adanya atau dikarang bila kosong.
func nomorDokumen(jenis, nomor string, in model.VendorInput) string {
	switch jenis {
	case vendor.DocNPWP:
		return in.Npwp16
	case vendor.DocNIB, vendor.DocKTP:
		want := 13
		if jenis == vendor.DocKTP {
			want = 16
		}
		digit := strings.Map(func(r rune) rune {
			if r >= '0' && r <= '9' {
				return r
			}
			return -1
		}, nomor)
		if digit == "" {
			digit = strings.TrimLeft(in.Npwp16, "0")
		}
		if len(digit) > want {
			digit = digit[len(digit)-want:]
		}
		return strings.Repeat("0", want-len(digit)) + digit
	}
	if strings.TrimSpace(nomor) != "" {
		return nomor
	}
	return "UAT/" + strings.ToUpper(strings.Fields(jenis)[0]) + "/2026"
}

func unggahDokumen(k *klienAPI, vendorID int, nama, jenis, nomor, dari, sampai string, mappingID, rekeningID int, sumber *dokumenSheet) error {
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	isi := map[string]string{"doc_type": jenis, "doc_number": nomor, "valid_from": dari, "valid_to": sampai}
	if mappingID > 0 {
		isi["mapping_id"] = strconv.Itoa(mappingID)
	}
	if rekeningID > 0 {
		isi["bank_account_id"] = strconv.Itoa(rekeningID)
	}
	for key, val := range isi {
		_ = w.WriteField(key, val)
	}
	isiBerkas, ext, mime := pdfDummy(jenis, nama, nomor), ".pdf", "application/pdf"
	if f, ok := formatGambar[jenis]; ok && pakaiGambar {
		var err error
		if isiBerkas, err = gambarDummy(f, jenis, nama, nomor); err != nil {
			return err
		}
		ext, mime = "."+f, "image/"+map[string]string{"jpg": "jpeg", "png": "png"}[f]
	}
	namaBerkas := strings.NewReplacer("/", "-", "\\", "-").Replace(jenis+" - "+nama) + ext
	// Berkas asli dari Google Drive bila sheet menautkannya; gagal diunduh
	// (tidak dibagikan publik, terlalu besar, bukan PDF/JPG/PNG) → tetap dummy.
	if sumber != nil && sumber.tautan != "" {
		if isi, ext2, mime2, err := unduhDrive(sumber.tautan); err != nil {
			fmt.Printf("          ! %s: berkas Drive tidak dipakai (%v) — memakai dummy\n", jenis, err)
		} else {
			isiBerkas, mime = isi, mime2
			namaBerkas = strings.TrimSuffix(sumber.namaBerkas, filepath.Ext(sumber.namaBerkas))
			if namaBerkas == "" {
				namaBerkas = jenis + " - " + nama
			}
			namaBerkas = strings.NewReplacer("/", "-", "\\", "-").Replace(namaBerkas) + ext2
		}
	}
	h := textproto.MIMEHeader{}
	h.Set("Content-Disposition", fmt.Sprintf(`form-data; name="file"; filename=%q`, namaBerkas))
	h.Set("Content-Type", mime)
	part, err := w.CreatePart(h)
	if err != nil {
		return err
	}
	_, _ = part.Write(isiBerkas)
	_ = w.Close()
	return k.kirim(http.MethodPost, fmt.Sprintf("/api/vendors/%d/documents", vendorID), w.FormDataContentType(), &buf, nil)
}

// pdfDummy menyusun PDF satu halaman yang sah, cukup untuk pratinjau.
func pdfDummy(jenis, nama, nomor string) []byte {
	esc := strings.NewReplacer(`\`, `\\`, "(", `\(`, ")", `\)`)
	baris := []string{"DOKUMEN DUMMY UAT", jenis, nama, "Nomor: " + nomor}
	var teks strings.Builder
	teks.WriteString("BT /F1 16 Tf 60 760 Td 22 TL\n")
	for _, b := range baris {
		teks.WriteString("(" + esc.Replace(asciiSaja(b)) + ") Tj T*\n")
	}
	teks.WriteString("ET")
	stream := teks.String()

	objek := []string{
		"<< /Type /Catalog /Pages 2 0 R >>",
		"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
		"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
		fmt.Sprintf("<< /Length %d >>\nstream\n%s\nendstream", len(stream), stream),
		"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
	}
	var b bytes.Buffer
	b.WriteString("%PDF-1.4\n")
	posisi := make([]int, len(objek))
	for i, o := range objek {
		posisi[i] = b.Len()
		fmt.Fprintf(&b, "%d 0 obj\n%s\nendobj\n", i+1, o)
	}
	xref := b.Len()
	fmt.Fprintf(&b, "xref\n0 %d\n0000000000 65535 f \n", len(objek)+1)
	for _, p := range posisi {
		fmt.Fprintf(&b, "%010d 00000 n \n", p)
	}
	fmt.Fprintf(&b, "trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", len(objek)+1, xref)
	return b.Bytes()
}

func asciiSaja(s string) string {
	return strings.Map(func(r rune) rune {
		if r < 32 || r > 126 {
			return '?'
		}
		return r
	}, s)
}

func currencyOr(v string) string {
	if strings.TrimSpace(v) == "" {
		return "IDR"
	}
	return strings.TrimSpace(v)
}

func countryOr(v string) string {
	if strings.TrimSpace(v) == "" {
		return vendor.DefaultCountry
	}
	return strings.TrimSpace(v)
}

// Diatur flag di main: -hanya membatasi ke Row Key tertentu, -gambar
// mengirim sebagian dokumen sebagai JPG/PNG alih-alih PDF.
var (
	hanyaKunci  map[string]bool
	pakaiGambar bool
)

// formatGambar = dokumen yang dikirim sebagai gambar bila -gambar dipakai:
// satu JPG dan satu PNG, supaya pratinjau kedua format ikut teruji UAT.
var formatGambar = map[string]string{
	vendor.DocKTP:      "jpg",
	vendor.DocPassbook: "png",
}

// gambarDummy menulis teks dokumen dummy ke gambar 1000×640. Hurufnya
// basicfont 7×13 yang diperbesar 4×, cukup terbaca di pratinjau.
func gambarDummy(format, jenis, nama, nomor string) ([]byte, error) {
	const skala = 4
	kecil := image.NewRGBA(image.Rect(0, 0, 250, 160))
	draw.Draw(kecil, kecil.Bounds(), image.NewUniform(color.RGBA{0xf4, 0xf6, 0xfa, 0xff}), image.Point{}, draw.Src)
	d := &font.Drawer{Dst: kecil, Src: image.NewUniform(color.RGBA{0x1b, 0x2a, 0x4a, 0xff}), Face: basicfont.Face7x13}
	for i, baris := range []string{"DOKUMEN DUMMY UAT", jenis, nama, "No: " + nomor} {
		baris = asciiSaja(baris)
		if len(baris) > 34 {
			baris = baris[:34]
		}
		d.Dot = fixed.P(8, 24+i*30)
		d.DrawString(baris)
	}
	besar := image.NewRGBA(image.Rect(0, 0, 250*skala, 160*skala))
	for y := 0; y < besar.Bounds().Dy(); y++ {
		for x := 0; x < besar.Bounds().Dx(); x++ {
			besar.Set(x, y, kecil.At(x/skala, y/skala))
		}
	}
	var b bytes.Buffer
	var err error
	if format == "png" {
		err = png.Encode(&b, besar)
	} else {
		err = jpeg.Encode(&b, besar, &jpeg.Options{Quality: 85})
	}
	return b.Bytes(), err
}

// masukSupplier login sekali sebagai akun supplier UAT. Password yang salah
// dicoba berulang kali hanya mengunci akunnya.
func masukSupplier(base, email, password string) (*klienAPI, error) {
	jar, _ := cookiejar.New(nil)
	k := &klienAPI{base: strings.TrimRight(base, "/"), http: &http.Client{Jar: jar, Timeout: 60 * time.Second}}
	if err := k.json("/api/auth/vendor/login", map[string]string{"email": email, "password": password}, nil); err != nil {
		return nil, fmt.Errorf("login supplier gagal: %w", err)
	}
	fmt.Printf("masuk sebagai %s\n\n", email)
	return k, nil
}

// kirimBerkas mengunggah satu berkas apa adanya ke dokumen sebuah registrasi.
func (k *klienAPI) kirimBerkas(vendorID int, jenis, nomor, berlakuDari, berlakuSampai, namaBerkas string, isi []byte, mime string) error {
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	_ = w.WriteField("doc_type", jenis)
	_ = w.WriteField("doc_number", nomor)
	if berlakuDari != "" {
		_ = w.WriteField("valid_from", berlakuDari)
	}
	if berlakuSampai != "" {
		_ = w.WriteField("valid_to", berlakuSampai)
	}
	h := textproto.MIMEHeader{}
	h.Set("Content-Disposition", fmt.Sprintf(`form-data; name="file"; filename=%q`, namaBerkas))
	h.Set("Content-Type", mime)
	part, err := w.CreatePart(h)
	if err != nil {
		return err
	}
	_, _ = part.Write(isi)
	_ = w.Close()
	return k.kirim(http.MethodPost, fmt.Sprintf("/api/vendors/%d/documents", vendorID), w.FormDataContentType(), &buf, nil)
}

// ================= Berkas dari Google Drive =================

var (
	reDriveID   = regexp.MustCompile(`/d/([A-Za-z0-9_-]{10,})|[?&]id=([A-Za-z0-9_-]{10,})`)
	driveMu     sync.Mutex
	driveCache  = map[string]berkasDrive{}
	driveKlien  = &http.Client{Timeout: 90 * time.Second}
	batasBerkas = 10 << 20 // sama dengan batas unggah backend
)

type berkasDrive struct {
	isi       []byte
	ext, mime string
	err       error
	// dikecilkan: aslinya lebih dari 10 MB. Hasil Ghostscript berbeda
	// sedikit tiap dijalankan, jadi isinya tidak bisa dibandingkan byte demi
	// byte dengan berkas yang sudah tersimpan.
	dikecilkan bool
}

// unduhDrive mengunduh berkas Google Drive yang dibagikan "siapa saja yang
// memiliki link". Hasilnya disimpan sementara, karena satu berkas sering
// dipakai beberapa dokumen (mis. NPWP + KTP dalam satu PDF). Jenisnya dibaca
// dari isinya, bukan dari nama: hanya PDF, JPG, dan PNG yang diterima backend.
func unduhDrive(tautan string) ([]byte, string, string, error) {
	m := reDriveID.FindStringSubmatch(tautan)
	if m == nil {
		return nil, "", "", fmt.Errorf("bukan link Google Drive")
	}
	id := m[1]
	if id == "" {
		id = m[2]
	}
	driveMu.Lock()
	defer driveMu.Unlock()
	if b, ok := driveCache[id]; ok {
		return b.isi, b.ext, b.mime, b.err
	}
	b := ambilDrive(id)
	driveCache[id] = b
	return b.isi, b.ext, b.mime, b.err
}

func ambilDrive(id string) berkasDrive {
	res, err := driveKlien.Get("https://drive.usercontent.google.com/download?export=download&confirm=t&id=" + id)
	if err != nil {
		return berkasDrive{err: err}
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return berkasDrive{err: fmt.Errorf("HTTP %d", res.StatusCode)}
	}
	// Berkas lebih dari 10 MB tetap diunduh (sampai 100 MB) lalu dikecilkan
	// — lihat kecilkan.go.
	isi, err := io.ReadAll(io.LimitReader(res.Body, 100<<20))
	if err != nil {
		return berkasDrive{err: err}
	}
	var b berkasDrive
	switch {
	case bytes.HasPrefix(isi, []byte("%PDF")):
		b = berkasDrive{isi: isi, ext: ".pdf", mime: "application/pdf"}
	case bytes.HasPrefix(isi, []byte{0xFF, 0xD8, 0xFF}):
		b = berkasDrive{isi: isi, ext: ".jpg", mime: "image/jpeg"}
	case bytes.HasPrefix(isi, []byte{0x89, 'P', 'N', 'G'}):
		b = berkasDrive{isi: isi, ext: ".png", mime: "image/png"}
	default:
		return berkasDrive{err: fmt.Errorf("bukan PDF/JPG/PNG — kemungkinan belum dibagikan publik")}
	}
	if len(isi) <= batasBerkas {
		return b
	}
	kecil, ext, mime, err := kecilkan(isi, b.ext)
	if err != nil {
		return berkasDrive{err: err}
	}
	fmt.Printf("          · berkas Drive %.1f MB dikecilkan jadi %.1f MB\n",
		float64(len(isi))/(1<<20), float64(len(kecil))/(1<<20))
	return berkasDrive{isi: kecil, ext: ext, mime: mime, dikecilkan: true}
}

// driveDikecilkan menjawab apakah berkas Drive di tautan ini (yang sudah
// diunduh lewat unduhDrive) dikecilkan dulu.
func driveDikecilkan(tautan string) bool {
	m := reDriveID.FindStringSubmatch(tautan)
	if m == nil {
		return false
	}
	id := m[1]
	if id == "" {
		id = m[2]
	}
	driveMu.Lock()
	defer driveMu.Unlock()
	return driveCache[id].dikecilkan
}

// adalahDummy mengenali berkas dummy buatan alat ini: PDF bertuliskan
// "DOKUMEN DUMMY UAT", atau gambar 1000×640 berlatar abu-abu muda.
func adalahDummy(isi []byte) bool {
	if bytes.HasPrefix(isi, []byte("%PDF")) {
		return bytes.Contains(isi, []byte("(DOKUMEN DUMMY UAT)"))
	}
	img, _, err := image.Decode(bytes.NewReader(isi))
	if err != nil || img.Bounds().Dx() != 1000 || img.Bounds().Dy() != 640 {
		return false
	}
	r, g, b, _ := img.At(2, 2).RGBA()
	dekat := func(v uint32, mau uint8) bool { d := int(v>>8) - int(mau); return d > -8 && d < 8 }
	return dekat(r, 0xf4) && dekat(g, 0xf6) && dekat(b, 0xfa)
}

// pastikanAkun membuat akun supplier UAT bila emailnya belum terdaftar.
// Akun yang sudah ada tidak disentuh — passwordnya tidak diubah.
func pastikanAkun(email, password string) error {
	email = strings.ToLower(strings.TrimSpace(email))
	var ada bool
	if err := database.DB.QueryRow(`SELECT EXISTS (SELECT 1 FROM vendor_users WHERE lower(email) = $1)`,
		email).Scan(&ada); err != nil {
		return err
	}
	if ada {
		fmt.Printf("akun %s sudah ada — passwordnya tidak diubah\n", email)
		return nil
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	if _, err := database.DB.Exec(`
		INSERT INTO vendor_users (email, name, password_hash, email_verified, must_change_password)
		VALUES ($1, 'Supplier UAT', $2, TRUE, FALSE)`, email, string(hash)); err != nil {
		return err
	}
	fmt.Printf("akun supplier UAT dibuat: %s (password dari UAT_AKUN_PASSWORD)\n", email)
	return nil
}
