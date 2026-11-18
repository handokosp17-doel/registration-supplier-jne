// Command inject-uat memasukkan data vendor UAT dari berkas templat impor
// langsung ke database (mis. Supabase), tanpa lewat layar Impor.
//
//	cd backend
//	DATABASE_URL='postgres://…' go run ./cmd/inject-uat -file data.xlsx            # periksa saja
//	DATABASE_URL='postgres://…' go run ./cmd/inject-uat -file data.xlsx -commit    # simpan
//	… -commit -akun supplier.uat@example.com   # + satu akun supplier UAT pemilik semuanya
//
// Pemeriksaan dan penyimpanannya sama persis dengan tombol Jalankan di layar
// Impor (importer.CheckFile / importer.SaveValid): vendor masuk antrean
// verifikasi bertanda hasil impor, dokumennya diunggah lewat kartu Dokumen
// Vendor. Bedanya: akun supplier TIDAK dibuatkan dan tidak ada email yang
// terkirim — alamat di data UAT karangan, dan domainnya bisa milik orang lain.
// Untuk skenario sisi supplier (permintaan ubah data, menerima hasil
// verifikasi), -akun membuat SATU akun supplier bersama yang memiliki seluruh
// vendor hasil inject ini. Passwordnya dibaca dari UAT_AKUN_PASSWORD, atau
// dibuatkan acak dan dicetak sekali; tidak ada email yang terkirim dan akunnya
// tidak dipaksa ganti password, supaya bisa dipakai bergantian oleh tim UAT.
//
// Kenapa tidak cukup mengunggah berkasnya di layar Impor: berkas yang diketik
// di Excel menyimpan kolom angka sebagai ANGKA. NPWP kehilangan nol di
// depannya, NITKU 22 digit menjadi 1.23456789012345E+20, nomor HP kehilangan
// angka 0, dan tarif 2% tersimpan sebagai 0.02. Semuanya ditolak pemeriksa —
// atau lebih buruk, 0.02 terbaca sebagai tarif khusus 0,02%. Perintah ini
// memulihkan bentuk teksnya lebih dulu (lihat rapikan), lalu menyerahkannya ke
// pemeriksa yang sama.
//
// Dengan -api, baris yang lolos tidak disimpan sebagai impor melainkan dikirim
// sebagai registrasi supplier lewat API backend — lihat registrasi.go.
//
//	UAT_AKUN_PASSWORD=… go run ./cmd/inject-uat -file data.xlsx -commit \
//	    -akun supplier.uat@example.com -api https://backend.example
//
// Menjalankannya dua kali aman: vendor yang NPWP-nya sudah ada ditolak
// pemeriksa, sama seperti unggah ulang di layar Impor.
package main

import (
	"bytes"
	"database/sql"
	"errors"
	"flag"
	"fmt"
	"log"
	"math"
	"math/big"
	"os"
	"regexp"
	"sort"
	"strconv"
	"strings"

	_ "github.com/lib/pq"
	"github.com/xuri/excelize/v2"
	"golang.org/x/crypto/bcrypt"

	"backend/internal/auth"
	"backend/internal/database"
	"backend/internal/importer"
	"backend/internal/options"
	"backend/internal/vendor"
)

func main() {
	file := flag.String("file", "", "berkas .xlsx berformat templat impor (wajib)")
	commit := flag.Bool("commit", false, "simpan ke database; tanpa ini hanya diperiksa")
	sebagian := flag.Bool("lewati-gagal", false, "dengan -commit: tetap simpan yang lolos walau ada yang gagal")
	staf := flag.String("staf", "uat-inject", "nama yang tercatat sebagai pengimpor (kolom imported_by)")
	bersih := flag.String("simpan-bersih", "", "tulis juga berkas yang sudah dirapikan ke path ini (bisa diunggah di layar Impor)")
	akun := flag.String("akun", "", "dengan -commit: email akun supplier UAT yang memiliki seluruh vendor hasil inject")
	hanya := flag.String("hanya", "", "dengan -api: hanya Row Key ini, dipisah koma (mis. 1,13,23)")
	isiUlang := flag.Bool("isi-ulang", false, "dengan -api: isi kembali berkas dokumen vendor milik -akun yang hilang dari storage, dari link Drive di sheet dokumen bila ada (registrasinya tidak disentuh; tidak perlu -commit)")
	gambar := flag.Bool("gambar", false, "dengan -api: KTP dikirim sebagai JPG dan Buku Rekening sebagai PNG, bukan PDF")
	api := flag.String("api", "", "dengan -commit: kirim sebagai registrasi supplier lewat backend ini (mis. https://…railway.app), bukan impor; butuh -akun dan UAT_AKUN_PASSWORD")
	flag.Parse()

	if *file == "" {
		flag.Usage()
		os.Exit(2)
	}
	dsn := strings.TrimSpace(os.Getenv("DATABASE_URL"))
	if dsn == "" {
		log.Fatal("DATABASE_URL belum diisi")
	}

	// Satu kali coba, tanpa mengulang seperti database.Connect: password yang
	// salah dicoba berulang kali membuat Supabase memblokir IP ini (Network
	// Bans), dan blokirnya baru lepas setelah dicabut dari dashboard.
	db, err := sql.Open("postgres", dsn)
	if err == nil {
		err = db.Ping()
	}
	if err != nil {
		log.Fatalf("gagal terhubung ke database: %v", err)
	}
	database.DB = db
	defer database.Close()
	fmt.Println("terhubung ke database")

	raw, catatan, err := rapikan(*file, bankAlias())
	if err != nil {
		log.Fatal(err)
	}
	for _, c := range catatan {
		fmt.Println("  ·", c)
	}
	if *bersih != "" {
		if err := os.WriteFile(*bersih, raw, 0o644); err != nil {
			log.Fatal(err)
		}
		fmt.Println("  · berkas rapi ditulis ke", *bersih)
	}

	f, err := importer.Read(bytes.NewReader(raw))
	if err != nil {
		log.Fatal(err)
	}
	res, err := importer.CheckFile(f)
	if err != nil {
		log.Fatalf("pemeriksaan gagal: %v", err)
	}

	fmt.Println()
	for _, r := range res.Rows {
		if r.OK() {
			fmt.Printf("LOLOS  #%-3d key=%-4s %s\n", r.Line, r.Key, r.Data["Vendor Name"])
			continue
		}
		fmt.Printf("GAGAL  #%-3d key=%-4s %s\n", r.Line, r.Key, r.Data["Vendor Name"])
		for _, e := range r.Errors {
			fmt.Println("         ·", e)
		}
	}
	for _, o := range res.Orphans {
		fmt.Println("YATIM ", o)
	}
	fmt.Printf("\n%d lolos, %d gagal, %d baris\n", res.Valid(), res.Invalid(), len(res.Rows))

	// Isi ulang berkas tidak membuat registrasi baru, jadi baris yang "gagal"
	// karena NPWP-nya sudah terdaftar — memang vendor yang berkasnya dicari —
	// tidak menahannya, dan -commit tidak diperlukan.
	if *api != "" && *isiUlang {
		if err := isiUlangBerkas(*api, *akun, *file, res); err != nil {
			log.Fatal(err)
		}
		return
	}

	if !*commit {
		fmt.Println("\nBelum ada yang disimpan. Tambahkan -commit untuk menyimpan.")
		return
	}
	// Dengan -hanya, yang dihitung hanya baris yang dipilih: baris lain yang
	// gagal (mis. batch sebelumnya yang NPWP-nya kini sudah ada) tidak ikut
	// menahan batch ini.
	if strings.TrimSpace(*hanya) != "" {
		hanyaKunci = map[string]bool{}
		for _, k := range strings.Split(*hanya, ",") {
			hanyaKunci[strings.TrimSpace(k)] = true
		}
	}
	lolos, gagal := 0, 0
	for _, r := range res.Rows {
		if len(hanyaKunci) > 0 && !hanyaKunci[r.Key] {
			continue
		}
		if r.OK() {
			lolos++
		} else {
			gagal++
		}
	}
	if lolos == 0 {
		log.Fatal("tidak ada baris yang lolos — tidak ada yang disimpan")
	}
	if gagal > 0 && !*sebagian {
		log.Fatalf("%d baris gagal — perbaiki dulu, atau tambahkan -lewati-gagal untuk menyimpan yang lolos saja", gagal)
	}
	if *api != "" {
		pakaiGambar = *gambar
		if err := daftarLewatAPI(*api, *akun, *file, res); err != nil {
			log.Fatal(err)
		}
		return
	}
	ids, err := importer.SaveValid(res, *staf)
	if err != nil {
		log.Fatalf("penyimpanan dibatalkan, tidak ada yang masuk: %v", err)
	}
	fmt.Printf("\nTersimpan %d vendor (id %v), bertanda imported_by=%q, status menunggu verifikasi.\n",
		len(ids), ids, *staf)
	if *akun == "" {
		fmt.Println("Akun supplier tidak dibuatkan dan tidak ada email yang terkirim.")
		return
	}
	if err := akunUAT(*akun, *staf); err != nil {
		log.Fatalf("vendor sudah tersimpan, tetapi akun UAT gagal: %v", err)
	}
}

// akunUAT membuat (atau memakai) satu akun supplier dan menautkannya ke setiap
// vendor hasil inject yang belum punya pemilik. Aman dijalankan ulang.
func akunUAT(email, staf string) error {
	email = strings.ToLower(strings.TrimSpace(email))
	var id int
	err := database.DB.QueryRow(`SELECT id FROM vendor_users WHERE lower(email) = $1`, email).Scan(&id)
	switch {
	case err == nil:
		fmt.Printf("Akun %s sudah ada — passwordnya tidak diubah.\n", email)
	case errors.Is(err, sql.ErrNoRows):
		password := strings.TrimSpace(os.Getenv("UAT_AKUN_PASSWORD"))
		dicetak := password == ""
		if dicetak {
			password = auth.RandomPassword()
		}
		hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
		if err != nil {
			return err
		}
		if err := database.DB.QueryRow(`
			INSERT INTO vendor_users (email, name, password_hash, email_verified, must_change_password)
			VALUES ($1, 'Supplier UAT', $2, TRUE, FALSE) RETURNING id`, email, string(hash)).Scan(&id); err != nil {
			return err
		}
		if dicetak {
			fmt.Printf("Akun supplier UAT dibuat: %s  password: %s\n", email, password)
		} else {
			fmt.Printf("Akun supplier UAT dibuat: %s (password dari UAT_AKUN_PASSWORD)\n", email)
		}
	default:
		return err
	}
	res, err := database.DB.Exec(`
		UPDATE vendors SET owner_user_id = $1
		WHERE imported_by = $2 AND owner_user_id IS NULL`, id, staf)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	fmt.Printf("%d vendor ditautkan ke akun itu. Tidak ada email yang terkirim.\n", n)
	return nil
}

// bankAlias memetakan singkatan bank ("BCA", "Mandiri") ke nama yang tampil
// di dropdown Bank Grup ("Bank Central Asia (BCA)"), dibaca dari daftar bank
// yang diatur superadmin. Database yang belum punya tabelnya cukup dilewati:
// nilainya dibiarkan apa adanya.
func bankAlias() map[string][2]string {
	out := map[string][2]string{}
	rows, err := database.DB.Query(`SELECT code, name FROM dropdown_options WHERE list = 'bank'`)
	if err != nil {
		// Backend di database ini belum diperbarui: daftar bawaan aplikasi
		// dipakai, sama dengan yang akan di-seed saat backend barunya jalan.
		seed, serr := options.SeedNames("bank")
		if serr != nil {
			log.Printf("peringatan: daftar bank tidak terbaca (%v) — Bank Group dibiarkan apa adanya", err)
			return out
		}
		for code, name := range seed {
			out[strings.ToLower(code)] = [2]string{code, name}
			out[strings.ToLower(name)] = [2]string{code, name}
		}
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var code, name string
		if rows.Scan(&code, &name) == nil {
			out[strings.ToLower(code)] = [2]string{code, name}
			out[strings.ToLower(name)] = [2]string{code, name}
		}
	}
	return out
}

// Sheet yang dibawa. Vendor Documents sengaja tidak: dokumen diunggah lewat
// kartu Dokumen Vendor, nomor dan masa berlakunya diisi di sana.
var sheets = []string{importer.SheetVendor, importer.SheetTax, importer.SheetContact, importer.SheetBank}

var reAngka = regexp.MustCompile(`^-?\d+(\.\d+)?([eE][+-]?\d+)?$`)

// bulat mengubah angka mentah Excel ("123.0", "1.23456789012345E+20")
// menjadi deret digit utuh. Yang bukan bilangan bulat dikembalikan apa adanya.
func bulat(s string) (string, bool) {
	if !reAngka.MatchString(s) {
		return s, false
	}
	v, _, err := big.ParseFloat(s, 10, 256, big.ToNearestEven)
	if err != nil || !v.IsInt() {
		return s, false
	}
	n, _ := v.Int(nil)
	return n.String(), true
}

func rapikan(path string, bank map[string][2]string) ([]byte, []string, error) {
	src, err := excelize.OpenFile(path)
	if err != nil {
		return nil, nil, fmt.Errorf("berkas tidak terbaca: %w", err)
	}
	defer src.Close()

	out := excelize.NewFile()
	defer out.Close()

	hitung := map[string]int{}
	catatan := []string{}
	// Status PKP yang kosong disimpulkan dari dokumennya (SPPKP / Non PKP).
	pkpDok := pkpDariDokumen(src)

	for _, sheet := range sheets {
		rows, err := src.GetRows(sheet, excelize.Options{RawCellValue: true})
		if err != nil {
			catatan = append(catatan, fmt.Sprintf("sheet %s tidak ada, dilewati", sheet))
			continue
		}
		if len(rows) == 0 {
			continue
		}
		// Templat menaruh judul di baris 3, di bawah dua baris catatan; hasil
		// Export di baris 1. Judulnya ditulis ulang dalam bentuk kanonik
		// ("Status PKP" → "PKP Status") supaya rapikanSel mengenalinya, dan
		// berkas rapinya selalu berjudul di baris 1.
		judulDi := importer.BarisJudul(rows)
		templat := judulDi > 0
		if judulDi < 0 {
			judulDi = 0
		}
		header := make([]string, len(rows[judulDi]))
		for i, h := range rows[judulDi] {
			if h = strings.TrimSpace(h); h != "" {
				header[i] = importer.KolomKanonik(sheet, h)
			}
		}
		rows = rows[judulDi:]
		if _, err := out.NewSheet(sheet); err != nil {
			return nil, nil, err
		}
		tulis := func(r int, vals []string) {
			for c, v := range vals {
				cell, _ := excelize.CoordinatesToCellName(c+1, r)
				_ = out.SetCellStr(sheet, cell, v)
			}
		}
		tulis(1, header)

		baris := 1
		for ri, cells := range rows[1:] {
			vals := make([]string, len(header))
			kosong := true
			for i := range header {
				if i < len(cells) {
					vals[i] = strings.TrimSpace(cells[i])
				}
				// NPWP yang tersimpan sebagai ANGKA kehilangan nol di depannya
				// (0197… menjadi 197…, 15 digit). Nilai yang TAMPIL di Excel
				// (format sel "0000000000000000") masih utuh, jadi itu yang
				// dipakai; yang memang 15 digit dilengkapi jadi 16 di rapikanSel.
				if header[i] == "NPWP 16 / TIN" && vals[i] != "" {
					sel, _ := excelize.CoordinatesToCellName(i+1, judulDi+2+ri)
					if tampil, err := src.GetCellValue(sheet, sel); err == nil {
						tampil = strings.TrimSpace(tampil)
						if reHanyaAngka.MatchString(tampil) && len(tampil) > len(vals[i]) && strings.HasSuffix(tampil, vals[i]) {
							hitung["NPWP: nol di depan dipulihkan dari tampilan Excel"]++
							vals[i] = tampil
						}
					}
				}
				if vals[i] != "" {
					kosong = false
				}
			}
			if kosong {
				continue
			}
			m := map[string]int{}
			for i, h := range header {
				m[h] = i
			}
			kunci := ""
			if i, ok := m[importer.KolomKunci]; ok {
				kunci, _ = bulat(vals[i])
				vals[i] = kunci
			}
			// Baris tanpa Row Key = baris contoh templat ("PT Contoh
			// Sejahtera") yang ikut tertinggal.
			if kunci == "" || (templat && kunci == importer.KunciContoh) {
				hitung["baris tanpa Row Key / baris contoh templat dilewati"]++
				continue
			}
			for i, h := range header {
				vals[i] = rapikanSel(h, vals[i], bank, hitung)
			}
			if sheet == importer.SheetVendor {
				lengkapiVendor(m, vals, pkpDok[kunci], hitung)
			}
			// Nama Bank (format @@@_#####) disusun dari singkatan & nomor
			// rekening bila kosong — sama dengan formulir.
			if ib, ok := m["Bank Name"]; ok && vals[ib] == "" {
				ig, okg := m["Bank Group"]
				in, okn := m["Bank Account Number"]
				if okg && okn {
					if b, ok := bank[strings.ToLower(vals[ig])]; ok {
						vals[ib] = vendor.BankDisplayName(b[0], vals[in])
					}
				}
			}
			baris++
			tulis(baris, vals)
		}
	}
	out.DeleteSheet("Sheet1")

	jenis := make([]string, 0, len(hitung))
	for k := range hitung {
		jenis = append(jenis, k)
	}
	sort.Strings(jenis)
	for _, k := range jenis {
		catatan = append(catatan, fmt.Sprintf("%s: %d sel", k, hitung[k]))
	}
	var buf bytes.Buffer
	if err := out.Write(&buf); err != nil {
		return nil, nil, err
	}
	return buf.Bytes(), catatan, nil
}

func rapikanSel(judul, v string, bank map[string][2]string, hitung map[string]int) string {
	if v == "" {
		return v
	}
	// Excel menyimpan teks berawalan ' apa adanya bila diketik lewat tempel.
	if t := strings.TrimPrefix(v, "'"); t != v {
		hitung["tanda ' di depan angka dibuang"]++
		v = t
	}
	switch judul {
	case "NPWP 16 / TIN":
		// NPWP wajib 16 digit (tim Tax, 2026-11-10). NPWP lama 15 digit
		// dijadikan 16 digit dengan "0" di depan — aturan DJP untuk NPWP 16
		// orang/badan yang sudah ber-NPWP — begitu pula angka yang kehilangan
		// nol di depannya karena tersimpan sebagai angka.
		if reHanyaAngka.MatchString(v) && len(v) >= 16 {
			return v
		}
		d, ok := v, reHanyaAngka.MatchString(v)
		if !ok {
			d, ok = bulat(v)
		}
		if ok && len(d) < 16 {
			hitung["NPWP: dilengkapi jadi 16 digit dengan 0 di depan"]++
			return strings.Repeat("0", 16-len(d)) + d
		} else if ok {
			return d
		}
	case "NITKU":
		// Angka sependek "16" bukan NITKU yang kehilangan nol, melainkan
		// isian yang salah kolom; dikosongkan lalu disusun dari NPWP-nya
		// (lengkapiVendor).
		if d, ok := bulat(v); ok && len(d) < 15 {
			return ""
		}
		if d, ok := bulat(v); ok && len(d) < 22 {
			hitung["NITKU: angka ilmiah/nol di depan dipulihkan"]++
			return strings.Repeat("0", 22-len(d)) + d
		} else if ok {
			return d
		}
	case "Phone", "Phone 2", "Fax":
		// "(021)5682703", "0812-3456 789" → angkanya saja.
		if t := reBukanAngkaTelp.ReplaceAllString(v, ""); t != v && reHanyaAngka.MatchString(t) {
			hitung["No. telepon: tanda kurung/strip/spasi dibuang"]++
			v = t
		}
		if d, ok := bulat(v); ok {
			if strings.HasPrefix(d, "8") {
				hitung["No. HP: angka 0 di depan dipulihkan"]++
				return "0" + d
			}
			return d
		}
	case "PPh Rate":
		// Sel berformat persen menyimpan 2% sebagai 0.02.
		if reAngka.MatchString(v) {
			f, err := strconv.ParseFloat(v, 64)
			if err == nil && f > 0 && f < 1 {
				hitung["PPh Rate: pecahan diubah ke persen"]++
				p := math.Round(f*100*10000) / 10000
				return strings.ReplaceAll(strconv.FormatFloat(p, 'f', -1, 64), ".", ",") + "%"
			}
		}
	case "Bank Group":
		if b, ok := bank[strings.ToLower(v)]; ok && b[1] != v {
			hitung["Bank Group: singkatan diganti nama di dropdown"]++
			return b[1]
		}
	case "Address Type":
		if strings.EqualFold(v, "Branch") {
			hitung["Address Type: Branch → Branch Office"]++
			return "Branch Office"
		}
	case "PKP Status":
		if strings.EqualFold(strings.ReplaceAll(v, " ", "-"), "Non-PKP") && v != "Non-PKP" {
			hitung["PKP Status: Non PKP → Non-PKP"]++
			return "Non-PKP"
		}
	}
	// Sisa kolom angka (Postal Code, Bank Account Number, No): buang ".0".
	if d, ok := bulat(v); ok && d != v {
		hitung["angka Excel dijadikan teks (Kode Pos, No. Rekening, dll.)"]++
		return d
	}
	return v
}

var (
	reBukanAngkaTelp = regexp.MustCompile(`[\s()\-.]`)
	reHanyaAngka     = regexp.MustCompile(`^[0-9]+$`)
)

// lengkapiVendor mengisi dua kolom sheet Vendor Master yang kosong atau salah
// isi pada data UAT, dengan nilai yang bisa disimpulkan dari baris yang sama:
//
//   - Status PKP dari dokumennya: ada SPPKP → PKP, ada Non PKP → Non-PKP.
//   - NITKU (22 digit) dari NPWP-nya: NPWP 16 digit + "000000", kode kantor
//     pusat. NPWP 15 digit lebih dulu dijadikan 16 digit dengan "0" di depan.
func lengkapiVendor(kol map[string]int, vals []string, pkp string, hitung map[string]int) {
	if i, ok := kol["PKP Status"]; ok && vals[i] == "" && pkp != "" {
		vals[i] = pkp
		hitung["Status PKP kosong diisi dari dokumennya ("+pkp+")"]++
	}
	in, okn := kol["NITKU"]
	ip, okp := kol["NPWP 16 / TIN"]
	if okn && okp && vals[in] == "" && reHanyaAngka.MatchString(vals[ip]) {
		npwp := vals[ip]
		if len(npwp) == 15 {
			npwp = "0" + npwp
		}
		if len(npwp) == 16 {
			vals[in] = npwp + "000000"
			hitung["NITKU disusun dari NPWP + 000000"]++
		}
	}
}

// pkpDariDokumen membaca sheet dokumen dan menyimpulkan Status PKP per Row
// Key: dokumen SPPKP berarti PKP, Surat Keterangan Non PKP berarti Non-PKP.
func pkpDariDokumen(src *excelize.File) map[string]string {
	out := map[string]string{}
	for _, d := range bacaDokumenDari(src) {
		switch d.jenis {
		case vendor.DocSPPKP:
			out[d.kunci] = "PKP"
		case vendor.DocNonPKP:
			if out[d.kunci] == "" {
				out[d.kunci] = "Non-PKP"
			}
		}
	}
	return out
}
