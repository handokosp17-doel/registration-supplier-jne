package main

import (
	"fmt"
	"math"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/xuri/excelize/v2"
)

func fmtRate(rate *float64, note string) string {
	if rate != nil {
		// Bulatkan ke 4 desimal supaya tidak muncul galat floating-point
		// (mis. 0.0175*100 = 1.7500000000000002 -> 1.75).
		pct := math.Round(*rate*100*10000) / 10000
		return fmt.Sprintf("%g%%", pct)
	}
	if note != "" {
		return note
	}
	return "-"
}

func writeRow(f *excelize.File, sheet string, rowIdx int, values []interface{}) error {
	cell, err := excelize.CoordinatesToCellName(1, rowIdx)
	if err != nil {
		return err
	}
	return f.SetSheetRow(sheet, cell, &values)
}

// GET /api/export — Excel 4 sheet: Vendor Master, Vendor Tax Mapping, Contact Person, Vendor Documents
func exportExcel(c *gin.Context) {
	vendors, err := loadVendorsWithMappings()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	f := excelize.NewFile()
	defer f.Close()

	headerStyle, _ := f.NewStyle(&excelize.Style{
		Font: &excelize.Font{Bold: true, Color: "FFFFFF"},
		Fill: excelize.Fill{Type: "pattern", Pattern: 1, Color: []string{"C00000"}},
	})

	scheme := "http"
	if c.Request.TLS != nil {
		scheme = "https"
	}
	baseURL := scheme + "://" + c.Request.Host

	linkStyle, _ := f.NewStyle(&excelize.Style{
		Font: &excelize.Font{Color: "0563C1", Underline: "single"},
	})

	// ---------- Sheet 1: Vendor Master ----------
	// Hanya berisi data master vendor + KONTAK UTAMA (kontak pertama). Detail dokumen
	// yang diupload dipindah ke sheet "Vendor Documents"; daftar kontak lengkap ke sheet
	// "Contact Person". "Document Type" = daftar dokumen wajib (dari tax mapping).
	s1 := "Vendor Master"
	f.SetSheetName("Sheet1", s1)
	h1 := []interface{}{"Registration No", "Vendor ID", "Vendor Name", "Vendor Group",
		"Record Type", "Business Relationship", "Vendor Tax Category", "Sales Tax Group",
		"NPWP Name", "NPWP 16 / NITKU", "NPWP Address", "PKP Status",
		"Address Type", "Address", "Province", "City", "Postal Code",
		"Contact Name", "Contact Type", "Email", "Phone", "Fax",
		"Business Unit / Operating Unit",
		"Payment Method", "Payment Terms", "Pay Group",
		"Bank Name", "Bank Group", "Bank Description", "Bank Code",
		"Bank Account Name", "Bank Account Number",
		"Registered At"}
	writeRow(f, s1, 1, h1)

	for i, v := range vendors {
		// Kontak utama = kontak pertama (fallback ke kolom legacy vendor).
		// Email selalu pakai email vendor (satu email untuk semua kontak).
		cName, cType, cPhone := v.ContactName, v.ContactType, v.Phone
		if len(v.Contacts) > 0 {
			cName, cType, cPhone = v.Contacts[0].Name, v.Contacts[0].ContactType, v.Contacts[0].Phone
		}

		rowVals := []interface{}{
			v.RegistrationNo, v.VendorCode, v.VendorName, v.VendorGroup,
			v.RecordType, v.BusinessRelationship, v.VendorTaxCategory, v.SalesTaxGroup,
			v.NpwpName, v.NpwpNitku, v.NpwpAddress, v.PkpStatus,
			v.AddressType, v.Address, v.Province, v.City, v.PostalCode,
			cName, cType, v.Email, cPhone, v.Fax,
			v.BusinessUnit,
			v.PaymentMethod, v.PaymentTerms, v.PayGroup,
			v.BankName, v.BankGroup, v.BankDescription, v.BankCode,
			v.BankAccountName, v.BankAccountNumber,
			v.CreatedAt,
		}
		writeRow(f, s1, i+2, rowVals)
	}

	// ---------- Sheet 2: Vendor Tax Mapping (long format) ----------
	// Required Document/Valid From/Valid To sudah dipindah ke Vendor Master (melekat pada
	// dokumen yang diupload), jadi tidak lagi diulang di sini.
	s2 := "Vendor Tax"
	f.NewSheet(s2)
	h2 := []interface{}{"Registration No", "Vendor Name", "Vendor Tax Category",
		"Tax Object Category", "PPh Object Type", "Qualification / Condition",
		"PPh Rate", "PPh Category", "Kode Pajak BOQ",
		"PKS / Penawaran Document", "Nomor Surat", "Document Link"}
	writeRow(f, s2, 1, h2)
	rowIdx := 2
	for _, v := range vendors {
		// Index dokumen per mapping (Surat PKS / Surat Penawaran Harga per BOQ)
		docByMapping := map[int]VendorDocument{}
		for _, d := range v.Documents {
			if d.MappingID != nil {
				docByMapping[*d.MappingID] = d
			}
		}
		for _, m := range v.Mappings {
			docName, docNumber, docLink := "", "", ""
			if d, ok := docByMapping[m.ID]; ok {
				docName = d.DocType + " — " + d.FileName
				docNumber = d.DocNumber
				docLink = baseURL + "/api/files/" + d.StoredName
			}
			writeRow(f, s2, rowIdx, []interface{}{
				v.RegistrationNo, v.VendorName, m.TaxCategory,
				m.ObjectCategory, m.ObjectType, m.Qualification,
				fmtRate(m.Rate, m.RateNote), m.PphCategory, m.KodeBoq,
				docName, docNumber, docLink,
			})
			if docLink != "" {
				if cell, err := excelize.CoordinatesToCellName(len(h2), rowIdx); err == nil {
					f.SetCellHyperLink(s2, cell, docLink, "External")
					f.SetCellStyle(s2, cell, cell, linkStyle)
				}
			}
			rowIdx++
		}
	}

	// ---------- Sheet 3: Contact Person (long format) ----------
	s3 := "Contact Person"
	f.NewSheet(s3)
	h3 := []interface{}{"Registration No", "Vendor Name", "No", "Contact Name",
		"Contact Type", "Email", "Phone", "Phone 2", "Fax"}
	writeRow(f, s3, 1, h3)
	rowIdx3 := 2
	for _, v := range vendors {
		for ci, ct := range v.Contacts {
			writeRow(f, s3, rowIdx3, []interface{}{
				v.RegistrationNo, v.VendorName, ci + 1, ct.Name, ct.ContactType, v.Email, ct.Phone, ct.Phone2, v.Fax,
			})
			rowIdx3++
		}
	}

	// ---------- Sheet 4: Vendor Documents (long format, satu baris per dokumen diupload) ----------
	s4 := "Vendor Documents"
	f.NewSheet(s4)
	h4 := []interface{}{"Registration No", "Vendor Name", "Document Type", "Document Number", "File Name",
		"Kode Pajak BOQ",
		"Valid From / Issued", "Valid To", "Uploaded At", "File Link"}
	writeRow(f, s4, 1, h4)
	rowIdx4 := 2
	for _, v := range vendors {
		for _, d := range v.Documents {
			vf, vt := "", ""
			if d.ValidFrom != nil {
				vf = *d.ValidFrom
			}
			if d.ValidTo != nil {
				vt = *d.ValidTo
			}
			link := baseURL + "/api/files/" + d.StoredName
			writeRow(f, s4, rowIdx4, []interface{}{
				v.RegistrationNo, v.VendorName, d.DocType, d.DocNumber, d.FileName, d.KodeBoq, vf, vt, d.UploadedAt, link,
			})
			if cell, err := excelize.CoordinatesToCellName(len(h4), rowIdx4); err == nil {
				f.SetCellHyperLink(s4, cell, link, "External")
				f.SetCellStyle(s4, cell, cell, linkStyle)
			}
			rowIdx4++
		}
	}

	// Styling: header + lebar kolom (rentang dihitung dari jumlah kolom aktual tiap sheet)
	for _, sh := range []struct {
		name string
		cols int
	}{{s1, len(h1)}, {s2, len(h2)}, {s3, len(h3)}, {s4, len(h4)}} {
		lastCol, _ := excelize.ColumnNumberToName(sh.cols)
		f.SetRowStyle(sh.name, 1, 1, headerStyle)
		f.SetColWidth(sh.name, "A", lastCol, 22)
		f.SetPanes(sh.name, &excelize.Panes{Freeze: true, YSplit: 1, TopLeftCell: "A2", ActivePane: "bottomLeft"})
	}

	filename := fmt.Sprintf("vendor_registration_%s.xlsx", time.Now().Format("20060102_150405"))
	c.Header("Content-Disposition", `attachment; filename="`+filename+`"`)
	c.Header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	if err := f.Write(c.Writer); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
	}
}
