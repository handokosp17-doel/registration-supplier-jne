// Pemeriksa kamus terjemahan.
//
// Karena kuncinya adalah kalimat Bahasa Indonesia itu sendiri, mengubah satu
// kata di komponen diam-diam memutus terjemahannya: tidak ada yang gagal, teks
// itu hanya kembali berbahasa Indonesia. Skrip ini yang membuat kejadian
// seperti itu terlihat.
//
// Melaporkan dua hal:
//
//	belum diterjemahkan — dipanggil t()/tf() di kode, tidak ada di kamus
//	tidak terpakai      — ada di kamus, tidak dipanggil di kode mana pun
//
// Keduanya bukan error. Kalimat tanpa terjemahan tampil dalam Bahasa Indonesia,
// dan itu memang perilaku yang dipilih. Skrip ini keluar dengan status 0 supaya
// bisa dijalankan kapan saja tanpa memblokir apa pun; yang dicari adalah
// daftarnya, bukan vonisnya.

import { readdir, readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SCAN_DIRS = ["app", "components", "lib"];

/** Semua berkas .ts/.tsx di bawah dir, tanpa node_modules. */
async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else if ([".ts", ".tsx"].includes(extname(entry.name))) out.push(full);
  }
  return out;
}

// t("…") dan tf("…", …).
//
// Lookbehind (?<![\w.$]) memastikan yang tertangkap benar-benar t/tf, bukan
// ekor identifier lain yang kebetulan berakhiran t seperti parseInt( atau
// split(. Isi stringnya tidak boleh melewati baris — literal yang membentang
// beberapa baris tidak ada di kode ini, dan mengizinkannya membuat satu tanda
// kutip yang jauh terjaring sebagai kalimat raksasa.
const CALL = /(?<![\w.$])tf?\(\s*(["'])((?:\\.|(?!\1)[^\\\n])*)\1/g;

function unescape(s) {
  return s.replace(/\\(["'\\])/g, "$1");
}

const files = (await Promise.all(SCAN_DIRS.map((d) => walk(join(ROOT, d))))).flat();

const used = new Set();
// Seluruh teks sumber, untuk menilai "tidak terpakai".
//
// Sebagian kalimat sampai ke t() lewat variabel — t(label), t(p.label),
// t(STATUS_LABEL[s]) — dan tidak mungkin dilacak secara statis. Karena kuncinya
// adalah kalimat itu sendiri, kehadiran teksnya di mana pun di kode sudah cukup
// menjadi bukti ia masih dipakai.
const corpus = [];
for (const file of files) {
  if (file.includes("locales/")) continue;
  const src = await readFile(file, "utf8");

  for (const m of src.matchAll(CALL)) used.add(unescape(m[2]));
  corpus.push(src);
}

const { en } = await import(join(ROOT, "lib/locales/en.ts")).catch(async () => {
  // Node tidak bisa mengimpor .ts langsung. Kunci dibaca dari teksnya —
  // cukup untuk membandingkan, dan menghindari menambah satu dependensi
  // hanya demi sebuah skrip pemeriksa.
  const src = await readFile(join(ROOT, "lib/locales/en.ts"), "utf8");
  const dict = {};
  for (const m of src.matchAll(/^\s{2}"((?:\\.|[^"\\])*)":/gm)) dict[unescape(m[1])] = true;
  return { en: dict };
});

const translated = new Set(Object.keys(en));

// Kunci di bawah penanda @dinamis tidak pernah muncul sebagai literal di kode:
// kalimatnya dikirim server, lalu dilewatkan lewat t(nilaiDariServer). Pemeriksa
// tidak bisa membuktikan pemakaiannya, jadi ia berhenti menebak — melaporkannya
// sebagai "tidak terpakai" hanya akan melatih orang mengabaikan laporan ini.
const dictSrc = await readFile(join(ROOT, "lib/locales/en.ts"), "utf8");
const dynamicKeys = new Set();
{
  let inDynamic = false;
  for (const line of dictSrc.split("\n")) {
    if (line.trimStart().startsWith("//")) {
      if (line.includes("----------")) inDynamic = line.includes("@dinamis");
      continue;
    }
    const m = line.match(/^  "((?:\\.|[^"\\])*)":/);
    if (m && inDynamic) dynamicKeys.add(unescape(m[1]));
  }
}
const missing = [...used].filter((k) => !translated.has(k)).sort();
const allSource = corpus.join("\n");
const unusedKeys = [...translated]
  .filter((k) => !used.has(k) && !allSource.includes(k) && !dynamicKeys.has(k))
  .sort();

const pad = (n) => String(n).padStart(4);
console.log(`\n  ${pad(files.length)} berkas dipindai`);
console.log(`  ${pad(used.size)} kalimat dipakai di kode`);
console.log(`  ${pad(translated.size)} kalimat ada di kamus EN`);
console.log(`  ${pad(dynamicKeys.size)} di antaranya datang dari server (@dinamis)\n`);

if (missing.length) {
  console.log(`  BELUM DITERJEMAHKAN (${missing.length}) — akan tampil dalam Bahasa Indonesia:`);
  for (const k of missing) console.log(`    · ${k}`);
  console.log("");
}

if (unusedKeys.length) {
  console.log(`  TIDAK TERPAKAI (${unusedKeys.length}) — kalimatnya mungkin sudah diubah di kode:`);
  for (const k of unusedKeys) console.log(`    · ${k}`);
  console.log("");
}

if (!missing.length && !unusedKeys.length) console.log("  Kamus dan kode selaras.\n");

// ================= Penjaga: terjemahan tidak boleh ikut tersimpan =================
//
// Toggle bahasa hanya boleh mengubah yang DIBACA, tidak yang DISIMPAN. Objek
// pajak yang dipilih supplier menentukan tarif dan jenis PPh yang dipotong
// JNE — kalau nilainya ikut berubah jadi Bahasa Inggris, yang rusak bukan
// tampilan melainkan perhitungan pajaknya.
//
// Pemeriksa ini menolak t()/tf() yang muncul di posisi tempat nilai dikirim ke
// server atau disimpan ke state: fd.append(...), body JSON, dan seluruh setter
// form. Ia sengaja hanya melihat argumen NILAI — label dan placeholder di baris
// yang sama tidak ikut tertuduh.
const SINK = /(?:fd\.append\(\s*"[^"]+"\s*,|set(?:Form|Row|Doc|Contact|Proposals|Edits)?\(|onSelect=\{\(\w+\)\s*=>)/;

const leaks = [];
for (const file of files) {
  if (file.includes("locales/")) continue;
  const src = await readFile(file, "utf8");
  src.split("\n").forEach((line, i) => {
    if (line.trimStart().startsWith("//")) return;
    const m = SINK.exec(line);
    if (!m) return;
    // Hanya periksa sisa baris setelah titik masuk sink itu.
    const rest = line.slice(m.index + m[0].length);
    // Buang atribut tampilan yang kebetulan ada di baris yang sama.
    const value = rest.replace(/\b(?:placeholder|title|label|aria-label)=\{[^}]*\}/g, "");
    if (/(?<![\w.$])tf?\(/.test(value)) {
      leaks.push(`${file.replace(ROOT, "")}:${i + 1}  ${line.trim().slice(0, 100)}`);
    }
  });
}

if (leaks.length) {
  console.log(`  TERJEMAHAN BOCOR KE DATA TERSIMPAN (${leaks.length}):`);
  for (const l of leaks) console.log(`    · ${l}`);
  console.log("");
  process.exitCode = 1;
} else {
  console.log("  Tidak ada terjemahan yang ikut tersimpan — nilai tetap Bahasa Indonesia.\n");
}
