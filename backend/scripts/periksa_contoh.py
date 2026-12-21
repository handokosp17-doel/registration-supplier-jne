#!/usr/bin/env python3
"""Menjalankan aturan impor atas sebuah berkas .xlsx, di luar Go.

Bukan pengganti importer.Check — ia pengawasnya. Aturannya tidak ditulis ulang
di sini melainkan DIBACA dari sumber yang sama dengan yang dipakai server:

    internal/vendor/rules.go        tabel aturan tiap field
    internal/importer/validate.go   peta kolom Excel → key aturan
    internal/database/pph_seed.json tabel objek pajak

Gunanya satu: berkas contoh (scripts/contoh_impor.py) harus benar-benar
menghasilkan 3 baris lolos dan 2 baris gagal, dan salinan aturan yang diketik
tangan akan mengatakan "benar" atas berkas yang server tolak. Kalau peta kolom
di validate.go menyebut key yang tidak ada di rules.go, skrip ini yang berteriak
lebih dulu.

Yang pernah lolos dari skrip ini, dan karena itu diperiksa sekarang: JALUR
PENCARIAN aturannya. Skrip ini dulu membaca rules[key] langsung, sedangkan
server memanggil fungsi yang menerjemahkan key lebih dulu — dan penerjemahan itu
menolak key kanonik seperti "contact.phone". Semua kolomnya dinyatakan "tidak
dikenal" di server padahal aturannya ada, sementara skrip ini bilang lolos.
Karena itu nama fungsi yang dipanggil validate.go ikut diperiksa di bawah.

Jalankan:  python3 scripts/periksa_contoh.py [berkas.xlsx]
"""

import json
import pathlib
import re
import sys

from openpyxl import load_workbook

AKAR = pathlib.Path(__file__).resolve().parent.parent
RULES_GO = AKAR / "internal/vendor/rules.go"
VALIDATE_GO = AKAR / "internal/importer/validate.go"
PPH_SEED = AKAR / "internal/database/pph_seed.json"

POLA = {
    "reDigits": re.compile(r"^[0-9]+$"),
    "reTaxID": re.compile(r"^[A-Za-z0-9./ \-]+$"),
    "reAccountNo": re.compile(r"^[A-Za-z0-9]+$"),
    "reEmail": re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$"),
}


def baca_aturan():
    """Mengurai `var rules = map[string]*FieldRule{ ... }` dari rules.go."""
    src = RULES_GO.read_text()
    mulai = src.index("var rules = map[string]*FieldRule{")
    # Blok berakhir pada baris "}" yang rata kiri.
    akhir = src.index("\n}\n", mulai)
    blok = src[mulai:akhir]

    out = {}
    for m in re.finditer(r'"([a-z0-9_.]+)":\s*\{(.*?)\n\t\},', blok, re.S):
        key, isi = m.group(1), m.group(2)

        def angka(nama):
            g = re.search(rf"\b{nama}:\s*(\d+)", isi)
            return int(g.group(1)) if g else 0

        opsi = []
        g = re.search(r"Options:\s*\[\]string\{(.*?)\}", isi, re.S)
        if g:
            opsi = re.findall(r'"([^"]*)"', g.group(1))

        pat = re.search(r"pattern:\s*(\w+)", isi)
        out[key] = {
            "label": (re.search(r'Label:\s*"([^"]*)"', isi) or [None, key]).group(1)
            if re.search(r'Label:\s*"([^"]*)"', isi)
            else key,
            "required": bool(re.search(r"\bRequired:\s*true", isi)),
            "max": angka("MaxLen"),
            "min": angka("MinLen"),
            "options": opsi,
            "pattern": POLA.get(pat.group(1)) if pat else None,
            "pat_err": (re.search(r'patErr:\s*"([^"]*)"', isi).group(1)
                        if re.search(r'patErr:\s*"([^"]*)"', isi) else "format tidak sesuai"),
        }
    return out


def baca_peta(nama):
    """Mengurai kolomVendor / kolomBank dari validate.go."""
    src = VALIDATE_GO.read_text()
    mulai = src.index(f"var {nama} = []struct {{")
    akhir = src.index("\n}\n", mulai)
    return re.findall(r'\{"([^"]+)", "([^"]+)"\}', src[mulai:akhir])


def periksa_jalur_pencarian():
    """Menuntut validate.go memakai pencarian key KANONIK, bukan key perbaikan.

    ValidateFieldValue menerjemahkan "contact.7.phone" → "contact.phone" dan
    menolak apa pun yang tidak berbentuk begitu. Peta kolom impor memakai bentuk
    kanonik, jadi ia HARUS memanggil ValidateRuleValue.
    """
    src = VALIDATE_GO.read_text()
    if "vendor.ValidateFieldValue(" in src:
        raise SystemExit(
            "validate.go memanggil ValidateFieldValue — key kanonik akan dijawab "
            "'Field tidak dikenal'. Pakai ValidateRuleValue."
        )
    if "vendor.ValidateRuleValue(" not in src:
        raise SystemExit("validate.go tidak memanggil ValidateRuleValue sama sekali.")


periksa_jalur_pencarian()
ATURAN = baca_aturan()
KOLOM_VENDOR = baca_peta("kolomVendor")
KOLOM_BANK = baca_peta("kolomBank")
KOLOM_KONTAK = baca_peta("kolomKontak")


def baca_hubungan():
    """Mengurai dua nilai Business Relationship dari relationship.go."""
    src = (AKAR / "internal/vendor/relationship.go").read_text()
    return re.findall(r'Relationship\w+\s*=\s*"([^"]+)"', src)


HUBUNGAN = baca_hubungan()


PPH = json.loads(PPH_SEED.read_text())


def periksa_nilai(key, nilai):
    r = ATURAN.get(key)
    if r is None:
        return f"aturan {key} tidak ada di rules.go"
    v = (nilai or "").strip()
    if v == "":
        return f"{r['label']} wajib diisi" if r["required"] else ""
    if r["max"] and len(v) > r["max"]:
        return f"{r['label']} maksimal {r['max']} karakter"
    if r["min"] and len(v) < r["min"]:
        return f"{r['label']} minimal {r['min']} karakter"
    if r["pattern"] and not r["pattern"].match(v):
        return r["pat_err"]
    if r["options"] and v not in r["options"]:
        return f"{r['label']} harus dipilih dari: {', '.join(r['options'])}"
    return ""


def catch_all(nama):
    n = (nama or "").strip().lower()
    return n in ("lain-lain", "lainnya") or n.endswith(" lain-lain") or n.endswith(" lainnya")


def boleh_kategori(record_type, kategori):
    kategori = (kategori or "").strip()
    if kategori == "Supplier Khusus":
        return True
    if (record_type or "").strip().lower() == "individual":
        return kategori == "Orang Pribadi"
    return kategori == "Badan"


def kunci(m):
    """Kolom penghubung antar sheet: "Row Key", atau judul lama dari Export."""
    return (m.get("Row Key") or m.get("Registration No") or "").strip()


def bentuk_templat(ws):
    """Baris judul sheet ini: 1 untuk hasil Export, lebih dari 1 bila judulnya
    ada di bawah baris catatan (bentuk templat)."""
    return next((r for r in range(1, 6) if str(ws.cell(r, 1).value or "").strip() == "Row Key"), 1)


def rows(ws):
    """Baris data beserta nomornya — mulai 1, baris judul tidak dihitung.

    Berkas berbentuk templat dibaca seperti server membacanya: judulnya
    diterjemahkan lewat aliasKolom, dan baris contoh Row Key 1 dilewati.
    """
    judul_di = bentuk_templat(ws)
    templat = judul_di > 1
    alias = baca_alias(baca_konstanta()).get(ws.title, {}) if templat else {}
    header = [str(c.value).strip() if c.value is not None else "" for c in ws[judul_di]]
    header = [alias.get(h, h) for h in header]
    n = 0
    for baris in ws.iter_rows(min_row=judul_di + 1, values_only=True):
        m = {h: (str(v).strip() if v is not None else "") for h, v in zip(header, baris) if h}
        if templat and m.get("Row Key") == "1":
            continue
        if any(m.values()):
            n += 1
            yield n, m


TEMPLATE_GO = AKAR / "internal/importer/template.go"


FORMAT_GO = AKAR / "internal/importer/format.go"
PARSE_GO = AKAR / "internal/importer/parse.go"


def baca_konstanta():
    """Konstanta string importer (KolomKunci, KunciContoh, KolomSertifikat, ...)."""
    src = "".join(f.read_text() for f in (PARSE_GO, FORMAT_GO, TEMPLATE_GO, VALIDATE_GO,
                                          AKAR / "internal/importer/template_master.go"))
    return dict(re.findall(r'\b((?:Kolom|Kunci)\w+)\s*=\s*"([^"]*)"', src))


def baca_alias(konst):
    """aliasKolom di format.go: judul templat → judul hasil Export, per sheet."""
    src = FORMAT_GO.read_text()
    mulai = src.index("var aliasKolom = ")
    akhir = src.index("\n}\n", mulai)
    nama = {"SheetVendor": "Vendor Master", "SheetTax": "Vendor Tax", "SheetAddress": "Address",
            "SheetContact": "Contact Person", "SheetBank": "Bank Account"}
    out = {}
    for m in re.finditer(r"(Sheet\w+): \{(.*?)\n\t\}", src[mulai:akhir], re.S):
        # Kuncinya boleh teks ("Nama Supplier") atau konstanta (KolomCabangBank).
        out[nama[m.group(1)]] = {
            (a or konst[a2]): (b or konst[c])
            for a, a2, b, c in re.findall(
                r'(?:"([^"]+)"|\b(Kolom\w+)):\s+(?:"([^"]*)"|(\w+)),', m.group(2))
        }
    return out


def baca_templat():
    """Membaca baris contoh di template.go, tanpa menjalankan Go.

    Templat yang kita serahkan ke tim Procurement harus lolos aturannya sendiri.
    Baris contoh yang ditolak validator adalah petunjuk yang mengajari cara yang
    salah — dan yang mengikutinya akan menyalahkan dirinya sendiri.

    Judulnya diterjemahkan lewat aliasKolom (format.go), persis seperti pembaca
    berkas di server, jadi yang diperiksa memakai judul hasil Export.
    """
    src = TEMPLATE_GO.read_text()
    konst = baca_konstanta()
    alias = baca_alias(konst)

    # Konstanta paket vendor yang dipakai contoh (vendor.RelationshipSpendAuthorized).
    vendor_konst = dict(re.findall(
        r'\b(\w+)\s*=\s*"([^"]*)"',
        "".join(f.read_text() for f in (AKAR / "internal/vendor").glob("*.go"))))

    def nilai(tok):
        if tok.startswith("vendor."):
            return vendor_konst.get(tok[len("vendor."):], tok)
        return konst.get(tok, tok)

    def kolom(isi):
        """(judul, contoh) dari isi literal kolomTpl{...}."""
        j = re.search(r'judul: (?:"([^"]*)"|(\w+))', isi)
        c = re.search(r'contoh: (?:"([^"]*)"|([\w.]+))', isi)
        judul = j.group(1) if j.group(1) is not None else nilai(j.group(2))
        contoh = "" if not c else (c.group(1) if c.group(1) is not None else nilai(c.group(2)))
        return judul, contoh

    # Kolom bersama: kolomKunci(), kolomNamaBantu(), kolomNo("...").
    bersama = {
        m.group(1): kolom(m.group(2))
        for m in re.finditer(r"func (kolom\w+)\([^)]*\) kolomTpl \{\n\treturn kolomTpl\{(.*?)\n\}", src, re.S)
    }

    nama = {"SheetVendor": "Vendor Master", "SheetTax": "Vendor Tax", "SheetAddress": "Address",
            "SheetContact": "Contact Person", "SheetBank": "Bank Account"}
    badan = src[src.index("func susunLembar()"):]
    badan = badan[:badan.index("\n}\n")]
    potong = re.split(r"\n\t\t\{\n\t\t\tsheet:\s*(Sheet\w+),", badan)
    out = {}
    for konst_sheet, isi in zip(potong[1::2], potong[2::2]):
        lembar = nama[konst_sheet]
        kol = []
        for m in re.finditer(r"(kolom\w+)\([^)]*\)|\{(judul: .*?)\}", isi, re.S):
            kol.append(bersama[m.group(1)] if m.group(1) else kolom(m.group(2)))
        head = [alias.get(lembar, {}).get(j, j) for j, _ in kol]
        baris = [[c for _, c in kol]]
        g = re.search(r"contohLain: \[\]\[\]string\{(.*?)\}\},", isi, re.S)
        if g:
            for b in re.findall(r"\{([^{}]*)\}?", g.group(1) + "}"):
                baris.append([t[0] if t[1] == "" else nilai(t[1])
                              for t in re.findall(r'"([^"]*)"|\b(Kunci\w+|Kolom\w+)\b', b)])
        out[lembar] = (head, baris)
    return out


def dari_templat():
    """Bentuknya sama dengan hasil pembacaan .xlsx: (nomor, {judul: nilai})."""
    t = baca_templat()
    hasil = {}
    for nama, (head, semua) in t.items():
        hasil[nama] = [
            (n, {h: (isi[i] if i < len(isi) else "") for i, h in enumerate(head)})
            for n, isi in enumerate(semua, start=1)
        ]
    return hasil


# Kolom pilihan yang ditulis di templat seperti tampilannya di portal
# ("Indonesia", "Kantor Pusat", "BCA", "IDR - Rupiah") dan diterjemahkan server
# ke nilai simpanannya lewat dropdown di database (importer/normalize.go).
# Skrip ini tidak menyentuh database, jadi pada mode templat kolom-kolom ini
# tidak dinilai di sini.
DITERJEMAHKAN = {"Country", "Address Type", "Address Purpose", "Bank Country", "Bank Group", "Bank Currency"}

# Kolom satu alamat (sheet Address), judul kanonik — sama dengan kolomAlamat
# di validate.go.
KOLOM_ALAMAT = ["Address Type", "Address Purpose", "Country", "Province", "City", "District",
                "Village", "Postal Code", "Address"]


def utama_dulu(baris):
    """Sama dengan importer.utamaDulu: baris bertanda Ya di depan."""
    ya = [b for b in baris if (b.get("Primary") or "").strip().lower() in ("ya", "yes")]
    if not ya:
        return baris
    return [ya[0]] + [b for b in baris if b is not ya[0]]


def lengkapi_dari_anak(vendors, contacts, taxes, banks, addresses=()):
    """Sama dengan importer.lengkapiDariAnak: kolom tingkat vendor yang pada
    templat ditulis di sheet anaknya."""
    for _, d in vendors:
        k = kunci(d)
        alamat = utama_dulu([a for _, a in addresses if kunci(a) == k])
        if alamat:
            for kol in KOLOM_ALAMAT:
                d[kol] = alamat[0].get(kol, "")
        if not d.get("Vendor Tax Category"):
            kat = {t.get("Vendor Tax Category", "") for _, t in taxes if kunci(t) == k} - {""}
            if len(kat) == 1:
                d["Vendor Tax Category"] = kat.pop()
        ct = [c for _, c in contacts if kunci(c) == k]
        if not d.get("Contact Name") and ct:
            d["Contact Name"] = " ".join(x for x in (ct[0].get("First Name"), ct[0].get("Last Name")) if x)
            d["Contact Type"] = ct[0].get("Contact Type", "")
            d["Phone"] = ct[0].get("Phone", "")
        if not d.get("Payment Method"):
            d["Payment Method"] = next(
                (b["Payment Method"] for _, b in banks if kunci(b) == k and b.get("Payment Method")),
                "Bank Transfer")


def main(path):
    if path == "--templat":
        print(f"Memeriksa baris contoh di {TEMPLATE_GO.name}\n")
        lembar = dari_templat()
        vendors = lembar.get("Vendor Master", [])
        banks = lembar.get("Bank Account", [])
        taxes = lembar.get("Vendor Tax", [])
        contacts = lembar.get("Contact Person", [])
        addresses = lembar.get("Address", [])
        lengkapi_dari_anak(vendors, contacts, taxes, banks, addresses)
        if not vendors:
            print("Baris contoh templat tidak terbaca — bentuk template.go berubah?")
            return 1
    else:
        wb = load_workbook(path)
        vendors = list(rows(wb["Vendor Master"]))
        banks = list(rows(wb["Bank Account"])) if "Bank Account" in wb.sheetnames else []
        taxes = list(rows(wb["Vendor Tax"])) if "Vendor Tax" in wb.sheetnames else []
        contacts = list(rows(wb["Contact Person"])) if "Contact Person" in wb.sheetnames else []
        addresses = list(rows(wb["Address"])) if "Address" in wb.sheetnames else []
        if bentuk_templat(wb["Vendor Master"]) > 1:
            lengkapi_dari_anak(vendors, contacts, taxes, banks, addresses)
    # Berkas berbentuk templat menulis pilihan seperti tampilannya di portal;
    # terjemahannya butuh database (lihat DITERJEMAHKAN).
    terjemah = path == "--templat" or bentuk_templat(load_workbook(path)["Vendor Master"]) > 1

    # Nomor yang sudah terlihat di baris sebelumnya, untuk menahan vendor yang
    # sama masuk dua kali. Yang di database tidak bisa diperiksa dari sini —
    # skrip ini memang tidak menyentuh database — jadi yang diuji hanya kembar
    # sesama baris.
    terlihat = {"NPWP 16 / TIN": {}, "Vendor ID": {}}

    lolos = gagal = 0
    for line, d in vendors:
        errs = []
        if not kunci(d):
            errs.append("Row Key kosong")
        for judul, key in KOLOM_VENDOR:
            if terjemah and judul in DITERJEMAHKAN:
                continue
            if e := periksa_nilai(key, d.get(judul, "")):
                errs.append(f"{judul}: {e}")

        for judul in ("NPWP 16 / TIN", "Vendor ID"):
            nomor = (d.get(judul) or "").strip().upper()
            if not nomor:
                continue
            if nomor in terlihat[judul]:
                errs.append(f'{judul} "{d.get(judul)}" kembar dengan vendor #{terlihat[judul][nomor]}')
            else:
                terlihat[judul][nomor] = line

        rel = (d.get("Business Relationship") or "").strip()
        if rel and rel not in HUBUNGAN:
            errs.append(f'Business Relationship: "{rel}" tidak dikenal — pilihannya {" / ".join(HUBUNGAN)}, atau kosongkan')

        kat = d.get("Vendor Tax Category", "")
        if not kat:
            errs.append("Vendor Tax Category: Subjek Pajak wajib diisi")
        elif not boleh_kategori(d.get("Record Type", ""), kat):
            errs.append(f'Vendor Tax Category: "{kat}" tidak berlaku untuk Record Type "{d.get("Record Type", "")}"')

        if (d.get("Country") or "ID") in ("ID", "Indonesia"):
            if e := periksa_nilai("vendor.npwp_nitku", d.get("NITKU", "")):
                errs.append(f"NITKU: {e}")

        milik = [b for _, b in banks if kunci(b) == kunci(d)]
        if not milik:
            errs.append("Tidak ada rekening bank")
        for i, b in enumerate(milik, start=1):
            for judul, key in KOLOM_BANK:
                if terjemah and judul in DITERJEMAHKAN:
                    continue
                if e := periksa_nilai(key, b.get(judul, "")):
                    errs.append(f"Rekening #{i} · {judul}: {e}")

        for i, ct in enumerate(
            [c for _, c in contacts if kunci(c) == kunci(d)], start=1
        ):
            for judul, key in KOLOM_KONTAK:
                if e := periksa_nilai(key, ct.get(judul, "")):
                    errs.append(f"Kontak #{i} · {judul}: {e}")

        pajak = [t for _, t in taxes if kunci(t) == kunci(d)]
        if not pajak:
            errs.append("Tidak ada objek pajak")
        for i, t in enumerate(pajak, start=1):
            nomor = f"Objek pajak #{i}"
            if e := periksa_nilai("mapping.kode_boq", t.get("Kode Pajak BOQ", "")):
                errs.append(f"{nomor}: Kode Pajak BOQ: {e}")
            tk = t.get("Vendor Tax Category", "")
            if not boleh_kategori(d.get("Record Type", ""), tk):
                errs.append(f'{nomor}: Subjek Pajak "{tk}" tidak berlaku untuk Record Type "{d.get("Record Type", "")}"')
                continue
            cocok = [
                r for r in PPH
                if r["tax_category"].strip().lower() == tk.strip().lower()
                and r["object_category"].strip().lower() == t.get("Tax Object Category", "").strip().lower()
                and r["object_type"].strip().lower() == t.get("PPh Object Type", "").strip().lower()
            ]
            if not cocok:
                errs.append(f"{nomor}: kombinasi objek pajak tidak ada di tabel referensi")
                continue
            kual = t.get("Qualification / Condition", "")
            terpilih = None
            if len(cocok) == 1 and (not kual or cocok[0]["qualification"].strip().lower() == kual.strip().lower()):
                terpilih = cocok[0]
            else:
                for r in cocok:
                    if r["qualification"].strip().lower() == kual.strip().lower():
                        terpilih = r
                        break
            if terpilih is None:
                errs.append(f'{nomor}: kualifikasi "{kual}" tidak menentukan satu tarif ({len(cocok)} kemungkinan)')
                continue
            # Tarif & kategori khusus (importer.bacaTarifKhusus / kategoriDikenal).
            tarif = t.get("PPh Rate", "").strip()
            if tarif and not (terpilih.get("rate_note") and tarif.lower() == terpilih["rate_note"].strip().lower()):
                angka = tarif.rstrip("%").strip().replace(",", ".")
                try:
                    f = float(angka)
                    if not 0 <= f <= 100:
                        raise ValueError
                except ValueError:
                    errs.append(f'{nomor}: PPh Rate: Tarif PPh "{tarif}" tidak sah — tulis angka persen antara 0 dan 100')
            kat = t.get("PPh Category", "").strip()
            if kat and kat.lower() != terpilih["pph_category"].strip().lower() and \
                    kat.lower() not in {r["pph_category"].strip().lower() for r in PPH}:
                errs.append(f'{nomor}: PPh Category "{kat}" tidak dikenal')
            if (catch_all(terpilih["object_category"]) or catch_all(terpilih["object_type"])
                    or catch_all(terpilih["qualification"])) and not t.get("Keterangan"):
                errs.append(f'{nomor}: objek "{terpilih["object_type"]}" bersifat lain-lain, Keterangan wajib diisi')

        tanda = "LOLOS" if not errs else "GAGAL"
        lolos += not errs
        gagal += bool(errs)
        print(f"{tanda}  vendor #{line}  key={kunci(d) or '?'}  {d.get('Vendor Name', '')}")
        for e in errs:
            print(f"        · {e}")

    print(f"\n{lolos} lolos, {gagal} gagal, {len(vendors)} baris")
    # Baris contoh templat WAJIB lolos; berkas contoh memang sengaja memuat
    # yang gagal, jadi yang dinilai gagal-tidaknya hanya mode templat.
    if path == "--templat" and gagal:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else "contoh-impor-vendor.xlsx"))
