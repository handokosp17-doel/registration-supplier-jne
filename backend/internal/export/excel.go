package export

// Ekspor seluruh registrasi ke Excel, 5 sheet:
//
//	Vendor Master     — satu baris per vendor (+ kontak & rekening utama)
//	Vendor Tax        — satu baris per objek pajak
//	Contact Person    — satu baris per kontak
//	Bank Account      — satu baris per rekening
//	Vendor Documents  — satu baris per dokumen
//
// Vendor Master tetap memuat satu rekening — yang utama — supaya kolomnya sama
// seperti sebelum rekening boleh lebih dari satu dan staging ke ERP yang sudah
// berjalan tidak perlu diubah. Rekening selebihnya ada di sheet Bank Account.

import (
	"fmt"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/xuri/excelize/v2"

	"backend/internal/httpx"
	"backend/internal/model"
	"backend/internal/review"
	"backend/internal/vendor"
)

// GET /api/export?from=YYYY-MM-DD&to=YYYY-MM-DD
//
// Hanya registrasi berstatus "approved" yang diekspor. Rentang tanggal mengacu
// pada tanggal registrasi disetujui.
func Excel(c *gin.Context) {
	filter, err := ParseFilter(c.Query("from"), c.Query("to"))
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

	w := &workbook{file: f, baseURL: baseURLOf(c)}
	w.prepareStyles()

	w.writeVendorMaster(vendors)
	w.writeTaxMapping(vendors)
	w.writeContacts(vendors)
	w.writeBankAccounts(vendors)
	w.writeDocuments(vendors)
	w.applyStyling()

	filename := fmt.Sprintf("vendor_approved_%s_%s.xlsx",
		filter.FilenameSuffix(), time.Now().Format("150405"))
	c.Header("Content-Disposition", `attachment; filename="`+filename+`"`)
	c.Header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	if err := f.Write(c.Writer); err != nil {
		httpx.Internal(c, "export.Excel/write", err)
	}
}

// GET /api/export/preview?from=&to=
//
// Dipakai dashboard untuk menampilkan "n registrasi akan diekspor" sebelum
// tombol unduh ditekan, sekaligus mencegah mengunduh berkas kosong.
func Preview(c *gin.Context) {
	filter, err := ParseFilter(c.Query("from"), c.Query("to"))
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

type sheetInfo struct {
	name    string
	columns int
}

type workbook struct {
	file        *excelize.File
	baseURL     string
	headerStyle int
	linkStyle   int
	sheets      []sheetInfo
}

func (w *workbook) prepareStyles() {
	w.headerStyle, _ = w.file.NewStyle(&excelize.Style{
		Font: &excelize.Font{Bold: true, Color: "FFFFFF"},
		Fill: excelize.Fill{Type: "pattern", Pattern: 1, Color: []string{"C00000"}},
	})
	w.linkStyle, _ = w.file.NewStyle(&excelize.Style{
		Font: &excelize.Font{Color: "0563C1", Underline: "single"},
	})
}

// startSheet menyiapkan sheet beserta barisan headernya.
// Sheet pertama memakai "Sheet1" bawaan agar tidak ada sheet kosong tertinggal.
func (w *workbook) startSheet(name string, header []any) {
	if len(w.sheets) == 0 {
		w.file.SetSheetName("Sheet1", name)
	} else {
		w.file.NewSheet(name)
	}
	w.sheets = append(w.sheets, sheetInfo{name: name, columns: len(header)})
	w.writeRow(name, 1, header)
}

func (w *workbook) writeRow(sheet string, rowIdx int, values []any) {
	cell, err := excelize.CoordinatesToCellName(1, rowIdx)
	if err != nil {
		return
	}
	_ = w.file.SetSheetRow(sheet, cell, &values)
}

// linkCell mengubah kolom terakhir sebuah baris menjadi hyperlink.
func (w *workbook) linkCell(sheet string, rowIdx, column int, url string) {
	if url == "" {
		return
	}
	cell, err := excelize.CoordinatesToCellName(column, rowIdx)
	if err != nil {
		return
	}
	_ = w.file.SetCellHyperLink(sheet, cell, url, "External")
	_ = w.file.SetCellStyle(sheet, cell, cell, w.linkStyle)
}

func (w *workbook) fileURL(storedName string) string {
	return w.baseURL + "/api/files/" + storedName
}

func (w *workbook) applyStyling() {
	for _, s := range w.sheets {
		lastCol, _ := excelize.ColumnNumberToName(s.columns)
		_ = w.file.SetRowStyle(s.name, 1, 1, w.headerStyle)
		_ = w.file.SetColWidth(s.name, "A", lastCol, 22)
		_ = w.file.SetPanes(s.name, &excelize.Panes{
			Freeze: true, YSplit: 1, TopLeftCell: "A2", ActivePane: "bottomLeft",
		})
	}
}

// ================= Sheet 1: Vendor Master =================

// Berisi data master vendor + kontak utama. Detail dokumen ada di sheet
// "Vendor Documents", daftar kontak lengkap di sheet "Contact Person".
func (w *workbook) writeVendorMaster(vendors []model.Vendor) {
	const sheet = "Vendor Master"
	w.startSheet(sheet, []any{
		"Registration No", "Vendor ID", "Vendor Name", "Vendor Group",
		"Record Type", "Business Relationship", "Vendor Tax Category", "Sales Tax Group",
		"NPWP Name", "NPWP 16 / TIN", "NITKU", "NPWP Address", "PKP Status",
		"Address Type", "Address", "Country", "Province", "City", "District", "Village", "Postal Code",
		"Contact Name", "Contact Type", "Email", "Phone", "Fax",
		"Business Unit / Operating Unit",
		"Payment Method", "Payment Terms", "Pay Group",
		"Bank Name", "Bank Group", "Bank Description", "Bank Code",
		"Bank Account Name", "Bank Account Number", "Bank Currency", "Bank Country",
		"Status", "Submitted At", "Registered At",
	})

	for i, v := range vendors {
		name, contactType, phone := primaryContact(v)
		bank := primaryBank(v)
		w.writeRow(sheet, i+2, []any{
			v.RegistrationNo, v.VendorCode, v.VendorName, v.VendorGroup,
			v.RecordType, v.BusinessRelationship, v.VendorTaxCategory, v.SalesTaxGroup,
			v.NpwpName, v.Npwp16, v.NpwpNitku, v.NpwpAddress, v.PkpStatus,
			v.AddressType, v.Address, v.Country, v.Province, v.City, v.District, v.Village, v.PostalCode,
			name, contactType, v.Email, phone, v.Fax,
			v.BusinessUnit,
			v.PaymentMethod, v.PaymentTerms, v.PayGroup,
			bank.BankName, bank.BankGroup, v.BankDescription, v.BankCode,
			bank.AccountName, bank.AccountNo, bank.Currency, bank.Country,
			v.Status, derefString(v.SubmittedAt), v.CreatedAt,
		})
	}
}

// primaryContact mengambil kontak pertama, dengan fallback ke kolom legacy.
// Email selalu memakai email vendor — satu email untuk semua kontak.
func primaryContact(v model.Vendor) (name, contactType, phone string) {
	if len(v.Contacts) > 0 {
		c := v.Contacts[0]
		return c.Name, c.ContactType, c.Phone
	}
	return v.ContactName, v.ContactType, v.Phone
}

// primaryBank mengambil rekening utama, dengan cadangan ke kolom salinan di
// tabel vendors. Pembayaran tunai tidak punya rekening; hasilnya kosong dan
// kolom banknya memang ikut kosong.
func primaryBank(v model.Vendor) model.BankAccount {
	if len(v.BankAccounts) > 0 {
		return v.BankAccounts[0]
	}
	return model.BankAccount{
		BankGroup:   v.BankGroup,
		BankName:    v.BankName,
		AccountName: v.BankAccountName,
		AccountNo:   v.BankAccountNumber,
		Currency:    v.BankCurrency,
		Country:     v.BankCountry,
	}
}

// ================= Sheet 2: Vendor Tax =================

func (w *workbook) writeTaxMapping(vendors []model.Vendor) {
	const sheet = "Vendor Tax"
	header := []any{
		"Registration No", "Vendor Name", "Vendor Tax Category",
		"Tax Object Category", "PPh Object Type", "Qualification / Condition",
		"PPh Rate", "PPh Category", "Keterangan", "Kode Pajak BOQ", "Special Provision",
		"PKS / Penawaran Document", "Nomor Surat", "Document Link",
	}
	w.startSheet(sheet, header)

	row := 2
	for _, v := range vendors {
		byMapping := documentsByMapping(v)
		for _, m := range v.Mappings {
			docName, docNumber, docLink := "", "", ""
			if d, ok := byMapping[m.ID]; ok {
				docName = d.DocType + " — " + d.FileName
				docNumber = d.DocNumber
				docLink = w.fileURL(d.StoredName)
			}
			w.writeRow(sheet, row, []any{
				v.RegistrationNo, v.VendorName, m.TaxCategory,
				m.ObjectCategory, m.ObjectType, m.Qualification,
				review.FormatRate(m.EffectiveRate(), m.RateNote), m.EffectivePphCategory(),
				// Keterangan bebas supplier; terisi untuk objek pajak "Lain-lain",
				// yang tanpa kalimat ini tidak bisa dibedakan satu sama lain.
				m.Note, m.KodeBoq,
				m.ProvisionLabel,
				docName, docNumber, docLink,
			})
			w.linkCell(sheet, row, len(header), docLink)
			row++
		}
	}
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

// ================= Sheet 3: Contact Person =================

func (w *workbook) writeContacts(vendors []model.Vendor) {
	const sheet = "Contact Person"
	w.startSheet(sheet, []any{
		"Registration No", "Vendor Name", "No", "Contact Name", "First Name", "Last Name",
		"Contact Type", "Email", "Phone", "Phone 2", "Fax",
	})

	row := 2
	for _, v := range vendors {
		for i, ct := range v.Contacts {
			w.writeRow(sheet, row, []any{
				v.RegistrationNo, v.VendorName, i + 1, ct.Name, ct.FirstName, ct.LastName, ct.ContactType,
				v.Email, ct.Phone, ct.Phone2, v.Fax,
			})
			row++
		}
	}
}

// ================= Sheet 4: Bank Account =================

// Satu baris per rekening, lengkap dengan tautan buku rekeningnya.
//
// Buku rekening ikut di sini, bukan hanya di sheet Vendor Documents: yang
// diperiksa Treasury adalah pasangan rekening–buktinya, dan memisahkan
// keduanya ke dua sheet membuat pemeriksaan itu jadi pekerjaan mencocokkan.
func (w *workbook) writeBankAccounts(vendors []model.Vendor) {
	const sheet = "Bank Account"
	header := []any{
		"Registration No", "Vendor Name", "No", "Primary",
		"Bank Group", "Bank Name", "Bank Account Name", "Bank Account Number",
		"Bank Currency", "Bank Country",
		"Passbook Document", "Uploaded At", "Document Link",
	}
	w.startSheet(sheet, header)

	row := 2
	for _, v := range vendors {
		byAccount := documentsByBankAccount(v)
		for i, acc := range v.BankAccounts {
			primary := ""
			if i == 0 {
				primary = "Yes"
			}
			docName, uploadedAt, docLink := "", "", ""
			if d, ok := byAccount[acc.ID]; ok {
				docName = d.FileName
				uploadedAt = d.UploadedAt
				docLink = w.fileURL(d.StoredName)
			}
			w.writeRow(sheet, row, []any{
				v.RegistrationNo, v.VendorName, i + 1, primary,
				acc.BankGroup, acc.BankName, acc.AccountName, acc.AccountNo,
				acc.Currency, acc.Country,
				docName, uploadedAt, docLink,
			})
			w.linkCell(sheet, row, len(header), docLink)
			row++
		}
	}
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

// ================= Sheet 5: Vendor Documents =================

func (w *workbook) writeDocuments(vendors []model.Vendor) {
	const sheet = "Vendor Documents"
	header := []any{
		"Registration No", "Vendor Name", "Document Type", "Document Number", "File Name",
		"Kode Pajak BOQ", "Bank Account", "Valid From / Issued", "Valid To", "Uploaded At", "File Link",
	}
	w.startSheet(sheet, header)

	row := 2
	for _, v := range vendors {
		for _, d := range v.Documents {
			link := w.fileURL(d.StoredName)
			w.writeRow(sheet, row, []any{
				v.RegistrationNo, v.VendorName, d.DocType, d.DocNumber, d.FileName,
				d.KodeBoq, d.BankLabel, derefString(d.ValidFrom), derefString(d.ValidTo), d.UploadedAt, link,
			})
			w.linkCell(sheet, row, len(header), link)
			row++
		}
	}
}

func derefString(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
