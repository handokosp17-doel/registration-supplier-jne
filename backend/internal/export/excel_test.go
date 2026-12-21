package export

import (
	"reflect"
	"testing"

	"github.com/xuri/excelize/v2"

	"backend/internal/model"
)

// Judul kolom tiap sheet sama persis dengan template-export-supplier.xlsx dari
// Procurement (versi 2026-12-17): Supplier ID di semua sheet, Ownership Data di
// sheet Dokumen. Beda yang disengaja: "Nomor Handphone" di contohnya tetap
// "Nomor Kontak" (standarisasi istilah UAT 2026-11-25), dan spasi berlebih di
// judul contohnya ("Nama Depan ", " Alamat Peruntukkan") dibuang.
func TestJudulEksporIkutTemplatProcurement(t *testing.T) {
	f := excelize.NewFile()
	defer f.Close()
	w := &workbook{file: f, baseURL: "https://portal.contoh"}

	v := model.Vendor{RegistrationNo: "REG-2026-00096", VendorCode: "V06108", VendorName: "PT XELARO KARSA SOLUSI"}
	v.PaymentMethod = "Bank Transfer"
	v.Contacts = []model.Contact{{FirstName: "Dodi", Phone: "08159541986", Department: "Sales & Commercial",
		JobTitle: "Staff/Officer", Email: "dodi@contoh.co.id"}}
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

	// Sheet Address: Alamat Utama dulu, lalu alamat tambahan.
	if rows, _ := f.GetRows("Address"); len(rows) != 3 || rows[1][3] != "Head Office" ||
		rows[2][3] != "Branch Office" || rows[2][11] != "Billing Office" {
		t.Errorf("sheet Address: %q", rows)
	}

	mau := map[string][]string{
		"Vendor Master": {"Nomor Registrasi", "Supplier ID", "Supplier Group", "Nama Supplier", "Business Relationship",
			"Tipe Supplier", "Kategori Bisnis", "Web", "Fax", "Email", "Payment Terms", "Metode Pembayaran",
			"Nama Sesuai NPWP", "NPWP 16 Digit/TIN", "NITKU", "Alamat NPWP", "Status PKP", "Aging Supplier",
			"Tanggal Registrasi Dibuat", "Tanggal Pengajuan Pertama", "Tanggal Pengajuan Terakhir", "Tanggal Disetujui"},
		"Address": {"Nomor Registrasi", "Supplier ID", "Nama Supplier", "Jenis Alamat", "Negara", "Provinsi",
			"Kota/Kabupaten", "Kecamatan", "Kelurahan/Desa", "Kode Pos", "Alamat Lengkap", "Alamat Peruntukkan"},
		"Contact Person": {"Nomor Registrasi", "Supplier ID", "Nama Supplier", "No", "Tipe Kontak", "Departemen",
			"Jabatan", "Nama Depan", "Nama Belakang", "Nomor Kontak 1", "Nomor Kontak 2", "Kontak Utama", "Email CP"},
		"Vendor Tax": {"Nomor Registrasi", "Supplier ID", "Nama Supplier", "No", "Subjek Pajak Supplier",
			"Jenis Transaksi Pajak", "Objek Pajak Supplier", "Kualifikasi/Kondisi Kontruksi", "Keterangan",
			"Sertifikat Khusus Pajak", "Kode Pajak dalam BOQ", "Tarif PPh", "Kategori PPh"},
		"Bank Account": {"Nomor Registrasi", "Supplier ID", "Nama Supplier", "No", "Negara Bank", "Bank Group",
			"Mata Uang", "Nama Pemilik Rekening", "Nomor Rekening Bank", "Swift Code", "Cabang Bank", "Nama Bank",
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
		if heading == "Cabang Bank" {
			branchCol = i
			break
		}
	}
	if branchCol < 0 || len(bankRows[1]) <= branchCol || bankRows[1][branchCol] != "Jakarta Selatan" {
		t.Errorf("Cabang Bank tidak ikut ke ekspor: %v", bankRows[1])
	}

	// Metode Pembayaran pindah ke Vendor Master; Departemen & Jabatan ikut.
	vm, _ := f.GetRows("Vendor Master")
	if vm[1][11] != "Bank Transfer" {
		t.Errorf("Metode Pembayaran di Vendor Master: %q", vm[1])
	}
	ct, _ := f.GetRows("Contact Person")
	if ct[1][5] != "Sales & Commercial" || ct[1][6] != "Staff/Officer" || ct[1][11] != "Ya" || ct[1][12] != "dodi@contoh.co.id" {
		t.Errorf("Contact Person: %q", ct[1])
	}
}
