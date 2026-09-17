package vendor

// Endpoint yang membuat & membaca registrasi.
//
//	Publik  : referensi PPh
//	Supplier: membuat registrasi baru
//	Staf    : membaca daftar registrasi

import (
	"database/sql"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"backend/internal/auth"
	"backend/internal/database"
	"backend/internal/httpx"
	"backend/internal/model"
	"backend/internal/workflow"
)

// GET /api/reference/special-provisions — Sertifikat Khusus yang bisa dipilih.
func GetSpecialProvisions(c *gin.Context) {
	list, err := SpecialProvisions(true)
	if err != nil {
		httpx.Internal(c, "vendor.GetSpecialProvisions", err)
		return
	}
	httpx.OK(c, list)
}

// GET /api/reference/pph — daftar datar; frontend yang membangun cascade-nya.
func GetPphReference(c *gin.Context) {
	// Hanya baris aktif. Yang dinonaktifkan superadmin tidak boleh lagi dipilih
	// supplier baru — tetapi barisnya tetap ada, karena registrasi lama
	// menunjuk id-nya dan harus tetap terbaca dengan tarif yang berlaku dulu.
	refs, err := PphReferences(true)
	if err != nil {
		httpx.Internal(c, "vendor.GetPphReference", err)
		return
	}
	httpx.OK(c, refs)
}

// POST /api/vendors — membuat registrasi milik supplier yang sedang login.
//
// Registrasi lahir dengan status "draft". Frontend mengunggah dokumen setelah
// ini, lalu memanggil /api/vendor/registrations/:id/submit — supaya reviewer
// tidak pernah menerima registrasi yang dokumennya belum lengkap.
//
// Satu akun boleh punya lebih dari satu registrasi.
//
// Sempat dibatasi satu, dengan alasan bahwa satu akun mewakili satu badan usaha,
// sehingga dua registrasi berarti dua data master untuk vendor yang sama.
// Dicabut kembali karena kenyataannya tidak begitu: ada yang mendaftarkan
// beberapa badan usaha dari satu akun, dan memaksa mereka membuat alamat email
// baru untuk tiap badan usaha memindahkan kerumitannya, bukan menghapusnya.
//
// Yang menjaga agar tidak ada data master kembar sekarang adalah Procurement,
// bukan aplikasi — seluruh registrasi masuk terlihat di dashboard internal.
func Create(c *gin.Context) {
	var in model.VendorInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid: "+err.Error())
		return
	}
	// Objek pajak wajib untuk supplier Indonesia, tetapi tidak untuk vendor
	// luar negeri: tabel referensi PPh hanya memuat objek pajak dalam negeri,
	// dan yang menentukan pemotongan bagi mereka adalah ada tidaknya Form DGT
	// dan SKD/COR — bukan objek pajak yang dipilih sendiri.
	if len(in.Mappings) == 0 && countryOr(in.Country) == DefaultCountry {
		httpx.BadRequest(c, "Minimal satu objek pajak wajib diisi")
		return
	}
	ensureSingleDefault(in.Mappings)

	tx, err := database.DB.Begin()
	if err != nil {
		httpx.Internal(c, "vendor.Create/begin", err)
		return
	}
	defer tx.Rollback()

	var ownerID any
	if uid := auth.VendorID(c); uid > 0 {
		ownerID = uid
	}

	// Registrasi yang diisikan tim internal lahir sudah tercatat, bukan draft.
	//
	// Tidak ada akun supplier di balik namanya, jadi tidak ada siapa pun yang
	// akan menekan "Kirim untuk Verifikasi" — dan memasukkannya ke antrean
	// berarti meminta tiga tim memeriksa data yang baru saja diketik rekannya
	// sendiri. Penandanya diisi supaya barisnya tetap bisa dibedakan dari
	// "approved" yang berarti tiga tim sudah mencentang; lihat catatan panjang
	// di staffdoc.go.
	internalBy := c.GetString(InternalOriginKey)
	statusAwal := workflow.StatusDraft
	if internalBy != "" {
		statusAwal = workflow.StatusApproved
	}

	var vendorID int
	err = tx.QueryRow(`INSERT INTO vendors
		(vendor_name, record_type, vendor_tax_category, address_type, address, country, province, city,
		 district, village, postal_code,
		 contact_name, contact_type, email, phone, mobile, fax, primary_contact,
		 npwp_name, npwp_address, npwp_16, npwp_nitku, pkp_status,
		 payment_method, bank_name, bank_account_name, bank_account_number, bank_currency, bank_country, bank_group,
		 owner_user_id, status, review_stage,
		 imported_by, imported_at, submitted_at, reviewed_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,0,
		        $33,
		        CASE WHEN $33 = '' THEN NULL ELSE now() END,
		        CASE WHEN $33 = '' THEN NULL ELSE now() END,
		        CASE WHEN $33 = '' THEN NULL ELSE now() END)
		RETURNING id`,
		in.VendorName, in.RecordType, in.VendorTaxCategory, in.AddressType, in.Address,
		countryOr(in.Country), in.Province, in.City, in.District, in.Village, in.PostalCode,
		in.ContactName, in.ContactType, in.Email,
		in.Phone, in.Mobile, in.Fax, in.PrimaryContact,
		in.NpwpName, in.NpwpAddress, in.Npwp16, in.NpwpNitku, in.PkpStatus,
		// Kolom bank sengaja dikosongkan di sini. Isinya disalin dari rekening
		// utama oleh syncPrimaryBankFromAccounts di bawah, supaya hanya ada satu
		// jalur yang menuliskannya dan keduanya tidak bisa berbeda.
		in.PaymentMethod, "", "", "", "", DefaultCountry, "",
		ownerID, statusAwal, internalBy,
	).Scan(&vendorID)
	if err != nil {
		httpx.Internal(c, "vendor.Create/insert", err)
		return
	}

	// Nomor registrasi internal — Vendor ID final tetap di-generate ERP nanti.
	registrationNo := fmt.Sprintf("REG-%s-%05d", time.Now().Format("2006"), vendorID)
	if _, err := tx.Exec(`UPDATE vendors SET registration_no = $1 WHERE id = $2`,
		registrationNo, vendorID); err != nil {
		httpx.Internal(c, "vendor.Create/regno", err)
		return
	}

	// ID mapping dikembalikan berurutan sesuai input, supaya form bisa mengunggah
	// dokumen per objek pajak (Surat PKS / Penawaran Harga per Kode BOQ).
	mappingIDs := make([]int, 0, len(in.Mappings))
	for _, m := range in.Mappings {
		// "Lain-lain" adalah jawaban yang jujur di tabel master dan tidak
		// berarti apa-apa di sebuah registrasi. Keterangannya dituntut di sini,
		// bukan hanya di formulir: registrasi juga masuk lewat input tim
		// internal, yang memakai formulir yang sama tetapi bukan validasinya.
		if err := requireNoteForOther(tx, m.PphReferenceID, m.Note); err != nil {
			httpx.BadRequest(c, err.Error())
			return
		}
		var mappingID int
		var provisionID any
		if m.SpecialProvisionID > 0 {
			provisionID = m.SpecialProvisionID
		}
		if err := tx.QueryRow(`INSERT INTO vendor_tax_mappings
			(vendor_id, pph_reference_id, kode_boq, is_default, special_provision_id, note)
			VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
			vendorID, m.PphReferenceID, m.KodeBoq, m.IsDefault, provisionID,
			strings.TrimSpace(m.Note)).Scan(&mappingID); err != nil {
			httpx.BadRequest(c, "Objek pajak tidak valid: "+err.Error())
			return
		}
		mappingIDs = append(mappingIDs, mappingID)
	}

	for i, ct := range in.Contacts {
		full := ContactFullName(ct.FirstName, ct.LastName)
		if full == "" && ct.Email == "" && ct.Phone == "" {
			continue // lewati kontak kosong
		}
		if _, err := tx.Exec(`INSERT INTO vendor_contacts
			(vendor_id, first_name, last_name, name, contact_type, email, phone, phone2, sort_order)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
			vendorID, ct.FirstName, ct.LastName, full,
			ct.ContactType, ct.Email, ct.Phone, ct.Phone2, i); err != nil {
			httpx.Internal(c, "vendor.Create/contacts", err)
			return
		}
	}

	// Rekening bank. Jumlahnya bebas; yang pertama menjadi rekening utama.
	//
	// Klien lama tidak mengirim bank_accounts sama sekali — rekeningnya ada di
	// kolom BankGroup/BankAccountNumber di badan permintaan. normalizeBankAccounts
	// menyatukan kedua bentuk itu supaya sisa kode hanya mengenal satu.
	accounts := normalizeBankAccounts(in)
	bankAccountIDs := make([]int, 0, len(accounts))
	for i, b := range accounts {
		var accountID int
		if err := tx.QueryRow(`INSERT INTO vendor_bank_accounts
			(vendor_id, bank_group, bank_code3, bank_name, bank_account_name,
			 bank_account_number, bank_currency, bank_country, sort_order)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
			vendorID, b.BankGroup, b.Code3, BankDisplayName(b.Code3, b.AccountNo),
			b.AccountName, b.AccountNo, b.Currency, countryOr(b.Country), i,
		).Scan(&accountID); err != nil {
			httpx.Internal(c, "vendor.Create/bank", err)
			return
		}
		bankAccountIDs = append(bankAccountIDs, accountID)
	}
	if err := syncPrimaryBankFromAccounts(tx, vendorID); err != nil {
		httpx.Internal(c, "vendor.Create/bank-sync", err)
		return
	}

	// Vendor Tax Category diturunkan dari objek pajak yang dipilih —
	// bisa lebih dari satu, mis. "Badan, Supplier Khusus".
	if _, err := tx.Exec(`UPDATE vendors SET vendor_tax_category = (
			SELECT COALESCE(string_agg(DISTINCT r.tax_category, ', '), '')
			FROM vendor_tax_mappings m
			JOIN pph_reference r ON r.id = m.pph_reference_id
			WHERE m.vendor_id = $1)
		WHERE id = $1`, vendorID); err != nil {
		httpx.Internal(c, "vendor.Create/taxcategory", err)
		return
	}

	if err := tx.Commit(); err != nil {
		httpx.Internal(c, "vendor.Create/commit", err)
		return
	}

	httpx.Created(c, gin.H{
		"id":              vendorID,
		"registration_no": registrationNo,
		"mapping_ids":     mappingIDs,
		// Dikembalikan supaya form bisa mengunggah buku rekening tiap rekening
		// tepat setelah registrasi dibuat, sama seperti mapping_ids.
		"bank_account_ids": bankAccountIDs,
	})
}

// countryOr memberi nilai bawaan untuk kolom negara.
//
// Registrasi yang dikirim klien lama tidak memuat kolom ini sama sekali.
// Mengosongkannya membuat mereka tampak "tanpa negara" di export dan di
// halaman verifikasi, padahal semuanya memang supplier Indonesia.
func countryOr(code string) string {
	if strings.TrimSpace(code) == "" {
		return DefaultCountry
	}
	return strings.ToUpper(strings.TrimSpace(code))
}

// normalizeBankAccounts mengubah dua bentuk kiriman menjadi satu daftar.
//
// Rekening tanpa nomor dibuang: baris kosong yang tersimpan akan muncul di
// panel verifikasi sebagai rekening yang tidak bisa diperiksa siapa pun.
func normalizeBankAccounts(in model.VendorInput) []model.BankAccountInput {
	list := in.BankAccounts
	if len(list) == 0 && strings.TrimSpace(in.BankAccountNumber) != "" {
		list = []model.BankAccountInput{{
			BankGroup:   in.BankGroup,
			Code3:       in.BankName, // klien lama mengirim "BCA_54321"; dipotong di bawah
			AccountName: in.BankAccountName,
			AccountNo:   in.BankAccountNumber,
			Currency:    in.BankCurrency,
			Country:     in.BankCountry,
		}}
		if before, _, found := strings.Cut(list[0].Code3, "_"); found {
			list[0].Code3 = before
		}
	}

	out := make([]model.BankAccountInput, 0, len(list))
	for _, b := range list {
		if strings.TrimSpace(b.AccountNo) == "" {
			continue
		}
		out = append(out, b)
	}
	return out
}

// ensureSingleDefault memastikan tepat satu objek pajak ditandai default.
func ensureSingleDefault(mappings []model.TaxMappingInput) {
	found := false
	for i := range mappings {
		if !mappings[i].IsDefault {
			continue
		}
		if found {
			mappings[i].IsDefault = false
			continue
		}
		found = true
	}
	if !found && len(mappings) > 0 {
		mappings[0].IsDefault = true
	}
}

// GET /api/vendors — daftar registrasi untuk staf.
//
// Setiap baris dilengkapi posisi tiap tim verifikator (sudah/belum, dan siapa
// yang menyelesaikan), supaya dashboard bisa menampilkannya tanpa memanggil
// endpoint lain per registrasi.
//
// Query opsional:
//
//	?status=submitted   filter berdasarkan status registrasi
//	?queue=me           hanya yang bagian role saya belum selesai
//	?team=tax           hanya yang bagian tim tersebut belum selesai
func List(c *gin.Context) {
	vendors, err := LoadAll()
	if err != nil {
		httpx.Internal(c, "vendor.List", err)
		return
	}
	if err := AttachTeamStatus(vendors); err != nil {
		httpx.Internal(c, "vendor.List/teams", err)
		return
	}
	if err := AttachEditRequestStatus(vendors); err != nil {
		httpx.Internal(c, "vendor.List/editRequests", err)
		return
	}

	status := c.Query("status")

	// queue=me adalah pintasan untuk team=<role saya>.
	team := strings.ToLower(strings.TrimSpace(c.Query("team")))
	if c.Query("queue") == "me" {
		team = auth.Role(c)
	}
	if status == "" && team == "" {
		httpx.OK(c, vendors)
		return
	}

	filtered := []model.Vendor{}
	for _, v := range vendors {
		if status != "" && v.Status != status {
			continue
		}
		if team != "" && !waitingForTeam(v, team) {
			continue
		}
		filtered = append(filtered, v)
	}
	httpx.OK(c, filtered)
}

// waitingForTeam menjawab apakah registrasi ini masih menunggu tim tertentu:
// berstatus submitted dan bagian tim itu belum diselesaikan.
func waitingForTeam(v model.Vendor, role string) bool {
	if v.Status != workflow.StatusSubmitted {
		return false
	}
	for _, t := range v.Teams {
		if t.Role == role {
			return !t.Done
		}
	}
	return false
}

// Catatan: handler Update dan Delete sudah dihapus bersama endpoint-nya.
// Staf hanya membaca dan memverifikasi — data registrasi adalah pernyataan
// supplier, dan perbaikannya dilakukan supplier sendiri lewat alur penolakan
// supaya jejak verifikasinya tetap utuh.

// pathID membaca dan memvalidasi :id dari URL.
func pathID(c *gin.Context) (int, bool) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		httpx.BadRequest(c, "ID registrasi tidak valid")
		return 0, false
	}
	return id, true
}

// requireNoteForOther menolak objek pajak "Lain-lain" yang tidak dijelaskan.
//
// Jenis objeknya dibaca dari tabel referensi, bukan dipercayakan ke kiriman:
// yang dikirim klien hanyalah id barisnya, dan id itu memang satu-satunya yang
// menentukan objek pajaknya.
func requireNoteForOther(tx *sql.Tx, referenceID int, note string) error {
	var objectCategory, objectType, qualification string
	err := tx.QueryRow(
		`SELECT object_category, object_type, qualification FROM pph_reference WHERE id = $1`,
		referenceID).Scan(&objectCategory, &objectType, &qualification)
	if errors.Is(err, sql.ErrNoRows) {
		return errors.New("Objek pajak yang dipilih tidak ada di daftar")
	}
	if err != nil {
		return errors.New("Gagal membaca daftar objek pajak")
	}
	if RequiresNote(objectCategory, objectType, qualification) && strings.TrimSpace(note) == "" {
		return errors.New("Objek pajak yang bersifat lain-lain wajib diberi keterangan — " +
			"tuliskan biaya apa yang sebenarnya dimaksud")
	}
	return nil
}
