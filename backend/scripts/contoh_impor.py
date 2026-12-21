#!/usr/bin/env python3
"""Menyusun berkas contoh impor massal: 5 vendor, 3 benar dan 2 salah.

Dipakai untuk mencoba alur impor tanpa menyentuh data sungguhan, dan sebagai
acuan cara mengisi templat. Berkasnya DIISI DI ATAS templat dari tombol
Unduh templat di halaman Impor, jadi bentuknya sama persis dengan yang dipakai
tim: sheet Petunjuk, dua baris catatan, judul kolom, gaya selnya, dan baris
contoh Row Key 1 yang tidak ikut diimpor. Vendornya ditulis mulai Row Key 2,
tepat di bawah baris contoh itu, dengan gaya sel baris contoh.

Kesalahan pada dua vendor terakhir SENGAJA dibuat, masing-masing jenisnya
berbeda, supaya laporan kegagalan yang muncul di layar benar-benar bervariasi:

    Row Key 5  Subjek Pajak tidak cocok dengan tipe suppliernya, email tanpa
               bentuk email, dan kode pos kurang satu angka.
    Row Key 6  NITKU 20 angka (bakunya 22), nomor HP bertanda hubung, objek
               pajak "Lain-lain" tanpa Keterangan, kontak kedua yang tipe
               kontaknya tidak ada di daftar, dan NPWP yang sama persis dengan
               Row Key 2.

Kolom "Row Key" BUKAN nomor registrasi — ia cuma penghubung antar sheet.
Nomor registrasi sungguhan dibuat sistem setelah barisnya tersimpan
(REG-2026-00007 dan seterusnya), persis seperti pendaftaran yang datang dari
suppliernya sendiri.

Jalankan:  python3 scripts/contoh_impor.py templat.xlsx [tujuan.xlsx]
"""

import copy
import sys

from openpyxl import load_workbook

KUNCI = "Row Key"
KUNCI_CONTOH = "1"


def vendor(**kolom):
    """Satu vendor dengan nilai bawaan yang sudah sah. Kolom alamatnya dipindah
    ke sheet Address saat berkasnya ditulis (lihat pisah_alamat)."""
    baris = {
        "Business Relationship": "Spend Authorized",
        "Kategori Bisnis": "Logistics & Transportation",
        "Jenis Alamat": "Kantor Pusat",
        "Negara": "Indonesia",
    }
    baris.update(kolom)
    return baris


# ---------- Tiga vendor yang benar ----------

BENAR = [
    vendor(**{
        "Row Key": "2",
        "Nama Supplier": "PT Sinar Logistik Nusantara",
        "Tipe Supplier": "Corporate",
        "Provinsi": "DKI Jakarta",
        "Kota/Kabupaten": "Kota Jakarta Timur",
        "Kecamatan": "Cakung",
        "Kelurahan/Desa": "Pulo Gadung",
        "Kode Pos": "13920",
        "Alamat Lengkap": "Jl. Raya Bekasi KM 21 No. 45",
        "Email": "finance@sinarlogistik.co.id",
        "Nama Sesuai NPWP": "PT Sinar Logistik Nusantara",
        "NPWP 16 Digit/TIN": "0912345678901234",
        "NITKU": "0912345678901234000000",
        "Alamat NPWP": "Jl. Raya Bekasi KM 21 No. 45, Jakarta Timur",
        "Status PKP": "PKP",
    }),
    vendor(**{
        "Row Key": "3",
        "Nama Supplier": "CV Karya Abadi Mandiri",
        "Tipe Supplier": "Corporate",
        "Provinsi": "Jawa Barat",
        "Kota/Kabupaten": "Kota Bandung",
        "Kecamatan": "Batununggal",
        "Kelurahan/Desa": "Kebonwaru",
        "Kode Pos": "40272",
        "Alamat Lengkap": "Jl. Soekarno Hatta No. 188",
        "Email": "agus@karyaabadi.com",
        "Nama Sesuai NPWP": "CV Karya Abadi Mandiri",
        "NPWP 16 Digit/TIN": "0887654321098765",
        "NITKU": "0887654321098765000000",
        "Alamat NPWP": "Jl. Soekarno Hatta No. 188, Bandung",
        "Status PKP": "Non-PKP",
    }),
    vendor(**{
        "Row Key": "4",
        "Nama Supplier": "Budi Santoso",
        "Tipe Supplier": "Individual",
        "Jenis Alamat": "Personal",
        "Provinsi": "Jawa Timur",
        "Kota/Kabupaten": "Kota Surabaya",
        "Kecamatan": "Gubeng",
        "Kelurahan/Desa": "Airlangga",
        "Kode Pos": "60286",
        "Alamat Lengkap": "Jl. Melati Raya No. 7",
        "Email": "budi.santoso@gmail.com",
        "Nama Sesuai NPWP": "Budi Santoso",
        "NPWP 16 Digit/TIN": "3174012345678901",
        "NITKU": "3174012345678901000000",
        "Alamat NPWP": "Jl. Melati Raya No. 7, Surabaya",
        "Status PKP": "Non-PKP",
    }),
]

# ---------- Dua vendor yang sengaja salah ----------

SALAH = [
    vendor(**{
        "Row Key": "5",
        "Nama Supplier": "PT Harapan Jaya Sentosa",
        "Tipe Supplier": "Corporate",
        "Provinsi": "DKI Jakarta",
        "Kota/Kabupaten": "Kota Jakarta Selatan",
        "Kecamatan": "Setiabudi",
        "Kelurahan/Desa": "Kuningan Timur",
        # Salah: kode pos kurang satu angka.
        "Kode Pos": "1293",
        "Alamat Lengkap": "Jl. Gatot Subroto No. 90",
        # Salah: bukan bentuk email.
        "Email": "sari.harapanjaya.co.id",
        "Nama Sesuai NPWP": "PT Harapan Jaya Sentosa",
        "NPWP 16 Digit/TIN": "0911112222333344",
        "NITKU": "0911112222333344000000",
        "Alamat NPWP": "Jl. Gatot Subroto No. 90, Jakarta Selatan",
        "Status PKP": "PKP",
    }),
    vendor(**{
        "Row Key": "6",
        "Nama Supplier": "UD Tiga Saudara",
        "Tipe Supplier": "Individual",
        "Jenis Alamat": "Personal",
        "Provinsi": "Jawa Tengah",
        "Kota/Kabupaten": "Kota Semarang",
        "Kecamatan": "Semarang Selatan",
        "Kelurahan/Desa": "Mugassari",
        "Kode Pos": "50243",
        "Alamat Lengkap": "Jl. Pahlawan No. 12",
        "Email": "joko@tigasaudara.id",
        "Nama Sesuai NPWP": "UD Tiga Saudara",
        # Salah: NPWP yang sama persis dengan Row Key 2.
        "NPWP 16 Digit/TIN": "0912345678901234",
        # Salah: NITKU 20 angka, bakunya 22.
        "NITKU": "32730999887766550000",
        "Alamat NPWP": "Jl. Pahlawan No. 12, Semarang",
        "Status PKP": "Non-PKP",
    }),
]

KOLOM_KONTAK = ["Row Key", "Nama Supplier", "No", "Tipe Kontak", "Nama Depan",
                "Nama Belakang", "Nomor Kontak 1", "Nomor Kontak 2"]
CONTACT = [
    ["2", "PT Sinar Logistik Nusantara", "1", "Invoice & Billing", "Rina", "Wijaya", "081234567890", "0215550101"],
    # Kontak kedua: yang tanpa sheet ini tidak punya tempat.
    ["2", "PT Sinar Logistik Nusantara", "2", "Order & Delivery", "Doni", "Pratama", "081298765432", ""],
    ["3", "CV Karya Abadi Mandiri", "1", "General Contact", "Agus", "Setiawan", "0817223344", ""],
    ["4", "Budi Santoso", "1", "General Contact", "Budi", "Santoso", "085611223344", ""],
    ["5", "PT Harapan Jaya Sentosa", "1", "Invoice & Billing", "Sari", "Dewi", "081199887766", ""],
    # Salah: nomor HP bertanda hubung.
    ["6", "UD Tiga Saudara", "1", "General Contact", "Joko", "Prasetyo", "0812-3344-5566", ""],
    # Salah: tipe kontak di luar daftar yang dikenal formulir.
    ["6", "UD Tiga Saudara", "2", "Bendahara", "Sri", "Mulyani", "081277889900", ""],
]

KOLOM_PAJAK = ["Row Key", "Nama Supplier", "No", "Subjek Pajak Supplier", "Jenis Transaksi Pajak",
               "Objek Pajak Supplier", "Kualifikasi/Kondisi Kontruksi", "Keterangan", "Sertifikat Khusus Pajak",
               "Kode Pajak dalam BOQ"]
TAX = [
    # Benar: objek tunggal, kualifikasinya tidak wajib.
    ["2", "PT Sinar Logistik Nusantara", "1", "Badan", "Jasa", "Jasa Teknik", "", "", "", "BOQ-JT-02"],
    # Benar: dua objek pajak dengan Subjek Pajak yang sama — satu supplier
    # hanya boleh satu Subjek Pajak.
    ["3", "CV Karya Abadi Mandiri", "1", "Badan", "Jasa", "Jasa Konsultan", "", "", "", "BOQ-KS-03"],
    ["3", "CV Karya Abadi Mandiri", "2", "Badan", "Jasa", "Jasa Teknik", "", "", "", "BOQ-JT-03"],
    # Benar: orang pribadi, objek sewa kendaraan.
    ["4", "Budi Santoso", "1", "Orang Pribadi", "Sewa", "Sewa Kendaraan Bermotor", "", "", "", "BOQ-SW-04"],
    # Salah: subjek pajaknya tidak berlaku untuk Tipe Supplier Corporate.
    ["5", "PT Harapan Jaya Sentosa", "1", "Orang Pribadi", "Sewa", "Sewa Kendaraan Bermotor", "", "", "", "BOQ-SW-05"],
    # Salah: objek "Lain-lain" tanpa Keterangan.
    ["6", "UD Tiga Saudara", "1", "Supplier Khusus", "Tarif SMU Supplier", "Lain-lain", "", "", "", "BOQ-LL-06"],
]

KOLOM_BANK = ["Row Key", "Nama Supplier", "No", "Negara Bank", "Metode Pembayaran", "Bank Group",
              "Mata Uang", "Nama Pemilik Rekening", "Nomor Rekening Bank", "Cabang Bank", "Swift Code"]
BANK = [
    ["2", "PT Sinar Logistik Nusantara", "1", "Indonesia", "Bank Transfer", "BCA", "IDR - Rupiah",
     "PT Sinar Logistik Nusantara", "1234554321", "", "CENAIDJAXXX"],
    ["3", "CV Karya Abadi Mandiri", "1", "Indonesia", "Bank Transfer", "Bank Mandiri", "IDR - Rupiah",
     "CV Karya Abadi Mandiri", "1300098765", "", "BMRIIDJA"],
    ["4", "Budi Santoso", "1", "Indonesia", "Bank Transfer", "BRI", "IDR - Rupiah",
     "Budi Santoso", "0021511223", "", "BRINIDJA"],
    ["5", "PT Harapan Jaya Sentosa", "1", "Indonesia", "Bank Transfer", "BNI", "IDR - Rupiah",
     "PT Harapan Jaya Sentosa", "0099833445", "", "BNINIDJA"],
    ["6", "UD Tiga Saudara", "1", "Indonesia", "Bank Transfer", "BCA", "IDR - Rupiah",
     "Joko Prasetyo", "556677889", "", "CENAIDJAXXX"],
]


def isi(ws, rows):
    """Menulis rows (dict judul → nilai) di bawah baris contoh Row Key 1.

    Gaya tiap sel disalin dari baris contoh pertama di kolom yang sama, jadi
    bingkai, perataan, dan format Teksnya ikut templat.
    """
    judul_di = next(r for r in range(1, 11) if ws.cell(r, 1).value == KUNCI)
    kolom = {}
    for c in range(1, ws.max_column + 1):
        h = ws.cell(judul_di, c).value
        if h is not None:
            kolom[str(h).strip()] = c

    akhir = judul_di
    while str(ws.cell(akhir + 1, 1).value or "").strip() == KUNCI_CONTOH:
        akhir += 1
    contoh = judul_di + 1

    for i, baris in enumerate(rows):
        r = akhir + 1 + i
        for judul, c in kolom.items():
            sel = ws.cell(r, c)
            sel._style = copy.copy(ws.cell(contoh, c)._style)
            # Selalu teks: nomor rekening dan NPWP yang ditebak Excel sebagai
            # angka kehilangan nol di depannya.
            sel.value = str(baris.get(judul, ""))
        hilang = set(baris) - set(kolom)
        if hilang:
            raise SystemExit(f"Sheet {ws.title!r} tidak punya kolom {sorted(hilang)} — templatnya berubah?")


# Kolom alamat: sejak templat 2026-12-18 ditulis di sheet Address.
KOLOM_ALAMAT = ["Jenis Alamat", "Negara", "Provinsi", "Kota/Kabupaten", "Kecamatan", "Kelurahan/Desa",
                "Kode Pos", "Alamat Lengkap"]


def pisah_alamat(vendors):
    """(baris Vendor Master tanpa alamat, baris sheet Address)."""
    master, alamat = [], []
    for v in vendors:
        a = {k: v[k] for k in KOLOM_ALAMAT if k in v}
        a.update({"Row Key": v["Row Key"], "Nama Supplier": v["Nama Supplier"], "Alamat Utama": "Ya"})
        alamat.append(a)
        master.append({k: x for k, x in v.items() if k not in KOLOM_ALAMAT})
    return master, alamat


def main(templat, tujuan):
    wb = load_workbook(templat)
    master, alamat = pisah_alamat(BENAR + SALAH)
    isi(wb["Vendor Master"], master)
    isi(wb["Address"], alamat)
    isi(wb["Contact Person"], [dict(zip(KOLOM_KONTAK, r)) for r in CONTACT])
    isi(wb["Vendor Tax"], [dict(zip(KOLOM_PAJAK, r)) for r in TAX])
    isi(wb["Bank Account"], [dict(zip(KOLOM_BANK, r)) for r in BANK])
    wb.save(tujuan)
    print(f"{tujuan}: 5 vendor ({len(BENAR)} benar, {len(SALAH)} salah)")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit("Pakai: python3 scripts/contoh_impor.py templat.xlsx [tujuan.xlsx]")
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "contoh-impor-vendor.xlsx")
