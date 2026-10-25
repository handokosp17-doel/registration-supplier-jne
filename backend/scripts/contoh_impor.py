#!/usr/bin/env python3
"""Menyusun berkas contoh impor massal: 5 vendor, 3 benar dan 2 salah.

Dipakai untuk mencoba alur impor tanpa menyentuh data sungguhan, dan sebagai
acuan bentuk berkas yang diterima. Judul kolomnya diambil dari Export
(internal/export/excel.go) — keduanya harus tetap sama, karena berkas hasil
Export memang dimaksudkan bisa disunting lalu diunggah kembali.

Kelima sheetnya sama dengan Export: Vendor Master, Vendor Tax, Contact Person,
Bank Account, dan Vendor Documents. Tiap vendor membawa dokumen wajibnya
(NPWP & KTP, + NIB / Non PKP / SPPKP sesuai jenisnya, + buku rekening dan surat
pernyataan bank untuk tiap rekening). Sheet dokumen tidak membawa berkasnya —
berkas tidak muat di dalam sel — yang diambil darinya nomor dan masa
berlakunya; berkasnya diunggah belakangan lewat kartu Dokumen.

Kesalahan pada dua baris terakhir SENGAJA dibuat, masing-masing jenisnya
berbeda, supaya laporan kegagalan yang muncul di layar benar-benar bervariasi:

    Row Key 4  Subjek Pajak tidak cocok dengan tipe suppliernya, email tanpa
               bentuk email, kode pos kurang satu angka, dan nomor NIB 12 angka
               (bakunya 13).
    Row Key 5  NITKU 20 angka (bakunya 22), nomor HP bertanda hubung, objek
               pajak "Lain-lain" tanpa Keterangan, kontak kedua yang tipe
               kontaknya tidak ada di daftar, dan NPWP yang sama persis dengan
               baris pertama.

Kolom "Row Key" BUKAN nomor registrasi — ia cuma penghubung antar sheet, dan
isinya boleh 1, 2, 3. Nomor registrasi sungguhan dibuat sistem setelah barisnya
tersimpan (REG-2026-00007 dan seterusnya), persis seperti pendaftaran yang
datang dari suppliernya sendiri.

Jalankan:  python3 scripts/contoh_impor.py [tujuan.xlsx]
"""

import sys

from openpyxl import Workbook

VENDOR_HEADER = [
    "Row Key", "Vendor ID", "Vendor Name", "Vendor Group",
    "Record Type", "Business Relationship", "Vendor Tax Category", "Sales Tax Group",
    "NPWP Name", "NPWP 16 / TIN", "NITKU", "NPWP Address", "PKP Status",
    "Address Type", "Address", "Country", "Province", "City", "District", "Village", "Postal Code",
    "Contact Name", "Contact Type", "Email", "Phone", "Fax",
    "Business Unit / Operating Unit",
    "Payment Method", "Payment Terms", "Pay Group",
    "Bank Name", "Bank Group", "Bank Description", "Bank Code",
    "Bank Account Name", "Bank Account Number", "Bank Currency", "Bank Country",
    "Status", "Submitted At", "Registered At",
]

BANK_HEADER = [
    "Row Key", "Vendor Name", "No", "Primary",
    "Bank Group", "Bank Name", "Bank Account Name", "Bank Account Number",
    "Bank Currency", "Bank Country",
    "Passbook Document", "Uploaded At", "Document Link",
]

CONTACT_HEADER = [
    "Row Key", "Vendor Name", "No", "Contact Name", "First Name", "Last Name",
    "Contact Type", "Email", "Phone", "Phone 2", "Fax",
]

DOCUMENT_HEADER = [
    "Row Key", "Vendor Name", "Document Type", "Document Number", "File Name",
    "Kode Pajak BOQ", "Bank Account", "Valid From / Issued", "Valid To", "Uploaded At", "File Link",
]

TAX_HEADER = [
    "Row Key", "Vendor Name", "Vendor Tax Category",
    "Tax Object Category", "PPh Object Type", "Qualification / Condition",
    "PPh Rate", "PPh Category", "Keterangan", "Kode Pajak BOQ", "Special Provision",
]


def vendor(**kolom):
    """Satu baris Vendor Master dengan nilai bawaan yang sudah sah."""
    baris = {
        # Business Relationship dikosongkan: nilainya ditetapkan Procurement
        # setelah registrasi disetujui, dan yang sah cuma "Prospective" atau
        # "Spend Authorized" (istilah vendor master ERP).
        "Vendor ID": "", "Vendor Group": "", "Business Relationship": "",
        "Sales Tax Group": "", "Country": "ID", "Address Type": "Head Office",
        "Contact Type": "Finance", "Fax": "",
        "Business Unit / Operating Unit": "", "Payment Method": "Bank Transfer",
        "Payment Terms": "", "Pay Group": "", "Bank Name": "", "Bank Description": "",
        "Bank Code": "", "Status": "", "Submitted At": "", "Registered At": "",
        "Bank Group": "", "Bank Account Name": "", "Bank Account Number": "",
        "Bank Currency": "", "Bank Country": "",
    }
    baris.update(kolom)
    return [baris.get(h, "") for h in VENDOR_HEADER]


# ---------- Tiga baris yang benar ----------

BENAR = [
    vendor(
        **{
            "Row Key": "1",
            "Vendor Name": "PT Sinar Logistik Nusantara",
            "Record Type": "Corporate",
            "Vendor Tax Category": "Badan",
            "NPWP Name": "PT Sinar Logistik Nusantara",
            "NPWP 16 / TIN": "0912345678901234",
            "NITKU": "0912345678901234000000",
            "NPWP Address": "Jl. Raya Bekasi KM 21 No. 45, Jakarta Timur",
            "PKP Status": "PKP",
            "Address": "Jl. Raya Bekasi KM 21 No. 45",
            "Province": "DKI Jakarta",
            "City": "Kota Jakarta Timur",
            "District": "Cakung",
            "Village": "Pulo Gadung",
            "Postal Code": "13920",
            "Contact Name": "Rina",
            "Contact Type": "Finance",
            "Email": "finance@sinarlogistik.co.id",
            "Phone": "081234567890",
        }
    ),
    vendor(
        **{
            "Row Key": "2",
            "Vendor Name": "CV Karya Abadi Mandiri",
            "Record Type": "Corporate",
            "Vendor Tax Category": "Badan",
            "NPWP Name": "CV Karya Abadi Mandiri",
            "NPWP 16 / TIN": "0887654321098765",
            "NITKU": "0887654321098765000000",
            "NPWP Address": "Jl. Soekarno Hatta No. 188, Bandung",
            "PKP Status": "Non-PKP",
            "Address": "Jl. Soekarno Hatta No. 188",
            "Province": "Jawa Barat",
            "City": "Kota Bandung",
            "District": "Batununggal",
            "Village": "Kebonwaru",
            "Postal Code": "40272",
            "Contact Name": "Agus",
            "Contact Type": "Owner",
            "Email": "agus@karyaabadi.com",
            "Phone": "0817223344",
        }
    ),
    vendor(
        **{
            "Row Key": "3",
            "Vendor Name": "Budi Santoso",
            "Record Type": "Individual",
            "Vendor Tax Category": "Orang Pribadi",
            "NPWP Name": "Budi Santoso",
            "NPWP 16 / TIN": "3174012345678901",
            "NITKU": "3174012345678901000000",
            "NPWP Address": "Jl. Melati Raya No. 7, Surabaya",
            "PKP Status": "Non-PKP",
            "Address Type": "Personal",
            "Address": "Jl. Melati Raya No. 7",
            "Province": "Jawa Timur",
            "City": "Kota Surabaya",
            "District": "Gubeng",
            "Village": "Airlangga",
            "Postal Code": "60286",
            "Contact Name": "Budi",
            "Contact Type": "Owner",
            "Email": "budi.santoso@gmail.com",
            "Phone": "085611223344",
        }
    ),
]

# ---------- Dua baris yang sengaja salah ----------

SALAH = [
    vendor(
        **{
            "Row Key": "4",
            "Vendor Name": "PT Harapan Jaya Sentosa",
            "Record Type": "Corporate",
            # Salah 1: badan usaha tidak bisa dipotong sebagai orang pribadi.
            "Vendor Tax Category": "Orang Pribadi",
            "NPWP Name": "PT Harapan Jaya Sentosa",
            "NPWP 16 / TIN": "0911112222333344",
            "NITKU": "0911112222333344000000",
            "NPWP Address": "Jl. Gatot Subroto No. 90, Jakarta Selatan",
            "PKP Status": "PKP",
            "Address": "Jl. Gatot Subroto No. 90",
            "Province": "DKI Jakarta",
            "City": "Kota Jakarta Selatan",
            "District": "Setiabudi",
            "Village": "Kuningan Timur",
            # Salah 2: kode pos kurang satu angka.
            "Postal Code": "1293",
            "Contact Name": "Sari",
            "Contact Type": "Finance",
            # Salah 3: bukan bentuk email.
            "Email": "sari.harapanjaya.co.id",
            "Phone": "081199887766",
        }
    ),
    vendor(
        **{
            "Row Key": "5",
            "Vendor Name": "UD Tiga Saudara",
            "Record Type": "Individual",
            "Vendor Tax Category": "Orang Pribadi",
            "NPWP Name": "UD Tiga Saudara",
            # Salah: NPWP yang sama persis dengan Row Key 1.
            "NPWP 16 / TIN": "0912345678901234",
            # Salah 1: NITKU 20 angka, bakunya 22.
            "NITKU": "32730999887766550000",
            "NPWP Address": "Jl. Pahlawan No. 12, Semarang",
            "PKP Status": "Non-PKP",
            "Address Type": "Personal",
            "Address": "Jl. Pahlawan No. 12",
            "Province": "Jawa Tengah",
            "City": "Kota Semarang",
            "District": "Semarang Selatan",
            "Village": "Mugassari",
            "Postal Code": "50243",
            "Contact Name": "Joko",
            "Contact Type": "Owner",
            "Email": "joko@tigasaudara.id",
            # Salah 2: nomor HP bertanda hubung.
            "Phone": "0812-3344-5566",
        }
    ),
]

BANK = [
    ["1", "PT Sinar Logistik Nusantara", 1, "Ya",
     "Bank Central Asia (BCA)", "BCA_54321", "PT Sinar Logistik Nusantara", "1234554321",
     "IDR", "ID", "", "", ""],
    ["2", "CV Karya Abadi Mandiri", 1, "Ya",
     "Bank Mandiri", "Man_98765", "CV Karya Abadi Mandiri", "1300098765",
     "IDR", "ID", "", "", ""],
    ["3", "Budi Santoso", 1, "Ya",
     "Bank Rakyat Indonesia (BRI)", "BRI_11223", "Budi Santoso", "0021511223",
     "IDR", "ID", "", "", ""],
    ["4", "PT Harapan Jaya Sentosa", 1, "Ya",
     "Bank Negara Indonesia (BNI)", "BNI_33445", "PT Harapan Jaya Sentosa", "0099833445",
     "IDR", "ID", "", "", ""],
    ["5", "UD Tiga Saudara", 1, "Ya",
     "Bank Central Asia (BCA)", "BCA_77889", "Joko Prasetyo", "556677889",
     "IDR", "ID", "", "", ""],
]

TAX = [
    # Benar: objek tunggal, kualifikasinya tidak wajib. PPh Rate diisi 1,5%
    # (tabel 2%) — contoh tarif khusus vendor; masuk, lalu ditandai untuk
    # dicek ulang Tim Tax. Kosongkan kolomnya untuk ikut tabel.
    ["1", "PT Sinar Logistik Nusantara", "Badan",
     "Jasa", "Jasa Teknik", "", "1,5%", "", "", "BOQ-JT-01", ""],
    # Benar: dua objek, salah satunya Supplier Khusus — boleh untuk tipe mana pun.
    ["2", "CV Karya Abadi Mandiri", "Badan",
     "Jasa", "Jasa Konsultan", "", "", "", "", "BOQ-KS-02", ""],
    ["2", "CV Karya Abadi Mandiri", "Supplier Khusus",
     "Tarif SMU Supplier", "Handling", "", "", "", "", "BOQ-HD-02", ""],
    # Benar: orang pribadi, objek sewa kendaraan.
    ["3", "Budi Santoso", "Orang Pribadi",
     "Sewa", "Sewa Kendaraan Bermotor", "", "", "", "", "BOQ-SW-03", ""],
    # Salah 4: subjek pajaknya tidak berlaku untuk Record Type Corporate.
    ["4", "PT Harapan Jaya Sentosa", "Orang Pribadi",
     "Sewa", "Sewa Kendaraan Bermotor", "", "", "", "", "BOQ-SW-04", ""],
    # Salah 3 pada baris kelima: objek "Lain-lain" tanpa Keterangan.
    ["5", "UD Tiga Saudara", "Supplier Khusus",
     "Tarif SMU Supplier", "Lain-lain", "", "", "", "", "BOQ-LL-05", ""],
]


CONTACT = [
    ["1", "PT Sinar Logistik Nusantara", 1, "Rina Wijaya", "Rina", "Wijaya",
     "Finance", "finance@sinarlogistik.co.id", "081234567890", "0215550101", ""],
    # Kontak kedua: yang tanpa sheet ini tidak punya tempat.
    ["1", "PT Sinar Logistik Nusantara", 2, "Doni Pratama", "Doni", "Pratama",
     "Operational", "ops@sinarlogistik.co.id", "081298765432", "", ""],
    ["2", "CV Karya Abadi Mandiri", 1, "Agus Setiawan", "Agus", "Setiawan",
     "Owner", "agus@karyaabadi.com", "0817223344", "", ""],
    ["3", "Budi Santoso", 1, "Budi Santoso", "Budi", "Santoso",
     "Owner", "budi.santoso@gmail.com", "085611223344", "", ""],
    ["4", "PT Harapan Jaya Sentosa", 1, "Sari Dewi", "Sari", "Dewi",
     "Finance", "sari@harapanjaya.co.id", "081199887766", "", ""],
    ["5", "UD Tiga Saudara", 1, "Joko Prasetyo", "Joko", "Prasetyo",
     "Owner", "joko@tigasaudara.id", "081233445566", "", ""],
    # Salah pada baris kelima: tipe kontak di luar daftar yang dikenal formulir.
    ["5", "UD Tiga Saudara", 2, "Sri Mulyani", "Sri", "Mulyani",
     "Bendahara", "sri@tigasaudara.id", "081277889900", "", ""],
]

DOCUMENT = [
    # Kolom File Name, Uploaded At, dan File Link sengaja kosong: berkasnya
    # tidak ikut, dan mengisinya hanya membuat orang mengira ia sudah masuk.
    #
    # Setiap vendor membawa dokumen WAJIB-nya (vendor.MandatoryDocTypes):
    # NPWP & KTP untuk semua, + NIB untuk badan usaha, + Surat Keterangan Non
    # PKP untuk badan usaha non-PKP, + SPPKP untuk yang PKP.

    # 1 — badan usaha PKP: NPWP, KTP, NIB, SPPKP
    ["1", "PT Sinar Logistik Nusantara", "NPWP", "0912345678901234", "",
     "", "", "2019-03-11", "", "", ""],
    ["1", "PT Sinar Logistik Nusantara", "KTP", "3175011203850004", "",
     "", "", "", "", "", ""],
    ["1", "PT Sinar Logistik Nusantara", "NIB", "1234567890123", "",
     "", "", "2021-07-02", "", "", ""],
    ["1", "PT Sinar Logistik Nusantara", "Surat Pengukuhan PKP (SPPKP)", "S-101/PKP/WPJ.20/2019", "",
     "", "", "2019-04-01", "", "", ""],

    # 2 — badan usaha non-PKP: NPWP, KTP, NIB, Surat Keterangan Non PKP
    ["2", "CV Karya Abadi Mandiri", "NPWP", "0887654321098765", "",
     "", "", "2020-01-20", "", "", ""],
    ["2", "CV Karya Abadi Mandiri", "KTP", "3273020506800002", "",
     "", "", "", "", "", ""],
    ["2", "CV Karya Abadi Mandiri", "NIB", "9876543210987", "",
     "", "", "2020-02-10", "", "", ""],
    ["2", "CV Karya Abadi Mandiri", "Surat Keterangan Non PKP", "SKT-045/NPKP/2020", "",
     "", "", "2020-02-15", "", "", ""],

    # 3 — perorangan non-PKP: NPWP, KTP
    ["3", "Budi Santoso", "NPWP", "3174012345678901", "",
     "", "", "2018-05-04", "", "", ""],
    ["3", "Budi Santoso", "KTP", "3174012345678901", "",
     "", "", "2018-05-04", "", "", ""],

    # 4 — salah: NIB 12 angka, bakunya 13. Dokumen wajib lainnya lengkap,
    # supaya kesalahan dokumennya hanya yang memang disengaja.
    ["4", "PT Harapan Jaya Sentosa", "NPWP", "0911112222333344", "",
     "", "", "2022-09-30", "", "", ""],
    ["4", "PT Harapan Jaya Sentosa", "KTP", "3171010101800001", "",
     "", "", "", "", "", ""],
    ["4", "PT Harapan Jaya Sentosa", "NIB", "123456789012", "",
     "", "", "2022-09-30", "", "", ""],
    ["4", "PT Harapan Jaya Sentosa", "Surat Pengukuhan PKP (SPPKP)", "S-200/PKP/WPJ.04/2022", "",
     "", "", "2022-10-01", "", "", ""],

    # 5 — perorangan: NPWP, KTP (kesalahannya ada di sheet lain)
    ["5", "UD Tiga Saudara", "NPWP", "0912345678901234", "",
     "", "", "2017-11-15", "", "", ""],
    ["5", "UD Tiga Saudara", "KTP", "3273099988776655", "",
     "", "", "2017-11-15", "", "", ""],
]

# Setiap rekening wajib punya buku rekening dan surat pernyataan bank — aturan
# yang sama dengan formulir input manual. Kolom Bank Account menunjuk nomor
# rekeningnya; vendor contoh masing-masing hanya punya satu rekening.
for _b in BANK:
    for _jenis in ("Buku Rekening / Rekening Koran", "Surat Pernyataan Rekening dari Bank (Bermaterai)"):
        DOCUMENT.append([_b[0], _b[1], _jenis, "", "", "", _b[7], "", "", "", ""])


def tulis(ws, header, rows):
    ws.append(header)
    for r in rows:
        # Semua sel ditulis sebagai teks: nomor rekening dan NPWP yang ditebak
        # Excel sebagai angka kehilangan nol di depannya, dan nomor yang
        # kehilangan nol di depan adalah nomor yang salah.
        ws.append([str(v) for v in r])


def main(tujuan):
    wb = Workbook()
    tulis(wb.active, VENDOR_HEADER, BENAR + SALAH)
    wb.active.title = "Vendor Master"
    # Urutan sheetnya mengikuti Export.
    tulis(wb.create_sheet("Vendor Tax"), TAX_HEADER, TAX)
    tulis(wb.create_sheet("Contact Person"), CONTACT_HEADER, CONTACT)
    tulis(wb.create_sheet("Bank Account"), BANK_HEADER, BANK)
    tulis(wb.create_sheet("Vendor Documents"), DOCUMENT_HEADER, DOCUMENT)
    wb.save(tujuan)
    print(f"{tujuan}: 5 vendor ({len(BENAR)} benar, {len(SALAH)} salah)")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "contoh-impor-vendor.xlsx")
