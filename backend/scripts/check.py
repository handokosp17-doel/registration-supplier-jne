#!/usr/bin/env python3
"""Pemeriksa statis ringan untuk kode Go di repositori ini.

    python3 backend/scripts/check.py

BUKAN pengganti `go build`. Ia tidak memahami tipe, jadi kesalahan seperti
argumen yang tertukar atau nilai yang tidak bisa dipanggil tetap lolos —
satu-satunya yang menangkap itu adalah kompilator Go sendiri.

Gunanya adalah menangkap sebagian kesalahan TANPA toolchain Go, dan menyimpan
aturan yang pernah kecolongan supaya tidak terulang. Setiap aturan di sini lahir
dari kesalahan yang benar-benar pernah terjadi:

    const + len(slice)  — pernah menggagalkan build di CI/Docker
    impor tak terpakai  — Go menolaknya sebagai error, bukan peringatan
    lingkaran impor     — pesan kompilatornya jauh dari sumber masalahnya
    simbol tak dikenal  — biasanya sisa dari perubahan nama yang tanggung
"""

import collections
import os
import re
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")

# Alias impor yang tidak sama dengan segmen terakhir path-nya.
KNOWN_ALIAS = {"v2": "excelize"}


def scrub(src: str, blank_strings: bool = True) -> str:
    """Kosongkan komentar (dan opsional string), panjang teks dipertahankan."""
    out = list(src)
    i, n = 0, len(src)
    while i < n:
        c = src[i]
        if c in "\"`'":
            quote, j = c, i + 1
            while j < n:
                if quote != "`" and src[j] == "\\":
                    j += 2
                    continue
                if src[j] == quote:
                    j += 1
                    break
                j += 1
            if blank_strings:
                for k in range(i + 1, min(j - 1, n)):
                    if out[k] != "\n":
                        out[k] = " "
            i = j
            continue
        if src.startswith("//", i):
            j = src.find("\n", i)
            j = n if j < 0 else j
            for k in range(i, j):
                out[k] = " "
            i = j
            continue
        if src.startswith("/*", i):
            j = src.find("*/", i)
            j = n if j < 0 else j + 2
            for k in range(i, j):
                if src[k] != "\n":
                    out[k] = " "
            i = j
            continue
        i += 1
    return "".join(out)


def go_files():
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if not d.startswith(".")]
        for name in filenames:
            if name.endswith(".go"):
                yield os.path.join(dirpath, name)



# Paket stdlib yang dipakai di repo ini. Sengaja daftar tertutup, bukan seluruh
# pustaka standar: yang dijaga adalah kekeliruan yang benar-benar mungkin
# terjadi di sini, dan daftar pendek tidak pernah salah menuduh.
STDLIB = [
    "strings", "strconv", "fmt", "errors", "time", "sort", "math",
    "os", "log", "regexp", "bytes", "io", "net", "path", "context", "encoding",
]


def check_missing_stdlib(files):
    """Paket stdlib yang DIPAKAI tetapi tidak diimpor.

    Go menolaknya sebagai error, sama seperti impor tak terpakai — tetapi
    pemeriksa ini dulu hanya melihat arah sebaliknya. Akibatnya sebuah fungsi
    baru yang memanggil strings.Split tanpa menambah importnya dinyatakan lolos,
    dan kegagalannya baru muncul saat build sungguhan.
    """
    problems = []
    for path in files:
        rel = os.path.relpath(path, ROOT)
        src = open(path, encoding="utf-8").read()
        code = scrub(src)

        # Dibaca dari sumber yang STRINGNYA MASIH UTUH. scrub() biasa
        # mengosongkan isi string, sehingga `import "log"` menjadi `import "   "`
        # dan setiap impor satu baris tampak tidak pernah ada — persis dua
        # positif palsu yang muncul saat pemeriksa ini pertama dijalankan.
        keep = scrub(src, blank_strings=False)
        block = re.search(r"import\s*\(([^)]*)\)", keep, re.S)
        imported = set(re.findall(r'"([^"]+)"', block.group(1))) if block else set()
        imported |= set(re.findall(r'^import\s+"([^"]+)"', keep, re.M))
        names = {p.rsplit("/", 1)[-1] for p in imported}

        for pkg in STDLIB:
            if pkg in names:
                continue
            if re.search(r"\b" + pkg + r"\.[A-Z]\w*", code):
                problems.append(f"[IMPOR HILANG] {rel}: {pkg} dipakai tetapi tidak diimpor")
    return problems


def main() -> int:
    problems = []
    imports = collections.defaultdict(set)
    exported = collections.defaultdict(set)
    # nama -> "slice" | "array", untuk aturan const + len().
    collection_kind = {}
    # package -> {nama import: path}, dan package -> {nama tingkat-package: (berkas, baris)}
    package_imports = collections.defaultdict(dict)
    package_level = collections.defaultdict(dict)

    files = sorted(go_files())

    for path in files:
        rel = os.path.relpath(path, ROOT)
        src = open(path, encoding="utf-8").read()
        code = scrub(src)
        with_strings = scrub(src, blank_strings=False)

        for open_ch, close_ch in [("{", "}"), ("(", ")"), ("[", "]")]:
            if code.count(open_ch) != code.count(close_ch):
                problems.append(f"[KURUNG] {rel}: {open_ch}{close_ch} tidak seimbang")

        package = re.search(r"^package\s+(\w+)", code, re.M).group(1)

        block = re.search(r"import\s*\(([^)]*)\)", with_strings, re.S)
        if block:
            body = code[block.end():]
            for line in block.group(1).splitlines():
                line = line.strip()
                if not line:
                    continue
                parts = line.split()
                import_path = parts[-1].strip('"')
                alias = parts[0].strip('"') if len(parts) == 2 else import_path.rsplit("/", 1)[-1]
                if alias == "_":
                    continue
                alias = KNOWN_ALIAS.get(alias, alias)
                package_imports[package][alias] = import_path
                if import_path.startswith("backend/"):
                    imports[package].add(import_path.rsplit("/", 1)[-1])
                if not re.search(r"\b" + re.escape(alias) + r"\s*\.", body):
                    problems.append(f"[IMPOR TAK TERPAKAI] {rel}: {alias}")

        for line_no, line in enumerate(code.split("\n"), 1):
            # Deklarasi tingkat-package: tanpa indentasi, dan bukan metode.
            m = re.match(r"^(?:func|type|var|const)\s+(\w+)\b", line)
            if m and not line.startswith("func ("):
                package_level[package].setdefault(m.group(1), (rel, line_no))

        for name in re.findall(r"^func\s+(?:\([^)]*\)\s*)?([A-Z]\w*)", code, re.M):
            exported[package].add(name)
        for name in re.findall(r"^(?:var|const|type)\s+([A-Z]\w*)", code, re.M):
            exported[package].add(name)
        for group in re.findall(r"^(?:var|const|type)\s*\((.*?)^\)", code, re.M | re.S):
            exported[package] |= set(re.findall(r"^\s*([A-Z]\w*)", group, re.M))

        # var x = []T{  → slice;  var x = [...]T{ atau [4]T{ → array
        for name, bracket in re.findall(r"^var\s+(\w+)\s*=\s*\[([^\]]*)\]", code, re.M):
            collection_kind[name] = "slice" if bracket == "" else "array"

    # ---- const yang memakai len() atas slice ----
    #
    # len(x) hanya konstan bila x sebuah array. Untuk slice, kompilator menolak
    # dengan "is not constant" — dan itu baru ketahuan saat build sungguhan.
    for path in files:
        rel = os.path.relpath(path, ROOT)
        code = scrub(open(path, encoding="utf-8").read())
        for line_no, line in enumerate(code.split("\n"), 1):
            m = re.search(r"^\s*const\s+\w+\s*=.*?\blen\((\w+)\)", line)
            if not m:
                continue
            target = m.group(1)
            if collection_kind.get(target) == "slice":
                problems.append(
                    f"[CONST + LEN SLICE] {rel}:{line_no}: len({target}) bukan konstanta — "
                    f"jadikan {target} array dengan [...]T{{…}}"
                )

    # ---- raw string yang tertutup lebih awal ----
    #
    # Skema database ditulis sebagai raw string Go yang dibuka dan ditutup
    # backtick. Backtick TIDAK bisa di-escape di dalamnya: satu saja di tengah
    # isi — misalnya untuk mengutip nama kolom di komentar SQL — langsung
    # menutup string itu, dan sisa SQL-nya dibaca sebagai kode Go.
    #
    # Menghitung backtick tidak menolong: yang liar berpasangan dengan penutup
    # aslinya, jadi jumlahnya tetap genap. Yang membedakan adalah APA yang
    # menyusul setelah string ditutup — pada kode sehat selalu tanda baca,
    # kata kunci deklarasi, atau pemanggilan; bukan kata biasa.
    #
    # Hanya raw string BERBARIS BANYAK yang diperiksa. Tag struct juga memakai
    # backtick tetapi selalu satu baris, dan yang menyusulnya memang nama field
    # berikutnya — bukan tanda ada yang putus.
    FOLLOWERS = re.compile(r"^(?:[)\],;+}]|const\b|var\b|func\b|type\b|return\b|\.\w)")
    for path in files:
        rel = os.path.relpath(path, ROOT)
        # Komentar dibuang lebih dulu: backtick di dalam komentar Go tidak
        # membuka string apa pun, jadi ia hanya akan mengacaukan pemasangan.
        src = scrub(open(path, encoding="utf-8").read(), blank_strings=False)

        i = 0
        while True:
            open_at = src.find("`", i)
            if open_at < 0:
                break
            close_at = src.find("`", open_at + 1)
            if close_at < 0:
                problems.append(f"[RAW STRING TERBUKA] {rel}: backtick tanpa pasangan")
                break

            content = src[open_at + 1:close_at]
            if "\n" in content:
                rest = src[close_at + 1:].lstrip(" \t\r\n")
                if rest and not FOLLOWERS.match(rest):
                    line_no = src.count("\n", 0, close_at) + 1
                    problems.append(
                        f"[RAW STRING TERPUTUS] {rel}:{line_no}: setelah backtick penutup "
                        f"menyusul {rest.splitlines()[0][:45]!r} — "
                        f"kemungkinan ada backtick di dalam isi string"
                    )
                    break
            i = close_at + 1

    # ---- nama tingkat-package yang bertabrakan dengan nama import ----
    #
    # Di Go, nama import berlaku untuk SELURUH package, bukan hanya berkas
    # tempat importnya ditulis. Jadi `type scanner func(...)` di satu berkas
    # bertabrakan dengan `import "backend/internal/scanner"` di berkas lain
    # pada package yang sama — dan pesan kompilatornya menunjuk ke berkas yang
    # tidak diubah siapa pun, sehingga sulit dilacak.
    for package, names in package_level.items():
        for name, (rel, line_no) in sorted(names.items()):
            if name in package_imports.get(package, {}):
                source = package_imports[package][name]
                problems.append(
                    f"[TABRAKAN NAMA IMPOR] {rel}:{line_no}: '{name}' tingkat-package "
                    f"bertabrakan dengan import \"{source}\" di package yang sama — ganti namanya"
                )

    # ---- lingkaran impor ----
    def cycle(pkg, seen=()):
        if pkg in seen:
            return seen + (pkg,)
        for nxt in imports.get(pkg, ()):
            found = cycle(nxt, seen + (pkg,))
            if found:
                return found
        return None

    for pkg in list(imports):
        found = cycle(pkg)
        if found:
            problems.append("[LINGKARAN IMPOR] " + " -> ".join(found))
            break

    # ---- simbol lintas package yang tidak dikenal ----
    names = "|".join(sorted(exported))
    for path in files:
        rel = os.path.relpath(path, ROOT)
        code = scrub(open(path, encoding="utf-8").read())
        for pkg, symbol in re.findall(r"\b(" + names + r")\.([A-Z]\w*)", code):
            if symbol in exported[pkg]:
                continue
            # `scanner` juga nama lazim untuk variabel bufio.Scanner.
            if pkg == "scanner" and symbol in ("Text", "Err", "Scan", "Bytes"):
                continue
            problems.append(f"[SIMBOL TAK DIKENAL] {rel}: {pkg}.{symbol}")

    problems += check_missing_stdlib(files)
    problems += check_sql(files)
    problems += check_sql_args(files)
    problems += check_dead_and_dupes(files)

    problems = sorted(set(problems))
    for problem in problems:
        print(problem)

    print(f"\n{len(files)} berkas Go diperiksa — " +
          ("semua lolos" if not problems else f"{len(problems)} masalah"))
    print("Catatan: ini bukan pengganti `go build`.")
    return 1 if problems else 0


def check_dead_and_dupes(files):
    """Dua kelas kesalahan yang tidak terlihat di berkas mana pun sendirian.

    1. Kunci kembar di map literal — Go MENOLAKNYA saat compile, tetapi kembaran
       itu bisa berjarak ratusan baris sehingga tidak terlihat saat menyunting.
    2. Variabel tingkat-package yang tidak dipakai lagi. Go membiarkannya lolos
       (berbeda dari variabel lokal), jadi ia menumpuk diam-diam sampai ada yang
       mengira ia masih menyetir sesuatu.
    """
    problems = []

    for path in files:
        rel = os.path.relpath(path, ROOT)
        # Komentar dibuang, TETAPI isi string dipertahankan: yang dibandingkan
        # justru nilai stringnya. Memakai scrub penuh membuat semua kunci
        # menjadi spasi kosong dan setiap map dengan dua kunci sepanjang sama
        # dilaporkan kembar.
        code = scrub(open(path, encoding="utf-8").read(), blank_strings=False)

        # ---- impor kembar dalam satu berkas ----
        #
        # Go menolaknya ("redeclared in this block"), dan satu berkas yang gagal
        # membuat SELURUH package gagal — editor lalu menggarisbawahi setiap
        # impor di setiap berkas package itu, sehingga sumbernya justru paling
        # sulit ditemukan. Pemeriksa lama hanya melihat impor yang tidak
        # terpakai, bukan yang ganda.
        blok = re.search(r"^import \(\n(.*?)^\)", code, re.S | re.M)
        if blok:
            jalur = re.findall(r'"([^"]+)"', blok.group(1))
            for j, n in collections.Counter(jalur).items():
                if n > 1:
                    problems.append(f"[IMPOR KEMBAR] {rel}: \"{j}\" diimpor {n} kali")

        # ---- kunci kembar dalam satu map literal ----
        for m in re.finditer(r"map\[string\][^{]*\{", code):
            depth, i = 1, m.end()
            while i < len(code) and depth:
                if code[i] == "{":
                    depth += 1
                elif code[i] == "}":
                    depth -= 1
                i += 1
            isi = code[m.end():i - 1]
            kunci = re.findall(r'"([^"]*)"\s*:', isi)
            for k, n in collections.Counter(kunci).items():
                if n > 1:
                    problems.append(f"[MAP KEMBAR] {rel}: kunci \"{k}\" muncul {n} kali")

    # ---- variabel package yang tidak terpakai ----
    #
    # Dihitung per package: sebuah var boleh dipakai di berkas lain dalam
    # package yang sama, jadi menilainya per berkas akan salah tuduh.
    by_pkg = {}
    for path in files:
        by_pkg.setdefault(os.path.dirname(path), []).append(path)

    for pkg, paths in by_pkg.items():
        gabungan = "\n".join(scrub(open(p, encoding="utf-8").read()) for p in paths)
        for path in paths:
            rel = os.path.relpath(path, ROOT)
            code = scrub(open(path, encoding="utf-8").read())
            for m in re.finditer(r"^\t(re[A-Z]\w*)\s*=\s*regexp\.", code, re.M):
                nama = m.group(1)
                if len(re.findall(r"\b" + nama + r"\b", gabungan)) <= 1:
                    problems.append(f"[TIDAK TERPAKAI] {rel}: {nama} tidak dipakai di mana pun")

    print(f"[STRUKTUR] {len(files)} berkas diperiksa: impor kembar, kunci map kembar, var mati")
    return problems


def _count_args(text):
    """Jumlah argumen tingkat atas, mengabaikan koma dalam kurung dan string."""
    text = re.sub(r"//[^\n]*", "", text).strip().rstrip(",")
    if not text:
        return 0
    n, depth, i = 1, 0, 0
    while i < len(text):
        c = text[i]
        if c in "\"`":
            q, i = c, i + 1
            while i < len(text) and text[i] != q:
                i += 2 if text[i] == "\\" else 1
        elif c in "([{":
            depth += 1
        elif c in ")]}":
            depth -= 1
        elif c == "," and depth == 0:
            n += 1
        i += 1
    return n


def check_sql_args(files):
    """Cocokkan bentuk SQL dengan argumen Go yang menemaninya.

    Dua kesalahan yang tidak pernah dilihat `go build`, karena keduanya hidup di
    dalam string:

      - INSERT dengan jumlah kolom dan jumlah nilai yang berbeda
      - placeholder tertinggi ($n) yang tidak sama dengan jumlah argumen Go

    Keduanya baru muncul saat query dijalankan — dan untuk INSERT registrasi,
    itu berarti tidak ada satu pun supplier yang bisa mendaftar.
    """
    try:
        import pglast
        from pglast import ast
    except ImportError:
        return []

    problems, checked = [], 0
    for path in files:
        rel = os.path.relpath(path, ROOT)
        src = open(path, encoding="utf-8").read()
        for m in re.finditer(r"`([^`]*)`", src):
            sql = m.group(1)
            if not sql.lstrip()[:6].upper().startswith("INSERT"):
                continue
            try:
                stmt = pglast.parse_sql(sql)[0].stmt
            except Exception:
                continue
            if not isinstance(stmt, ast.InsertStmt) or not stmt.cols:
                continue
            sel = stmt.selectStmt
            if not (isinstance(sel, ast.SelectStmt) and sel.valuesLists):
                continue

            checked += 1
            cols, vals = len(stmt.cols), len(sel.valuesLists[0])
            head = sql.strip().splitlines()[0][:46]
            if cols != vals:
                problems.append(f"[SQL ARG] {rel}: {cols} kolom vs {vals} nilai — {head}")

            ph = [int(x) for x in re.findall(r"\$(\d+)", sql)]
            if not ph:
                continue
            # Argumen Go: dari akhir query sampai penutup pemanggilannya.
            tail = src[m.end():]
            stop = re.search(r"\)\.Scan\(|\); |\)\n", tail)
            if not stop:
                continue
            args = _count_args(tail[: stop.start()].lstrip(", \n\t"))
            if args and max(ph) != args:
                problems.append(
                    f"[SQL ARG] {rel}: placeholder tertinggi ${max(ph)} vs {args} argumen Go — {head}")

    print(f"[SQL ARG] {checked} INSERT dicocokkan dengan argumennya")
    return problems


def check_sql(files):
    """Menjalankan setiap SQL literal lewat parser Postgres yang sesungguhnya.

    `go build` tidak pernah melihat isi string, jadi SQL yang salah baru
    ketahuan saat backend jalan — dan untuk migrasi, itu berarti backend gagal
    start. pglast memakai parser Postgres asli, jadi yang lolos di sini adalah
    yang akan diterima databasenya.

    Bersifat opsional: tanpa pglast terpasang, pemeriksaan ini dilewati dengan
    keterangan, bukan dianggap lulus diam-diam.
    """
    try:
        import pglast
    except ImportError:
        print("[SQL] dilewati — pasang `pglast` untuk memeriksa SQL "
              "(pip install pglast --break-system-packages)")
        return []

    # DO ikut didaftar. Sebelumnya tidak, dan akibatnya sebuah blok
    # DO $$ ... $$ — yang justru paling mudah salah tulis karena isinya PL/pgSQL
    # dan bukan SQL biasa — lolos tanpa diperiksa sama sekali. Yang menyamarkan
    # kegagalannya: jumlah literal yang dicetak tetap naik dari sumber lain,
    # jadi tidak ada tanda bahwa satu berkas dilewati.
    starts = re.compile(r"^\s*(?:--[^\n]*\n\s*)*"
                        r"(SELECT|INSERT|UPDATE|DELETE|WITH|CREATE|ALTER|DROP|DO)\b", re.I)
    problems, checked, plpgsql_checked = [], 0, 0
    for path in files:
        rel = os.path.relpath(path, ROOT)
        src = open(path, encoding="utf-8").read()
        for raw in re.findall(r"`([^`]*)`", src):
            if not starts.match(raw):
                continue
            # Template fmt.Sprintf: %s selalu berupa nama kolom dari whitelist,
            # jadi diganti satu nama yang sah supaya bentuknya tetap teruji.
            sql = raw.replace("%s", "col_x")
            checked += 1
            try:
                pglast.parse_sql(sql)
            except Exception as err:
                head = raw.strip().splitlines()[0][:60]
                problems.append(f"[SQL] {rel}: {head} -> {str(err).splitlines()[0][:80]}")
                continue

            # Blok DO perlu satu langkah lagi.
            #
            # parse_sql hanya mengurai SELUBUNGNYA — bagi parser SQL, isi
            # $$ ... $$ tidak lebih dari sebuah string. Sebuah blok dengan
            # PL/pgSQL yang jelas-jelas salah tulis tetap dinyatakan lolos.
            # Itu bukan sekadar kurang teliti: blok DO dipakai untuk migrasi,
            # dan migrasi yang gagal berarti backend tidak menyala sama sekali.
            if re.match(r"^\s*(?:--[^\n]*\n\s*)*DO\b", sql, re.I):
                plpgsql_checked += 1
                try:
                    pglast.parse_plpgsql(sql)
                except Exception as err:
                    head = sql.strip().splitlines()[0][:60]
                    problems.append(
                        f"[PLPGSQL] {rel}: {head} -> {str(err).splitlines()[0][:80]}")
    print(f"[SQL] {checked} literal diperiksa parser Postgres"
          f" ({plpgsql_checked} di antaranya blok DO, isinya ikut diurai)")
    return problems


if __name__ == "__main__":
    sys.exit(main())
