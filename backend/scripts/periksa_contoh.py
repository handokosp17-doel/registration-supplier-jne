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


def baca_digit_dokumen():
    """Mengurai docNumberDigits dari rules.go — NIK 16 angka, NIB 13."""
    src = RULES_GO.read_text()
    mulai = src.index("var docNumberDigits = map[string]int{")
    akhir = src.index("\n}\n", mulai)
    return {k: int(v) for k, v in re.findall(r'"([^"]+)":\s*(\d+)', src[mulai:akhir])}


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
DIGIT_DOKUMEN = baca_digit_dokumen()


def baca_hubungan():
    """Mengurai dua nilai Business Relationship dari relationship.go."""
    src = (AKAR / "internal/vendor/relationship.go").read_text()
    return re.findall(r'Relationship\w+\s*=\s*"([^"]+)"', src)


HUBUNGAN = baca_hubungan()


def baca_nama_dokumen():
    """Mengurai konstanta nama dokumen (DocNPWP, DocKTP, …) dari rules.go."""
    src = RULES_GO.read_text()
    return dict(re.findall(r'\b(Doc\w+)\s*=\s*"([^"]+)"', src))


DOK = baca_nama_dokumen()
# Dua dokumen yang wajib menempel pada setiap rekening (vendor.BankDocTypes).
DOK_BANK = [DOK["DocPassbook"], DOK["DocBankStatement"]]


def dokumen_wajib(country, record_type, tax_category, pkp_status):
    """Cerminan vendor.MandatoryDocTypes — lihat rules.go untuk alasannya."""
    if (country or "ID").strip() not in ("", "ID"):
        return []
    corporate = (record_type or "").strip().lower() == "corporate"
    badan = corporate or (tax_category or "").strip() == "Badan"
    pkp = (pkp_status or "").strip() == "PKP"
    out = [DOK["DocNPWP"], DOK["DocKTP"]]
    if badan:
        out.append(DOK["DocNIB"])
    if corporate and not pkp:
        out.append(DOK["DocNonPKP"])
    if pkp:
        out.append(DOK["DocSPPKP"])
    return out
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


def rows(ws):
    """Baris data beserta nomornya — mulai 1, baris judul tidak dihitung."""
    header = [str(c.value).strip() if c.value is not None else "" for c in ws[1]]
    n = 0
    for baris in ws.iter_rows(min_row=2, values_only=True):
        m = {h: (str(v).strip() if v is not None else "") for h, v in zip(header, baris) if h}
        if any(m.values()):
            n += 1
            yield n, m


TEMPLATE_GO = AKAR / "internal/importer/template.go"


def baca_templat():
    """Membaca baris contoh di template.go, tanpa menjalankan Go.

    Templat yang kita serahkan ke tim Procurement harus lolos aturannya sendiri.
    Baris contoh yang ditolak validator adalah petunjuk yang mengajari cara yang
    salah — dan yang mengikutinya akan menyalahkan dirinya sendiri.
    """
    src = TEMPLATE_GO.read_text()
    out = {}
    # Tiap blok: sheet: <konstanta>, header: []string{...},
    # contoh: [][]string{{...}, {...}} — contohnya boleh lebih dari satu baris.
    for m in re.finditer(
        r"sheet:\s*(\w+),\s*\n\s*header:\s*\[\]string\{(.*?)\},\s*\n\s*contoh:\s*\[\]\[\]string\{(.*?)\},\s*\n\s*\}",
        src, re.S,
    ):
        konst, head_src, isi_src = m.group(1), m.group(2), m.group(3)
        nama = {
            "SheetVendor": "Vendor Master", "SheetTax": "Vendor Tax",
            "SheetContact": "Contact Person", "SheetBank": "Bank Account",
            "SheetDocument": "Vendor Documents",
        }[konst]
        head = [h for h in re.findall(r'"([^"]*)"', head_src)]
        # KolomKunci & KolomKualifikasi ditulis sebagai konstanta, bukan literal.
        head = ["Row Key" if h == "" else h for h in head]
        for konstanta, nilai in (("KolomKunci", "Row Key"), ("KolomKualifikasi", "Qualification / Condition")):
            head = [nilai if h == konstanta else h for h in head]
        urut = []
        for tok in re.findall(r'"([^"]*)"|\b(KolomKunci|KolomKualifikasi)\b', head_src):
            urut.append(tok[0] if tok[1] == "" else
                        {"KolomKunci": "Row Key", "KolomKualifikasi": "Qualification / Condition"}[tok[1]])
        # Satu {...} per baris contoh.
        baris = [re.findall(r'"([^"]*)"', b) for b in re.findall(r"\{([^{}]*)\}", isi_src)]
        out[nama] = (urut, baris)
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


def main(path):
    if path == "--templat":
        print(f"Memeriksa baris contoh di {TEMPLATE_GO.name}\n")
        lembar = dari_templat()
        vendors = lembar.get("Vendor Master", [])
        banks = lembar.get("Bank Account", [])
        taxes = lembar.get("Vendor Tax", [])
        contacts = lembar.get("Contact Person", [])
        docs = lembar.get("Vendor Documents", [])
    else:
        wb = load_workbook(path)
        vendors = list(rows(wb["Vendor Master"]))
        banks = list(rows(wb["Bank Account"])) if "Bank Account" in wb.sheetnames else []
        taxes = list(rows(wb["Vendor Tax"])) if "Vendor Tax" in wb.sheetnames else []
        contacts = list(rows(wb["Contact Person"])) if "Contact Person" in wb.sheetnames else []
        docs = list(rows(wb["Vendor Documents"])) if "Vendor Documents" in wb.sheetnames else []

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

        if (d.get("Country") or "ID") == "ID":
            if e := periksa_nilai("vendor.npwp_nitku", d.get("NITKU", "")):
                errs.append(f"NITKU: {e}")

        milik = [b for _, b in banks if kunci(b) == kunci(d)]
        if not milik:
            errs.append("Tidak ada rekening bank")
        for i, b in enumerate(milik, start=1):
            for judul, key in KOLOM_BANK:
                if e := periksa_nilai(key, b.get(judul, "")):
                    errs.append(f"Rekening #{i} · {judul}: {e}")

        for i, ct in enumerate(
            [c for _, c in contacts if kunci(c) == kunci(d)], start=1
        ):
            for judul, key in KOLOM_KONTAK:
                if e := periksa_nilai(key, ct.get(judul, "")):
                    errs.append(f"Kontak #{i} · {judul}: {e}")

        milik_dok = [x for _, x in docs if kunci(x) == kunci(d)]
        punya = {(x.get("Document Type") or "").strip().lower() for x in milik_dok}
        kurang = [j for j in dokumen_wajib(d.get("Country"), d.get("Record Type"),
                                           d.get("Vendor Tax Category"), d.get("PKP Status"))
                  if j.lower() not in punya]
        if kurang:
            errs.append(f"Dokumen wajib belum ada: {', '.join(kurang)}")

        # Cerminan periksaDokumenBank: tiap rekening wajib punya keduanya.
        if milik:
            ada_bank = [set() for _ in milik]
            for x in milik_dok:
                jenis = (x.get("Document Type") or "").strip()
                if jenis.lower() not in {j.lower() for j in DOK_BANK}:
                    continue
                angka = re.sub(r"\D", "", x.get("Bank Account") or "")
                if not angka:
                    idx = 0 if len(milik) == 1 else None
                else:
                    idx = next((i for i, b in enumerate(milik)
                                if re.sub(r"\D", "", b.get("Bank Account Number") or "")
                                and re.sub(r"\D", "", b.get("Bank Account Number") or "") in angka), None)
                if idx is not None:
                    ada_bank[idx].add(jenis.lower())
            for i, b in enumerate(milik):
                for j in DOK_BANK:
                    if j.lower() not in ada_bank[i]:
                        errs.append(f"Rekening #{i + 1}: dokumen {j} belum ada")

        for i, dok in enumerate(milik_dok, start=1):
            jenis = dok.get("Document Type", "")
            if not jenis:
                errs.append(f"Dokumen #{i}: Document Type kosong")
                continue
            n = DIGIT_DOKUMEN.get(jenis)
            nomor = dok.get("Document Number", "")
            if n and nomor and (len(nomor) != n or not nomor.isdigit()):
                errs.append(f"Dokumen #{i}: Nomor {jenis} harus {n} angka, tanpa spasi atau tanda baca")
            for kolom in ("Valid From / Issued", "Valid To"):
                v = dok.get(kolom, "")
                if v and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", v):
                    errs.append(f'Dokumen #{i} · {kolom}: tanggal "{v}" tidak terbaca, tulis sebagai YYYY-MM-DD')

        pajak = [t for _, t in taxes if kunci(t) == kunci(d)]
        if not pajak:
            errs.append("Tidak ada objek pajak")
        for i, t in enumerate(pajak, start=1):
            nomor = f"Objek pajak #{i}"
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
