package importer

// Pemeriksaan isi berkas impor, sebelum apa pun tersimpan.
//
// Aturannya sengaja LEBIH LONGGAR daripada formulir registrasi supplier, dan
// itu keputusan yang perlu dijelaskan. Formulir menuntut dokumen, tanggal
// berlaku, dan objek pajak lengkap karena ia sedang mengumpulkan bukti dari
// pihak yang belum dipercaya. Berkas ini berisi vendor yang sudah bertahun-tahun
// bertransaksi dengan JNE; buktinya ada di lemari, bukan di sistem ini.
// Menuntut kelengkapan yang sama berarti menolak seluruh master data yang
// hendak dipindahkan — yaitu menolak satu-satunya alasan fitur ini ada.
//
// Yang tetap diperiksa: hal-hal yang kalau salah akan merusak data lain —
// nomor registrasi kembar, nilai enum yang tidak dikenal, rekening yang
// menunjuk vendor yang tidak ada di berkas.

import (
	"fmt"
	"strings"
)

// Row = satu vendor yang siap disimpan, beserta anak-anaknya.
type Row struct {
	Line   int      // nomor baris di sheet Vendor Master
	Key    string   // Registration No — kunci penghubung antar sheet
	Data   map[string]string
	Banks  []map[string]string
	Taxes  []map[string]string
	Errors []string
}

// OK bila tidak ada satu pun keluhan.
func (r Row) OK() bool { return len(r.Errors) == 0 }

// Result = hasil pemeriksaan seluruh berkas.
type Result struct {
	Rows []Row
	// Keluhan yang tidak menempel pada baris mana pun — mis. rekening yang
	// menunjuk nomor registrasi yang tidak ada di sheet Vendor Master.
	Orphans []string
}

func (res Result) Valid() int {
	n := 0
	for _, r := range res.Rows {
		if r.OK() {
			n++
		}
	}
	return n
}

func (res Result) Invalid() int { return len(res.Rows) - res.Valid() }

// Nilai enum yang dikenal alur ini. Ditulis di sini, bukan diambil dari
// formulir supplier, karena keduanya menjawab pertanyaan berbeda: yang di sana
// membatasi apa yang boleh DIPILIH, yang di sini membatasi apa yang boleh
// MASUK. Keduanya kebetulan sama sekarang, dan bila suatu saat berbeda, yang
// berubah harus terlihat sebagai perubahan.
var (
	recordTypes = []string{"Corporate", "Individual"}
	taxCategory = []string{"Badan", "Orang Pribadi"}
	pkpStatus   = []string{"PKP", "Non-PKP"}
)

// Check memeriksa seluruh berkas. Tidak menyentuh database sama sekali kecuali
// lewat existingKeys, yang dikirim pemanggil.
func Check(f *File, existingKeys map[string]bool) Result {
	var res Result

	// Kunci di dalam berkas itu sendiri, untuk mendeteksi kembar sesama baris.
	seen := map[string]int{}

	for i, data := range f.Vendor.rows {
		row := Row{Line: f.Vendor.lineNo[i], Key: data["Registration No"], Data: data}

		if row.Key == "" {
			row.Errors = append(row.Errors, "Registration No kosong")
		} else if lain, ok := seen[row.Key]; ok {
			row.Errors = append(row.Errors,
				fmt.Sprintf("Registration No %q kembar dengan baris %d", row.Key, lain))
		} else {
			seen[row.Key] = row.Line
			if existingKeys[row.Key] {
				row.Errors = append(row.Errors,
					fmt.Sprintf("Registration No %q sudah ada di sistem", row.Key))
			}
		}

		if data["Vendor Name"] == "" {
			row.Errors = append(row.Errors, "Vendor Name kosong")
		}

		row.Errors = append(row.Errors, checkEnum(data, "Record Type", recordTypes)...)
		row.Errors = append(row.Errors, checkEnum(data, "Vendor Tax Category", taxCategory)...)
		row.Errors = append(row.Errors, checkEnum(data, "PKP Status", pkpStatus)...)

		res.Rows = append(res.Rows, row)
	}

	attach(&res, f.Bank, seen, func(r *Row, m map[string]string) { r.Banks = append(r.Banks, m) },
		SheetBank)
	attach(&res, f.Tax, seen, func(r *Row, m map[string]string) { r.Taxes = append(r.Taxes, m) },
		SheetTax)

	return res
}

// attach menempelkan baris sheet anak ke vendor yang sesuai.
//
// Yang tidak menemukan induknya TIDAK diam-diam dibuang. Rekening yang salah
// ketik nomor registrasinya adalah rekening yang hilang tanpa jejak — dan
// hilangnya baru ketahuan saat ada pembayaran yang tidak bisa dijalankan.
func attach(res *Result, s sheetRows, seen map[string]int, add func(*Row, map[string]string), sheet string) {
	for i, m := range s.rows {
		key := m["Registration No"]
		line := s.lineNo[i]
		if key == "" {
			res.Orphans = append(res.Orphans,
				fmt.Sprintf("%s baris %d: Registration No kosong", sheet, line))
			continue
		}
		if _, ok := seen[key]; !ok {
			res.Orphans = append(res.Orphans, fmt.Sprintf(
				"%s baris %d: Registration No %q tidak ada di sheet %s", sheet, line, key, SheetVendor))
			continue
		}
		for j := range res.Rows {
			if res.Rows[j].Key == key {
				add(&res.Rows[j], m)
				break
			}
		}
	}
}

// checkEnum membiarkan sel kosong lewat — kolom yang tidak diisi berarti tidak
// diketahui, dan itu keadaan yang sah untuk data lama. Yang ditolak adalah
// nilai yang TERISI tetapi tidak dikenal, karena nilai seperti itu akan
// diam-diam gagal dicocokkan oleh setiap pembaca sesudahnya.
func checkEnum(data map[string]string, column string, allowed []string) []string {
	v := data[column]
	if v == "" {
		return nil
	}
	for _, a := range allowed {
		if strings.EqualFold(v, a) {
			return nil
		}
	}
	return []string{fmt.Sprintf("%s %q tidak dikenal (pilihannya: %s)",
		column, v, strings.Join(allowed, ", "))}
}
