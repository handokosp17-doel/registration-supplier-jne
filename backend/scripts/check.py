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

    problems = sorted(set(problems))
    for problem in problems:
        print(problem)

    print(f"\n{len(files)} berkas Go diperiksa — " +
          ("semua lolos" if not problems else f"{len(problems)} masalah"))
    print("Catatan: ini bukan pengganti `go build`.")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
