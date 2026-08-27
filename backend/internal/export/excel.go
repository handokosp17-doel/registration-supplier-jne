package export

// Ekspor seluruh registrasi ke Excel, 4 sheet:
//
//	Vendor Master     — satu baris per vendor (+ kontak utama)
//	Vendor Tax        — satu baris per objek pajak
//	Contact Person    — satu baris per kontak
//	Vendor Documents  — satu baris per dokumen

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
		"NPWP Name", "NPWP 16 / NITKU", "NPWP Address", "PKP Status",
		"Address Type", "Address", "Province", "City", "District", "Village", "Postal Code",
		"Contact Name", "Contact Type", "Email", "Phone", "Fax",
		"Business Unit / Operating Unit",
		"Payment Method", "Payment Terms", "Pay Group",
		"Bank Name", "Bank Group", "Bank Description", "Bank Code",
		"Bank Account Name", "Bank Account Number",
		"Status", "Submitted At", "Registered At",
	})

	for i, v := range vendors {
		name, contactType, phone := primaryContact(v)
		w.writeRow(sheet, i+2, []any{
			v.RegistrationNo, v.VendorCode, v.VendorName, v.VendorGroup,
			v.RecordType, v.BusinessRelationship, v.VendorTaxCategory, v.SalesTaxGroup,
			v.NpwpName, v.NpwpNitku, v.NpwpAddress, v.PkpStatus,
			v.AddressType, v.Address, v.Province, v.City, v.District, v.Village, v.PostalCode,
			name, contactType, v.Email, phone, v.Fax,
			v.BusinessUnit,
			v.PaymentMethod, v.PaymentTerms, v.PayGroup,
			v.BankName, v.BankGroup, v.BankDescription, v.BankCode,
			v.BankAccountName, v.BankAccountNumber,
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

// ================= Sheet 2: Vendor Tax =================

func (w *workbook) writeTaxMapping(vendors []model.Vendor) {
	const sheet = "Vendor Tax"
	header := []any{
		"Registration No", "Vendor Name", "Vendor Tax Category",
		"Tax Object Category", "PPh Object Type", "Qualification / Condition",
		"PPh Rate", "PPh Category", "Kode Pajak BOQ",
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
				review.FormatRate(m.Rate, m.RateNote), m.PphCategory, m.KodeBoq,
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

// ================= Sheet 4: Vendor Documents =================

func (w *workbook) writeDocuments(vendors []model.Vendor) {
	const sheet = "Vendor Documents"
	header := []any{
		"Registration No", "Vendor Name", "Document Type", "Document Number", "File Name",
		"Kode Pajak BOQ", "Valid From / Issued", "Valid To", "Uploaded At", "File Link",
	}
	w.startSheet(sheet, header)

	row := 2
	for _, v := range vendors {
		for _, d := range v.Documents {
			link := w.fileURL(d.StoredName)
			w.writeRow(sheet, row, []any{
				v.RegistrationNo, v.VendorName, d.DocType, d.DocNumber, d.FileName,
				d.KodeBoq, derefString(d.ValidFrom), derefString(d.ValidTo), d.UploadedAt, link,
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
