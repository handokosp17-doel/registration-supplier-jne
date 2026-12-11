package export

import (
	"reflect"
	"testing"

	"github.com/xuri/excelize/v2"

	"backend/internal/model"
)

// Judul kolom tiap sheet sama persis dengan template-export-supplier.xlsx dari
// Procurement (2026-11-25): Supplier ID di semua sheet, Ownership Data di
// sheet Dokumen. Satu-satunya beda yang disengaja: "Nomor Handphone" di
// contohnya kini "Nomor Kontak" (standarisasi istilah, UAT yang sama).
func TestJudulEksporIkutTemplatProcurement(t *testing.T) {
	f := excelize.NewFile()
	defer f.Close()
	w := &workbook{file: f, baseURL: "https://portal.contoh"}

	v := model.Vendor{RegistrationNo: "REG-2026-00096", VendorCode: "V06108", VendorName: "PT XELARO KARSA SOLUSI"}
	v.Contacts = []model.Contact{{FirstName: "Dodi", Phone: "08159541986"}}
	v.AddressType = "Head Office"
	v.Addresses = []model.VendorAddress{{AddressType: "Branch Office", AddressPurpose: "Billing Office", City: "Bandung"}}
	v.Mappings = []model.TaxMapping{{TaxCategory: "Badan"}}
	v.BankAccounts = []model.BankAccount{{AccountNo: "5375677706", BankBranch: "Jakarta Selatan"}}
	v.Documents = []model.VendorDocument{
		{DocType: "NPWP"}, {DocType: "KTP"}, {DocType: "Buku Rekening / Rekening Koran"}, {DocType: "Surat PKS"},
	}
	vs := []model.Vendor{v}
	for _, tulis := range []func([]model.Vendor) error{
		w.writeVendorMaster, w.writeAddresses, w.writeContacts, w.writeTaxMapping, w.writeBankAccounts,
		w.writeDocuments,
	} {
		if err := tulis(vs); err != nil {
			t.Fatal(err)
		}
	}

	// Sheet Address: Alamat Utama dulu (ditandai), lalu alamat tambahan.
	if rows, _ := f.GetRows("Address"); len(rows) != 3 || rows[1][4] != "Head Office" ||
		rows[2][4] != "Branch Office" || rows[2][6] != "Billing Office" || rows[1][len(rows[1])-1] != "Ya" {
		t.Errorf("sheet Address: %q", rows)
	}

	mau := map[string][]string{
		"Vendor Master": {"Nomor Registrasi", "Supplier ID", "Supplier Group", "Nama Supplier", "Business Relationship",
			"Tipe Supplier", "Jenis Alamat", "Negara", "Provinsi", "Kota/Kabupaten", "Kecamatan", "Kelurahan/Desa",
			"Kode Pos", "Alamat Lengkap", "Fax", "Email", "Kategori Bisnis", "Web", "Payment Terms", "Nama Sesuai NPWP", "NPWP 16 Digit/TIN",
			"NITKU", "Alamat NPWP", "Status PKP", "Aging Supplier", "Tanggal Registrasi Dibuat",
			"Tanggal Pengajuan Pertama", "Tanggal Pengajuan Terakhir", "Tanggal Disetujui"},
		"Address": {"Nomor Registrasi", "Supplier ID", "Nama Supplier", "No", "Address Name", "Jenis Alamat",
			"Peruntukan Alamat", "Negara", "Provinsi", "Kota/Kabupaten", "Kecamatan", "Kelurahan/Desa",
			"Kode Pos", "Alamat Lengkap", "Alamat Utama"},
		"Contact Person": {"Nomor Registrasi", "Supplier ID", "Nama Supplier", "No", "Tipe Kontak", "Nama Depan",
			"Nama Belakang", "Nomor Kontak 1", "Nomor Kontak 2", "Email CP", "Kontak Utama"},
		"Vendor Tax": {"Nomor Registrasi", "Supplier ID", "Nama Supplier", "No", "Subjek Pajak Supplier",
			"Jenis Transaksi Pajak", "Objek Pajak Supplier", "Kualifikasi/Kondisi Kontruksi", "Keterangan",
			"Sertifikat Khusus Pajak", "Kode Pajak dalam BOQ", "Tarif PPh", "Kategori PPh"},
		"Bank Account": {"Nomor Registrasi", "Supplier ID", "Nama Supplier", "No", "Negara Bank", "Metode Pembayaran",
			"Bank Group", "Mata Uang", "Nama Pemilik Rekening", "Nomor Rekening Bank", "Swift Code", "Bank Branch", "Nama Bank",
			"Rekening Utama"},
		"Dokumen": {"Nomor Registrasi", "Ownership Data", "Supplier ID", "Nama Supplier", "No", "Jenis Dokumen",
			"Nomor Dokumen", "Nama Berkas", "Berlaku Dari", "Berlaku Sampai", "Tanggal Unggah", "Tautan Berkas"},
	}
	for sheet, judul := range mau {
		rows, err := f.GetRows(sheet)
		if err != nil || len(rows) < 2 {
			t.Fatalf("%s: tidak terbaca (%v)", sheet, err)
		}
		if !reflect.DeepEqual(rows[0], judul) {
			t.Errorf("%s:\n dapat %q\n mau   %q", sheet, rows[0], judul)
		}
		// Supplier ID terisi di setiap sheet.
		col := -1
		for i, h := range rows[0] {
			if h == KolomSupplierID {
				col = i
			}
		}
		if col < 0 || len(rows[1]) <= col || rows[1][col] != "V06108" {
			t.Errorf("%s: Supplier ID baris pertama tidak terisi", sheet)
		}
	}

	// Ownership Data mengikuti pembagian tim per jenis dokumen.
	rows, _ := f.GetRows("Dokumen")
	got := map[string]string{}
	for _, r := range rows[1:] {
		got[r[5]] = r[1]
	}
	for doc, tim := range map[string]string{
		"NPWP": "Tax", "KTP": "Procurement", "Buku Rekening / Rekening Koran": "Treasury", "Surat PKS": "Procurement",
	} {
		if got[doc] != tim {
			t.Errorf("Ownership %s = %q, mau %q", doc, got[doc], tim)
		}
	}

	bankRows, _ := f.GetRows("Bank Account")
	branchCol := -1
	for i, heading := range bankRows[0] {
		if heading == "Bank Branch" {
			branchCol = i
			break
		}
	}
	if branchCol < 0 || len(bankRows[1]) <= branchCol || bankRows[1][branchCol] != "Jakarta Selatan" {
		t.Errorf("Bank Branch tidak ikut ke ekspor: %v", bankRows[1])
	}
}
