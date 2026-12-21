package importer

// Dua endpoint: pratinjau, lalu jalankan.
//
// Pratinjau tidak menyentuh database sama sekali. Ia menjawab satu pertanyaan —
// "kalau saya tekan Jalankan, apa yang akan terjadi?" — dan jawabannya berupa
// jumlah baris sah, jumlah bermasalah, dan alasannya per baris.
//
// Berkasnya diunggah dua kali, sekali untuk tiap endpoint, dan itu disengaja:
// menyimpan hasil pratinjau di server berarti menyimpan keadaan yang harus
// dibersihkan, kedaluwarsa, dan dijaga agar tidak terbaca orang lain. Yang
// dijaga cukup satu hal — bahwa berkas yang dijalankan sama dengan yang
// dipratinjau — dan itu dijaga oleh sidik jari sha256 isinya.

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"backend/internal/auth"
	"backend/internal/database"
	"backend/internal/httpx"
	"backend/internal/vendor"
	"backend/internal/workflow"
)

// maxUploadBytes membatasi ukuran berkas. 10 MB sudah memuat puluhan ribu baris
// vendor; yang lebih besar dari itu hampir pasti berkas yang salah.
const maxUploadBytes = 10 << 20

// CanImport: sama dengan yang boleh menetapkan masa berlaku & hubungan bisnis.
// Ketiganya keputusan atas master data vendor, bukan pemeriksaan isinya.
func CanImport(role string) bool { return workflow.Can(role, workflow.PermInternalCreate) }

// Preview — POST /api/import/preview (multipart, field "file")
func Preview(c *gin.Context) {
	f, res, ok := bacaDanPeriksa(c)
	if !ok {
		return
	}

	// Baris dipotong supaya jawabannya tidak menjadi berkas kedua. Yang
	// dikirim penuh adalah yang BERMASALAH — itu yang harus dibaca satu per
	// satu; yang sah cukup diketahui jumlahnya.
	httpx.OK(c, gin.H{
		"digest":  f.Digest,
		"total":   len(res.Rows),
		"valid":   res.Valid(),
		"invalid": res.Invalid(),
		"orphans": res.Orphans,
		"issues":  masalah(res),
		"sample":  contoh(res),
	})
}

// Commit — POST /api/import/commit (multipart: "file" + "digest")
//
// Jawabannya BUKAN satu objek JSON, melainkan aliran baris JSON (NDJSON) yang
// dikirim selagi berkasnya diproses: satu baris per vendor, lalu satu baris
// ringkasan. Berkas lima ratus vendor butuh waktu, dan layar yang hanya
// berputar selama itu tidak memberi tahu apa pun — termasuk saat ia berhenti
// karena baris ke-317 bermasalah.
//
// Yang lolos MASUK, yang gagal dikembalikan. Menolak seluruh berkas karena satu
// baris bermasalah berarti empat ratus sembilan puluh sembilan vendor yang sudah
// benar ikut menunggu satu sel yang salah ketik — dan yang memperbaikinya harus
// mengunggah ulang semuanya, lalu menunggu seluruhnya diproses lagi.
//
// Yang gagal tidak hilang: barisnya disebut satu per satu di layar, dan bisa
// diunduh sebagai berkas tersendiri lengkap dengan kolom Kesalahan untuk
// diperbaiki lalu diunggah lagi. Mengunggahnya ulang aman — yang sudah masuk
// tertahan oleh pemeriksaan NPWP & Vendor ID, bukan oleh nasib baik.
//
// Yang masuk tetap dalam SATU transaksi. "Sebagian boleh masuk" adalah keputusan
// tentang baris yang bermasalah, bukan izin bagi setengah vendor tersimpan tanpa
// rekeningnya karena sambungan database putus di tengah.
func Commit(c *gin.Context) {
	f, res, ok := bacaDanPeriksa(c)
	if !ok {
		return
	}

	if d := strings.TrimSpace(c.PostForm("digest")); d != f.Digest {
		httpx.Conflict(c, "Berkasnya berbeda dengan yang dipratinjau. Ulangi pratinjau lebih dulu.")
		return
	}
	if len(res.Rows) == 0 {
		httpx.BadRequest(c, "Berkasnya tidak memuat satu baris vendor pun.")
		return
	}

	// Sejak jawabannya mengalir, status HTTP harus ditetapkan sebelum baris
	// pertama terkirim — dan setelah itu tidak bisa diubah lagi. Karena itu
	// kegagalan pun dijawab 200 dengan baris ringkasan yang berkata gagal;
	// yang membaca aliran ini membaca isinya, bukan kodenya.
	tulis := aliran(c)

	if res.Valid() == 0 {
		// Tidak ada yang bisa disimpan sama sekali. Keluhannya tetap dikirim
		// satu per satu supaya layarnya sama bentuknya dengan impor yang
		// sebagian berhasil.
		for _, r := range res.Rows {
			tulis(gin.H{"type": "row", "line": r.Line, "key": r.Key,
				"name": r.Data["Vendor Name"], "ok": false, "errors": r.Errors})
		}
		tulis(gin.H{"type": "done", "ok": false, "imported": 0,
			"total": len(res.Rows), "failed": res.Invalid(), "orphans": res.Orphans,
			"message": gagalMessage(res)})
		return
	}

	staf := auth.Username(c)

	// Satu transaksi untuk seluruh berkas.
	tx, err := database.DB.Begin()
	if err != nil {
		tulis(gin.H{"type": "done", "ok": false, "message": "Gagal memulai penyimpanan."})
		log.Printf("importer.Commit/begin: %v", err)
		return
	}
	defer func() { _ = tx.Rollback() }()

	// Akun suppliernya dibuatkan setelah commit, jadi daftarnya dikumpulkan
	// dulu. Selama transaksi belum berhasil, vendor-vendor ini belum ada.
	type akun struct {
		id    int
		email string
		nama  string
	}
	akunBaru := []akun{}

	for _, row := range res.Rows {
		// Baris bermasalah dilewati, bukan menggagalkan yang lain. Keluhannya
		// tetap dikirim ke layar supaya ia tampil berurutan bersama yang lolos.
		if !row.OK() {
			tulis(gin.H{"type": "row", "line": row.Line, "key": row.Key,
				"name": row.Data["Vendor Name"], "ok": false, "errors": row.Errors})
			continue
		}

		id, err := simpanVendor(tx, row, staf)
		if err != nil {
			// Kegagalan DATABASE berbeda dari baris yang salah isi: yang ini
			// berarti transaksinya sudah tidak bisa dipercaya, dan melanjutkan
			// di atasnya akan menghasilkan separuh vendor tanpa rekeningnya.
			tulis(gin.H{"type": "row", "line": row.Line, "key": row.Key,
				"name": row.Data["Vendor Name"], "ok": false,
				"errors": []string{"Gagal disimpan: " + err.Error()}})
			tulis(gin.H{"type": "done", "ok": false, "imported": 0, "total": len(res.Rows),
				"failed": res.Invalid() + 1,
				"message": fmt.Sprintf(
					"Impor dibatalkan: vendor #%d gagal disimpan. Tidak ada satu pun vendor yang masuk.",
					row.Line)})
			log.Printf("importer.Commit/simpan vendor #%d: %v", row.Line, err)
			return
		}
		akunBaru = append(akunBaru, akun{id, row.Data["Email"], row.Data["Vendor Name"]})
		tulis(gin.H{"type": "row", "line": row.Line, "key": row.Key,
			"name": row.Data["Vendor Name"], "ok": true, "errors": []string{}})
	}

	if err := tx.Commit(); err != nil {
		tulis(gin.H{"type": "done", "ok": false, "imported": 0,
			"message": "Impor dibatalkan: penyimpanan gagal diselesaikan."})
		log.Printf("importer.Commit: %v", err)
		return
	}

	// Setiap vendor yang masuk lewat impor tetap berhak melihat datanya
	// sendiri, dan satu-satunya alamat yang kita punya adalah yang ada di
	// berkasnya. Akun dibuatkan dari situ, passwordnya dikirim ke sana.
	//
	// Kegagalannya tidak membatalkan impor: barisnya sudah tersimpan dan sah,
	// dan akun yang belum terbentuk masih bisa dibuatkan belakangan.
	dibuat, diberitahu := 0, 0
	for _, a := range akunBaru {
		// Diimpor tim internal (Procurement): bagian Procurement tidak perlu
		// diverifikasi lagi (lihat vendor/internalapprove.go).
		if v, err := vendor.LoadByID(a.id); err == nil {
			vendor.AutoApproveInternal(v)
		}
		hasil := vendor.LinkAccount(a.id, a.email, a.nama)
		switch {
		case hasil.Created:
			dibuat++
		case hasil.Notified:
			diberitahu++
		}
		tulis(gin.H{"type": "account", "name": a.nama, "email": hasil.Email,
			"created": hasil.Created, "notified": hasil.Notified, "reason": hasil.Reason})
	}

	tulis(gin.H{"type": "done", "ok": true, "imported": len(akunBaru), "total": len(res.Rows),
		"failed": res.Invalid(), "orphans": res.Orphans,
		"accounts_created": dibuat, "accounts_notified": diberitahu,
		"message": masukMessage(len(akunBaru), res.Invalid(), dibuat, diberitahu)})
}

// aliran menyiapkan jawaban NDJSON dan mengembalikan penulis satu baris.
//
// Tiap baris disiram (flush) begitu ditulis. Tanpa itu, seluruhnya menumpuk di
// penyangga dan sampai sekaligus di akhir — yaitu persis keadaan yang hendak
// dihindari: layar yang diam selama satu menit lalu tiba-tiba selesai.
func aliran(c *gin.Context) func(gin.H) {
	c.Header("Content-Type", "application/x-ndjson")
	c.Header("Cache-Control", "no-cache")
	// Proxy yang menyangga jawaban akan membatalkan gunanya mengalirkan ini.
	c.Header("X-Accel-Buffering", "no")
	c.Status(http.StatusOK)

	enc := json.NewEncoder(c.Writer)
	return func(baris gin.H) {
		if err := enc.Encode(baris); err != nil {
			return
		}
		c.Writer.Flush()
	}
}

// masukMessage merangkum hasil impor dalam satu kalimat yang menyebut keempat
// angka yang benar-benar ditanyakan orang: berapa masuk, berapa gagal, berapa
// akun baru, dan berapa supplier yang diberi kabar.
func masukMessage(masuk, gagal, dibuat, diberitahu int) string {
	pesan := fmt.Sprintf("%d vendor masuk", masuk)
	if gagal > 0 {
		pesan += fmt.Sprintf(", %d baris dilewati karena bermasalah", gagal)
	}
	switch {
	case dibuat > 0 && diberitahu > 0:
		pesan += fmt.Sprintf(". %d akun vendor dibuatkan (passwordnya dikirim ke emailnya), "+
			"total %d vendor ter-email", dibuat, dibuat+diberitahu)
	case dibuat > 0:
		pesan += fmt.Sprintf(". %d akun vendor dibuatkan, passwordnya dikirim ke email masing-masing", dibuat)
	case diberitahu > 0:
		pesan += fmt.Sprintf(". %d vendor ter-email (akunnya sudah ada sebelumnya, jadi tidak dibuatkan baru)", diberitahu)
	default:
		pesan += ". Tidak ada akun yang dibuatkan — periksa kolom Email"
	}
	if gagal > 0 {
		pesan += ". Unduh file vendor yang gagal, perbaiki di Excel, lalu unggah lagi"
	}
	return pesan + "."
}

func gagalMessage(res Result) string {
	if res.Invalid() > 0 {
		return fmt.Sprintf(
			"Tidak ada satu pun dari %d baris yang bisa masuk — semuanya bermasalah. "+
				"Unduh file vendor yang gagal, perbaiki di Excel, lalu unggah lagi.",
			len(res.Rows))
	}
	return fmt.Sprintf(
		"Impor dibatalkan: %d baris di sheet lain menunjuk vendor yang tidak ada di sheet %s.",
		len(res.Orphans), SheetVendor)
}

// Failures — POST /api/import/failures (multipart, field "file")
//
// Mengembalikan berkas .xlsx berisi baris yang gagal. Berkasnya diunggah lagi,
// bukan disimpan di server setelah pratinjau: menyimpan hasil pemeriksaan
// berarti menyimpan keadaan yang harus dibersihkan, kedaluwarsa, dan dijaga
// agar tidak terbaca orang lain — alasan yang sama yang membuat pratinjau dan
// commit masing-masing membaca berkasnya sendiri.
func Failures(c *gin.Context) {
	f, res, ok := bacaDanPeriksa(c)
	if !ok {
		return
	}
	if res.Invalid() == 0 {
		httpx.BadRequest(c, "Tidak ada baris yang gagal pada berkas ini.")
		return
	}

	buf, err := BuildFailureWorkbook(f, res)
	if err != nil {
		httpx.Internal(c, "importer.Failures", err)
		return
	}

	c.Header("Content-Disposition", `attachment; filename="`+NamaBerkasGagal(res.Invalid())+`"`)
	c.Data(http.StatusOK,
		"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buf)
}

// Template — GET /api/import/template
//
// Berkas kosong berisi keempat sheet data, judul kolom yang benar, satu baris contoh,
// dan sheet Petunjuk yang menyebut tiap kolom: wajib atau tidak, formatnya, dan
// pilihannya. Jawaban atas "kolomnya diisi apa?" yang sebelumnya hanya bisa
// didapat dengan mengekspor vendor yang sudah ada — cara yang tidak bekerja
// sebelum ada vendor pertama, dan tetap tidak menyebut kolom mana yang wajib.
func Template(c *gin.Context) {
	if !CanImport(auth.Role(c)) {
		httpx.Forbidden(c, "Hanya tim Procurement yang boleh mengimpor master data vendor.")
		return
	}

	buf, err := BuildTemplate()
	if err != nil {
		httpx.Internal(c, "importer.Template", err)
		return
	}

	c.Header("Content-Disposition", `attachment; filename="templat-impor-vendor.xlsx"`)
	c.Data(http.StatusOK,
		"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buf)
}

// ---------- Pembantu ----------

func bacaDanPeriksa(c *gin.Context) (*File, Result, bool) {
	if !CanImport(auth.Role(c)) {
		httpx.Forbidden(c, "Hanya tim Procurement yang boleh mengimpor master data vendor.")
		return nil, Result{}, false
	}

	fh, err := c.FormFile("file")
	if err != nil {
		httpx.BadRequest(c, "Berkas belum dipilih.")
		return nil, Result{}, false
	}
	if fh.Size > maxUploadBytes {
		httpx.BadRequest(c, "Berkas terlalu besar (maksimal 10 MB).")
		return nil, Result{}, false
	}

	src, err := fh.Open()
	if err != nil {
		httpx.Internal(c, "importer/open", err)
		return nil, Result{}, false
	}
	defer src.Close()

	f, err := Read(src)
	if err != nil {
		httpx.BadRequest(c, err.Error())
		return nil, Result{}, false
	}

	ref, err := bacaReferensi()
	if err != nil {
		httpx.Internal(c, "importer/referensi", err)
		return nil, Result{}, false
	}

	return f, Check(f, ref), true
}

// bacaReferensi memuat tabel acuan yang dipakai pemeriksaan: nomor yang sudah
// terpakai, dan seluruh objek pajak yang masih aktif.
//
// Hanya objek pajak yang aktif. Yang sudah dinonaktifkan superadmin tidak lagi
// ditawarkan di formulir, dan membiarkannya masuk lewat berkas berarti jalur
// impor menghidupkan kembali baris yang sengaja dimatikan.
func bacaReferensi() (Reference, error) {
	npwp, err := nomorTerpakai(`
		SELECT upper(trim(npwp_16)), vendor_name FROM vendors WHERE trim(npwp_16) <> ''`)
	if err != nil {
		return Reference{}, err
	}
	kode, err := nomorTerpakai(`
		SELECT upper(trim(vendor_code)), vendor_name FROM vendors WHERE trim(vendor_code) <> ''`)
	if err != nil {
		return Reference{}, err
	}
	pph, err := vendor.PphReferences(true)
	if err != nil {
		return Reference{}, err
	}
	kategori, err := kategoriKhusus()
	if err != nil {
		return Reference{}, err
	}
	pilihan, err := BacaPilihan()
	if err != nil {
		return Reference{}, err
	}
	// Hanya yang aktif, dengan alasan yang sama dengan objek pajak di atas.
	sertifikat, err := vendor.SpecialProvisions(true)
	if err != nil {
		return Reference{}, err
	}
	return Reference{Pph: pph, Npwp: npwp, VendorID: kode, KategoriPph: kategori,
		Pilihan: pilihan, Sertifikat: sertifikat}, nil
}

// kategoriKhusus = kategori PPh dari ketentuan khusus, yang juga sah dipakai
// sebagai kategori khusus sebuah objek pajak.
func kategoriKhusus() ([]string, error) {
	rows, err := database.DB.Query(`
		SELECT DISTINCT pph_category FROM special_provisions WHERE trim(pph_category) <> ''`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var k string
		if err := rows.Scan(&k); err != nil {
			return nil, err
		}
		out = append(out, k)
	}
	return out, rows.Err()
}

// nomorTerpakai menjalankan query "nomor → nama vendor" dan memetakan hasilnya.
//
// Query-nya ditulis utuh oleh pemanggil, bukan dirangkai dari nama kolom:
// Postgres tidak menerima nama kolom sebagai parameter, dan satu-satunya cara
// menuliskannya tanpa merangkai string adalah menuliskan kedua query itu
// apa adanya. Keduanya juga jadi bisa diurai pemeriksa SQL seperti query lain.
func nomorTerpakai(query string) (map[string]string, error) {
	rows, err := database.DB.Query(query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := map[string]string{}
	for rows.Next() {
		var nomor, nama string
		if err := rows.Scan(&nomor, &nama); err != nil {
			return nil, err
		}
		out[nomor] = nama
	}
	return out, rows.Err()
}

// dbTx = bagian *sql.Tx yang dipakai simpanVendor. Antarmuka, bukan tipe
// konkret, supaya fungsinya bisa diuji tanpa database sungguhan.
type dbTx interface {
	Exec(query string, args ...any) (sql.Result, error)
	QueryRow(query string, args ...any) *sql.Row
}

// simpanVendor menuliskan satu baris beserta rekening dan objek pajaknya, lalu
// mengembalikan id vendornya.
//
// Statusnya "submitted", bukan "approved": yang mengetik bukan yang memeriksa,
// dan itu berlaku sama apakah datanya diketik satu per satu atau datang dalam
// berkas. Vendor impor lewat antrean verifikasi paralel yang sama; imported_by
// hanya menerangkan dari mana datanya berasal, bukan bahwa ia sudah diperiksa.
func simpanVendor(tx dbTx, row Row, staf string) (int, error) {
	d := row.Data

	// Kolom bank & kontak di tabel vendors adalah salinan rekening/kontak
	// pertama. Salinan itu dipakai staging ke ERP dan sheet Vendor Master, jadi
	// ia harus terisi sejak baris ini lahir — bukan menunggu ada yang
	// menyentuhnya lewat alur perbaikan.
	var utama map[string]string
	if len(row.Banks) > 0 {
		utama = row.Banks[0]
	} else {
		// Sheet Bank Account boleh tidak ada; kolom bank di sheet Vendor Master
		// tetap dibaca supaya berkas satu-sheet pun tetap membawa rekeningnya.
		utama = map[string]string{
			"Bank Group": d["Bank Group"], "Bank Name": d["Bank Name"],
			"Bank Account Name": d["Bank Account Name"], "Bank Account Number": d["Bank Account Number"],
			"Bank Currency": d["Bank Currency"], "Bank Country": d["Bank Country"],
		}
	}

	// Nama Bank selalu dirakit sistem dari singkatan bank dan nomor rekening,
	// sama dengan formulir. Isian kolom Nama Bank di berkas tidak dipakai bila
	// banknya dikenali — templat memang meminta kolom itu diabaikan.
	namaBank := func(b map[string]string) string {
		if k := b[kolomKode3]; k != "" {
			return vendor.BankDisplayName(k, b["Bank Account Number"])
		}
		return b["Bank Name"]
	}

	// Payment Terms: kolom templat yang boleh kosong. Kosong berarti default
	// (D030); isian yang salah sudah ditolak validate.go.
	paymentTerms, ok := vendor.PaymentTermsOrDefault(d[KolomPaymentTerms])
	if !ok {
		paymentTerms = vendor.DefaultPaymentTerms
	}

	var id int
	err := tx.QueryRow(`
		INSERT INTO vendors (
			vendor_name, record_type, vendor_tax_category,
			address_type, address, country, province, city, district, village, postal_code,
			contact_name, contact_type, email, phone,
			business_category, web_url,
			npwp_name, npwp_address, npwp_16, npwp_nitku, pkp_status,
			payment_method, bank_group, bank_name, bank_account_name, bank_account_number,
			bank_currency, bank_country,
			vendor_code, vendor_group, business_relationship,
			business_unit, sales_tax_group, payment_terms, pay_group,
			-- reviewed_at sengaja NULL: belum ada satu pun tim yang memutuskan.
			-- Isinya menunggu verifikasi, sama seperti registrasi mana pun.
			status, submitted_at, imported_by, imported_at,
			address_purpose
		) VALUES (
			$1,$2,$3,
			$4,$5,$6,$7,$8,$9,$10,$11,
			$12,$13,$14,$15,
			$16,$17,
			$18,$19,$20,$21,$22,
			$23,$24,$25,$26,$27,
			$28,$29,
			$30,$31,$32,
			$33,$34,$35,$36,
			$37, now(), $38, now(),
			$39
		) RETURNING id`,
		d["Vendor Name"], d["Record Type"], d["Vendor Tax Category"],
		d["Address Type"], d["Address"], countryOr(d["Country"]), d["Province"], d["City"],
		d["District"], d["Village"], d["Postal Code"],
		d["Contact Name"], d["Contact Type"], d["Email"], d["Phone"],
		d["Business Category"], d["Web"],
		d["NPWP Name"], d["NPWP Address"], d["NPWP 16 / TIN"], d["NITKU"], d["PKP Status"],
		d["Payment Method"], utama["Bank Group"], namaBank(utama),
		utama["Bank Account Name"], utama["Bank Account Number"],
		currencyOr(utama["Bank Currency"]), countryOr(utama["Bank Country"]),
		d["Vendor ID"], d["Vendor Group"], d["Business Relationship"],
		d["Business Unit / Operating Unit"], d["Sales Tax Group"], paymentTerms, d["Pay Group"],
		// Masuk antrean verifikasi, bukan langsung disetujui — yang mengetik
		// bukan yang memeriksa, apa pun jalur masuknya.
		workflow.StatusSubmitted, staf,
		strings.TrimSpace(d["Address Purpose"]),
	).Scan(&id)
	if err != nil {
		return 0, err
	}

	// Nomor registrasinya dibuat sistem, bukan diambil dari berkas.
	//
	// Kolom kunci di berkas hanya menghubungkan sheet satu dengan lainnya;
	// isinya milik berkas itu, bukan milik sistem ini. Nomor yang datang dari
	// luar berarti dua vendor bisa lahir dengan nomor yang sama karena dua orang
	// menyunting dua berkas — dan nomor itulah yang dipakai memanggil sebuah
	// registrasi di email, di dashboard, dan di percakapan dengan suppliernya.
	if _, err := tx.Exec(`UPDATE vendors SET registration_no = $1 WHERE id = $2`,
		vendor.RegistrationNo(id), id); err != nil {
		return 0, err
	}

	// Contact person: dari sheet Contact Person bila ada, kalau tidak dari
	// kolom kontak di sheet Vendor Master.
	//
	// Keduanya, bukan salah satu saja, karena berkas yang beredar ada dua macam:
	// hasil Export penuh yang memuat sheetnya, dan berkas satu-sheet yang
	// diketik dari nol. Formulir sendiri membolehkan kontak lebih dari satu,
	// jadi jalur ini pun harus bisa membawanya.
	kontak := row.Contacts
	if len(kontak) == 0 && strings.TrimSpace(d["Contact Name"]) != "" {
		kontak = []map[string]string{{
			"First Name": d["Contact Name"], "Contact Type": d["Contact Type"],
			"Email": d["Email"], "Phone": d["Phone"],
		}}
	}
	for i, ct := range kontak {
		// Nama lengkapnya DIHITUNG, tidak diambil dari kolom "Contact Name" di
		// sheet: kolom itu turunan, dan menyalinnya apa adanya membuat nama
		// depan "Budi" berpasangan dengan nama lengkap "Agus" pada berkas yang
		// disunting sebagian.
		penuh := vendor.ContactFullName(ct["First Name"], ct["Last Name"])
		if penuh == "" {
			continue
		}
		if _, err := tx.Exec(`
			INSERT INTO vendor_contacts
				(vendor_id, name, first_name, last_name, contact_type, email, phone, phone2, sort_order,
				 department, job_title)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
			id, penuh, strings.TrimSpace(ct["First Name"]), strings.TrimSpace(ct["Last Name"]),
			ct["Contact Type"], emailKontak(ct, d), ct["Phone"], ct["Phone 2"], i,
			strings.TrimSpace(ct["Department"]), strings.TrimSpace(ct["Job Title"])); err != nil {
			return 0, err
		}
	}

	// Alamat kedua dan seterusnya dari sheet Address. Alamat utamanya sudah
	// tersimpan di kolom vendors di atas (lengkapiDariAnak menyalinnya ke sana),
	// sama dengan formulir: vendor_addresses hanya memuat alamat tambahan.
	for i := 1; i < len(row.Addresses); i++ {
		a := row.Addresses[i]
		if _, err := tx.Exec(`
			INSERT INTO vendor_addresses
				(vendor_id, address_type, address_purpose, country, province, city, district, village,
				 postal_code, address, sort_order)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
			id, a["Address Type"], strings.TrimSpace(a["Address Purpose"]), countryOr(a["Country"]),
			a["Province"], a["City"], a["District"], a["Village"], a["Postal Code"], a["Address"], i-1); err != nil {
			return 0, err
		}
	}

	for i, b := range rekeningOf(row) {
		if _, err := tx.Exec(`
			INSERT INTO vendor_bank_accounts
				(vendor_id, bank_group, bank_code3, bank_name, bank_account_name, bank_account_number,
				 bank_currency, bank_country, sort_order, bank_swift_code, bank_branch)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
			id, b["Bank Group"], b[kolomKode3], namaBank(b), b["Bank Account Name"], b["Bank Account Number"],
			currencyOr(b["Bank Currency"]), countryOr(b["Bank Country"]), i, vendor.NormalizeSwift(b["Swift Code"]),
			b["Bank Branch"]); err != nil {
			return 0, err
		}
	}

	// Objek pajak memakai id yang SUDAH dipilih saat pemeriksaan (Row.TaxRefs).
	//
	// Dulu baris ini mencarinya sendiri dengan query yang mengabaikan
	// kualifikasi dan mengambil LIMIT 1 — padahal satu objek "Pekerjaan
	// Kontruksi" punya tarif 1,75%, 2,65%, dan 4% yang hanya dibedakan oleh
	// kualifikasinya. Yang tersimpan bisa berupa tarif yang tidak pernah
	// diperiksa siapa pun, dan angkanya tetap terlihat wajar.
	for i, t := range row.Taxes {
		refID := 0
		if i < len(row.TaxRefs) {
			refID = row.TaxRefs[i]
		}
		if refID == 0 {
			// Tidak mungkin terjadi pada baris yang lolos pemeriksaan; kalau
			// toh terjadi, lebih baik gagal daripada menyimpan objek pajak
			// tanpa tarif.
			return 0, fmt.Errorf("objek pajak #%d belum punya acuan tarif", i+1)
		}
		// Keterangan ikut bila berkasnya memuat kolomnya. Berkas lama tidak
		// punya kolom itu, dan peta kolom menjawab "" untuk judul yang tidak
		// ada — jadi tidak perlu dua jalur.
		var tarif *float64
		if i < len(row.TaxRates) {
			tarif = row.TaxRates[i]
		}
		kategori := ""
		if i < len(row.TaxCats) {
			kategori = row.TaxCats[i]
		}
		var sertifikat any
		if i < len(row.TaxProvs) && row.TaxProvs[i] > 0 {
			sertifikat = row.TaxProvs[i]
		}
		// Sudah diperiksa saat pratinjau; di sini yang dipakai hanya hasilnya —
		// kosong untuk pembelian barang.
		kode, err := vendor.KodeBoqFor(tx, refID, t["Kode Pajak BOQ"])
		if err != nil {
			return 0, err
		}
		if _, err := tx.Exec(`
			INSERT INTO vendor_tax_mappings (vendor_id, pph_reference_id, kode_boq, is_default, note,
				rate_override, pph_category_override, special_provision_id)
			VALUES ($1,$2,$3,FALSE,$4,$5,$6,$7)`,
			id, refID, kode, strings.TrimSpace(t["Keterangan"]),
			tarif, kategori, sertifikat); err != nil {
			return 0, err
		}
	}

	// Dokumen TIDAK disimpan di sini. Daftar dokumen wajibnya dihitung dari
	// isian vendor ini (vendor.RequiredDocSlots), dan berkas beserta nomor dan
	// masa berlakunya diunggah tim internal lewat kartu Dokumen Vendor.

	return id, nil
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

// masalah merangkum keluhan per baris, dipotong supaya jawabannya tetap bisa
// dibaca. Yang dipotong disebutkan jumlahnya — daftar yang diam-diam terpenggal
// membuat orang mengira sisanya beres.
func masalah(res Result) []gin.H {
	const maks = 100
	out := []gin.H{}
	for _, r := range res.Rows {
		if r.OK() {
			continue
		}
		if len(out) >= maks {
			break
		}
		out = append(out, gin.H{
			"line":   r.Line,
			"key":    r.Key,
			"name":   r.Data["Vendor Name"],
			"errors": r.Errors,
		})
	}
	return out
}

// contoh mengambil beberapa baris sah untuk ditampilkan sebagai pratinjau —
// bukti bahwa kolomnya terbaca sebagaimana yang diharapkan pembacanya.
func contoh(res Result) []gin.H {
	const maks = 5
	out := []gin.H{}
	for _, r := range res.Rows {
		if !r.OK() || len(out) >= maks {
			continue
		}
		out = append(out, gin.H{
			"line":     r.Line,
			"key":      r.Key,
			"name":     r.Data["Vendor Name"],
			"banks":    len(r.Banks),
			"taxes":    len(r.Taxes),
			"relation": r.Data["Business Relationship"],
		})
	}
	return out
}

// emailKontak = Email CP kontak ini, atau Email Perusahaan bila kolomnya kosong
// (berkas lama, atau kontak dari kolom Vendor Master) — sama dengan yang
// diperiksa periksaKontak.
func emailKontak(ct, vendorData map[string]string) string {
	if e := strings.TrimSpace(ct["Email"]); e != "" {
		return e
	}
	return strings.TrimSpace(vendorData["Email"])
}
