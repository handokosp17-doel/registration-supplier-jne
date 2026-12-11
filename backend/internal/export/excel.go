package export

// Ekspor registrasi yang sudah disetujui ke Excel.
//
// Bentuknya mengikuti template-export-supplier.xlsx dari tim Procurement
// (2026-11-18), yang sendirinya diturunkan dari templat impor
// (importer/template.go): nama sheet, judul kolom, dan urutannya sama, dan
// gayanya sama — judul abu-abu berbingkai. Yang membaca hasil export dan yang
// mengisi templat impor adalah orang yang sama, dan dua berkas yang menyebut
// satu kolom dengan dua nama memaksanya menerjemahkan bolak-balik.
//
//	Vendor Master   — satu baris per supplier
//	Address         — satu baris per alamat (Alamat Utama + alamat tambahan)
//	Contact Person  — satu baris per kontak
//	Vendor Tax      — satu baris per objek pajak
//	Bank Account    — satu baris per rekening (pembayaran tunai: satu baris tanpa rekening)
//	Dokumen         — satu baris per dokumen, dengan tautan berkasnya
//
// Supplier ID ada di SEMUA sheet, tepat di kanan Nomor Registrasi (templat
// export Procurement 2026-11-25): sheet anak yang disaring sendiri — mis.
// hanya Bank Account — tetap bisa dicocokkan ke kode vendor ERP tanpa VLOOKUP
// ke Vendor Master. Sheet Dokumen juga menyebut Ownership Data: tim yang
// memegang jenis dokumen itu.
//
// Bedanya dengan templat:
//
//   - Judul kolom di baris 1, tanpa baris catatan di atasnya.
//   - Kolom kunci berisi nomor registrasi ("Nomor Registrasi"), bukan Row Key.
//   - Kolom yang di templat dihitung sistem kini terisi (Tarif PPh, Kategori
//     PPh, Nama Bank), dan beberapa kolom tambahan di kanan: Aging Supplier
//     dan empat tanggal di Vendor Master, Kontak Utama, Rekening Utama.
//
// Kapan datanya ditarik tertulis di NAMA BERKAS (…_ditarik-2026-11-18_1504),
// karena kolom tanggalnya adalah perjalanan datanya, bukan waktu penarikan.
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
	"backend/internal/workflow"
)

// KolomSupplierID = kode vendor ERP; judulnya sama dengan di Vendor Master.
const KolomSupplierID = "Supplier ID"

// KolomOwnership = tim pemegang sebuah jenis dokumen (Procurement/Tax/Treasury).
const KolomOwnership = "Ownership Data"

// denganSupplierID = penggantian judul untuk sheet anak: Supplier ID disisipkan
// tepat setelah Nomor Registrasi.
var denganSupplierID = map[string][]string{
	importer.KolomKunciEkspor: {importer.KolomKunciEkspor, KolomSupplierID},
}

// OwnershipDokumen = nama tim pemegang sebuah jenis dokumen, mengikuti
// pembagian yang sama dengan halaman verifikasi (termasuk pemindahan
// superadmin di Field Ownership).
func OwnershipDokumen(docType string) string {
	if dept := workflow.DepartmentOfScope(review.ScopeOfDocument(docType)); dept != "" {
		return workflow.DepartmentLabel(dept)
	}
	return ""
}

// Judul kolom tanggal. Namanya sengaja panjang: "Submitted At" dulu terbaca
// sebagai tanggal pengajuan pertama, padahal isinya pengajuan TERAKHIR.
const (
	KolomTglDibuat           = "Tanggal Registrasi Dibuat"
	KolomTglPengajuanPertama = "Tanggal Pengajuan Pertama"
	KolomTglPengajuanAkhir   = "Tanggal Pengajuan Terakhir"
	KolomTglDisetujui        = "Tanggal Disetujui"
)

// KolomAging = umur supplier dalam hari sejak PERTAMA KALI disetujui penuh.
// Dihitung dari first_approved_at, bukan Tanggal Disetujui: yang kedua
// diperbarui setiap kali perubahan data disetujui ulang, dan umur supplier
// tidak kembali ke nol hanya karena alamatnya pindah.
const KolomAging = "Aging Supplier"

// wib = zona waktu nama berkas; server bisa berjalan dalam UTC.
var wib = time.FixedZone("WIB", 7*60*60)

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

	ditarik := time.Now().In(wib)
	w := &workbook{
		file:    f,
		baseURL: baseURLOf(c),
		nama:    namaTampil(),
		hariIni: ditarik,
	}
	for _, tulis := range []func([]model.Vendor) error{
		w.writeVendorMaster, w.writeAddresses, w.writeContacts, w.writeTaxMapping, w.writeBankAccounts,
		w.writeDocuments,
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

	c.Header("Content-Disposition", `attachment; filename="`+NamaBerkas(filter, ditarik)+`"`)
	c.Header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	if err := f.Write(c.Writer); err != nil {
		httpx.Internal(c, "export.Excel/write", err)
	}
}

// NamaBerkas = nama unduhan, memuat saringan dan TANGGAL PENARIKAN datanya,
// mis. data-supplier_approved_20261101_20261130_ditarik-2026-11-18_1504.xlsx.
func NamaBerkas(filter Filter, ditarik time.Time) string {
	return fmt.Sprintf("data-supplier_%s_%s_ditarik-%s.xlsx",
		filter.Basis, filter.FilenameSuffix(), ditarik.Format("2006-01-02_1504"))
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
	nama    namaPilihan
	// hariIni = saat penarikan, dasar Aging Supplier.
	hariIni time.Time
}

// baris = isi satu baris, dikunci judul kolom. Kolom yang tidak diisi kosong.
type baris map[string]string

// tulis menulis satu sheet: judul kolom di baris 1, isinya diurutkan menurut
// header, lalu kolom yang berisi tautan diubah menjadi hyperlink.
func (w *workbook) tulis(sheet string, header []string, rows []baris, kolomTautan ...string) error {
	isi := make([][]string, len(rows))
	for i, r := range rows {
		isi[i] = make([]string, len(header))
		for j, h := range header {
			isi[i][j] = r[h]
		}
	}
	judulDi, err := importer.TulisLembarBergaya(w.file, sheet, nil, header, isi, lebarKolomTambahan)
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

// agingHari = jumlah hari sejak first_approved_at sampai hari penarikan.
// Kosong bila tanggalnya tidak diketahui.
func (w *workbook) agingHari(v model.Vendor) string {
	if v.FirstApprovedAt == nil || *v.FirstApprovedAt == "" {
		return ""
	}
	t, err := time.ParseInLocation("2006-01-02 15:04", *v.FirstApprovedAt, wib)
	if err != nil {
		return ""
	}
	awal := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, wib)
	kini := time.Date(w.hariIni.Year(), w.hariIni.Month(), w.hariIni.Day(), 0, 0, 0, 0, wib)
	hari := int(kini.Sub(awal).Hours() / 24)
	if hari < 0 {
		hari = 0
	}
	return strconv.Itoa(hari)
}

// ================= Sheet 1: Vendor Master =================

func (w *workbook) writeVendorMaster(vendors []model.Vendor) error {
	header := judulEkspor(importer.SheetVendor, nil,
		KolomAging, KolomTglDibuat, KolomTglPengajuanPertama, KolomTglPengajuanAkhir, KolomTglDisetujui,
	)
	rows := make([]baris, 0, len(vendors))
	for _, v := range vendors {
		rows = append(rows, baris{
			importer.KolomKunciEkspor:  v.RegistrationNo,
			"Supplier ID":              v.VendorCode,
			"Supplier Group":           v.VendorGroup,
			"Nama Supplier":            v.VendorName,
			importer.KolomHubungan:     v.BusinessRelationship,
			"Tipe Supplier":            v.RecordType,
			"Jenis Alamat":             w.nama.jenisAlamat(v.AddressType),
			"Negara":                   w.nama.negara(v.Country),
			"Provinsi":                 v.Province,
			"Kota/Kabupaten":           v.City,
			"Kecamatan":                v.District,
			"Kelurahan/Desa":           v.Village,
			"Kode Pos":                 v.PostalCode,
			"Alamat Lengkap":           v.Address,
			"Fax":                      v.Fax,
			"Kategori Bisnis":          v.BusinessCategory,
			"Web":                      v.WebURL,
			"Email":                    v.Email,
			importer.KolomPaymentTerms: v.PaymentTerms,
			"Nama Sesuai NPWP":         v.NpwpName,
			"NPWP 16 Digit/TIN":        v.Npwp16,
			"NITKU":                    v.NpwpNitku,
			"Alamat NPWP":              v.NpwpAddress,
			"Status PKP":               v.PkpStatus,

			KolomAging:               w.agingHari(v),
			KolomTglDibuat:           v.CreatedAt,
			KolomTglPengajuanPertama: derefString(v.FirstSubmittedAt),
			KolomTglPengajuanAkhir:   derefString(v.SubmittedAt),
			KolomTglDisetujui:        derefString(v.ReviewedAt),
		})
	}
	return w.tulis(importer.SheetVendor, header, rows)
}

// ================= Sheet: Address =================

// SheetAddress = satu baris per alamat supplier, padanan sheet "Supplier
// Address" di templat Oracle (Data Model 2026-12, alamat Multiple).
//
// Sheet ini hanya ada di export, belum di templat impor: berkas impor tetap
// membawa satu alamat di Vendor Master. Vendor Master pun tetap memuat Alamat
// Utama apa adanya, supaya pembaca lama tidak perlu berubah.
const SheetAddress = "Address"

// KolomAddressName = nama alamat untuk Oracle (Address Name), yang harus unik
// per supplier. Jenis Alamat yang sama dipakai lebih dari sekali diberi nomor:
// Branch Office, Branch Office 2, Branch Office 3.
const KolomAddressName = "Address Name"

var judulAddress = []string{
	importer.KolomKunciEkspor, KolomSupplierID, "Nama Supplier", "No", KolomAddressName,
	"Jenis Alamat", "Peruntukan Alamat", "Negara", "Provinsi", "Kota/Kabupaten", "Kecamatan",
	"Kelurahan/Desa", "Kode Pos", "Alamat Lengkap", "Alamat Utama",
}

// AddressNames memberi setiap alamat nama yang unik per supplier, menurut
// urutannya: kemunculan pertama sebuah jenis memakai namanya apa adanya,
// berikutnya diberi nomor urut jenis itu.
func AddressNames(types []string) []string {
	seen := map[string]int{}
	out := make([]string, len(types))
	for i, t := range types {
		seen[t]++
		if seen[t] == 1 {
			out[i] = t
		} else {
			out[i] = fmt.Sprintf("%s %d", t, seen[t])
		}
	}
	return out
}

func (w *workbook) writeAddresses(vendors []model.Vendor) error {
	rows := []baris{}
	for _, v := range vendors {
		semua := append([]model.VendorAddress{{
			AddressType: v.AddressType, AddressPurpose: v.AddressPurpose, Country: v.Country,
			Province: v.Province, City: v.City, District: v.District, Village: v.Village,
			PostalCode: v.PostalCode, Address: v.Address,
		}}, v.Addresses...)
		jenis := make([]string, len(semua))
		for i, a := range semua {
			jenis[i] = a.AddressType
		}
		namaAlamat := AddressNames(jenis)
		for i, a := range semua {
			r := baris{
				importer.KolomKunciEkspor: v.RegistrationNo,
				KolomSupplierID:           v.VendorCode,
				"Nama Supplier":           v.VendorName,
				"No":                      strconv.Itoa(i + 1),
				KolomAddressName:          namaAlamat[i],
				"Jenis Alamat":            w.nama.jenisAlamat(a.AddressType),
				"Peruntukan Alamat":       a.AddressPurpose,
				"Negara":                  w.nama.negara(a.Country),
				"Provinsi":                a.Province,
				"Kota/Kabupaten":          a.City,
				"Kecamatan":               a.District,
				"Kelurahan/Desa":          a.Village,
				"Kode Pos":                a.PostalCode,
				"Alamat Lengkap":          a.Address,
			}
			if i == 0 {
				r["Alamat Utama"] = "Ya"
			}
			rows = append(rows, r)
		}
	}
	return w.tulis(SheetAddress, judulAddress, rows)
}

// ================= Sheet 2: Contact Person =================

func (w *workbook) writeContacts(vendors []model.Vendor) error {
	header := judulEkspor(importer.SheetContact, denganSupplierID, "Kontak Utama")
	rows := []baris{}
	for _, v := range vendors {
		for i, ct := range v.Contacts {
			r := baris{
				importer.KolomKunciEkspor:  v.RegistrationNo,
				KolomSupplierID:            v.VendorCode,
				"Nama Supplier":            v.VendorName,
				"No":                       strconv.Itoa(i + 1),
				"Tipe Kontak":              ct.ContactType,
				"Nama Depan":               ct.FirstName,
				"Nama Belakang":            ct.LastName,
				importer.KolomNomorKontak1: ct.Phone,
				importer.KolomNomorKontak2: ct.Phone2,
				importer.KolomEmailCP:      ct.Email,
			}
			// Kontak pertama adalah kontak utama, sama seperti di formulir.
			if i == 0 {
				r["Kontak Utama"] = "Ya"
			}
			rows = append(rows, r)
		}
	}
	return w.tulis(importer.SheetContact, header, rows)
}

// ================= Sheet 3: Vendor Tax =================

func (w *workbook) writeTaxMapping(vendors []model.Vendor) error {
	// Di templat, tarif dan kategori satu kolom yang diabaikan karena
	// dihitung sistem. Di sini nilainya ada, dan dua nilai dalam satu sel
	// tidak bisa disaring atau dirumuskan — jadi dipecah.
	header := judulEkspor(importer.SheetTax, map[string][]string{
		importer.KolomKunciEkspor:  denganSupplierID[importer.KolomKunciEkspor],
		"Tarif PPh & Kategori PPh": {"Tarif PPh", "Kategori PPh"},
	})
	rows := []baris{}
	for _, v := range vendors {
		for i, m := range v.Mappings {
			rows = append(rows, baris{
				importer.KolomKunciEkspor:    v.RegistrationNo,
				KolomSupplierID:              v.VendorCode,
				"Nama Supplier":              v.VendorName,
				"No":                         strconv.Itoa(i + 1),
				"Subjek Pajak Supplier":      m.TaxCategory,
				"Jenis Transaksi Pajak":      m.ObjectCategory,
				"Objek Pajak Supplier":       m.ObjectType,
				importer.KolomKualifikasiTpl: m.Qualification,
				"Keterangan":                 m.Note,
				importer.KolomSertifikatTpl:  m.ProvisionLabel,
				importer.KolomKodeBoqTpl:     m.KodeBoq,
				"Tarif PPh":                  review.FormatRate(m.EffectiveRate(), m.RateNote),
				"Kategori PPh":               m.EffectivePphCategory(),
			})
		}
	}
	return w.tulis(importer.SheetTax, header, rows)
}

// ================= Sheet 4: Bank Account =================

// Satu baris per rekening. Buku rekeningnya ada di sheet Dokumen.
//
// Supplier yang dibayar tunai tidak punya rekening, tetapi tetap mendapat satu
// baris berisi metode pembayarannya. Tanpa itu ia tidak muncul sama sekali di
// sheet ini, dan "tidak ada barisnya" terbaca sebagai data yang tertinggal.
func (w *workbook) writeBankAccounts(vendors []model.Vendor) error {
	header := judulEkspor(importer.SheetBank, denganSupplierID, "Rekening Utama")
	rows := []baris{}
	for _, v := range vendors {
		if len(v.BankAccounts) == 0 {
			rows = append(rows, baris{
				importer.KolomKunciEkspor: v.RegistrationNo,
				KolomSupplierID:           v.VendorCode,
				"Nama Supplier":           v.VendorName,
				"Metode Pembayaran":       v.PaymentMethod,
			})
			continue
		}
		for i, acc := range v.BankAccounts {
			r := baris{
				importer.KolomKunciEkspor: v.RegistrationNo,
				KolomSupplierID:           v.VendorCode,
				"Nama Supplier":           v.VendorName,
				"No":                      strconv.Itoa(i + 1),
				"Negara Bank":             w.nama.negara(acc.Country),
				"Metode Pembayaran":       v.PaymentMethod,
				"Bank Group":              acc.BankGroup,
				"Mata Uang":               w.nama.mataUang(acc.Currency),
				"Nama Pemilik Rekening":   acc.AccountName,
				"Nomor Rekening Bank":     acc.AccountNo,
				"Swift Code":              acc.SwiftCode,
				"Bank Branch":             acc.BankBranch,
				"Nama Bank":               acc.BankName,
			}
			if i == 0 {
				r["Rekening Utama"] = "Ya"
			}
			rows = append(rows, r)
		}
	}
	return w.tulis(importer.SheetBank, header, rows)
}

// ================= Sheet 5: Dokumen =================

// SheetDokumen tidak ada di templat impor — dokumen diunggah lewat portal,
// bukan lewat berkas — jadi judul kolomnya mengikuti templat export Procurement.
const SheetDokumen = "Dokumen"

// Kolom "No" = urutan dokumen di dalam jenis yang sama untuk satu supplier:
// NPWP 1, KTP 1, Buku Rekening 1, Buku Rekening 2 (rekening kedua), dst.
func (w *workbook) writeDocuments(vendors []model.Vendor) error {
	// Urutannya mengikuti templat export Procurement 2026-11-25.
	header := []string{
		importer.KolomKunciEkspor, KolomOwnership, KolomSupplierID, "Nama Supplier", "No",
		"Jenis Dokumen", "Nomor Dokumen", "Nama Berkas",
		"Berlaku Dari", "Berlaku Sampai", "Tanggal Unggah", "Tautan Berkas",
	}
	rows := []baris{}
	for _, v := range vendors {
		urut := map[string]int{}
		for _, d := range v.Documents {
			urut[d.DocType]++
			rows = append(rows, baris{
				importer.KolomKunciEkspor: v.RegistrationNo,
				KolomOwnership:            OwnershipDokumen(d.DocType),
				KolomSupplierID:           v.VendorCode,
				"No":                      strconv.Itoa(urut[d.DocType]),
				"Nama Supplier":           v.VendorName,
				"Jenis Dokumen":           d.DocType,
				"Nomor Dokumen":           d.DocNumber,
				"Nama Berkas":             d.FileName,
				"Berlaku Dari":            derefString(d.ValidFrom),
				"Berlaku Sampai":          derefString(d.ValidTo),
				"Tanggal Unggah":          d.UploadedAt,
				"Tautan Berkas":           w.fileURL(d.StoredName),
			})
		}
	}
	return w.tulis(SheetDokumen, header, rows, "Tautan Berkas")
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
