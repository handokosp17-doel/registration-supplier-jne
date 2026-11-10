package export

// Ekspor registrasi yang sudah disetujui ke Excel.
//
// Bentuknya mengikuti templat impor (importer/template.go): nama sheet, judul
// kolom, urutan, lebar, dan gayanya sama — dua baris catatan di atas, judul
// abu-abu berbingkai. Yang membaca hasil export dan yang mengisi templat impor
// adalah orang yang sama, dan dua berkas yang menyebut satu kolom dengan dua
// nama ("Vendor Name" di sini, "Nama Supplier" di sana) memaksanya
// menerjemahkan bolak-balik.
//
//	Vendor Master   — satu baris per supplier
//	Contact Person  — satu baris per kontak
//	Vendor Tax      — satu baris per objek pajak
//	Bank Account    — satu baris per rekening (pembayaran tunai: satu baris tanpa rekening)
//	Dokumen         — satu baris per dokumen, dengan tautan berkasnya
//
// Bedanya dengan templat hanya tiga:
//
//   - Kolom kunci berisi nomor registrasi ("Nomor Registrasi"), bukan Row Key.
//   - Kolom yang di templat dihitung sistem kini terisi (Tarif PPh, Kategori
//     PPh, Nama Bank), dan kolom yang hanya ada di master data — Business
//     Relationship, Payment Terms, dan seterusnya — ditambahkan di kanan.
//   - Empat kolom tanggal di Vendor Master, masing-masing dengan nama yang
//     menyebut tanggal APA isinya (lihat filter.go).
//
// Berkasnya tetap bisa dibaca pembaca impor: judulnya judul templat, dan
// "Nomor Registrasi" dikenal sebagai kolom kunci.

import (
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/xuri/excelize/v2"

	"backend/internal/httpx"
	"backend/internal/importer"
	"backend/internal/model"
	"backend/internal/options"
	"backend/internal/review"
	"backend/internal/vendor"
)

// Judul kolom tanggal. Namanya sengaja panjang: "Submitted At" dulu terbaca
// sebagai tanggal pengajuan pertama, padahal isinya pengajuan TERAKHIR.
const (
	KolomTglDibuat           = "Tanggal Registrasi Dibuat"
	KolomTglPengajuanPertama = "Tanggal Pengajuan Pertama"
	KolomTglPengajuanAkhir   = "Tanggal Pengajuan Terakhir"
	KolomTglDisetujui        = "Tanggal Disetujui"
)

// keteranganTanggal ditulis di baris catatan Vendor Master.
const keteranganTanggal = "- " + KolomTglDibuat + ": supplier mulai mengisi formulir (draft) · " +
	KolomTglPengajuanPertama + ": pertama kali menekan Kirim · " +
	KolomTglPengajuanAkhir + ": terakhir masuk verifikasi (kirim ulang perbaikan / perubahan data) · " +
	KolomTglDisetujui + ": tim terakhir selesai memverifikasi. Semua jam WIB."

// GET /api/export?by=submitted|approved&from=YYYY-MM-DD&to=YYYY-MM-DD
//
// Hanya registrasi berstatus "approved" yang diekspor. Rentang tanggal mengacu
// pada dasar yang dipilih (lihat filter.go).
func Excel(c *gin.Context) {
	filter, err := ParseFilter(c.Query("by"), c.Query("from"), c.Query("to"))
	if err != nil {
		httpx.BadRequest(c, err.Error())
		return
	}

	vendors, err := loadApproved(filter)
	if err != nil {
		httpx.Internal(c, "export.Excel", err)
		return
	}
	if len(vendors) == 0 {
		httpx.NotFound(c, "Tidak ada registrasi yang sudah disetujui pada rentang tanggal tersebut.")
		return
	}

	f := excelize.NewFile()
	defer f.Close()

	w := &workbook{
		file:    f,
		baseURL: baseURLOf(c),
		judul: fmt.Sprintf("Data Supplier Disetujui — %s · diekspor %s WIB",
			filter.Describe(), time.Now().Format("2006-01-02 15:04")),
		nama: namaTampil(),
	}
	for _, tulis := range []func([]model.Vendor) error{
		w.writeVendorMaster, w.writeContacts, w.writeTaxMapping, w.writeBankAccounts, w.writeDocuments,
	} {
		if err := tulis(vendors); err != nil {
			httpx.Internal(c, "export.Excel/sheet", err)
			return
		}
	}
	// excelize memulai berkas dengan "Sheet1"; dibuang setelah sheet
	// sungguhannya ada, karena berkas tanpa sheet tidak sah.
	f.DeleteSheet("Sheet1")
	f.SetActiveSheet(0)

	filename := fmt.Sprintf("vendor_approved_%s_%s_%s.xlsx",
		filter.Basis, filter.FilenameSuffix(), time.Now().Format("150405"))
	c.Header("Content-Disposition", `attachment; filename="`+filename+`"`)
	c.Header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	if err := f.Write(c.Writer); err != nil {
		httpx.Internal(c, "export.Excel/write", err)
	}
}

// GET /api/export/preview?by=&from=&to=
//
// Dipakai dashboard untuk menampilkan "n registrasi akan diekspor" sebelum
// tombol unduh ditekan, sekaligus mencegah mengunduh berkas kosong.
func Preview(c *gin.Context) {
	filter, err := ParseFilter(c.Query("by"), c.Query("from"), c.Query("to"))
	if err != nil {
		httpx.BadRequest(c, err.Error())
		return
	}

	vendors, err := loadApproved(filter)
	if err != nil {
		httpx.Internal(c, "export.Preview", err)
		return
	}

	httpx.OK(c, gin.H{
		"count": len(vendors),
		"range": filter.Describe(),
	})
}

// loadApproved memuat seluruh registrasi lalu menyaringnya.
func loadApproved(filter Filter) ([]model.Vendor, error) {
	all, err := vendor.LoadAll()
	if err != nil {
		return nil, err
	}
	return filter.Apply(all), nil
}

func baseURLOf(c *gin.Context) string {
	scheme := "http"
	if c.Request.TLS != nil {
		scheme = "https"
	}
	return scheme + "://" + c.Request.Host
}

// ================= Workbook =================

// lebarKolomTambahan = lebar kolom yang tidak ada di templat.
const lebarKolomTambahan = 22

type workbook struct {
	file    *excelize.File
	baseURL string
	// judul = baris catatan pertama setiap sheet: saringan dan waktu export.
	judul string
	nama  namaPilihan
}

// baris = isi satu baris, dikunci judul kolom. Kolom yang tidak diisi kosong.
type baris map[string]string

// tulis menulis satu sheet: judul kolomnya diurutkan menurut header, lalu
// kolom yang berisi tautan diubah menjadi hyperlink.
func (w *workbook) tulis(sheet, catatan string, header []string, rows []baris, kolomTautan ...string) error {
	isi := make([][]string, len(rows))
	for i, r := range rows {
		isi[i] = make([]string, len(header))
		for j, h := range header {
			isi[i][j] = r[h]
		}
	}
	judulDi, err := importer.TulisLembarBergaya(w.file, sheet, []string{w.judul, catatan}, header, isi, lebarKolomTambahan)
	if err != nil {
		return err
	}
	for _, kt := range kolomTautan {
		kol := indexOf(header, kt)
		if kol < 0 {
			continue
		}
		for i, r := range rows {
			w.linkCell(sheet, judulDi+1+i, kol+1, r[kt])
		}
	}
	return nil
}

// linkCell mengubah satu sel menjadi hyperlink.
func (w *workbook) linkCell(sheet string, rowIdx, column int, url string) {
	if url == "" {
		return
	}
	cell, err := excelize.CoordinatesToCellName(column, rowIdx)
	if err != nil {
		return
	}
	_ = w.file.SetCellHyperLink(sheet, cell, url, "External")
}

func (w *workbook) fileURL(storedName string) string {
	if strings.TrimSpace(storedName) == "" {
		return ""
	}
	return w.baseURL + "/api/files/" + storedName
}

// judulEkspor = judul templat untuk sebuah sheet, dengan Row Key diganti
// Nomor Registrasi dan kolom tambahan di kanan.
func judulEkspor(sheet string, ganti map[string][]string, tambahan ...string) []string {
	out := []string{}
	for _, h := range importer.JudulTemplat(sheet) {
		if h == importer.KolomKunci {
			h = importer.KolomKunciEkspor
		}
		if pengganti, ok := ganti[h]; ok {
			out = append(out, pengganti...)
			continue
		}
		out = append(out, h)
	}
	return append(out, tambahan...)
}

// ================= Sheet 1: Vendor Master =================

func (w *workbook) writeVendorMaster(vendors []model.Vendor) error {
	header := judulEkspor(importer.SheetVendor, nil,
		"Business Relationship", "Business Unit / Operating Unit", "Sales Tax Group",
		"Payment Terms", "Pay Group", "Bank Description", "Bank Code",
		"Masa Berlaku Data", "Sumber Data",
		KolomTglDibuat, KolomTglPengajuanPertama, KolomTglPengajuanAkhir, KolomTglDisetujui,
	)
	rows := make([]baris, 0, len(vendors))
	for _, v := range vendors {
		sumber := "Registrasi supplier"
		if v.ImportedBy != "" {
			sumber = "Dibuat tim internal (" + v.ImportedBy + ")"
		}
		rows = append(rows, baris{
			importer.KolomKunciEkspor: v.RegistrationNo,
			"Supplier ID":             v.VendorCode,
			"Supplier Group":          v.VendorGroup,
			"Nama Supplier":           v.VendorName,
			"Tipe Supplier":           v.RecordType,
			"Jenis Alamat":            w.nama.jenisAlamat(v.AddressType),
			"Negara":                  w.nama.negara(v.Country),
			"Provinsi":                v.Province,
			"Kota/Kabupaten":          v.City,
			"Kecamatan":               v.District,
			"Kelurahan/Desa":          v.Village,
			"Kode Pos":                v.PostalCode,
			"Alamat Lengkap":          v.Address,
			"Fax":                     v.Fax,
			"Email":                   v.Email,
			"Nama Sesuai NPWP":        v.NpwpName,
			"NPWP 16 Digit/TIN":       v.Npwp16,
			"NITKU":                   v.NpwpNitku,
			"Alamat NPWP":             v.NpwpAddress,
			"Status PKP":              v.PkpStatus,

			"Business Relationship":          v.BusinessRelationship,
			"Business Unit / Operating Unit": v.BusinessUnit,
			"Sales Tax Group":                v.SalesTaxGroup,
			"Payment Terms":                  v.PaymentTerms,
			"Pay Group":                      v.PayGroup,
			"Bank Description":               v.BankDescription,
			"Bank Code":                      v.BankCode,
			"Masa Berlaku Data":              derefString(v.ValidUntil),
			"Sumber Data":                    sumber,

			KolomTglDibuat:           v.CreatedAt,
			KolomTglPengajuanPertama: derefString(v.FirstSubmittedAt),
			KolomTglPengajuanAkhir:   derefString(v.SubmittedAt),
			KolomTglDisetujui:        derefString(v.ReviewedAt),
		})
	}
	return w.tulis(importer.SheetVendor, keteranganTanggal, header, rows)
}

// ================= Sheet 2: Contact Person =================

func (w *workbook) writeContacts(vendors []model.Vendor) error {
	header := judulEkspor(importer.SheetContact, nil)
	rows := []baris{}
	for _, v := range vendors {
		for i, ct := range v.Contacts {
			rows = append(rows, baris{
				importer.KolomKunciEkspor: v.RegistrationNo,
				"Nama Supplier":           v.VendorName,
				"No":                      strconv.Itoa(i + 1),
				"Tipe Kontak":             ct.ContactType,
				"Nama Depan":              ct.FirstName,
				"Nama Belakang":           ct.LastName,
				"Nomor Handphone 1":       ct.Phone,
				"Nomor Handphone 2":       ct.Phone2,
			})
		}
	}
	return w.tulis(importer.SheetContact,
		"- Satu baris per kontak; No 1 adalah kontak utama. Email ada di sheet Vendor Master.", header, rows)
}

// ================= Sheet 3: Vendor Tax =================

func (w *workbook) writeTaxMapping(vendors []model.Vendor) error {
	// Di templat, tarif dan kategori satu kolom yang diabaikan karena
	// dihitung sistem. Di sini nilainya ada, dan dua nilai dalam satu sel
	// tidak bisa disaring atau dirumuskan — jadi dipecah.
	header := judulEkspor(importer.SheetTax,
		map[string][]string{"Tarif PPh & Kategori PPh": {"Tarif PPh", "Kategori PPh"}},
		"Dokumen PKS / Penawaran", "Nomor Surat", "Tautan Dokumen")
	rows := []baris{}
	for _, v := range vendors {
		byMapping := documentsByMapping(v)
		for i, m := range v.Mappings {
			r := baris{
				importer.KolomKunciEkspor:                  v.RegistrationNo,
				"Nama Supplier":                            v.VendorName,
				"No":                                       strconv.Itoa(i + 1),
				"Subjek Pajak Supplier":                    m.TaxCategory,
				"Jenis Transaksi Pajak":                    m.ObjectCategory,
				"Objek Pajak Supplier":                     m.ObjectType,
				importer.KolomKualifikasiTpl:               m.Qualification,
				"Keterangan":                               m.Note,
				importer.KolomSertifikatTpl:                m.ProvisionLabel,
				"Kode Bukti Potong Pajak / Kode Pajak BOQ": m.KodeBoq,
				"Tarif PPh":                                review.FormatRate(m.EffectiveRate(), m.RateNote),
				"Kategori PPh":                             m.EffectivePphCategory(),
			}
			if d, ok := byMapping[m.ID]; ok {
				r["Dokumen PKS / Penawaran"] = d.DocType + " — " + d.FileName
				r["Nomor Surat"] = d.DocNumber
				r["Tautan Dokumen"] = w.fileURL(d.StoredName)
			}
			rows = append(rows, r)
		}
	}
	return w.tulis(importer.SheetTax,
		"- Satu baris per objek pajak. Tarif PPh dan Kategori PPh adalah yang berlaku (sudah termasuk Sertifikat Khusus).",
		header, rows, "Tautan Dokumen")
}

// documentsByMapping mengindeks dokumen yang terikat ke objek pajak
// (Surat PKS / Surat Penawaran Harga per Kode BOQ).
func documentsByMapping(v model.Vendor) map[int]model.VendorDocument {
	out := map[int]model.VendorDocument{}
	for _, d := range v.Documents {
		if d.MappingID != nil {
			out[*d.MappingID] = d
		}
	}
	return out
}

// ================= Sheet 4: Bank Account =================

// Satu baris per rekening, lengkap dengan tautan buku rekeningnya — yang
// diperiksa Treasury adalah pasangan rekening–buktinya.
//
// Supplier yang dibayar tunai tidak punya rekening, tetapi tetap mendapat satu
// baris berisi metode pembayarannya. Tanpa itu ia tidak muncul sama sekali di
// sheet ini, dan "tidak ada barisnya" terbaca sebagai data yang tertinggal.
func (w *workbook) writeBankAccounts(vendors []model.Vendor) error {
	header := judulEkspor(importer.SheetBank, nil,
		"Rekening Utama", "Buku Rekening", "Tanggal Unggah Buku Rekening", "Tautan Buku Rekening")
	rows := []baris{}
	for _, v := range vendors {
		if len(v.BankAccounts) == 0 {
			rows = append(rows, baris{
				importer.KolomKunciEkspor: v.RegistrationNo,
				"Nama Supplier":           v.VendorName,
				"Metode Pembayaran":       v.PaymentMethod,
			})
			continue
		}
		byAccount := documentsByBankAccount(v)
		for i, acc := range v.BankAccounts {
			r := baris{
				importer.KolomKunciEkspor: v.RegistrationNo,
				"Nama Supplier":           v.VendorName,
				"No":                      strconv.Itoa(i + 1),
				"Negara Bank":             w.nama.negara(acc.Country),
				"Metode Pembayaran":       v.PaymentMethod,
				"Bank Group":              acc.BankGroup,
				"Mata Uang":               w.nama.mataUang(acc.Currency),
				"Nama Pemilik Rekening":   acc.AccountName,
				"Nomor Rekening Bank":     acc.AccountNo,
				"Swift Code":              acc.SwiftCode,
				"Nama Bank":               acc.BankName,
			}
			if i == 0 {
				r["Rekening Utama"] = "Ya"
			}
			if d, ok := byAccount[acc.ID]; ok {
				r["Buku Rekening"] = d.FileName
				r["Tanggal Unggah Buku Rekening"] = d.UploadedAt
				r["Tautan Buku Rekening"] = w.fileURL(d.StoredName)
			}
			rows = append(rows, r)
		}
	}
	return w.tulis(importer.SheetBank,
		"- Satu baris per rekening; No 1 adalah rekening utama. Supplier yang dibayar tunai tampil satu baris tanpa rekening.",
		header, rows, "Tautan Buku Rekening")
}

// documentsByBankAccount mengindeks buku rekening menurut rekeningnya.
func documentsByBankAccount(v model.Vendor) map[int]model.VendorDocument {
	out := map[int]model.VendorDocument{}
	for _, d := range v.Documents {
		if d.BankAccountID != nil {
			out[*d.BankAccountID] = d
		}
	}
	return out
}

// ================= Sheet 5: Dokumen =================

// SheetDokumen tidak ada di templat impor — dokumen diunggah lewat portal,
// bukan lewat berkas — jadi judul kolomnya mengikuti kartu Dokumen di portal.
const SheetDokumen = "Dokumen"

func (w *workbook) writeDocuments(vendors []model.Vendor) error {
	header := []string{
		importer.KolomKunciEkspor, "Nama Supplier", "Jenis Dokumen", "Nomor Dokumen", "Nama Berkas",
		"Kode Bukti Potong Pajak / Kode Pajak BOQ", "Rekening", "Berlaku Dari", "Berlaku Sampai", "Tanggal Unggah", "Tautan Berkas",
	}
	rows := []baris{}
	for _, v := range vendors {
		for _, d := range v.Documents {
			rows = append(rows, baris{
				importer.KolomKunciEkspor: v.RegistrationNo,
				"Nama Supplier":           v.VendorName,
				"Jenis Dokumen":           d.DocType,
				"Nomor Dokumen":           d.DocNumber,
				"Nama Berkas":             d.FileName,
				"Kode Bukti Potong Pajak / Kode Pajak BOQ": d.KodeBoq,
				"Rekening":       d.BankLabel,
				"Berlaku Dari":   derefString(d.ValidFrom),
				"Berlaku Sampai": derefString(d.ValidTo),
				"Tanggal Unggah": d.UploadedAt,
				"Tautan Berkas":  w.fileURL(d.StoredName),
			})
		}
	}
	return w.tulis(SheetDokumen, "- Satu baris per dokumen. Tautan Berkas membuka berkasnya (perlu login staf).",
		header, rows, "Tautan Berkas")
}

// ================= Nama tampil dropdown =================

// namaPilihan menerjemahkan nilai simpanan dropdown ke nama yang tampil di
// portal — "ID" menjadi "Indonesia", "Head Office" menjadi "Kantor Pusat" —
// karena itulah yang ditulis di templat impor.
type namaPilihan struct {
	negaraOf, mataUangOf, jenisAlamatOf map[string]string
}

func namaTampil() namaPilihan {
	baca := func(list string, tampil func(options.Option) string) map[string]string {
		out := map[string]string{}
		opts, err := options.Active(list, "")
		if err != nil {
			return out
		}
		for _, o := range opts {
			out[o.Code] = tampil(o)
		}
		return out
	}
	nama := func(o options.Option) string { return o.Name }
	return namaPilihan{
		negaraOf: baca("country", nama),
		mataUangOf: baca("currency", func(o options.Option) string {
			if strings.HasPrefix(o.Name, o.Code) {
				return o.Name
			}
			return o.Code + " - " + o.Name
		}),
		jenisAlamatOf: baca("address_type", nama),
	}
}

func (n namaPilihan) negara(kode string) string      { return orSelf(n.negaraOf, kode) }
func (n namaPilihan) mataUang(kode string) string    { return orSelf(n.mataUangOf, kode) }
func (n namaPilihan) jenisAlamat(kode string) string { return orSelf(n.jenisAlamatOf, kode) }

// orSelf: nilai yang tidak ada di dropdown (mis. pilihan yang sudah
// dinonaktifkan) ditulis apa adanya, bukan dikosongkan.
func orSelf(m map[string]string, kode string) string {
	if n, ok := m[kode]; ok && n != "" {
		return n
	}
	return kode
}

func indexOf(xs []string, x string) int {
	for i, s := range xs {
		if s == x {
			return i
		}
	}
	return -1
}

func derefString(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
