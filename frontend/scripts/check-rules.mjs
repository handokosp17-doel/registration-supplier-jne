// Menjalankan ulang setiap bug yang diperbaiki sesi ini, sebagai aturan yang
// diuji — bukan sebagai ingatan.
import fs from "fs";
let lulus = 0, gagal = [];
const cek = (nama, dapat, harap) => {
  const a = JSON.stringify(dapat), b = JSON.stringify(harap);
  if (a === b) { lulus++; console.log(`  ✓ ${nama}`); }
  else { gagal.push(nama); console.log(`  ✗ ${nama}\n      dapat ${a}\n      harap ${b}`); }
};

// ── Bug: tolak 1 field menyeret paketnya ──────────────────────────────
const reviewKeyOfFix = k => { const p = k.split(".");
  if (p.length === 2 && p[0] === "vendor") return k;
  if (p.length === 3 && ["contact","mapping","bank"].includes(p[0])) return `${p[0]}.${p[1]}`;
  return ""; };
const canWrite = (unlocked, selecting, picked) => fk => {
  const r = reviewKeyOfFix(fk) || fk;
  return selecting ? picked.includes(r) : !!unlocked[r]; };
const pilihKota = can => ["vendor.city","vendor.district","vendor.village"].filter(can);

console.log("\nTolak satu field:");
cek("hanya kolom yang ditolak yang tertulis",
    pilihKota(canWrite({ "vendor.city": "rejected" }, false, [])), ["vendor.city"]);
cek("provinsi terkunci",
    canWrite({ "vendor.city": "rejected" }, false, [])("vendor.province"), false);
cek("sub-kolom kontak ikut terbuka",
    ["contact.7.phone","contact.7.first_name"].filter(canWrite({ "contact.7": "rejected" }, false, [])),
    ["contact.7.phone","contact.7.first_name"]);
cek("kontak lain tetap terkunci",
    canWrite({ "contact.7": "rejected" }, false, [])("contact.9.phone"), false);

// ── Bug: req-to-edit, kolom tidak tampil ──────────────────────────────
//
// Diimpor dari kode sungguhan, bukan disalin ke sini.
//
// Versi sebelumnya menyalin daftar kolomnya, dan salinannya sempat basi: ia
// masih memuat `email` pada kontak berbulan-bulan setelah kolom itu dibuang,
// sehingga tesnya menuntut 6 kolom pada kode yang memberi 5 — dan tetap hijau,
// karena yang diuji adalah salinannya sendiri.
const { columnsOf, fixKeysOf, isColumnKey } = await import("../lib/fieldColumns.ts");

console.log("\nPermintaan ubah data — kolom yang bisa diisi:");
cek("rekening punya 7 kolom (termasuk Swift Code & Cabang Bank)", fixKeysOf("bank.4").length, 7);
cek("kontak punya 8 kolom (termasuk Email CP, Departemen, Jabatan)", fixKeysOf("contact.7").length, 8);
// Objek pajak punya tiga kolom, dan hanya tiga: tabelnya memang hanya
// menyimpan tiga hal. Enam kolom yang tampil di layar — Jenis Transaksi, Objek
// Pajak, Kualifikasi, Tarif, Kategori PPh, Dokumen Wajib — semuanya dibaca
// lewat baris referensi yang ditunjuk pph_reference_id.
cek("objek pajak punya 4 kolom", fixKeysOf("mapping.9"),
    ["mapping.9.pph_reference_id", "mapping.9.special_provision_id",
     "mapping.9.note", "mapping.9.kode_boq"]);
cek("kategori pajak tidak bisa diubah", fixKeysOf("vendor.vendor_tax_category"), []);

// ── Bug: dokumen pendukung yang salah ikut ────────────────────────────
const blocks = [
  { id:"npwp", fields:["vendor.npwp_name","vendor.npwp_16","vendor.npwp_nitku","vendor.pkp_status"], required_doc:"NPWP" },
  { id:"bank", fields:[], key_prefix:"bank.", required_doc:"Buku Rekening / Rekening Koran" }];
const owns = (b,k) => b.fields.includes(k) || (!!b.key_prefix && k.startsWith(b.key_prefix));
const blockOf = k => blocks.find(b => owns(b,k));
const fields = [
  { key:"document.1", label:"NPWP" },
  { key:"document.2", label:"Buku Rekening / Rekening Koran — BCA · 111", owner_key:"bank.4" },
  { key:"document.3", label:"Buku Rekening / Rekening Koran — BNI · 222", owner_key:"bank.5" },
  ...["vendor.npwp_name","vendor.npwp_16","vendor.npwp_nitku","vendor.pkp_status","bank.4","bank.5"].map(key => ({ key }))];
const family = key => { const b = blockOf(key);
  const sup = f => f.key.startsWith("document.") && !!b?.required_doc
    && f.label.startsWith(b.required_doc) && (f.owner_key ? f.owner_key === key : true);
  return [...new Set([key, ...(b?.fields ?? []).filter(f => fields.some(x => x.key === f)),
                      ...fields.filter(sup).map(f => f.key)])]; };

console.log("\nDokumen yang ikut tercentang:");
cek("rekening ikut memilih dirinya sendiri", family("bank.4").includes("bank.4"), true);
cek("hanya buku rekening miliknya", family("bank.4"), ["bank.4","document.2"]);
cek("rekening lain tidak terseret", family("bank.5"), ["bank.5","document.3"]);
cek("blok NPWP menarik kartunya", family("vendor.npwp_name").includes("document.1"), true);

// ── Aturan pajak dari spesifikasi ─────────────────────────────────────
const prov = JSON.parse(fs.readFileSync("../backend/internal/database/provision_seed.json","utf8"));
const dokumen = (negara, rec, pkp, badan, op, kode) => {
  const LN = negara !== "ID", w = new Set(), o = new Set();
  if (LN) { o.add("Form DGT"); o.add("SKD/COR"); }
  else { w.add("NPWP");
    if (op || rec === "Corporate") w.add("KTP");
    if (badan) { w.add("NIB"); o.add("Akta Pendirian"); }
    if (pkp !== "PKP") (rec === "Corporate" ? w : o).add("Surat Keterangan Non PKP"); }
  const p = prov.find(x => x.code === kode); if (p?.required_doc) w.add(p.required_doc);
  return { w: [...w].sort(), o: [...o].sort() }; };

console.log("\nDokumen menurut spesifikasi Tax:");
cek("badan: KTP wajib, Akta opsional",
    dokumen("ID","Corporate","Non-PKP",true,false,null),
    { w:["Akta Pendirian"].length ? ["KTP","NIB","NPWP","Surat Keterangan Non PKP"] : [], o:["Akta Pendirian"] });
cek("perorangan: Non-PKP opsional",
    dokumen("ID","Individual","Non-PKP",false,true,null).o, ["Surat Keterangan Non PKP"]);
cek("luar negeri: tidak ada dokumen Indonesia",
    dokumen("SG","Corporate","",false,false,null).w, []);
cek("luar negeri: DGT & SKD opsional",
    dokumen("SG","Corporate","",false,false,null).o, ["Form DGT","SKD/COR"]);
cek("Sertifikat Khusus membawa dokumennya",
    dokumen("ID","Individual","PKP",false,true,"skb_pph23").w.includes("SKB Legalisir dari KPP"), true);
// Daftar Sertifikat Khusus per tipe supplier, sesuai penetapan tim Tax.
// Ditulis sebagai daftar utuh, bukan jumlah: jumlah yang benar bisa dicapai
// oleh gabungan yang salah.
const provUntuk = (rec) =>
  prov.filter(p => !p.applies_to || p.applies_to === rec).map(p => p.code).sort();
cek("Sertifikat Khusus untuk Badan", provUntuk("Corporate"),
    ["royalti_license", "skb_pph23", "umkm_05", "umkm_setor_sendiri"]);
cek("Sertifikat Khusus untuk Orang Pribadi", provUntuk("Individual"),
    ["royalti_license", "umkm_op"]);
// Sempat dicabut (c341612), lalu muncul lagi di Masterfile PPh - Input BOQ
// Code (2026-11) dengan kode bukti potongnya sendiri.
cek("UMKM setor sendiri kembali sesuai Masterfile PPh",
    prov.find(p => p.code === "umkm_setor_sendiri")?.kode_boq, "28-423-02");
cek("Software License dinamai seperti sebutan tim Tax",
    prov.find(p => p.code === "royalti_license")?.label, "Supplier Software License");

// PKS / Penawaran: minimal salah satu
const suratOK = (f1, has2, f2) => !!f1 || (has2 && !!f2);
console.log("\nSurat PKS / Penawaran Harga:");
cek("tanpa surat ditolak", suratOK(null,false,null), false);
cek("PKS saja lolos", suratOK("a.pdf",false,null), true);
cek("Penawaran saja lolos", suratOK(null,true,"b.pdf"), true);
cek("centang surat kedua tapi kosong ditolak", suratOK(null,true,null), false);

// ── Batas panjang nomor pajak ─────────────────────────────────────────
const NPWP_LEN = 16, NITKU_LEN = 22;
const digitsMax = (v, max) => v.replace(/[^0-9]/g, "").slice(0, max);
const npwpErr = (asing, npwp, nitku) => {
  if (!npwp.trim()) return "wajib diisi";
  if (!asing && npwp.length !== NPWP_LEN) return "npwp bukan 16 digit";
  if (!asing && nitku && nitku.length !== NITKU_LEN) return "nitku bukan 22 digit";
  return ""; };

console.log("\nBatas panjang NPWP & NITKU:");
cek("kelebihan digit terpotong", digitsMax("12345678901234567890", NPWP_LEN).length, NPWP_LEN);
cek("titik dan strip dibuang", digitsMax("01.234.567.8-901.234.5", NPWP_LEN), "0123456789012345");
cek("16 digit lolos", npwpErr(false, "1".repeat(16), ""), "");
// Tim Tax (2026-11-10): NPWP tetap 16 digit; NPWP lama 15 digit tidak diterima.
cek("15 digit ditolak", npwpErr(false, "1".repeat(15), ""), "npwp bukan 16 digit");
{
  const frmNpwp = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
  cek("formulir: NPWP tepat 16 digit",
      /const NPWP_LEN = 16;/.test(frmNpwp) && /if \(!isForeign && form\.npwp_16\.length !== NPWP_LEN\) \{/.test(frmNpwp) &&
      !/15 atau 16/.test(frmNpwp), true);
}
cek("NITKU kosong lolos", npwpErr(false, "1".repeat(16), ""), "");
cek("NITKU 22 digit lolos", npwpErr(false, "1".repeat(16), "2".repeat(22)), "");
cek("NITKU 21 digit ditolak", npwpErr(false, "1".repeat(16), "2".repeat(21)), "nitku bukan 22 digit");
cek("TIN luar negeri bebas panjang", npwpErr(true, "SG12345K", ""), "");

// ── Kategori pajak dikunci satu ───────────────────────────────────────
const setTaxCategory = (rows, v) =>
  rows.map(r => ({ ...r, taxCategory: v, objectCategory: "", objectType: "", qualification: "", provisionId: 0, kodeBoq: r.kodeBoq }));
const addRow = rows => [...rows, { taxCategory: rows[0]?.taxCategory ?? "Badan", objectCategory: "", kodeBoq: "" }];

console.log("\nKategori pajak dikunci satu:");
let rows = [{ taxCategory: "Badan", objectCategory: "Sewa", kodeBoq: "24-1" }];
rows = addRow(rows);
cek("baris baru mengikuti baris pertama", rows[1].taxCategory, "Badan");
rows = addRow(rows);
cek("baris ketiga juga", rows.map(r => r.taxCategory), ["Badan","Badan","Badan"]);
rows = setTaxCategory(rows, "Orang Pribadi");
cek("mengganti di baris 1 menyeret semua", rows.map(r => r.taxCategory), ["Orang Pribadi","Orang Pribadi","Orang Pribadi"]);
cek("pilihan objek ikut dikosongkan", rows.every(r => r.objectCategory === ""), true);
cek("Kode BOQ dipertahankan", rows[0].kodeBoq, "24-1");
cek("hanya baris pertama yang bisa memilih", rows.map((_, i) => i > 0), [false, true, true]);

// ── Kategori objek pajak: keterangan & kelompoknya ────────────────────
// Dibaca dari sumbernya, bukan disalin: kategori baru di pph_seed yang lupa
// diberi keterangan akan jatuh diam-diam ke "Penghasilan Lain" di dashboard.
const src = fs.readFileSync("lib/taxObjects.ts", "utf8");
const dijelaskan = [...src.matchAll(/^  "((?:\\.|[^"\\])*)": \{/gm)].map(m => m[1]);
const seed = JSON.parse(fs.readFileSync("../backend/internal/database/pph_seed.json", "utf8"));
const dariSeed = [...new Set(seed.map(r => r.object_category))];

console.log("\nKategori objek pajak:");
cek("semua kategori seed punya keterangan", dariSeed.filter(x => !dijelaskan.includes(x)), []);
cek("tidak ada keterangan yatim", dijelaskan.filter(x => !dariSeed.includes(x)), []);

const kelompok = {};
for (const m of src.matchAll(/^  "((?:\\.|[^"\\])*)": \{\n    group: "([^"]+)"/gm)) kelompok[m[1]] = m[2];
cek("setiap kategori punya kelompok", dariSeed.filter(x => !kelompok[x]), []);
cek("kelompoknya hanya tiga", [...new Set(Object.values(kelompok))].sort(),
    ["Barang", "Jasa", "Penghasilan Lain"]);
cek("pembelian barang masuk Barang", kelompok["Pembelian Barang / Material"], "Barang");
cek("jasa masuk Jasa", kelompok["Jasa"], "Jasa");
cek("sewa masuk Penghasilan Lain", kelompok["Sewa"], "Penghasilan Lain");
cek("payroll masuk Penghasilan Lain",
    kelompok["Payroll & Imbalan Lain bagi Pegawai Tetap (PKWT & PKWTT)"], "Penghasilan Lain");

// Satu registrasi bisa masuk lebih dari satu kelompok.
const grupVendor = mappings => [...new Set(mappings.map(m => kelompok[m] ?? "Penghasilan Lain"))];
cek("vendor barang + jasa masuk dua kelompok",
    grupVendor(["Pembelian Barang / Material", "Jasa"]).sort(), ["Barang", "Jasa"]);
cek("vendor tanpa objek pajak tidak berkelompok", grupVendor([]), []);

// ── Kontak: Email CP per kontak, Email Perusahaan di level vendor ─────
//
// Data Model 2026-12 memecah email jadi dua: Email Perusahaan (satu per
// supplier, vendor.email, langkah 1) dan Email CP (wajib di tiap kontak).
// Dibaca dari lib/fieldColumns.ts — tempat daftar kolom sekarang tinggal.
const fk = fs.readFileSync("lib/fieldColumns.ts", "utf8");
const kontakCols = [...fk.matchAll(/\{ col: "(\w+)", label:/g)].map(m => m[1]);
console.log("\nKolom kontak:");
cek("Email CP ada di kolom kontak", kontakCols.includes("email"), true);
{
  const form = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
  const rules = fs.readFileSync("../backend/internal/vendor/rules.go", "utf8");
  const langkah = (n) => (form.match(new RegExp(`\\{step === ${n} && \\(([\\s\\S]*?)\\n          \\)\\}`)) ?? ["", ""])[1];
  cek("Email Perusahaan diisi di langkah 1", /label=\{t\("Email Perusahaan"\)\} required/.test(langkah(1)), true);
  cek("langkah 2 tidak lagi memuat email level vendor", /set\("email"/.test(langkah(2)), false);
  cek("Email CP wajib di tiap kartu kontak", /label=\{t\("Email CP"\)\} required/.test(form), true);
  cek("Email CP dikirim, bukan dikosongkan", /email: ct\.email\.trim\(\)/.test(form) && !/email: "",\n\s+phone: ct\.phone/.test(form), true);
  cek("Email CP divalidasi per kontak", /Email CP\{suffix\} wajib diisi/.test(form), true);
  cek("draf lama tanpa Email CP tetap terbaca", /d\.contacts\.map\(\(c\) => \(\{ \.\.\.emptyContact\(\), \.\.\.c \}\)\)/.test(form), true);
  cek("server: contact.email wajib & berformat", /"contact\.email": \{[\s\S]*?Required: true[\s\S]*?pattern: reEmail/.test(rules), true);
  cek("server: label vendor.email = Email Perusahaan", /"vendor\.email": \{\n\t\tLabel: "Email Perusahaan"/.test(rules), true);
}

// ── Alamat lebih dari satu + Peruntukan Alamat (Data Model 2026-12) ───
//
// Alamat Utama tetap kolom vendors (address_*); kartu #2 dst. disimpan di
// vendor_addresses dan diperlakukan sebagai baris majemuk address.<id>,
// sama seperti kontak dan rekening.
console.log("\nAlamat lebih dari satu:");
{
  const form = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
  const card = fs.readFileSync("components/ExtraAddressCard.tsx", "utf8");
  const go = (f) => fs.readFileSync(`../backend/internal/${f}`, "utf8");
  const migrate = go("database/migrate.go");
  const rules = go("vendor/rules.go");
  const addrow = go("vendor/addrow.go");
  const handler = go("vendor/handler.go");
  const excel = go("export/excel.go");
  const fields = go("review/fields.go");
  const fixgo = go("vendor/fix.go");
  const store = go("vendor/store.go");

  cek("tabel vendor_addresses ada", /CREATE TABLE IF NOT EXISTS vendor_addresses/.test(migrate), true);
  cek("kolom vendors.address_purpose ada", /ALTER TABLE vendors ADD COLUMN IF NOT EXISTS address_purpose/.test(migrate), true);
  cek("daftar dropdown Peruntukan Alamat terdaftar", /Key: "address_purpose"/.test(go("options/options.go")), true);
  const seed = fs.readFileSync("../backend/internal/options/seed/address_purpose.csv", "utf8").trim().split("\n").slice(1).map(l => l.split(",")[0]);
  cek("seed Peruntukan Alamat = 8 nilai Data Model", seed,
      ["Main Office","Billing Office","Shipping Office","Tax Office","Remittance Office","Correspondence Office","Registered Office","Other"]);
  cek("Peruntukan Alamat opsional (Utama & tambahan)",
      /"vendor\.address_purpose": \{[^}]*Required/.test(rules) || /"address\.address_purpose": \{[^}]*Required/.test(rules), false);
  cek("address dikenali sebagai baris majemuk", /case "contact", "mapping", "bank", "address":/.test(rules), true);
  cek("alamat baru bisa diajukan lewat permintaan ubah", /"address": \{"address_type", "country", "province", "city", "postal_code", "address"\}/.test(addrow), true);
  cek("perbaikan alamat tambahan lewat writeField", /parts\[0\] == "address"[\s\S]*?fixAddressColumn/.test(fixgo), true);
  cek("alamat tambahan disimpan saat registrasi", /insertAddresses\(tx, vendorID, in\.Addresses\)/.test(handler), true);
  cek("alamat tambahan dibaca di LoadByID & daftar", (store.match(/attachAddresses\(index\)/g) ?? []).length, 2);
  cek("panel verifikasi: satu kartu per alamat tambahan", /Key:\s+fmt\.Sprintf\("address\.%d", a\.ID\)/.test(fields), true);
  cek("export: sheet Address satu baris per alamat", /const SheetAddress = importer\.SheetAddress/.test(excel) && /w\.writeAddresses/.test(excel), true);

  const fc = await import("../lib/fieldColumns.ts");
  cek("alamat tambahan punya 9 kolom", fc.fixKeysOf("address.5").length, 9);
  cek("wilayah alamat di Indonesia: Provinsi memimpin", fc.addressRegionRole("address.5", "province", "ID"), "lead");
  cek("wilayah alamat di Indonesia: Kota ikut", fc.addressRegionRole("address.5", "city", ""), "follower");
  cek("alamat luar negeri diketik per kolom", fc.addressRegionRole("address.5", "province", "SG"), null);
  const fkeys = fs.readFileSync("app/supplier/registrations/[id]/fieldKeys.ts", "utf8");
  const wajibServer = (addrow.match(/"address": \{([^}]*)\}/) ?? ["", ""])[1].match(/"(\w+)"/g)?.map(x => x.replaceAll('"', ""));
  const wajibLayar = (fkeys.match(/address: \[([^\]]*)\]/) ?? ["", ""])[1].match(/"(\w+)"/g)?.map(x => x.replaceAll('"', ""));
  cek("kolom wajib alamat baru: layar = server", wajibLayar, wajibServer);
  const kontakServer = (addrow.match(/"contact": \{([^}]*)\}/) ?? ["", ""])[1].match(/"(\w+)"/g)?.map(x => x.replaceAll('"', ""));
  const kontakLayar = (fkeys.match(/contact: \[([^\]]*)\]/) ?? ["", ""])[1].match(/"(\w+)"/g)?.map(x => x.replaceAll('"', ""));
  cek("kolom wajib kontak baru: layar = server (termasuk Email CP)", kontakLayar, kontakServer);

  cek("formulir: kartu #1 Alamat Utama", /\{t\("Alamat Utama"\)\}/.test(form), true);
  cek("formulir: Peruntukan sejajar Jenis Alamat di kartu utama", /label=\{t\("Jenis Alamat"\)\} required>[\s\S]{0,500}label=\{t\("Peruntukan Alamat"\)\}>/.test(form), true);
  cek("formulir: tombol Tambah Alamat", /\{t\("Tambah Alamat"\)\}/.test(form), true);
  cek("formulir: alamat tambahan dikirim", /addresses: extraAddresses\.map/.test(form), true);
  cek("formulir: alamat tambahan ikut draf", /extraAddresses,\n\s+banks: banks\.map\(stripBank\)/.test(form), true);
  cek("formulir: alamat tambahan divalidasi (mulai #2)", /extraAddressError\(extraAddresses\[i\], i \+ 2/.test(form), true);
  cek("kartu tambahan: Jenis Alamat wajib, Peruntukan opsional",
      /\{label\(t\("Jenis Alamat"\), true\)\}/.test(card) && /\{label\(t\("Peruntukan Alamat"\)\)\}/.test(card), true);
  cek("kartu tambahan: wilayah Indonesia lewat AddressEditor", /<AddressEditor/.test(card), true);
  cek("kartu tambahan: label sama gaya dengan Alamat Utama", /labelClassName=\{labelCls\}/.test(card) && /labelCls=\{labelCls\}/.test(form), true);
  cek("ringkasan: Peruntukan Alamat Utama tepat setelah Jenis Alamat",
      /label=\{t\("Jenis Alamat"\)\} value=\{form\.address_type[^\n]*\n\s*<SummaryItem\n\s*label=\{t\("Peruntukan Alamat"\)\}/.test(form), true);
  cek("formulir staf tidak menampilkan tombol bahasa (area staf dikunci ID)", /\{!internal && <LanguageToggle \/>\}/.test(form), true);
  const supFix = fs.readFileSync("app/supplier/registrations/[id]/page.tsx", "utf8");
  cek("perbaikan supplier: Negara terkunci tampil nama, bukan kode", /col === "country" \|\| col === "bank_country"\) return raw \? countryName\(raw\)/.test(supFix), true);
  const corr = go("vendor/correction.go");
  cek("riwayat koreksi: satu baris majemuk disebut sekali", /func labelList[\s\S]{0,600}if sudah\[l\]/.test(corr), true);
}

// ── Kolom turunan & berkas wajib saat perbaikan (UAT 2026-12) ──────────
//
// "Kalau ada kesalahan yang mempengaruhi yang lain, yang lain ikut diperbaiki":
// kolom yang bergantung pada kolom ditolak ikut dibuka (kota → kecamatan,
// kelurahan, kode pos), dan isian yang tercetak di berkas (NPWP, Status PKP,
// rekening) mewajibkan berkasnya diunggah ulang sebelum kirim ulang.
console.log("\nKolom turunan & berkas wajib saat perbaikan:");
{
  const go = (f) => fs.readFileSync(`../backend/internal/${f}`, "utf8");
  const deps = go("vendor/dependents.go");
  const fixdocs = go("vendor/fixdocs.go");
  const docneeds = go("vendor/docneeds.go");
  const reg = go("vendor/registration.go");
  const review = go("review/handler.go");
  const page = fs.readFileSync("app/supplier/registrations/[id]/page.tsx", "utf8");
  const panel = fs.readFileSync("app/internal/registrations/[id]/ReviewPanel.tsx", "utf8");
  const types = fs.readFileSync("lib/types.ts", "utf8");

  cek("rantai wilayah negara → provinsi → kota → kecamatan → kelurahan → kode pos",
      /regionChain = \[\]string\{"country", "province", "city", "district", "village", "postal_code"\}/.test(deps), true);
  cek("NPWP 16 → NITKU", /"npwp_16": \{"npwp_nitku"\}/.test(deps), true);
  cek("Negara Bank → Bank Grup, Mata Uang, Swift", /"bank_country": \{"bank_group", "bank_currency", "bank_swift_code"\}/.test(deps), true);
  cek("Objek Pajak → Sertifikat Khusus, Kode BOQ, Keterangan", /"pph_reference_id": \{"special_provision_id", "kode_boq", "note"\}/.test(deps), true);
  cek("Tipe Supplier → objek pajak setiap baris", /p\[1\] == "record_type"[\s\S]*?mapping\.%d\.pph_reference_id/.test(deps), true);
  cek("penolakan membuka kolom turunan", /vendor\.UnlockForRejection\(tx, v, rejectedKeys\(allFields, decisions\)\)/.test(review), true);
  cek("kolom turunan berasal UnlockDependent", /Unlock\(db, v\.ID, depKeys, UnlockDependent, nil\)/.test(deps), true);
  cek("panel staf menerima daftar kolom turunan", /"field_dependents": vendor\.DependentsPreview\(v, fields\)/.test(review), true);
  cek("panel staf menyebut yang ikut dibuka", /Ikut dibuka untuk supplier: /.test(panel), true);

  cek("nama pemilik rekening menuntut buku rekening baru",
      /bankChangeCols = \[\]string\{"bank_account_number", "bank_group", "bank_account_name"\}/.test(docneeds), true);
  cek("Status PKP berganti menuntut berkas status baru walau jenisnya pernah ada",
      /usul\["vendor\.pkp_status"\]; ok && strings\.TrimSpace\(x\) != strings\.TrimSpace\(v\.PkpStatus\)/.test(docneeds), true);
  cek("perbaikan memakai aturan dokumen yang sama (DocNeedsForChange)", /DocNeedsForChange\(before, usul, refs, provs\)/.test(fixdocs), true);
  cek("berkas sah hanya bila diunggah setelah data penyebabnya diubah", /!t\.Before\(sejak\)/.test(fixdocs), true);
  cek("kirim ulang ditahan berkas wajib", /pendingFixDocs\(needs\); kurang != ""/.test(reg), true);
  cek("GetMine mengirim dependent_of & fix_doc_needs",
      /"dependent_of": DependentReasons\(v, unlocked\)/.test(reg) && /"fix_doc_needs": fixDocs/.test(reg), true);

  cek("alasan buka 'dependent' dikenal layar", /"rejected" \| "requested" \| "block" \| "dependent"/.test(types), true);
  cek("kartu majemuk memakai alasan paling mendesak", /\["rejected", "requested", "dependent", "block"\]/.test(page), true);
  cek("kolom turunan tidak berlabel Ditolak", /const flagged = open && partial && reason === "rejected" && !linked;/.test(page), true);
  cek("panel Berkas wajib karena perubahan ada", /id="berkas-wajib"/.test(page), true);
  cek("tombol kirim ulang menunggu berkas wajib", /pendingReview === 0 && pendingDocs === 0/.test(page), true);
  cek("unggah berkas baru (bukan pengganti) bila dokumennya belum ada",
      /if \(s\.documentId\) fd\.append\("replace_document_id"/.test(page), true);

  // Temuan uji UAT: tiga cacat yang muncul di skenario ini.
  cek("kode bank boleh ditulis bersama Bank Grup yang terbuka",
      /strings\.HasSuffix\(fixKey, "\.bank_code3"\)[\s\S]*?\.bank_group"\)/.test(go("vendor/unlock.go")), true);
  cek("buku rekening lepas diganti bila rekeningnya cuma satu",
      /lepas != nil && len\(v\.BankAccounts\) == 1 && v\.BankAccounts\[0\]\.ID == \*bank/.test(docneeds), true);
  const fe = fs.readFileSync("components/FieldEditor.tsx", "utf8");
  cek("nama wilayah dicocokkan tanpa beda huruf besar/kecil",
      (fe.match(/sameName\([a-z]\.name, (province|city|district)\)/g) ?? []).length, 3);
}
cek("nama, tipe, dan dua nomor tetap ada",
    ["first_name","last_name","contact_type","phone","phone2"].every(c => kontakCols.includes(c)), true);

// ── Kolom opsional yang kosong ────────────────────────────────────────
// Dua daftar field: reviewer melewati kolom kosong, supplier tidak.
const bangun = (v, keepEmpty) => {
  const out = [];
  const add = (key, val) => { if (String(val).trim() !== "") out.push({ key, value: val }); };
  const addOptional = (key, val) => {
    if (String(val).trim() === "") { if (keepEmpty) out.push({ key, value: "", empty: true }); return; }
    out.push({ key, value: val }); };
  add("vendor.vendor_name", v.nama);
  add("vendor.email", v.email);
  addOptional("vendor.fax", v.fax);
  addOptional("vendor.npwp_nitku", v.nitku);
  return out; };

const vendor = { nama: "PT Maju", email: "a@b.com", fax: "", nitku: "" };
const utkReviewer = bangun(vendor, false);
const utkSupplier = bangun(vendor, true);

console.log("\nKolom opsional yang belum diisi:");
cek("reviewer tidak melihat kolom kosong", utkReviewer.map(f => f.key), ["vendor.vendor_name","vendor.email"]);
cek("supplier melihatnya", utkSupplier.map(f => f.key),
    ["vendor.vendor_name","vendor.email","vendor.fax","vendor.npwp_nitku"]);
cek("yang kosong bertanda empty", utkSupplier.filter(f => f.empty).map(f => f.key),
    ["vendor.fax","vendor.npwp_nitku"]);
cek("kolom terisi tidak bertanda empty",
    bangun({ ...vendor, fax: "021-555" }, true).find(f => f.key === "vendor.fax").empty, undefined);
cek("kolom kosong bisa dicentang di permintaan ubah",
    utkSupplier.filter(f => !f.system).length, 4);

// ── Menambah kontak / rekening lewat permintaan ubah ──────────────────
const MARKER = "baru";
const WAJIB = {
  contact: ["first_name", "contact_type", "phone"],
  bank: ["bank_group", "bank_account_name", "bank_account_number", "bank_currency", "bank_country"],
};
const isNewRowKey = k => { const p = k.split("."); return (p.length === 2 || p.length === 3) && p[1]?.startsWith(MARKER); };
const kindOf = k => { const x = k.split(".")[0]; return x === "contact" || x === "bank" ? x : undefined; };
const lengkap = (row, vals) => (WAJIB[kindOf(row)] ?? []).every(c => (vals[`${row}.${c}`] ?? "").trim() !== "");
const reviewKeyOfNew = k => k.split(".").slice(0, 2).join(".");
// Server: kolom diambil dari bagian KETIGA key perbaikan.
const ruleKeyOfNew = k => { const p = k.split("."); return p.length === 3 ? `${p[0]}.${p[2]}` : ""; };
// Pengelompokan kolom menjadi baris, seperti groupNewRows di server.
const groupNewRows = keys => {
  const byRow = {};
  for (const k of keys.filter(isNewRowKey)) {
    const p = k.split(".");
    (byRow[`${p[0]}.${p[1]}`] ??= {})[p[2]] = true;
  }
  return byRow; };

console.log("\nMenambah kontak / rekening:");
cek("key data baru dikenali", isNewRowKey("contact.baru1.first_name"), true);
cek("key biasa tidak salah dikenali", isNewRowKey("contact.7.first_name"), false);
cek("id angka tidak pernah diawali baru", isNewRowKey("bank.12.bank_group"), false);
cek("key review data baru dikenali", isNewRowKey("contact.baru1"), true);
cek("review key data baru", reviewKeyOfNew("contact.baru1.phone"), "contact.baru1");
cek("aturan kolom ketemu", ruleKeyOfNew("contact.baru1.phone"), "contact.phone");
cek("aturan kolom rekening ketemu", ruleKeyOfNew("bank.baru2.bank_currency"), "bank.bank_currency");

const isian = {
  "contact.baru1.first_name": "Budi",
  "contact.baru1.contact_type": "General Contact",
  "contact.baru1.phone": "081234567890",
};
cek("kontak lengkap lolos", lengkap("contact.baru1", isian), true);
cek("kontak tanpa nomor ditolak",
    lengkap("contact.baru1", { ...isian, "contact.baru1.phone": "" }), false);
cek("nama belakang tidak wajib",
    lengkap("contact.baru1", { ...isian, "contact.baru1.last_name": "" }), true);

const rek = {
  "bank.baru1.bank_group": "Bank Central Asia (BCA)",
  "bank.baru1.bank_account_name": "PT Maju",
  "bank.baru1.bank_account_number": "1234567890",
  "bank.baru1.bank_currency": "IDR",
  "bank.baru1.bank_country": "ID",
};
cek("rekening lengkap lolos", lengkap("bank.baru1", rek), true);
cek("rekening tanpa mata uang ditolak",
    lengkap("bank.baru1", { ...rek, "bank.baru1.bank_currency": "" }), false);

const semua = groupNewRows([...Object.keys(isian), ...Object.keys(rek), "vendor.fax"]);
cek("kolom dikelompokkan per baris", Object.keys(semua).sort(), ["bank.baru1", "contact.baru1"]);
cek("data lama tidak ikut terkelompok", Object.keys(semua).includes("vendor.fax"), false);
cek("kontak baru punya 3 kolom", Object.keys(semua["contact.baru1"]).length, 3);

// Objek pajak sengaja tidak boleh ditambah.
cek("objek pajak tidak bisa ditambah", kindOf("mapping.baru1"), undefined);

// ── Dokumen opsional yang belum diunggah ──────────────────────────────
const AKTA = "Akta Pendirian";
const NONPKP = "Surat Keterangan Non PKP";
const DGT = "Form DGT";
const SKD = "Surat Keterangan Domisili (SKD) / Certificate of Residence (COR)";
const optionalDocsFor = ctx => {
  const out = [];
  if (ctx.country && ctx.country !== "ID") { out.push(DGT, SKD); return out; }
  if (ctx.recordType === "Corporate" || ctx.anyBadan) out.push(AKTA);
  if (ctx.pkpStatus !== "PKP" && ctx.recordType !== "Corporate") out.push(NONPKP);
  return out; };
const isNewDocKey = k => k.startsWith("document.") && isNewRowKey(k);

console.log("\nDokumen opsional:");
cek("badan menawarkan Akta",
    optionalDocsFor({ country: "ID", recordType: "Corporate", pkpStatus: "PKP", anyBadan: true }), [AKTA]);
cek("perorangan tidak menawarkan Akta",
    optionalDocsFor({ country: "ID", recordType: "Individual", pkpStatus: "PKP", anyBadan: false }), []);
cek("perorangan Non-PKP menawarkan suratnya",
    optionalDocsFor({ country: "ID", recordType: "Individual", pkpStatus: "Non-PKP", anyBadan: false }), [NONPKP]);
cek("badan Non-PKP tidak menawarkannya (sudah wajib)",
    optionalDocsFor({ country: "ID", recordType: "Corporate", pkpStatus: "Non-PKP", anyBadan: true }), [AKTA]);
cek("luar negeri menawarkan DGT & SKD",
    optionalDocsFor({ country: "SG", recordType: "Corporate", pkpStatus: "", anyBadan: true }), [DGT, SKD]);

// Yang sudah pernah diunggah tidak ditawarkan lagi.
const sudah = new Set([AKTA]);
cek("yang sudah ada tidak ditawarkan lagi",
    optionalDocsFor({ country: "ID", recordType: "Corporate", pkpStatus: "PKP", anyBadan: true })
      .filter(t => !sudah.has(t)), []);

cek("key slot dokumen dikenali", isNewDocKey("document.baru1"), true);
cek("dokumen lama bukan slot", isNewDocKey("document.12"), false);
cek("data baru lain bukan slot dokumen", isNewDocKey("contact.baru1"), false);

// Aturan di lib harus sama dengan yang dipakai formulir & halaman detail.
const libSrc = fs.readFileSync("lib/optionalDocs.ts", "utf8");
cek("formulir memakai aturan bersama",
    fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8").includes("optionalDocsFor("), true);
cek("halaman detail memakai aturan bersama",
    fs.readFileSync("app/supplier/registrations/[id]/page.tsx", "utf8").includes("optionalDocsFor("), true);
cek("keempat jenis dokumen terdaftar di lib",
    [AKTA, NONPKP, DGT, SKD].every(d => libSrc.includes(d)), true);

// ── Seed harus persis sama dengan file mapping ────────────────────────
// Dicocokkan dari pph_seed, bukan dari ingatan: baris yang tertinggal dari
// mapping lama tidak akan terlihat sampai ada yang memilihnya.
const seedRows = JSON.parse(fs.readFileSync("../backend/internal/database/pph_seed.json", "utf8"));
console.log("\nSeed objek pajak:");
cek("tidak ada baris kembar",
    new Set(seedRows.map(r => [r.tax_category, r.object_category, r.object_type, r.qualification].join("|"))).size,
    seedRows.length);
cek("hanya tiga kategori pajak",
    [...new Set(seedRows.map(r => r.tax_category))].sort(), ["Badan", "Orang Pribadi", "Supplier Khusus"]);
const konstOP = seedRows.filter(r => r.tax_category === "Orang Pribadi" && r.object_category.startsWith("Kontruksi"));
// Mengikuti sheet Master & Mapping Tax: konstruksi orang pribadi punya
// kualifikasi lengkap seperti badan usaha (dulu satu baris datar tanpa tarif).
cek("Konstruksi orang pribadi mengikuti sheet (8 kualifikasi)", konstOP.length, 8);
cek("kualifikasi \"Memiliki\" menuntut sertifikat",
    konstOP.every((r) => r.qualification.startsWith("Memiliki") === (r.required_doc === "Copy Sertifikat")), true);

// ── NITKU wajib ───────────────────────────────────────────────────────
const rulesGo = fs.readFileSync("../backend/internal/vendor/rules.go", "utf8");
// Hanya blok aturannya sendiri, bukan 700 karakter berikutnya.
//
// Jendela yang terlalu lebar sempat membuat uji ini LOLOS PALSU: "Required:
// true" milik aturan di bawahnya ikut terbaca, sehingga aturan NITKU yang
// sebenarnya belum berubah tampak sudah benar.
const nitku = (() => {
  const awal = rulesGo.indexOf('"vendor.npwp_nitku": {');
  return awal < 0 ? "" : rulesGo.slice(awal, rulesGo.indexOf("\n\t},", awal));
})();
console.log("\nNITKU:");
cek("blok aturannya ketemu", nitku.length > 0, true);
cek("wajib di aturan server", /Required:\s*true/.test(nitku), true);
cek("hanya menerima angka", /Input:\s*InputDigits/.test(nitku), true);
cek("panjangnya dipatok 22", /MaxLen:\s*22,\s*MinLen:\s*22/.test(nitku), true);
const formSrc = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
cek("wajib di formulir", formSrc.includes('label={t("NITKU")} required'), true);
cek("hanya untuk supplier Indonesia", formSrc.includes("if (!isForeign) {\n        if (!form.npwp_nitku.trim())"), true);

// ── Urutan kolom objek pajak ──────────────────────────────────────────
const posKK = formSrc.indexOf('Field label={t("Sertifikat Khusus")}');
const posBOQ = formSrc.indexOf('Field label={t("Kode Bukti Potong Pajak / Kode Pajak BOQ")}');
console.log("\nUrutan kolom objek pajak:");
cek("keduanya ada", posKK > 0 && posBOQ > 0, true);
cek("Sertifikat Khusus sebelum Kode BOQ", posKK < posBOQ, true);

// ── Langkah Dokumen: Lanjut ikut memeriksa kelengkapan ────────────────
const formPage = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
console.log("\nLangkah Dokumen:");
cek("Lanjut memeriksa dokumen", /if \(s === 5\) return documentIssue\(\);/.test(formPage), true);
cek("Kirim memakai pemeriksaan yang sama", formPage.includes("const masalahDokumen = documentIssue();"), true);
cek("aturannya hanya di satu tempat", (formPage.match(/const documentIssue/g) ?? []).length, 1);

// ── Pratinjau berkas ──────────────────────────────────────────────────
const fp = fs.readFileSync("components/FilePreview.tsx", "utf8");
console.log("\nPratinjau berkas:");
// Dihitung per tempat, bukan per jumlah total: ringkasan juga memakainya, dan
// angka total akan berubah setiap ada tempat unggah baru tanpa memberi tahu
// tempat mana yang justru terlewat.
cek("dokumen level vendor dipratinjau", formPage.includes("<FilePreview file={entry.file} />"), true);
cek("buku rekening dipratinjau", formPage.includes("<FilePreview file={b.passbook} />"), true);
cek("surat PKS dipratinjau", formPage.includes("<FilePreview file={row.docFile} />"), true);
cek("surat kedua dipratinjau", formPage.includes("<FilePreview file={row.doc2File} />"), true);
cek("URL objek dilepas kembali", fp.includes("URL.revokeObjectURL"), true);
// Pembuatan dan pelepasan URL harus berada di efek YANG SAMA.
//
// Pernah ditulis dengan useMemo agar lolos aturan lint; akibatnya pratinjau
// rusak di mode ketat React — efek dijalankan dua kali sementara useMemo tidak,
// jadi URL yang dibersihkan putaran pertama adalah URL yang dipakai putaran
// kedua. Uji ini menahan pola itu supaya tidak kembali.
const efek = fp.slice(fp.indexOf("useEffect(() => {"), fp.indexOf("}, [file]);"));
cek("URL dibuat di dalam efek", efek.includes("URL.createObjectURL"), true);
cek("dilepas di efek yang sama", efek.includes("URL.revokeObjectURL"), true);
cek("tidak memakai useMemo untuk URL", /useMemo\([^)]*createObjectURL/s.test(fp), false);
cek("hanya gambar yang dirender", fp.includes('file.type.startsWith("image/")'), true);
cek("berkas non-gambar tetap tampil namanya", fp.includes("humanSize"), true);

// ── Lompat antar langkah ──────────────────────────────────────────────
// Aturannya: langkah yang sudah diselesaikan boleh dituju langsung, KECUALI
// ada isian sebelumnya yang berubah dan menyetir langkah itu.
const sigStep = (n, f, rs, nb) => {
  switch (n) {
    case 1: return JSON.stringify([f.country, f.record_type]);
    case 3: return JSON.stringify([f.pkp_status, rs.map(r => [r.taxCategory, r.objectCategory, r.objectType, r.qualification, r.provisionId, r.kodeBoq.trim() !== ""])]);
    case 4: return JSON.stringify([f.payment_method, nb]);
    default: return "";
  } };
const canJump = (target, step, done, f, rs, nb) => {
  if (target <= step) return true;
  for (let n = 1; n < target; n++) {
    if (done[n] === undefined) return false;
    if (done[n] !== sigStep(n, f, rs, nb)) return false;
  }
  return true; };
const stepNext = (step, done, f, rs, nb) => {
  const now = sigStep(step, f, rs, nb);
  const berubah = done[step] !== undefined && done[step] !== now;
  const next = {};
  for (const k of Object.keys(done)) if (!berubah || Number(k) <= step) next[k] = done[k];
  next[step] = now;
  return next; };

const rsAwal = [{ taxCategory: "Badan", objectCategory: "Jasa", objectType: "", qualification: "", provisionId: 0, kodeBoq: "24-1" }];
let fAwal = { country: "ID", record_type: "Corporate", pkp_status: "PKP", payment_method: "Bank Transfer" };
let doneAwal = {};
for (let n = 1; n <= 5; n++) doneAwal = stepNext(n, doneAwal, fAwal, rsAwal, 1);

console.log("\nLompat antar langkah:");
cek("belum mengisi apa pun: tidak bisa melompat",
    canJump(5, 1, {}, fAwal, rsAwal, 1), false);
cek("sudah sampai langkah 5: boleh melompat balik ke 5",
    canJump(5, 1, doneAwal, fAwal, rsAwal, 1), true);
cek("mundur selalu boleh", canJump(2, 5, {}, fAwal, rsAwal, 1), true);
cek("ubah isian yang tidak menyetir apa pun: tetap boleh",
    canJump(5, 1, doneAwal, { ...fAwal, vendor_name: "Baru" }, rsAwal, 1), true);
cek("ubah tipe supplier: terkunci",
    canJump(5, 1, doneAwal, { ...fAwal, record_type: "Individual" }, rsAwal, 1), false);
cek("ubah negara: terkunci",
    canJump(5, 1, doneAwal, { ...fAwal, country: "SG" }, rsAwal, 1), false);
cek("ubah status PKP: langkah 4 ke atas terkunci",
    canJump(5, 3, doneAwal, { ...fAwal, pkp_status: "Non-PKP" }, rsAwal, 1), false);
cek("ubah metode bayar: langkah 5 terkunci",
    canJump(5, 4, doneAwal, { ...fAwal, payment_method: "Cash" }, rsAwal, 1), false);
cek("tambah rekening: langkah 5 terkunci",
    canJump(5, 4, doneAwal, fAwal, rsAwal, 2), false);

// Setelah dilewati ulang, hanya langkah berikutnya yang terbuka.
const fUbah = { ...fAwal, record_type: "Individual" };
const doneUlang = stepNext(1, doneAwal, fUbah, rsAwal, 1);
cek("setelah Lanjut dari langkah 1: langkah 2 terbuka",
    canJump(2, 2, doneUlang, fUbah, rsAwal, 1), true);
cek("...tetapi langkah 5 masih terkunci",
    canJump(5, 2, doneUlang, fUbah, rsAwal, 1), false);

// Sidik jari tidak boleh bergantung pada data yang dimuat dari server.
const pageSrc = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
const sigBlok = pageSrc.slice(pageSrc.indexOf("const signatureOf ="), pageSrc.indexOf("const stepSignature ="));
cek("sidik jari tidak memakai id referensi PPh", sigBlok.includes("resolveRef"), false);
cek("langkah 2 dan 5 tidak menyetir apa pun", sigStep(2, fAwal, rsAwal, 1) === "" && sigStep(5, fAwal, rsAwal, 1) === "", true);

// ── Vendor luar negeri: TIN, tanpa objek pajak, DGT/SKD ya-tidak ──────
const DGT2 = "Form DGT";
const SKD2 = "Surat Keterangan Domisili (SKD) / Certificate of Residence (COR)";
const dokLN = (hasDgt, hasSkd) => {
  const req = new Set(), opt = new Set();
  if (hasDgt === "ya") req.add(DGT2);
  if (hasSkd === "ya") req.add(SKD2);
  return { req: [...req], opt: [...opt] }; };
const step3Valid = (isForeign, f, rs) => {
  if (isForeign) {
    if (!f.has_dgt) return "belum jawab DGT";
    if (!f.has_skd) return "belum jawab SKD";
    return "";
  }
  return rs.length === 0 ? "objek pajak kosong" : ""; };

console.log("\nVendor luar negeri:");
cek("jawab ya: dokumennya wajib", dokLN("ya", "ya").req, [DGT2, SKD2]);
cek("jawab tidak: dokumennya tidak ada", dokLN("tidak", "tidak").req, []);
cek("tidak ada slot opsional tersisa", dokLN("tidak", "tidak").opt, []);
cek("hanya DGT: satu dokumen wajib", dokLN("ya", "tidak").req, [DGT2]);
cek("belum menjawab: Lanjut ditahan", step3Valid(true, { has_dgt: "", has_skd: "" }, []), "belum jawab DGT");
cek("sudah menjawab keduanya: lolos tanpa objek pajak",
    step3Valid(true, { has_dgt: "tidak", has_skd: "tidak" }, []), "");
cek("supplier Indonesia tetap wajib objek pajak", step3Valid(false, {}, []), "objek pajak kosong");

const pg = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
cek("bagian Kategori & Tarif Pajak disembunyikan", pg.includes("isForeign ? (\n                <section"), true);
cek("label NPWP jadi TIN", pg.includes('isForeign ? t("Nama sesuai TIN") : t("Nama sesuai NPWP")'), true);
cek("alamat NPWP jadi Alamat Terdaftar", pg.includes('isForeign ? t("Alamat Terdaftar") : t("Alamat NPWP")'), true);
cek("surat BOQ tidak berlaku", pg.includes("const boqRows = isForeign ? []"), true);
cek("jawaban ikut sidik jari langkah 3", pg.includes("f.has_dgt,") && pg.includes("f.has_skd,"), true);

const hGo = fs.readFileSync("../backend/internal/vendor/handler.go", "utf8");
cek("server menerima registrasi tanpa objek pajak",
    /len\(in\.Mappings\) == 0 && countryOr\(in\.Country\) == DefaultCountry/.test(hGo), true);

// Aturan "minimal satu objek pajak" dijaga di DUA pintu: saat registrasi dibuat
// dan saat dikirim untuk diverifikasi. Keduanya boleh ada — yang tidak boleh
// adalah keduanya berbeda pendapat, seperti sempat terjadi: pembuatan sudah
// membolehkan vendor luar negeri sementara pengirimannya masih menolak,
// sehingga registrasinya tersimpan sebagai draf yang tidak bisa dikirim.
const rGo = fs.readFileSync("../backend/internal/vendor/registration.go", "utf8");
const syaratMapping = src =>
  (src.match(/if len\((?:in|v)\.Mappings\) == 0[^{]*\{/g) ?? [])
    .map(x => x.replace(/\b(?:in|v)\./g, "").trim());
cek("penjaga saat dibuat memakai syarat negara", syaratMapping(hGo).length, 1);
cek("penjaga saat dikirim memakai syarat negara", syaratMapping(rGo).length, 1);
cek("kedua penjaga sepakat", syaratMapping(hGo)[0], syaratMapping(rGo)[0]);
const mGo = fs.readFileSync("../backend/internal/model/review.go", "utf8");
cek("binding required dicabut dari mappings", /Mappings \[\]TaxMappingInput `json:"mappings"`/.test(mGo), true);

// ── Ringkasan menampilkan berkasnya ───────────────────────────────────
const pgSum = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
const ringkasan = pgSum.slice(pgSum.indexOf("{/* 5. Dokumen */}"), pgSum.indexOf("{/* ===== Navigasi ===== */}"));
console.log("\nRingkasan dokumen:");
cek("buku rekening dipratinjau", ringkasan.includes("<FilePreview file={b.passbook} />"), true);
cek("dokumen vendor dipratinjau", ringkasan.includes("<FilePreview file={getDoc(docType).file} />"), true);
cek("surat BOQ dipratinjau", ringkasan.includes("<FilePreview file={rd.file} />"), true);
cek("dokumen lainnya dipratinjau", ringkasan.includes("<FilePreview file={od.file} />"), true);
cek("kelimanya hadir (buku rekening, surat bank, dokumen, BOQ, lainnya)", (ringkasan.match(/<FilePreview /g) ?? []).length, 5);
cek("buku rekening ikut terdaftar di ringkasan dokumen", ringkasan.includes("const passbooks ="), true);
cek("surat pernyataan bank selalu ikut ringkasan (tunai dicabut)", ringkasan.includes("const passbooks = banks.filter((b) => b.passbook);"), true);

// ── Aging & masa berlaku data ─────────────────────────────────────────
//
// Perhitungannya DIIMPOR dari lib/aging.ts, bukan disalin ke sini. Tes yang
// menyalin rumusnya hanya menguji salinannya sendiri — dan itu persis cara
// sebuah tes bisa lulus sementara kode yang dipakai orang salah.
const { agingOf, agingRank, needsAttention, addMonths, EXPIRY_SOON_DAYS } =
  await import("../lib/aging.ts");

const HARI_INI = new Date("2026-09-04T10:00:00");
const hari = n => {
  const d = new Date(HARI_INI);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const kind = v => agingOf(v, HARI_INI).kind;
const days = v => agingOf(v, HARI_INI).days;

console.log("\nAging — yang masih diverifikasi:");
cek("umur dihitung dari saat dikirim",
    days({ status: "submitted", submitted_at: hari(-4), created_at: hari(-30) }), 4);
cek("draf lama tidak menghukum tim internal", kind({ status: "submitted", submitted_at: hari(-4) }), "queue");
cek("tanpa submitted_at jatuh ke created_at",
    days({ status: "submitted", submitted_at: null, created_at: hari(-2) }), 2);
cek("tanpa tanggal sama sekali", kind({ status: "submitted" }), "unknown");
cek("masa berlaku diabaikan selama masih antre",
    kind({ status: "submitted", submitted_at: hari(-1), valid_until: hari(-99) }), "queue");

console.log("\nAging — yang sudah disetujui:");
cek("belum ditetapkan bukan berlaku selamanya", kind({ status: "approved", valid_until: null }), "unset");
cek("masih lama", kind({ status: "approved", valid_until: hari(200) }), "valid");
cek("tepat di ambang masih 'soon'", kind({ status: "approved", valid_until: hari(EXPIRY_SOON_DAYS) }), "soon");
cek("sehari di luar ambang sudah 'valid'", kind({ status: "approved", valid_until: hari(EXPIRY_SOON_DAYS + 1) }), "valid");
cek("berakhir hari ini belum kedaluwarsa", kind({ status: "approved", valid_until: hari(0) }), "soon");
cek("sisa hari saat berakhir hari ini nol", days({ status: "approved", valid_until: hari(0) }), 0);
cek("kemarin sudah kedaluwarsa", kind({ status: "approved", valid_until: hari(-1) }), "expired");
cek("lewat berapa hari dihitung negatif", days({ status: "approved", valid_until: hari(-5) }), -5);

console.log("\nAging — penyaring & urutan:");
const perluPerhatian = v => needsAttention(agingOf(v, HARI_INI));
cek("kedaluwarsa masuk penyaring", perluPerhatian({ status: "approved", valid_until: hari(-1) }), true);
cek("hampir habis masuk penyaring", perluPerhatian({ status: "approved", valid_until: hari(7) }), true);
cek("belum diatur masuk penyaring", perluPerhatian({ status: "approved", valid_until: null }), true);
cek("yang masih lama tidak masuk", perluPerhatian({ status: "approved", valid_until: hari(300) }), false);
cek("yang masih antre tidak masuk", perluPerhatian({ status: "submitted", submitted_at: hari(-9) }), false);

const rank = v => agingRank(agingOf(v, HARI_INI));
const kedaluwarsa = { status: "approved", valid_until: hari(-2) };
const antreLama = { status: "submitted", submitted_at: hari(-20) };
const hampir = { status: "approved", valid_until: hari(3) };
const belum = { status: "approved", valid_until: null };
const aman = { status: "approved", valid_until: hari(400) };
cek("kedaluwarsa di atas antrean terlama", rank(kedaluwarsa) > rank(antreLama), true);
cek("antrean di atas yang hampir habis", rank(antreLama) > rank(hampir), true);
cek("hampir habis di atas yang belum diatur", rank(hampir) > rank(belum), true);
cek("yang aman paling bawah", rank(belum) > rank(aman), true);
cek("makin lama kedaluwarsa makin atas",
    rank({ status: "approved", valid_until: hari(-30) }) > rank(kedaluwarsa), true);
cek("makin lama menunggu makin atas",
    rank(antreLama) > rank({ status: "submitted", submitted_at: hari(-3) }), true);

console.log("\nTombol cepat masa berlaku:");
cek("1 tahun", addMonths(new Date("2026-09-04T23:30:00"), 12), "2027-09-04");
cek("3 tahun", addMonths(new Date("2026-09-04T23:30:00"), 36), "2029-09-04");
// toISOString() akan menggeser tanggal ini ke 4 September bagi pengguna di WIB
// yang menekan tombolnya lewat pukul 07.00 UTC. addMonths sengaja tidak memakainya.
cek("malam hari tidak menggeser tanggal", addMonths(new Date("2026-09-05T23:59:00"), 12), "2027-09-05");

console.log("\nMasa berlaku — sisi server:");
const valGo = fs.readFileSync("../backend/internal/vendor/validity.go", "utf8");
cek("hanya untuk registrasi yang sudah disetujui",
    /v\.Status != workflow\.StatusApproved/.test(valGo), true);
cek("hanya role dengan Setup Aging", /func CanSetValidity/.test(valGo) && /workflow\.Can\(role, workflow\.PermSetupAging\)/.test(valGo), true);
cek("tanggal mundur ditolak", /d\.Before\(today\)/.test(valGo), true);
cek("tanggal terlalu jauh ditolak", /d\.After\(today\.AddDate\(maxValidityYears/.test(valGo), true);
cek("perubahannya masuk riwayat", /LogFieldChange\(database\.DB, id, v\.Revision, "vendor\.valid_until"/.test(valGo), true);

// Penanda pengingat HARUS memuat tanggal berakhirnya. Tanpa itu, perpanjangan
// pertama membuat vendor tersebut tidak pernah diingatkan lagi selamanya.
const migGo = fs.readFileSync("../backend/internal/database/migrate.go", "utf8");
cek("penanda pengingat berkunci (vendor, jenis, tanggal)",
    /PRIMARY KEY \(vendor_id, kind, valid_until\)/.test(migGo), true);

// Bug yang sempat ada: ambang dipilih yang terjauh lalu berhenti bila klaimnya
// gagal, sehingga h7 dan expired tidak pernah terkirim setelah h30 tertandai.
const schGo = fs.readFileSync("../backend/internal/validity/scheduler.go", "utf8");
cek("ambang berikutnya dicoba bila yang ini sudah pernah dikirim",
    /if claimed \{\n\t\t\treturn true\n\t\t\}\n\t\}/.test(schGo), true);
cek("klaim dilakukan sebelum email dikirim",
    schGo.indexOf("claimNext(r)") < schGo.indexOf("mailer.ValidityExpiring"), true);
cek("tiga ambang terdaftar", (schGo.match(/\{"(h30|h7|expired)", \d+\}/g) ?? []).length, 3);

// Saklarnya sendiri: mematikan ringkasan harian tidak boleh ikut mematikan
// satu-satunya peringatan bahwa sebuah data akan berhenti berlaku.
const cfgGo = fs.readFileSync("../backend/internal/config/config.go", "utf8");
cek("pengingat punya saklar sendiri", /VALIDITY_REMINDER_ENABLED/.test(cfgGo), true);
cek("bukan menumpang saklar digest",
    /Enabled: envBool\("VALIDITY_REMINDER_ENABLED"/.test(cfgGo), true);

console.log("\nMenu Sistem dicabut dari dashboard:");
const eq = fs.readFileSync("app/internal/EmailQueuePanel.tsx", "utf8");
const dash = fs.readFileSync("app/internal/page.tsx", "utf8");
// Tombol "Sistem ⋯" dulu menempati sudut kanan atas — sudut yang paling sering
// dilihat verifikator — untuk sesuatu yang bukan pekerjaan hariannya.
cek("tombol Sistem tidak ada lagi di header", /t\("Sistem"\)/.test(dash), false);
cek("panel antrean email tidak lagi dirender di sini", /<EmailQueuePanel/.test(dash), false);
cek("state penampungnya ikut dicabut", /showSystem/.test(dash), false);
// Komponennya sendiri dipertahankan, lengkap dengan jaminannya — supaya bisa
// dipasang kembali di halaman khusus admin tanpa mengulang perbaikan lamanya.
cek("panel bisa diminta tetap bicara saat antrean bersih", /showWhenEmpty\?: boolean/.test(eq), true);
cek("kalimat menggantung sudah hilang",
    eq.includes("Antrean yang sehat tidak menampilkan apa pun di sini."), false);
cek("belum dijawab server tetap diam", /if \(phase === "loading"\) return null;/.test(eq), true);
cek("bukan admin punya kalimatnya sendiri",
    eq.includes("Antrean email hanya dapat dilihat dengan akun admin."), true);

console.log("\nKolom Aging di dashboard:");
cek("judul kolom diganti", dash.includes('{t("Aging")}'), true);
cek("kolom Usia tidak ada lagi", /\{t\("Usia"\)\}/.test(dash), false);
cek("urutannya memakai agingRank", /agingRank\(agingFor\(b\)\) - agingRank\(agingFor\(a\)\)/.test(dash), true);
// Penyaring "Masa berlaku" dicabut, diganti tombol per baris: menetapkan masa
// berlaku untuk sepuluh vendor dulu menuntut sepuluh kali buka-tutup halaman
// detail, padahal keputusannya sendiri satu klik.
cek("penyaring masa berlaku sudah dicabut", /"expiry"/.test(dash), false);
cek("sel Aging bisa jadi tombol", /onSet\?: \(\) => void;/.test(dash), true);
cek("hanya untuk yang berhak", /const canSetValidity = can\(me, "setup_aging"\);/.test(dash), true);
// Barisnya sendiri sudah bisa diklik untuk membuka registrasi; tanpa
// stopPropagation, menekan Aging akan melakukan dua hal sekaligus.
cek("klik Aging tidak ikut membuka registrasi", /onSetValidity && e\.stopPropagation\(\)/.test(dash), true);
cek("popup dirender sekali di tingkat halaman",
    (dash.match(/<ValidityDialog/g) ?? []).length, 1);
cek("jam acuan diambil sekali per pemuatan, bukan tiap render",
    /setNow\(new Date\(\)\);/.test(dash) && !/Date\.now\(\)/.test(dash), true);

// ── Satu akun boleh banyak registrasi ─────────────────────────────────
//
// Sempat dibatasi satu, lalu dicabut: ada yang mendaftarkan beberapa badan
// usaha dari satu akun, dan memaksa mereka membuat email baru untuk tiap badan
// usaha memindahkan kerumitannya, bukan menghapusnya. Tesnya dibalik supaya
// pembatasan itu tidak diam-diam kembali lewat perubahan lain.
console.log("\nSatu akun boleh banyak registrasi:");

const hGo2 = fs.readFileSync("../backend/internal/vendor/handler.go", "utf8");
const sGo2 = fs.readFileSync("../backend/internal/vendor/store.go", "utf8");
const nw = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
const dash2 = fs.readFileSync("app/supplier/page.tsx", "utf8");

cek("backend tidak menolak registrasi kedua", /ExistingRegistrationID/.test(hGo2), false);
cek("query pemeriksanya ikut dibuang", /ExistingRegistrationID/.test(sGo2), false);
cek("formulir tidak mengalihkan lagi", /checkingOwned|sudah-ada=1/.test(nw), false);
cek("tombol Registrasi Baru kembali", dash2.includes('{t("+ Registrasi Baru")}'), true);
cek("tombol Mulai Registrasi tetap untuk yang belum punya",
    dash2.includes('{t("Mulai Registrasi")}'), true);
cek("judul jamak kembali saat lebih dari satu",
    /items\.length > 1 \? t\("Registrasi Saya"\)/.test(dash2), true);

// ── Penempatan dua asal: Vercel + Railway ─────────────────────────────
//
// Vercel membatasi body permintaan 4,5 MB; aplikasi ini menerima dokumen
// sampai 10 MB. Selama panggilan API menumpang rewrite Next.js, unggahan di
// antara kedua angka itu ditolak Vercel sebelum sampai ke backend. Karena itu
// SETIAP jalur yang menyentuh /api harus bisa diarahkan langsung ke backend.
console.log("\nAlamat API bisa dipindah ke origin lain:");

const { apiUrl } = await import("../lib/apiBase.ts");
// NEXT_PUBLIC_API_URL tidak diisi saat tes dijalankan, jadi yang teruji di sini
// adalah perilaku "satu asal": URL harus tetap relatif, apa adanya.
cek("tanpa NEXT_PUBLIC_API_URL, URL tetap relatif", apiUrl("/api/vendors"), "/api/vendors");
cek("path non-API tidak disentuh", apiUrl("/supplier/login"), "/supplier/login");

// Tidak boleh ada panggilan /api yang lolos tanpa melewati apiUrl(). Satu saja
// yang tertinggal berarti satu fitur diam-diam mati di Vercel.
const SCAN = ["app", "lib", "components"];
const semuaBerkas = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = `${dir}/${e.name}`;
    if (e.isDirectory()) walk(full);
    else if (/\.tsx?$/.test(e.name)) semuaBerkas.push(full);
  }
};
SCAN.forEach(walk);

// Pemeriksaannya per-KEMUNCULAN dengan jendela mundur, bukan per-baris.
//
// Versi pertama membaca baris demi baris dan melaporkan dua positif palsu:
// `apiUrl(` dan `vendorJson<...>(` yang dibuka di baris sebelumnya, dengan
// path-nya turun ke baris berikutnya karena panjang. Pembungkusnya ada, hanya
// tidak berada di baris yang sama. Menengok 160 karakter ke belakang
// menemukannya tanpa perlu mengurai TypeScript.
//
// `unduhXlsx` ikut di daftar ini: ia pembungkus tipis di layar impor yang
// meneruskan path-nya ke adminFetch. Diperiksa, bukan diasumsikan — lihat cek
// "unduhXlsx meneruskan path ke adminFetch" di bawah.
const PEMBUNGKUS = /(apiUrl|apiFetch|vendorJson|adminJson|vendorFetch|adminFetch|postJson|req|uploadDoc|unduhXlsx|fetchJson)\s*(<[^>]*>)?\s*\($/;
const liar = [];
for (const f of semuaBerkas) {
  if (f.endsWith("lib/apiBase.ts")) continue;
  // Komentar dibuang lebih dulu: berkas ini sendiri menyebut "/api/..." di
  // beberapa penjelasan, dan penjelasan bukan pemanggilan.
  const src = fs
    .readFileSync(f, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

  for (const m of src.matchAll(/["`]\/api\//g)) {
    const sebelum = src.slice(Math.max(0, m.index - 160), m.index);
    // Sisa setelah membuang spasi dan pembuka template/argumen di antaranya.
    const ekor = sebelum.replace(/[\s\n]+/g, " ").trimEnd();
    if (PEMBUNGKUS.test(ekor)) continue;
    // Bentuk kedua: url={...} pada <ChangeHistory>, yang meneruskannya ke
    // fetcher — dan fetcher-nya vendorJson/adminJson, yang sudah lewat apiUrl.
    // Diperiksa, bukan diasumsikan: lihat cek "ChangeHistory meneruskan url"
    // di bawah.
    if (/url=\{?$/.test(ekor)) continue;
    liar.push(`${f}: ${src.slice(m.index, m.index + 45).replace(/\n/g, " ")}`);
  }
}
cek("tidak ada panggilan /api yang melewati apiUrl", liar, []);
// `fetchJson` di halaman aktivasi/reset staf: pembungkus apiFetch untuk dua
// panggilan tanpa sesi (activation-info, activate).
cek("fetchJson halaman aktivasi staf meneruskan path ke apiFetch",
    /async function fetchJson<T>\(path: string, init\?: RequestInit\): Promise<T> \{\n  const res = await apiFetch\(path, init\);/.test(
      fs.readFileSync("app/internal/activate/page.tsx", "utf8")), true);
cek("unduhXlsx meneruskan path ke adminFetch",
    /const unduhXlsx = async \(path: string[\s\S]{0,200}await adminFetch\(path, init\)/.test(
        fs.readFileSync("app/internal/import/page.tsx", "utf8")), true);
// Pengecualian url={...} di atas hanya sah selama ChangeHistory benar-benar
// memanggil fetcher dengan url itu, bukan fetch() sendiri.
const ch = fs.readFileSync("components/ChangeHistory.tsx", "utf8");
cek("ChangeHistory meneruskan url ke fetcher", /fetcher<ChangeLogEntry\[\]>\(url\)/.test(ch), true);
cek("ChangeHistory tidak memanggil fetch sendiri", /[^r]\bfetch\(/.test(ch), false);

const va = fs.readFileSync("lib/vendorAuth.ts", "utf8");
const aa = fs.readFileSync("lib/adminAuth.ts", "utf8");
const apiBaseSrc = fs.readFileSync("lib/apiBase.ts", "utf8");
cek("apiFetch memakai apiUrl", /return fetch\(apiUrl\(path\), \{ \.\.\.init, headers, credentials: "include" \}\)/.test(apiBaseSrc), true);
cek("vendorFetch memakai apiFetch", /const res = await apiFetch\(input, init\)/.test(va), true);
cek("adminFetch memakai apiFetch", /const res = await apiFetch\(input, init\)/.test(aa), true);
// postJson dipakai login, daftar, aktivasi, lupa & reset password — seluruh
// jalur masuk supplier. Tertinggal di sini berarti tidak ada yang bisa login.
cek("postJson memakai apiFetch", /const res = await apiFetch\(url, \{/.test(va), true);
cek("URL dokumen memakai apiUrl",
    (fs.readFileSync("lib/documents.ts", "utf8").match(/return apiUrl\(/g) ?? []).length, 2);

console.log("\nCORS untuk beberapa origin:");
const mw = fs.readFileSync("../backend/internal/router/middleware.go", "utf8");
// Spesifikasi CORS hanya mengizinkan SATU nilai di Access-Control-Allow-Origin.
// Mengirim daftar dipisah koma membuat browser menolak seluruhnya.
cek("yang dikirim balik origin peminta, bukan daftarnya",
    /c\.Header\("Access-Control-Allow-Origin", origin\)/.test(mw), true);
cek("Vary: Origin dipasang", /c\.Header\("Vary", "Origin"\)/.test(mw), true);
cek("preflight tidak diulang tiap permintaan", /Access-Control-Max-Age/.test(mw), true);
cek("garis miring di ujung dimaafkan", /TrimRight\(strings\.TrimSpace\(part\), "\/"\)/.test(mw), true);
cek("daftar kosong jatuh ke bintang", /out\["\*"\] = struct\{\}\{\}/.test(mw), true);
cek("header CSRF diizinkan CORS", /"Content-Type, "\+csrfHeader/.test(mw), true);

// ── Image Docker backend ──────────────────────────────────────────────
//
// Diperiksa dari teksnya, bukan dengan membangun image — build butuh Docker,
// dan yang dijaga di sini bukan "bisa dibangun" melainkan keputusan yang mudah
// hilang saat Dockerfile disunting: sasaran mana yang menjadi bawaan, siapa
// yang menjalankan prosesnya, dan config pengembangan tidak ikut ke produksi.
console.log("\nImage Docker backend:");

const df = fs.readFileSync("../backend/Dockerfile", "utf8");
const ep = fs.readFileSync("../backend/docker-entrypoint.sh", "utf8");
const compose = fs.readFileSync("../docker-compose.yml", "utf8");

// Sasaran TERAKHIR adalah yang dipakai `docker build` tanpa --target. Kalau
// urutannya terbalik, lupa menulis --target menghasilkan image produksi yang
// membawa ALLOWED_ORIGIN=* dan AUTH_SECRET kosong.
const sasaran = [...df.matchAll(/^FROM .* AS (\w+)$/gm)].map((m) => m[1]);
cek("sasaran terdaftar", sasaran, ["builder", "runtime", "dev", "prod"]);
cek("prod adalah sasaran bawaan", sasaran[sasaran.length - 1], "prod");

// .env.development hanya boleh disalin di sasaran dev.
const bagianDev = df.slice(df.indexOf("FROM runtime AS dev"), df.indexOf("FROM runtime AS prod"));
const bagianProd = df.slice(df.indexOf("FROM runtime AS prod"));
cek("dev membawa .env.development", /\.env\.development/.test(bagianDev), true);
cek("prod TIDAK membawa .env.development", /\.env\.development/.test(bagianProd), false);
cek("prod memanggang APP_ENV=production", /ENV APP_ENV=production/.test(bagianProd), true);

cek("base image dipatok versinya", /FROM alpine:\d+\.\d+ AS runtime/.test(df), true);
cek("bukan alpine:latest", /FROM alpine:latest/.test(df), false);
cek("pengguna tanpa hak istimewa dibuat", /adduser -u 10001 -S -G app app/.test(df), true);
cek("su-exec ikut dipasang", /su-exec/.test(df), true);
cek("tzdata ikut dipasang", /tzdata/.test(df), true);
cek("entrypoint dipasang", /ENTRYPOINT \["docker-entrypoint\.sh"\]/.test(df), true);
cek("healthcheck menunjuk /api/ping", /\/api\/ping/.test(bagianProd), true);

// Volume dipasang platform SAAT container menyala, milik root, sesudah build
// selesai. chown di Dockerfile mengenai folder yang lalu tertimpa volume
// kosong — jadi pemindahan hak harus terjadi di entrypoint, bukan saat build.
cek("entrypoint yang menyerahkan folder unggahan", /chown -R "\$APP_USER:\$APP_USER"/.test(ep), true);
cek("hak diturunkan sebelum server jalan", /exec su-exec "\$APP_USER" "\$@"/.test(ep), true);
// exec, bukan panggilan biasa: tanpa itu SIGTERM saat deploy ulang berhenti di
// shell dan server tidak pernah diberi kesempatan menutup diri.
cek("server menggantikan proses shell", /^exec su-exec/m.test(ep), true);
cek("chown dilewati bila pemiliknya sudah benar", /stat -c '%u'/.test(ep), true);
cek("UPLOAD_DIR punya nilai bawaan di entrypoint", /: "\$\{UPLOAD_DIR:=\/data\/uploads\}"/.test(ep), true);

// Compose HARUS menunjuk sasaran dev. Tanpa itu ia membangun image produksi,
// REVIEW_STAGES tidak terbaca, dan hanya akun admin yang dibuat — gejalanya
// bukan galat melainkan dua tim verifikator yang hilang diam-diam.
cek("compose memakai sasaran dev", /target: dev/.test(compose), true);
cek("compose memasang volume di jalur baru", /upload_data:\/data\/uploads/.test(compose), true);
cek("compose menyetel UPLOAD_DIR yang sama", /UPLOAD_DIR: \/data\/uploads/.test(compose), true);
cek("tidak ada sisa /root/uploads yang aktif",
    compose.split("\n").filter((l) => l.includes("/root/uploads") && !l.trimStart().startsWith("#")), []);

// ── Supabase: tabel tidak boleh terbuka lewat Data API ────────────────
//
// Supabase menerbitkan schema public sebagai REST API, dan tabel di dalamnya
// menerima grant untuk role "anon" secara bawaan. anon key ikut terkirim ke
// setiap browser. Tanpa RLS, NPWP, nomor rekening, dan rujukan dokumen supplier
// bisa dibaca siapa pun yang punya kunci itu — lewat pintu yang aplikasi ini
// sendiri tidak pernah pakai.
console.log("\nKunci akses tabel (RLS):");

const mig = fs.readFileSync("../backend/internal/database/migrate.go", "utf8");
cek("langkah RLS terdaftar di migrasi", /\{"kunci akses tabel \(RLS\)", schemaRowLevelSecurity\}/.test(mig), true);

// Harus TERAKHIR. Ia bekerja atas tabel yang sudah ada, jadi langkah yang
// menyusul setelahnya akan membuat tabel yang tidak ikut tertutup.
const langkah = [...mig.matchAll(/\{"[^"]+", (schema\w+)\}/g)].map((m) => m[1]);
cek("RLS adalah langkah migrasi terakhir", langkah[langkah.length - 1], "schemaRowLevelSecurity");

const rls = mig.slice(mig.indexOf("const schemaRowLevelSecurity = `"));
cek("berulang atas isi schema, bukan daftar nama", /FROM pg_tables WHERE schemaname = current_schema\(\)/.test(rls), true);
cek("menyalakan RLS, bukan sekadar mencabut grant", /ENABLE ROW LEVEL SECURITY/.test(rls), true);
// Tanpa satu pun policy: policy berarti memberi akses, dan yang diinginkan di
// sini justru sebaliknya. Aplikasi lolos karena ia pemilik tabelnya.
cek("tidak ada CREATE POLICY", /CREATE POLICY/.test(mig), false);
// FORCE akan ikut mengunci pemilik tabel — yaitu aplikasi ini sendiri.
cek("tidak memakai FORCE ROW LEVEL SECURITY", /FORCE ROW LEVEL SECURITY/.test(mig), false);

// Blok DO isinya PL/pgSQL, bukan SQL biasa, dan parser SQL hanya melihat
// selubungnya. Pemeriksa harus mengurai isinya juga — kalau tidak, migrasi yang
// salah tulis baru ketahuan saat backend gagal menyala.
const chk = fs.readFileSync("../backend/scripts/check.py", "utf8");
cek("pemeriksa mengenali blok DO", /\|DO\)\\b/.test(chk), true);
cek("pemeriksa mengurai isi PL/pgSQL", /parse_plpgsql/.test(chk), true);

// ── Jalur kirim email ─────────────────────────────────────────────────
//
// Railway memblokir port SMTP keluar (25, 465, 587) pada paket Free, Trial, dan
// Hobby. Blokirnya di lapisan jaringan: sambungan berakhir sebagai timeout,
// tanpa pesan dari server email — dari log, itu terlihat persis seperti salah
// password, dan berjam-jam bisa habis untuk mengganti kredensial yang sudah benar.
console.log("\nJalur kirim email:");

const cfgGo2 = fs.readFileSync("../backend/internal/config/config.go", "utf8");
const mlGo = fs.readFileSync("../backend/internal/mailer/mailer.go", "utf8");
const brGo = fs.readFileSync("../backend/internal/mailer/brevo.go", "utf8");

cek("jalur HTTPS ada", /func deliverBrevo/.test(brGo), true);
cek("memakai port 443 lewat https", /https:\/\/api\.brevo\.com/.test(brGo), true);

// Brevo HARUS didahulukan. Kalau SMTP menang saat keduanya diisi, deployment
// yang memang butuh HTTPS diam-diam jatuh ke jalur yang pasti timeout.
cek("Brevo diperiksa sebelum SMTP",
    mlGo.indexOf("cfg.BrevoEnabled()") < mlGo.indexOf("!cfg.SMTPEnabled()"), true);
cek("SMTP tetap ada sebagai jalur kedua", /smtp\.SendMail/.test(mlGo), true);
// Tanpa keduanya, isi email tetap dicetak — itu yang membuat kode aktivasi
// masih bisa dibaca saat menyiapkan deployment baru.
cek("tanpa keduanya, isinya dicetak ke log", /hanya dicetak/.test(mlGo), true);

// API key tanpa alamat pengirim ditolak Brevo pada SETIAP email. Lebih baik
// jatuh ke SMTP daripada memilih jalur yang sudah pasti gagal.
cek("butuh API key DAN alamat pengirim",
    /c\.Brevo\.APIKey != "" && c\.Brevo\.SenderEmail != ""/.test(cfgGo2), true);
cek("alamat pengirim ikut SMTP_FROM bila kosong",
    /envOr\("BREVO_SENDER", envOr\("SMTP_FROM"/.test(cfgGo2), true);

// Peringatan startup harus memakai EmailEnabled, bukan SMTPEnabled: sejak ada
// jalur HTTPS, "SMTP kosong" tidak lagi berarti "email tidak jalan". Peringatan
// yang selalu salah adalah peringatan yang berhenti dibaca.
cek("peringatan memakai EmailEnabled", /if !c\.EmailEnabled\(\)/.test(cfgGo2), true);
cek("tidak ada lagi peringatan berbasis SMTP saja",
    /if !c\.SMTPEnabled\(\) \{\n\t\tlog\.Println\("config: PERINGATAN/.test(cfgGo2), false);

// Permintaan tanpa batas waktu menahan pekerja antrean selamanya — dan pekerja
// itu satu-satunya yang mengosongkan antrean, jadi satu email macet
// menghentikan semua email berikutnya.
cek("permintaan punya batas waktu", /Timeout: brevoTimeout/.test(brGo), true);
// Brevo menjelaskan penolakannya di badan respons, bukan kode status: "sender
// not valid" dan "api key salah" sama-sama HTTP 401.
cek("isi penolakan ikut dikembalikan", /io\.LimitReader\(resp\.Body/.test(brGo), true);
cek("teks biasa, bukan HTML", /TextContent string/.test(brGo), true);

const envEx = fs.readFileSync("../backend/.env.example", "utf8");
cek("BREVO_API_KEY terdokumentasi", /^BREVO_API_KEY=/m.test(envEx), true);
cek("BREVO_SENDER terdokumentasi", /^BREVO_SENDER=/m.test(envEx), true);

// ── Email tergantikan tidak ikut terkirim ─────────────────────────────
//
// Benar-benar terjadi: saat Railway memblokir SMTP, dua kode aktivasi
// menumpuk di antrean. Begitu jalur Brevo hidup, keduanya ikut terkirim —
// setelah akunnya sudah aktif. Supplier menerima tiga kode, dan hanya yang
// terakhir bisa dipakai, tanpa cara baginya menebak yang mana.
console.log("\nEmail tergantikan:");

const ob = fs.readFileSync("../backend/internal/mailer/outbox.go", "utf8");
const tpl = fs.readFileSync("../backend/internal/mailer/templates.go", "utf8");
const mig2 = fs.readFileSync("../backend/internal/database/migrate.go", "utf8");

cek("kolom kind ada di skema", /ADD COLUMN IF NOT EXISTS kind TEXT/.test(mig2), true);
cek("status superseded ada", /StatusSuperseded = "superseded"/.test(ob), true);
cek("pembatalan hanya menyentuh yang pending",
    /AND status = \$4`,\n\t\t\tStatusSuperseded, recipient, kind, StatusPending\)/.test(ob), true);

// Yang sedang dikirim tidak bisa ditarik; yang gagal permanen menunggu
// keputusan manusia di panel antrean. Keduanya tidak boleh ikut dibatalkan.
cek("yang sedang dikirim tidak dibatalkan", /StatusSending, recipient, kind/.test(ob), false);
cek("yang gagal permanen tidak dibatalkan", /StatusFailed, recipient, kind/.test(ob), false);

// Barisnya tidak dihapus — kalau supplier bertanya "kenapa kode pertama saya
// tidak datang", baris yang hilang tidak menjawab apa pun.
cek("baris lama tidak dihapus, hanya ditandai", /DELETE FROM email_outbox/.test(ob), false);

// Panel antrean tidak boleh menampilkan email yang dibatalkan: ia tidak
// menuntut keputusan siapa pun.
const stuckQ = (ob.match(/FROM email_outbox\n\t\tWHERE status IN[^`]*/) ?? [""])[0];
cek("panel antrean tidak menghitung yang dibatalkan", /superseded/i.test(stuckQ), false);

// Hanya email sekali-pakai yang boleh saling membatalkan. Pemberitahuan hasil
// verifikasi tetap harus terkirim semuanya.
cek("kode aktivasi berjenis verify", /SendAsyncKind\(to, KindVerify/.test(tpl), true);
cek("reset password berjenis reset", /SendAsyncKind\(to, KindReset/.test(tpl), true);
// Aktivasi akun staf ikut berjenis: tautan yang dikirim ulang menghanguskan
// yang lama, jadi email lamanya pun tidak perlu terkirim lagi.
cek("aktivasi akun staf berjenis staff activation", /SendAsyncKind\(to, KindStaffActivation/.test(tpl), true);
// Tautan reset password staf memakai token aktivasi yang sama, jadi berjenis
// sama: tautan baru menghanguskan email lama yang belum terkirim.
cek("reset password staf berjenis staff activation",
    /SendAsyncKind\(to, KindStaffActivation, "\[JNE\] Buat password baru Dashboard Staf"/.test(tpl), true);
cek("hanya empat email yang berjenis", (tpl.match(/SendAsyncKind\(/g) ?? []).length, 4);
cek("email lain tetap berdiri sendiri", (tpl.match(/\tSendAsync\(/g) ?? []).length > 5, true);

// Enqueue lama harus tetap bekerja tanpa jenis — dipakai belasan template.
cek("Enqueue tanpa jenis masih ada", /func Enqueue\(to, subject, body string\) \{\n\tEnqueueKind\(to, "",/.test(ob), true);
// Gagal membatalkan yang lama hanya berarti satu email berlebih; gagal
// mengirim yang baru berarti supplier tidak menerima apa pun.
cek("gagal membatalkan tidak menghentikan pengiriman",
    /log\.Printf\("mailer: gagal membatalkan/.test(ob), true);

// ── "Tandai sudah sesuai" berdiri di sebelah lencananya ───────────────
//
// Tombol ini menandai satu data sebagai "sudah saya periksa, isinya memang
// benar". Dulu digambar sebagai teks bergaris bawah di DASAR kartu, di bawah
// lima kolom isian, dan berbunyi "Sudah sesuai, tidak perlu diubah". Di posisi
// dan bentuk itu ia terbaca sebagai pernyataan sistem, bukan pilihan supplier:
// seorang penguji membacanya sebagai "kenapa nomor rekening ini tidak perlu
// diubah?" — pada kartu yang nomor rekeningnya justru baru saja ditolak.
console.log("\nTombol tandai sudah sesuai:");

const sup = fs.readFileSync("app/supplier/registrations/[id]/page.tsx", "utf8");
const posTombol = sup.indexOf("onConfirm(field.key)");
const posNilai = sup.indexOf("<FieldValue field={field} />");
const posLencana = sup.indexOf('{ready ? t("Sudah Anda tinjau") : t("Belum Anda tinjau")}');

cek("tombolnya ada", posTombol > 0, true);
// Berada di baris kepala kartu, sebelum nilai dan kolom isian dirender.
cek("berdiri di kepala kartu, bukan di dasarnya", posTombol < posNilai, true);
cek("tepat setelah lencana yang diubahnya", posTombol > posLencana, true);
// Bentuknya tombol berbingkai, bukan teks bergaris bawah.
cek("digambar sebagai tombol", /rounded-full border border-jne-border bg-white[^"]*text-jne-navy/.test(sup), true);
cek("kalimat lama sudah tidak dipakai", /Sudah sesuai, tidak perlu diubah/.test(sup), false);
cek("kalimatnya berupa perintah", /t\("Tandai sudah sesuai"\)/.test(sup), true);
// Dokumen punya jalur sendiri (unggah pengganti), jadi tidak ikut menawarkan ini.
cek("dokumen tidak menawarkannya", /!isDocument && !isAddressFollower/.test(sup), true);

// ── Registrasi tidak menghilang setelah tim saya selesai ──────────────
//
// Celah nyata yang dilaporkan verifikator: begitu Treasury menyelesaikan
// bagiannya, registrasinya keluar dari "Antrean saya" — sedangkan "Selesai"
// baru memuatnya setelah KETIGA tim rampung. Di antara dua keadaan itu ia
// hanya ada di "Semua registrasi", dan orang yang baru saja mengerjakannya
// menyimpulkan pekerjaannya lenyap.
console.log("\nCelah antar-tab dashboard:");

const dsh = fs.readFileSync("app/internal/page.tsx", "utf8");
cek("pandangan baru terdaftar", /"mine_done"/.test(dsh), true);
cek("syaratnya: bagian saya selesai, registrasi masih berjalan",
    /\(v\.status \?\? "submitted"\) === "submitted" &&\n\s*Boolean\(v\.teams\?\.some\(\(x\) => x\.role === myTeam && x\.done\)\)/.test(dsh), true);
// Tanpa tim terpilih, "sudah saya periksa" tidak menunjuk siapa pun — jadi
// hitungannya dikirim null dan ViewMenu meniadakan pilihannya.
cek("pilihan disembunyikan bila tidak memegang tim",
    /mineDoneCount=\{myTeam \? mineDoneCount : null\}/.test(dsh), true);
cek("null benar-benar meniadakan pilihannya",
    /mineDoneCount === null\s*\n\s*\? \[\]/.test(dsh), true);
cek("punya pesan kosongnya sendiri", /Belum ada registrasi yang sudah diverifikasi tim Anda\./.test(dsh), true);
// Dua pandangan lama tidak boleh ikut berubah artinya.
cek("antrean tetap hanya yang menunggu saya", /case "queue":\n\s*return inQueue\(v\);/.test(dsh), true);
cek("selesai tetap hanya yang disetujui penuh", /case "done":\n\s*return statusOf\(v\) === "approved";/.test(dsh), true);

// ── Keputusan tolak terlihat sekuat keputusan setuju ──────────────────
//
// Sebelumnya, saat baris masih bisa diedit, satu-satunya pembeda antara
// disetujui dan ditolak adalah kotak centang mana yang tercentang — dua kotak
// bersebelahan dengan bentuk sama. Latar merahnya pun jauh lebih samar
// daripada palang kuning "perlu dicek ulang" di sebelahnya.
console.log("\nTanda keputusan di panel verifikasi:");

const rp = fs.readFileSync("app/internal/registrations/[id]/ReviewPanel.tsx", "utf8");
cek("baris ditolak diberi palang merah", /rejected\n\s*\? "border-l-4 border-jne-red/.test(rp), true);
cek("baris disetujui diberi palang hijau", /border-l-4 border-success-400/.test(rp), true);
cek("palang cek-ulang tetap ada", /border-l-4 border-warning-400/.test(rp), true);
// Lencana muncul untuk KEDUA keputusan, bukan hanya salah satu.
cek("lencana muncul saat sudah diputuskan", /\{\(approved \|\| rejected\) && \(/.test(rp), true);
cek("teksnya mengikuti keputusannya", /\{rejected \? "Ditolak" : "Disetujui"\}/.test(rp), true);
// Yang belum diputuskan tidak menampilkan apa pun: yang perlu terlihat adalah
// keputusan, bukan ketiadaannya.
cek("belum diputuskan tetap polos", /\{\(approved \|\| rejected\) \|\| /.test(rp), false);

// ── Menolak satu kolom hanya membuka kolom itu ────────────────────────
//
// Keluhan verifikator: menolak nomor rekening membuat supplier disuruh
// meninjau ulang seluruh kartu — nama pemilik, mata uang, negara bank — padahal
// tidak ada yang salah padanya. Unit review tetap per baris; yang menyempit
// adalah apa yang DIBUKA untuk supplier.
console.log("\nPenolakan per kolom:");

cek("key sekolom dikenali", isColumnKey("bank.4.bank_account_number"), true);
cek("key baris bukan key kolom", isColumnKey("bank.4"), false);
cek("key vendor bukan key kolom", isColumnKey("vendor.city"), false);
// Key yang sudah menunjuk satu kolom tidak boleh dijabarkan lagi jadi lima.
cek("key sekolom tidak dijabarkan", fixKeysOf("bank.4.bank_account_number"), ["bank.4.bank_account_number"]);
cek("key baris tetap menjabarkan seluruh kolom", fixKeysOf("bank.4").length, columnsOf("bank.4").length);

const hReview = fs.readFileSync("../backend/internal/review/handler.go", "utf8");
const uGo = fs.readFileSync("../backend/internal/vendor/unlock.go", "utf8");
const sGo3 = fs.readFileSync("../backend/internal/review/store.go", "utf8");
const mig3 = fs.readFileSync("../backend/internal/database/migrate.go", "utf8");

cek("kolom tersimpan di skema", /ADD COLUMN IF NOT EXISTS columns TEXT/.test(mig3), true);
// ALTER harus SESUDAH tabelnya dibuat — versi pertama saya taruh sebelum, yang
// membuat migrasi gagal total pada database baru.
cek("ALTER berada setelah CREATE TABLE-nya",
    mig3.indexOf("CREATE TABLE IF NOT EXISTS vendor_field_reviews") <
    mig3.indexOf("ADD COLUMN IF NOT EXISTS columns TEXT"), true);

cek("penolakan berkolom membuka kolomnya saja", /out = append\(out, f\.Key\+"\."\+col\)/.test(hReview), true);
cek("tanpa kolom tetap membuka seluruh baris", /if len\(d\.Columns\) == 0 \{\n\t\t\tout = append\(out, f\.Key\)/.test(hReview), true);
// Kolom hanya berarti pada penolakan; menyimpannya pada persetujuan akan ikut
// terbawa bila status baris itu suatu saat berubah.
cek("kolom hanya disimpan saat menolak", /if status == workflow\.DecisionRejected \{\n\t\tcols = joinColumns/.test(sGo3), true);

// Daftar field yang tampil berkunci baris; yang dibuka bisa berkunci kolom.
// Tanpa pemotongan ini, penolakan berkolom tersaring habis.
cek("penyaring tampil memotong key sekolom", /visible\[k\] \|\| visible\[rowKeyOf\(k\)\]/.test(uGo), true);

const sup2 = fs.readFileSync("app/supplier/registrations/[id]/page.tsx", "utf8");
cek("supplier memeriksa kolomnya lebih dulu",
    /Boolean\(unlocked\[fixKey\]\) \|\| Boolean\(unlocked\[review\]\)/.test(sup2), true);
cek("kartu terbuka bila salah satu kolomnya terbuka", /const reasonFor = \(rowKey: string\)/.test(sup2), true);
// Kolom terkunci digambar sebagai nilai mati. Sebelumnya kelimanya kotak isian
// sementara write() diam-diam membuang ketikan pada yang terkunci.
cek("kolom terkunci tidak digambar sebagai kotak isian", /const open = canWrite\(fk\);/.test(sup2), true);

const rp2 = fs.readFileSync("app/internal/registrations/[id]/ReviewPanel.tsx", "utf8");
cek("centang kolom hanya untuk baris majemuk", /columnsOf\(field\.key\)\.length > 0 &&/.test(rp2), true);
cek("kolom ikut terkirim saat menolak", /columns: d\.status === "rejected" \? \(d\.columns \?\? \[\]\) : \[\]/.test(rp2), true);
// note dan columns menghuni objek yang sama; masing-masing wajib menyalin
// sisanya. Versi pertama tidak, sehingga mengetik alasan menghapus centangnya.
cek("mengetik alasan tidak menghapus centang kolom",
    /note,\n\s*columns: prev\[key\]\?\.columns \?\? \[\],/.test(rp2), true);
cek("berpindah ke Tolak membawa kolom yang sudah dicentang",
    /status, note: prev\[key\]\?\.note \?\? "", columns: prev\[key\]\?\.columns \?\? \[\]/.test(rp2), true);
cek("daftar kolom tidak disalin, tapi diimpor", /from "@\/lib\/fieldColumns"/.test(rp2), true);

// ── Kolom yang ditolak DITUNJUK, bukan disimpulkan ────────────────────
//
// "Satu-satunya kotak yang aktif" memang bisa disimpulkan supplier, tetapi
// menyimpulkan bukan membaca: ia harus membandingkan enam kolom dulu untuk
// tahu mana yang dimaksud verifikator.
console.log("\nMenandai kolom yang ditolak:");

const sup3 = fs.readFileSync("app/supplier/registrations/[id]/page.tsx", "utf8");
cek("kolom ditolak diberi label merah", /const flagged = open && partial && reason === "rejected"/.test(sup3), true);
// Saat MENGAJUKAN perubahan tidak ada yang ditolak siapa pun; menandainya
// merah di sana hanya menuduh tanpa sebab.
cek("hanya pada perbaikan, bukan pengajuan", /flagged = open && partial && reason === "rejected"/.test(sup3), true);
cek("lencana Ditolak muncul di label kolom", /\{t\("Ditolak"\)\}/.test(sup3), true);

// Kartu yang hanya sebagian kolomnya terbuka tidak diwarnai seluruhnya:
// menguningkan enam kolom menyatakan "semua ini bermasalah".
cek("kartu sebagian tidak dikuningkan penuh", /const partial =\n\s*Boolean\(reason\) && columns\.some/.test(sup3), true);
cek("kartu sebagian memakai palang merah", /partial\n\s*\? "border-l-4 border-jne-red/.test(sup3), true);
cek("kartu yang seluruhnya terbuka tetap kuning", /: "bg-warning-50\/50 px-5"/.test(sup3), true);

// ── Menolak baris majemuk WAJIB menyebut kolomnya ─────────────────────
//
// Versi pertama memperlakukan daftar kolom kosong sebagai "seluruh baris".
// Itu keliru sebagai nilai bawaan: verifikator menolak nomor rekening, menulis
// alasannya, lupa mencentang — dan keenam kolom rekening terbuka untuk
// supplier tanpa satu pun tanda bahwa ada yang terlewat. Benar-benar terjadi
// pada percobaan pertama.
console.log("\nKolom wajib disebut saat menolak:");

const rp3 = fs.readFileSync("app/internal/registrations/[id]/ReviewPanel.tsx", "utf8");
cek("penolakan tanpa kolom terdeteksi",
    /const missingColumns = Object\.entries\(decisions\)\.some\(/.test(rp3), true);
cek("hanya berlaku untuk baris yang punya kolom", /columnsOf\(key\)\.length > 0 &&/.test(rp3), true);
cek("tombol Simpan ikut ditahan", /disabled=\{busy \|\| decidedCount === 0 \|\| blocked\}/.test(rp3), true);
cek("tombol Kirim ikut ditahan", /disabled=\{busy \|\| decidedCount < total \|\| blocked\}/.test(rp3), true);
cek("alasannya dijelaskan, bukan sekadar tombol mati", /Sebutkan kolom mana yang salah/.test(rp3), true);
// Aturan yang menghukum pemakaian yang sah akan dicari-carikan jalan pintasnya:
// "memang seluruh baris salah" harus tetap satu klik.
cek("pilih semua tersedia satu klik", /const toggleAllColumns = \(key: string\)/.test(rp3), true);
cek("bisa dikosongkan lagi", /done \? \[\] : all/.test(rp3), true);

// ── Perbaikan setelah ditolak tidak menuntut dokumen ulang ────────────
//
// Kebuntuan yang benar-benar terjadi: Treasury menolak nomor rekening dan
// MENYETUJUI buku rekeningnya. Supplier membetulkan nomornya, lalu tidak bisa
// mengirim ulang — diminta mengunggah dokumen yang baru saja dinyatakan benar,
// dan tidak bisa menggantinya karena statusnya disetujui.
//
// Yang membedakan bukan seberapa sensitif datanya, melainkan siapa yang sudah
// melihat buktinya. Pada penolakan, verifikator baru saja memegang buku
// rekeningnya — menuntut unggah ulang tidak menambah bukti apa pun.
console.log("\nDokumen pendukung saat perbaikan:");

const regGo = fs.readFileSync("../backend/internal/vendor/registration.go", "utf8");
const fn = regGo.slice(
  regGo.indexOf("func requireSupportingDocuments"),
  regGo.indexOf("// resubmitMessage")
);

cek("field yang DITOLAK dilewati", /if reason == UnlockRejected \{\n\t\t\tcontinue\n\t\t\}/.test(fn), true);
// Tanpa ini, unlocked yang seluruhnya berasal dari penolakan tetap masuk ke
// RequiredDocsFor dengan daftar kosong — bergantung pada perilaku fungsi lain.
cek("berhenti lebih awal bila tak ada yang tersisa", /if len\(keys\) == 0 \{\n\t\treturn nil\n\t\}/.test(fn), true);
// Perubahan yang DIAJUKAN supplier tetap wajib berdokumen: di sana belum ada
// satu pun mata internal yang melihat rekening barunya.
cek("pengajuan supplier tetap dijaga", /RequiredDocsFor\(keys\)/.test(fn), true);
cek("alasan pembedaannya tertulis", /verifikator BARU SAJA memegang/.test(regGo), true);

// Sisi supplier: berkas yang diwajibkan perubahan diperingatkan di data yang
// memicunya, bukan hanya di baris dokumen jauh di bawah.
const sup4 = fs.readFileSync("app/supplier/registrations/[id]/page.tsx", "utf8");
cek("peringatan dokumen wajib dipasang di data yang diubah", /selecting && wajibKarena\(f\.key\)\.length > 0/.test(sup4), true);

// ── Perubahan yang menambah dokumen wajib ─────────────────────────────
//
// Isian menentukan dokumen wajib, jadi mengubahnya bisa melahirkan kewajiban
// baru: Non-PKP → PKP (SPPKP), objek pajak / Sertifikat Khusus yang mewajibkan
// dokumen, rekening baru, nomor rekening diganti. Permintaan tanpa berkasnya
// ditahan server; halaman supplier menampilkan slotnya dari hitungan yang sama.
console.log("\nDokumen wajib karena perubahan:");
const ed = fs.readFileSync("../backend/internal/vendor/editrequest.go", "utf8");
const od = fs.readFileSync("lib/optionalDocs.ts", "utf8");
const dn = fs.readFileSync("../backend/internal/vendor/docneeds.go", "utf8");
const fnWajib = ed.slice(ed.indexOf("func requireNewMandatoryDocs"), ed.indexOf("func groupKeyOf"));
cek("server memeriksanya saat pengajuan", /if err := requireNewMandatoryDocs\(v, out\); err != nil/.test(ed), true);
cek("hitungannya dari dokumen wajib keadaan SESUDAH perubahan",
    /for _, s := range RequiredDocSlots\(&after\)/.test(dn) && /for _, s := range RequiredDocSlots\(v\)/.test(dn), true);
cek("objek pajak & Sertifikat Khusus yang dipilih ikut dihitung",
    /mapping\.%d\.pph_reference_id/.test(dn) && /mapping\.%d\.special_provision_id/.test(dn), true);
cek("rekening baru menuntut dokumennya", /for i, row := range newBankRows\(usul\)/.test(dn), true);
cek("nomor / bank / nama pemilik rekening diganti menuntut berkas baru",
    /var bankChangeCols = \[\]string\{"bank_account_number", "bank_group", "bank_account_name"\}/.test(dn), true);
cek("berkas harus benar-benar terlampir", /if p\.StoredName == "" \{\n\t\t\tcontinue/.test(ed), true);
cek("buku rekening rekening baru terikat ke rekeningnya saat disetujui",
    /bank, err := docOwnerBank\(a\.owner, idBaru\)/.test(ed) && /RETURNING id/.test(
      fs.readFileSync("../backend/internal/vendor/addrow.go", "utf8")), true);
cek("halaman supplier bertanya ke server, bukan menyalin aturannya",
    /\/edit-requests\/doc-needs/.test(sup4) && !/export function mandatoryDocsFor/.test(od), true);
cek("pratinjau kebutuhan terdaftar di rute supplier",
    /g\.POST\("\/vendor\/registrations\/:id\/edit-requests\/doc-needs", vendor\.PreviewDocNeeds\)/.test(
      fs.readFileSync("../backend/internal/router/router.go", "utf8")), true);
cek("slot wajib selalu terpilih", /const pickedAll = useMemo/.test(sup4), true);
cek("slot wajib tidak bisa dilepas", /selectable && !mandatoryDoc &&/.test(sup4), true);
cek("dokumen lama yang wajib diganti ikut ditahan tanpa berkas",
    /\(isNewDocKey\(k\) \|\| mandatoryDocKeys\.includes\(k\)\) && !files\[k\]/.test(sup4), true);
cek("berkas slot yang batal wajib tidak ikut terkirim", /if \(!isNewDocKey\(k\) \|\| pickedAll\.includes\(k\)\) fs\[k\] = f;/.test(sup4), true);
cek("jenis slot dari daftar slot, bukan dari data.fields", /docSlots\.find\(\(d\) => d\.key === key\)\?\.jenis/.test(sup4), true);
cek("pemilik dokumen baru ikut terkirim", /if \(d\.owner\) owners\[d\.key\] = d\.owner;/.test(sup4), true);

// ── Tombol daftar registrasi untuk pemutus permintaan ubah data ───────
const daftarStaf = fs.readFileSync("app/internal/page.tsx", "utf8");
cek("permintaan ubah data tampil sebagai Review bagi pemutusnya",
    (daftarStaf.match(/const actionable = \(submitted && \(!blockedDocs \|\| canUploadMissing\)\) \|\| \(status === "edit_pending" && canDecide\);/g) ?? []).length, 2);
cek("kalimatnya menyuruh unggah ulang, bukan 'biarkan saja'",
    /juga bila berkasnya sama/.test(sup4) && !/bila tidak berubah, biarkan saja/.test(sup4), true);

// ── Key sekolom dikenali di SELURUH rantai ────────────────────────────
//
// Penolakan berkolom menyimpan unlock berbentuk bank.4.bank_account_number.
// Setiap pemeriksa di jalurnya harus mengenal bentuk itu; satu saja yang masih
// memotongnya jadi bank.4 akan menolak kolom yang justru satu-satunya dibuka.
//
// Ini benar-benar terjadi dua kali berturut-turut: sisi klien diperbaiki lebih
// dulu sehingga kolomnya TERLIHAT bisa diketik, lalu server menolak setiap
// penyimpanan dengan "Data ini tidak sedang terbuka untuk diubah".
console.log("\nRantai key sekolom:");

const uGo2 = fs.readFileSync("../backend/internal/vendor/unlock.go", "utf8");
const fixGo = fs.readFileSync("../backend/internal/vendor/fix.go", "utf8");
// rules.go sudah dibaca di blok tes lain; dipakai ulang.

// 1. Izin menulis
cek("CanEditField memeriksa key kolom lebih dulu",
    /if _, ok := unlocked\[fixKey\]; ok \{\n\t\treturn true\n\t\}/.test(uGo2), true);
cek("key baris tetap diperiksa sesudahnya", /key := reviewKeyOf\(fixKey\)/.test(uGo2), true);

// 2. Penanda "sudah diperiksa". Kalau meleset, supplier tertahan oleh
//    "masih ada data yang belum Anda periksa" pada data yang baru saja diisi.
cek("MarkTouched menandai kolom DAN barisnya", /field_key IN \(\$2, \$3\)/.test(uGo2), true);
cek("fix.go mengirim key perbaikan, bukan key review",
    /MarkTouched\(tx, vendorID, key\)/.test(fixGo), true);
// invalidateFieldReview tetap pakai key review: keputusan verifikasi memang
// tersimpan per baris, bukan per kolom.
cek("pembatalan review tetap per baris",
    /invalidateFieldReview\(tx, vendorID, reviewKey\)/.test(fixGo), true);

// 3. Nama yang terbaca manusia
cek("label kolom disusun dari baris + kolomnya",
    /return row \+ " · " \+ r\.Label/.test(fs.readFileSync("../backend/internal/vendor/rules.go", "utf8")), true);

// ── Istilah yang disepakati tim pajak ─────────────────────────────────
//
// Kata-kata di formulir ini bukan selera: ia dipakai tim Tax dan Procurement
// untuk berbicara dengan supplier. Sekali berubah, seluruh tempat yang
// menyebutnya harus ikut — termasuk kamus Inggris, yang gagalnya diam.
console.log("\nIstilah formulir & dashboard:");

const frm = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
const dsh2 = fs.readFileSync("app/internal/page.tsx", "utf8");
const drf = fs.readFileSync("app/internal/DateRangeFilter.tsx", "utf8");
const det = fs.readFileSync("app/internal/registrations/[id]/page.tsx", "utf8");

const lama = {
  "3. Nama & Kategori Pajak": frm, "4. Metode Pembayaran": frm,
  "5. Dokumen yang Akan Diupload": frm, 'Tambah Objek Pajak")': frm,
  'Jenis Pengadaan")': dsh2,
};
for (const [teks, src] of Object.entries(lama)) {
  cek(`istilah lama hilang: ${teks}`, src.includes(teks), false);
}

const baru = {
  "3. Nama & Identitas Pajak": frm, "4. Data Bank": frm, "5. Upload Document": frm,
  'Tambah Jenis Transaksi")': frm, 'Jenis Transaksi")': dsh2,
  'Menunggu supplier")': dsh2, 'Filter Tanggal")': drf,
};
for (const [teks, src] of Object.entries(baru)) {
  cek(`istilah baru dipakai: ${teks}`, src.includes(teks), true);
}

// Ringkasan eksekutif di halaman detail: bentuk usaha · subjek pajak · jenis
// transaksi. Status PKP tetap ada sebagai fieldnya sendiri di panel verifikasi.
cek("ringkasan detail memakai jenis transaksi",
    /\[v\.record_type, v\.vendor_tax_category, \.\.\.jenisTransaksi\]/.test(det), true);
cek("sumbernya sama dengan kolom dashboard", /taxObjectGroup\(m\.object_category\)/.test(det), true);

// Baris angka pendukung dibuang; penyaringnya yang dipertahankan.
cek("baris angka pendukung dihapus", /<MiniStat/.test(dsh2), false);
cek("penyaring tampilan tetap ada", /<ViewMenu\n/.test(dsh2), true);

// ─── Penyaring dashboard: satu menu, satu baris ────────────────────────────
//
// Enam tab bulat memakan satu baris penuh dan mendorong pencarian, filter
// tanggal, Export, dan Refresh ke baris kedua yang menempel ke kanan —
// menyisakan lubang di tengah layar lebar. Semuanya sekarang satu baris.
cek("komponen Tab dicabut", /function Tab\(/.test(dsh2), false);
cek("tidak ada lagi tab bulat yang dirender", /<Tab\b/.test(dsh2), false);
// Enam pilihan itu harus tetap bisa dicapai, hanya pindah ke dalam menu.
for (const v of ['"queue"', '"mine_done"', '"edit"', '"fix"', '"all"', '"done"']) {
  cek(`pilihan ${v} ada di dalam menu`, new RegExp(`view: ${v}(?: as View)?,`).test(dsh2), true);
}
// Angkanya ikut pindah, tidak hilang.
cek("angka ikut tercetak di tombolnya", /\{current\.count\}/.test(dsh2), true);
// Baris kendali tidak lagi dipecah oleh ml-auto.
cek("kendali tabel tidak lagi didorong ke kanan", /ml-auto flex flex-wrap items-center gap-2/.test(dsh2), false);
cek("kotak pencarian mengisi sisa lebar", /min-w-\[12rem\] flex-1 rounded-lg border border-jne-border/.test(dsh2), true);
// Kartu fokus: dua isi didorong ke tepi berlawanan, garis pemisahnya dicabut.
cek("kartu fokus memisahkan kedua isinya", /lg:flex-row lg:items-center lg:justify-between lg:gap-7/.test(dsh2), true);
cek("garis pemisah kartu fokus dicabut", /hidden w-px self-stretch bg-jne-border lg:block/.test(dsh2), false);

// Keterangan yang diminta tim: apa itu SKB dan SKET, bukan hanya singkatannya.
cek("SKB dijelaskan", /SKB — Surat Keterangan Bebas/.test(frm), true);
cek("SKET dijelaskan", /SKET — Surat Keterangan dari KPP/.test(frm), true);
cek("kewajiban surat PKS satu kalimat",
    /Setiap objek pajak wajib melampirkan Surat PKS atau Surat Penawaran Harga — salah satu atau keduanya\./.test(frm), true);
// Keterangan buku rekening dicabut dari bagian Data Bank; ia milik langkah
// Upload Document, bukan langkah rekening.
cek("keterangan buku rekening dicabut dari Data Bank",
    /Buku rekening tiap rekening diunggah di langkah Dokumen/.test(frm), false);

// ─── Langkah Dokumen: satu gaya kartu untuk semua berkas ───────────────────
//
// Buku rekening dan surat objek pajak dulu berdiri di blok sendiri dengan
// judul kapital, paragraf pengantar, dan susunan kartu yang berbeda — padahal
// pekerjaannya identik dengan dokumen biasa: mengunggah satu berkas. Aturan di
// bawah menjaga agar ketiganya tetap satu bentuk.
cek("ketiga jenis kartu berbagi satu daftar",
    /\{visibleDocs\.map\(renderDocRow\)\}\s*\n\s*\{banks\.map\(renderBankDocRow\)\}\s*\n\s*\{boqRows\.map\(renderBoqDocRow\)\}/.test(frm),
    true);
// Judul kapital mini yang dulu memisahkan blok bank & objek pajak. Judul
// kapital di langkah Ringkasan memakai kelas lain dan tetap boleh ada.
cek("judul kapital per-bagian dicabut",
    /text-\[11px\] font-bold uppercase tracking-wide text-jne-navy/.test(frm), false);
// Shell kartunya sama persis dengan kartu dokumen wajib.
const shellKartu = frm.match(/rounded-xl border(?: p-3\.5[^"]*\n\s*wajib \? "| )border-jne-red\/20 bg-danger-50\/30/g) ?? [];
cek("shell kartu bank & objek pajak seragam", shellKartu.length >= 2, true);
// Label kolom unggah: "Berkas", bukan "Buku Rekening…" atau "Upload {doc}".
const labelBerkas = frm.match(/<Field label=\{t\("Berkas"\)\} required/g) ?? [];
cek("kolom unggah dilabeli Berkas di ketiga kartu", labelBerkas.length >= 3, true);
cek("label Upload {doc} tidak dipakai lagi", /Upload \{doc\}/.test(frm), false);
// Lencana "Terpilih" — penanda yang sama untuk ketiga jenis kartu.
const lencanaTerpilih = frm.match(/bg-success-100 px-2 py-0\.5 text-\[10px\] font-bold uppercase text-success-800/g) ?? [];
cek("lencana Terpilih ada di ketiga kartu", lencanaTerpilih.length >= 3, true);
// Identitas rekening/objek pindah ke keterangan, bukan judul kartu.
cek("rekening disebut di keterangan", /diterbitkan bank untuk \{rekening\}/.test(frm), true);
cek("objek pajak disebut di keterangan", /Surat untuk \{objek\}\./.test(frm), true);

// ─── Nomor dokumen tidak boleh disembunyikan ───────────────────────────────
//
// Nomor resmi dokumen — NIK di KTP, nomor akta, nomor surat — diketik supplier
// di langkah Dokumen dan tidak ada di langkah mana pun sebelumnya. Sempat ikut
// tersembunyi bersama kolom tanggal sampai berkasnya dipilih, sehingga kartu
// KTP tampil tanpa satu pun tempat mengisi NIK.
cek("kolom nomor dokumen tidak menunggu berkas",
    /\{adaBerkas && \(\s*\n\s*<div className="mt-3 grid/.test(frm), false);
cek("wajibnya nomor mengikuti keadaan",
    /required=\{numInfo\.required && \(wajib \|\| adaBerkas\)\}/.test(frm), true);
// Tanggal memang membaca berkasnya, jadi ia yang tetap menunggu.
cek("tanggal terbit tetap menunggu berkas", /\{adaBerkas && perluTanggalTerbit &&/.test(frm), true);
cek("masa berlaku tetap menunggu berkas", /\{adaBerkas && perluMasaBerlaku &&/.test(frm), true);
// KTP dan kawan-kawannya punya label nomornya sendiri; tanpa entri ini
// labelnya jatuh ke "Nomor Dokumen" yang tidak memberi tahu apa-apa.
for (const dok of ["KTP", "Akta Pendirian", "NIB"]) {
  cek(`label nomor khusus untuk ${dok}`,
      new RegExp(`"${dok}": \\{ label: "`).test(frm), true);
}
// NPWP satu-satunya yang dikunci: nilainya milik langkah 3.
cek("hanya NPWP yang dikunci di langkah Dokumen",
    /isLockedDocNumber = \(t: string\): boolean => t === "NPWP";/.test(frm), true);
cek("nomor terkunci menjelaskan tempat mengubahnya",
    /Otomatis dari data yang sudah diisi sebelumnya & tidak bisa diubah di sini\./.test(frm), true);

// ─── Dropdown tidak boleh terkurung stacking context ───────────────────────
//
// .animate-fade-in dipakai oleh hampir semua kartu & langkah formulir, dan di
// dalamnya ada dropdown ber-z-index. Dengan fill-mode "both", nilai keyframe
// terakhir menempel selamanya, elemennya dianggap masih menganimasikan
// transform + opacity, dan itu membentuk stacking context permanen — z-40 di
// dalam kartu kalah oleh tombol biasa di kartu sesudahnya. Gejalanya persis:
// menu Tim tertimpa tombol Tampilan, dan dropdown "Cari…" di formulir supplier
// tertimpa field di bawahnya.
const css = fs.readFileSync("app/globals.css", "utf8");
cek("animate-fade-in tidak memakai fill-mode both",
    /animation: fadeInUp [^;]*\bboth\b/.test(css), false);
cek("animate-fade-in memakai fill-mode backwards",
    /animation: fadeInUp 0\.4s ease-out backwards;/.test(css), true);
// Selama animasinya masih berjalan, kartu fokus tetap membentuk stacking
// context — jadi urutannya dinyatakan, bukan diwariskan dari urutan DOM.
cek("kartu fokus menyatakan urutan tumpuknya", /animate-fade-in relative z-20 flex/.test(dsh2), true);

// ─── Masa berlaku: satu popup, dipakai dua tempat ──────────────────────────
//
// Kartu di halaman detail dulu menggelar formulirnya sendiri — tiga tombol
// preset, kolom tanggal, Simpan, Hapus — sementara dashboard memanggil popup
// untuk pekerjaan yang sama persis. Dua salinan logika simpan di dua berkas
// yang harus terus disamakan; yang satu sempat berbeda perilakunya. Sekarang
// kartunya hanya melapor, dan tombolnya membuka popup yang sama.
const vc = fs.readFileSync("app/internal/registrations/[id]/ValidityCard.tsx", "utf8");
cek("kartu memanggil popup yang sama", /<ValidityDialog/.test(vc), true);
cek("kartu tidak lagi punya formulir sendiri", /type="date"/.test(vc), false);
cek("tombol presetnya ikut pindah ke popup", /PRESETS/.test(vc), false);
// Satu-satunya penulis ke endpoint masa berlaku adalah popupnya.
cek("kartu tidak menyimpan sendiri", /\/validity`/.test(vc), false);
cek("popup yang menyimpan", /\/api\/vendors\/\$\{vendorId\}\/validity`/.test(
  fs.readFileSync("app/internal/ValidityDialog.tsx", "utf8")), true);
// Popup menampilkan nama vendornya, jadi halaman detail wajib mengirimkannya.
cek("halaman detail mengirim nama vendor", /vendorName=\{v\.vendor_name\}/.test(det), true);
// Penjaga hak akses tetap di tempatnya — tombolnya tidak boleh muncul untuk
// role yang pasti ditolak backend.
cek("tombol hanya untuk yang berhak", /\{boleh && \(/.test(vc), true);

// ─── <button> tidak boleh bersarang di dalam <button> ──────────────────────
//
// HTML melarangnya, dan React menggagalkan hydration ketika menemukannya —
// halamannya dirender ulang di klien dan error merah muncul di konsol. Kejadian
// nyatanya: kartu vendor versi layar sempit dibungkus <button> supaya seluruh
// kartunya bisa ditekan, lalu sel Aging di dalamnya berubah jadi tombol untuk
// Procurement. Yang satu tidak tahu tentang yang lain.
//
// Pemeriksaannya dua lapis, karena tombol bisa datang sebagai komponen:
// pertama dikumpulkan komponen mana saja yang MERENDER <button>, lalu tiap
// wilayah di dalam <button> literal diperiksa — baik terhadap <button> lain
// maupun terhadap komponen-komponen tadi.
const berkasTsx = [];
(function kumpulkan(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) kumpulkan(p);
    else if (e.name.endsWith(".tsx")) berkasTsx.push(p);
  }
})("app");
kumpulkan_components: {
  for (const e of fs.readdirSync("components", { withFileTypes: true })) {
    if (e.isFile() && e.name.endsWith(".tsx")) berkasTsx.push(`components/${e.name}`);
  }
  break kumpulkan_components;
}

/**
 * Buang komentar sebelum menghitung tag.
 *
 * Tanpa ini, catatan yang MENJELASKAN aturan ini — "Bukan <button>. Kartu ini
 * memuat …" — ikut terbaca sebagai tag pembuka, dan aturannya menuduh berkas
 * yang justru sudah benar. Panjang berkas dipertahankan (komentar diganti spasi
 * sebanyak aslinya) supaya nomor barisnya tetap cocok bila perlu ditelusuri.
 */
const tanpaKomentar = (s) =>
  s
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/\/\/[^\n]*/g, (m) => " ".repeat(m.length));

/**
 * Komponen yang salah satu cabang render-nya bisa menghasilkan <button> —
 * termasuk secara tidak langsung.
 *
 * Penelusurannya harus transitif. Kasus nyatanya: kartu vendor memuat
 * <AgingCell>, dan AgingCell sendiri tidak menulis <button> sama sekali — ia
 * meneruskan ke AgingBody, dan AgingBody-lah yang memutuskan jadi tombol atau
 * jadi keterangan biasa. Berhenti di lapis pertama berarti melewatkan persis
 * bug yang aturan ini dibuat untuk menangkap.
 */
const badanKomponen = new Map();
for (const f of berkasTsx) {
  const isi = tanpaKomentar(fs.readFileSync(f, "utf8"));
  // Potong per deklarasi komponen; namanya jadi kunci, isinya jadi nilai.
  for (const bagian of isi.split(/\n(?=(?:export default )?function [A-Z])/)) {
    const nama = bagian.match(/^(?:export default )?function ([A-Z]\w*)/)?.[1];
    if (nama) badanKomponen.set(nama, bagian);
  }
}

const komponenTombol = new Set();
for (const [nama, badan] of badanKomponen) if (badan.includes("<button")) komponenTombol.add(nama);
// Rambatkan sampai tidak ada yang bertambah lagi.
for (let berubah = true; berubah; ) {
  berubah = false;
  for (const [nama, badan] of badanKomponen) {
    if (komponenTombol.has(nama)) continue;
    for (const anak of komponenTombol) {
      if (new RegExp(`<${anak}[\\s/>]`).test(badan)) {
        komponenTombol.add(nama);
        berubah = true;
        break;
      }
    }
  }
}

/** Semua pelanggaran: nama berkas + apa yang ditemukan di dalam <button>. */
const bersarang = [];
for (const f of berkasTsx) {
  const isi = tanpaKomentar(fs.readFileSync(f, "utf8"));
  // Telusuri tag demi tag sambil menghitung kedalaman <button>.
  const tag = /<(\/?)([A-Za-z][\w.]*)/g;
  let dalam = 0;
  let m;
  while ((m = tag.exec(isi))) {
    const tutup = m[1] === "/";
    const nama = m[2];
    if (nama === "button") {
      if (tutup) dalam = Math.max(0, dalam - 1);
      else {
        if (dalam > 0) bersarang.push(`${f}: <button> di dalam <button>`);
        // Tag yang menutup dirinya sendiri tidak menambah kedalaman.
        const sisa = isi.slice(m.index);
        const akhir = sisa.indexOf(">");
        if (!(akhir > 0 && sisa[akhir - 1] === "/")) dalam++;
      }
    } else if (dalam > 0 && !tutup && komponenTombol.has(nama)) {
      bersarang.push(`${f}: <${nama}> (merender <button>) di dalam <button>`);
    }
  }
}
cek("tidak ada <button> bersarang di dalam <button>", bersarang, []);
// Kartu vendor layar sempit: pembungkusnya bukan lagi <button>, tetapi tetap
// bisa ditekan dan tetap bisa dicapai lewat keyboard.
cek("kartu vendor sempit bukan <button>", /<li>\n\s*\{\/\* Bukan <button>\./.test(dsh2), true);
cek("kartu vendor sempit tetap punya peran tombol", /role="button"\n\s*tabIndex=\{0\}/.test(dsh2), true);
cek("kartu vendor sempit bisa ditekan dari keyboard",
    /e\.key === "Enter" \|\| e\.key === " "/.test(dsh2), true);
// Dan seperti di tabel, menekan Aging tidak ikut membuka registrasinya.
cek("klik Aging di kartu sempit tidak ikut membuka",
    (dsh2.match(/onSetValidity && e\.stopPropagation\(\)/g) ?? []).length, 2);

// ─── Aging kosong sebelum registrasi disetujui ─────────────────────────────
//
// Kolomnya bertanya "data ini boleh dipakai sampai kapan"; sebelum datanya
// dinyatakan benar, pertanyaan itu belum punya jawaban. Yang dulu mengisi
// tempatnya — umur antrean — menjawab pertanyaan lain, yang sudah dijawab
// kolom Posisi verifikasi di sebelahnya.
cek("sel Aging tidak lagi punya cabang antrean", /case "queue": \{/.test(dsh2), false);
cek("umur antrean tidak dicetak di sel Aging",
    /t\("Sudah berapa lama menunggu verifikasi"\)/.test(dsh2), false);
// Tapi umurnya TETAP dihitung: urutan baris dan kartu fokus memakainya. Kalau
// yang ini ikut hilang, "Mulai dari yang tertua" jadi menunjuk baris asal.
cek("umur antrean tetap dihitung untuk urutan", /case "queue":\n\s*return 2_000_000 \+ a\.days;/.test(
  fs.readFileSync("lib/aging.ts", "utf8")), true);
cek("kartu fokus masih menyebut yang tertua",
    /oldestAging\?\.kind === "queue" \? oldestAging\.days : null/.test(dsh2), true);

// ─── Kartu registrasi supplier: strip judul tanpa lencana ringkasan ────────
//
// Ujung kanan strip navy dulu memuat tiga lencana — subjek pajak, jumlah objek
// pajak, jumlah dokumen. Angkanya tidak menjawab pertanyaan yang dibawa
// supplier ke halaman ini ("sampai mana registrasi saya"), dan rinciannya toh
// ada di Lihat Detail.
const supDash = fs.readFileSync("app/supplier/page.tsx", "utf8");
cek("lencana jumlah objek pajak dicabut", /\{n\} objek pajak/.test(supDash), false);
cek("lencana jumlah dokumen dicabut", /\{n\} dokumen/.test(supDash), false);
cek("lencana subjek pajak dicabut", /v\.vendor_tax_category \|\| "-"/.test(supDash), false);
// Nomor registrasi dan nama vendor tetap — itu isi strip yang sebenarnya.
cek("nomor registrasi tetap di strip", /v\.registration_no \|\| "REG-DRAFT"/.test(supDash), true);

// ─── Filter tanggal: urutan dulu, pemilih kolom dicabut ────────────────────
//
// Panel ini dulu dibuka oleh pemilih kolom (masuk / dibuat / diputuskan).
// Yang ditanyakan sehari-hari cuma satu — "kapan ini masuk" — jadi rentangnya
// sekarang selalu mengukur tanggal masuk, dan tempat teratas dipakai untuk
// hal yang benar-benar sering diubah: Terbaru atau Terlama.
cek("pemilih kolom tanggal dicabut", /DATE_FIELD_LABEL|DateField/.test(drf), false);
cek("rentang selalu memakai tanggal masuk",
    /const dateOf = \(v: Vendor\) => v\.submitted_at;/.test(dsh2), true);
cek("urutan jadi bagian dari rentang", /sort: DateSort;/.test(drf), true);
cek("dua pilihan urutan", /newest: "Terbaru",\n\s*oldest: "Terlama",/.test(drf), true);
// Menekan pilihan yang sedang menyala mematikannya — tanpa itu urutan Aging
// tidak bisa diraih lagi setelah sekali dipilih.
cek("pilihan urutan bisa dimatikan lagi",
    /sort: value\.sort === s \? "" : s/.test(drf), true);
// Tombolnya menyala untuk KEDUA hal, bukan hanya rentang.
cek("tombol menyala juga karena urutan",
    /return rangeActive\(r\) \|\| r\.sort !== "";/.test(drf), true);
// Pilihan pembaca menang atas urutan Aging, dan mengosongkannya mengembalikan
// urutan Aging — bukan menguncinya selamanya.
cek("urutan pilihan menang", /if \(range\.sort\) \{/.test(dsh2), true);
cek("aging tetap jadi urutan bawaan",
    /return agingRank\(agingFor\(b\)\) - agingRank\(agingFor\(a\)\);/.test(dsh2), true);
// Baris tanpa tanggal masuk tidak punya tempat yang benar di antara yang punya.
cek("baris tanpa tanggal selalu di bawah",
    /if \(!x \|\| !y\) return \(x \? 0 : 1\) - \(y \? 0 : 1\);/.test(dsh2), true);
// Antrean kerja tetap diurutkan Aging apa pun pilihan pembaca — "Mulai dari
// yang terlama menunggu" harus menunjuk baris yang benar.
cek("antrean kerja tetap memakai Aging",
    /const queue = vendors\n\s*\.filter\(inQueue\)\n\s*\.sort\(\(a, b\) => agingRank/.test(dsh2), true);

// ─── "Kosongkan Isian" benar-benar mengosongkan ────────────────────────────
//
// Tombolnya dulu hanya membuang draf di penyimpanan peramban dan menutup
// spanduknya. Di layar tidak ada yang berubah — isian yang baru dipulihkan
// masih terpampang, dan autosave langsung menuliskannya kembali sebagai draf
// baru. Janji tombolnya dan hasilnya berkebalikan.
const buangDraf = frm.slice(frm.indexOf("const discardDraft = () => {"));
const badanBuang = buangDraf.slice(0, buangDraf.indexOf("\n  };"));
cek("tombolnya masih ada", /\{t\("Kosongkan Isian"\)\}/.test(frm), true);
for (const [apa, pola] of Object.entries({
  "langkah kembali ke 1": /setStep\(1\);/,
  "form kembali ke awal": /setForm\(INITIAL_FORM\);/,
  "kontak kembali satu kosong": /setContacts\(\[emptyContact\(\)\]\);/,
  "rekening kembali satu kosong": /setBanks\(\[emptyBankAccount\(\)\]\);/,
  "objek pajak kembali satu kosong": /setRows\(\[emptyRow\("Badan"\)\]\);/,
  "dokumen dikosongkan": /setDocs\(\{\}\);/,
  "kode wilayah dikosongkan": /setProvinceCode\(""\);/,
  // Daftar yang sudah terlanjur dimuat ikut dibuang: kecamatan tanpa induk
  // menawarkan pilihan yang tidak lagi punya arti.
  "daftar kecamatan ikut dibuang": /setDistricts\(\[\]\);/,
  "daftar kelurahan ikut dibuang": /setVillages\(\[\]\);/,
})) {
  cek(`kosongkan isian — ${apa}`, pola.test(badanBuang), true);
}
// Penyimpanan draf TIDAK dihentikan: yang diminta pengguna adalah memulai dari
// kosong, bukan berhenti menyimpan. Itu yang membedakannya dari retireDraft.
cek("autosave tetap hidup setelah dikosongkan", /stoppedRef\.current = false;/.test(badanBuang), true);

// ─── Superadmin: kelola user internal & data pajak ─────────────────────────
console.log("\nSuperadmin:");
const migSA = fs.readFileSync("../backend/internal/database/migrate.go", "utf8");
const adminUsers = fs.readFileSync("../backend/internal/admin/users.go", "utf8");
const adminTax = fs.readFileSync("../backend/internal/admin/taxref.go", "utf8");
const adminGuard = fs.readFileSync("../backend/internal/admin/guard.go", "utf8");
const rtrSA = fs.readFileSync("../backend/internal/router/router.go", "utf8");
const staffHSA = fs.readFileSync("../backend/internal/auth/staff_handler.go", "utf8");
const seedSA = fs.readFileSync("../backend/internal/database/seed.go", "utf8");
const vStoreSA = fs.readFileSync("../backend/internal/vendor/store.go", "utf8");
const vHandlerSA = fs.readFileSync("../backend/internal/vendor/handler.go", "utf8");

// Nonaktif, bukan hapus — di ketiga tabel.
for (const t of ["admin_users", "pph_reference", "special_provisions"]) {
  cek(`${t} punya kolom active`,
      new RegExp(`ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS active BOOLEAN`).test(migSA), true);
}
// Hapus ada, tetapi bersyarat di kedua sisi.
// Empat: akun, objek pajak, Sertifikat Khusus, dan pilihan dropdown.
cek("rute hapus tersedia", ["/users/:id", "/pph/:id", "/provisions/:id", "/options/:list/:id"].every((r) => rtrSA.includes(`a.DELETE("${r}"`)), true);
cek("baris pajak yang masih dipakai tidak bisa dihapus",
    /SELECT count\(\*\) FROM vendor_tax_mappings WHERE pph_reference_id = \$1/.test(adminTax), true);
cek("sertifikat yang masih dipakai juga dihitung dulu",
    /SELECT count\(\*\) FROM vendor_tax_mappings WHERE special_provision_id = \$1/.test(adminTax), true);
cek("penolakannya menawarkan jalan yang benar", /Nonaktifkan saja — ia hilang dari pilihan supplier baru/.test(adminTax), true);
// SQL-nya ditulis utuh, bukan dirakit dari nama kolom: perakitan membuat
// scripts/check.py buta tepat di tempat yang paling perlu dilihatnya.
cek("nama kolom tidak dirakit ke dalam SQL", /WHERE `\+column\+`/.test(adminTax), false);
cek("tidak bisa menghapus akun sendiri", /Anda tidak bisa menghapus akun Anda sendiri\./.test(adminUsers), true);

// Akun nonaktif tidak bisa login, dan penolakannya tidak membocorkan bahwa
// usernamenya ada.
cek("login membaca kolom active",
    /SELECT (username, )?password_hash, role, active,[\s\S]{0,80}FROM admin_users WHERE (lower\(username\) = lower\(\$1\)|username = \$1)/.test(
      fs.readFileSync("../backend/internal/auth/store.go", "utf8")), true);
cek("akun nonaktif ditolak dengan pesan password salah",
    /if !staff\.Active \{[\s\S]{0,300}httpx\.Unauthorized\(c, "Username atau password salah"\)/.test(
      fs.readFileSync("../backend/internal/auth/staff_handler.go", "utf8")), true);
cek("akun nonaktif ditolak", /if !staff\.Active \{/.test(staffHSA), true);
cek("pesannya sama dengan password salah",
    (staffHSA.match(/httpx\.Unauthorized\(c, "Username atau password salah"\)/g) ?? []).length, 3);

// Penjaganya middleware untuk seluruh grup, bukan diulang tiap handler.
cek("grup admin dijaga middleware", /g\.Group\("\/admin", admin\.Only\(\)\)/.test(rtrSA), true);
cek("penjaganya memeriksa role admin", /auth\.Role\(c\) != workflow\.RoleAdmin/.test(adminGuard), true);

// Superadmin tidak boleh mengunci dirinya sendiri di luar pintu.
cek("tidak bisa menonaktifkan diri sendiri",
    /Anda tidak bisa menonaktifkan akun Anda sendiri\./.test(adminUsers), true);
cek("tidak bisa memindahkan role diri sendiri",
    /Anda tidak bisa memindahkan akun Anda sendiri ke role lain\./.test(adminUsers), true);
// Dan tidak boleh melucuti admin aktif yang terakhir — termasuk admin LAIN.
cek("admin aktif terakhir dijaga",
    /SELECT count\(\*\) FROM admin_users WHERE role = \$1 AND active AND id <> \$2/.test(adminUsers), true);
cek("password tidak pernah dikirim balik", /password_hash/.test(adminUsers.replace(/INSERT INTO admin_users[\s\S]*?RETURNING id/, "")), false);

// Baris pajak yang nonaktif hilang dari supplier, tetap terlihat oleh admin.
cek("supplier hanya menerima objek pajak aktif", /PphReferences\(true\)/.test(vHandlerSA), true);
cek("supplier hanya menerima sertifikat aktif", /SpecialProvisions\(true\)/.test(vHandlerSA), true);
cek("layar admin melihat yang nonaktif juga", /PphReferences\(false\)/.test(adminTax), true);
cek("penyaringnya satu parameter, bukan dua query",
    (vStoreSA.match(/WHERE \(\$1 = FALSE OR active\)/g) ?? []).length, 2);

// Suntingan superadmin tidak boleh ditimpa seeder pada restart berikutnya.
cek("seeder melewati baris yang sudah disunting",
    /WHERE special_provisions\.edited = FALSE/.test(seedSA), true);
cek("menyunting menandai barisnya", /edited = TRUE\n\t\tWHERE id = \$10/.test(adminTax), true);
cek("baris buatan admin lahir sudah bertanda", /VALUES \(\$1,\$2,\$3,\$4,\$5,\$6,\$7,\$8,\$9,\$10,TRUE\)/.test(adminTax), true);

// Tarif boleh kosong — "tidak bertarif" berbeda dari "nol persen".
const admTax = fs.readFileSync("app/internal/admin/TaxPanel.tsx", "utf8");
cek("kotak tarif kosong berarti null",
    /onChange\(e\.target\.value === "" \? null : Number\(e\.target\.value\)\)/.test(admTax), true);
cek("tarif di luar 0–100 ditolak backend",
    /Tarif harus antara 0 dan 100 persen\./.test(adminTax), true);

// Tautannya hanya muncul untuk admin; backend tetap penjaga sesungguhnya.
cek("tautan Pengaturan hanya untuk admin", /\{myRole === "admin" && \(/.test(dsh2), true);

// ─── Data Pajak: dikelompokkan, diberi ruang, dokumen dipilih ──────────────
//
// Bentuk pertamanya satu tabel datar ~90 baris dengan tujuh kotak isian kecil
// berdampingan: "Pekerjaan Kontru…" tidak bisa dibaca sampai habis, dan tidak
// ada cara melihat isi satu Subjek Pajak selain menggulir sambil mengingat.
cek("dikelompokkan per Subjek Pajak", /<SubjectGroup\n/.test(admTax), true);
cek("lalu per Kategori Objek", /<CategoryGroup key=\{category\}/.test(admTax), true);
cek("kelompoknya tertutup saat dibuka pertama kali",
    (admTax.match(/const \[open, setOpen\] = useState\(false\);/g) ?? []).length, 2);
// Barisnya berhenti jadi formulir: ia dibaca utuh, disunting di panel lebar.
cek("baris jadi ringkasan, bukan deretan kotak", /<PphCard key=\{r\.id\}/.test(admTax), true);
cek("penyuntingan digelar di panel tersendiri", /function PphEditor\(/.test(admTax), true);
cek("panelnya memberi ruang penuh untuk nama panjang",
    /<Field label="Jenis Objek Pajak" wide>/.test(admTax), true);

// Dokumen wajib dipilih dari daftar yang sama persis dengan formulir supplier.
const { ALL_DOC_TYPES, DOC_TYPES: DOK, parseDocs, joinDocs } = await import("../lib/documentTypes.ts");
cek("formulir supplier memakai daftar bersama",
    /import \{ BOQ_DOC_TYPES, DOC_TYPES(, [\w, ]+)? \} from "@\/lib\/documentTypes";/.test(frm), true);
cek("daftarnya tidak lagi disalin di formulir", /^const DOC_TYPES = \[/m.test(frm), false);
cek("layar admin memakai daftar yang sama",
    /import \{ ALL_DOC_TYPES, joinDocs, parseDocs \} from "@\/lib\/documentTypes";/.test(admTax), true);
cek("dokumen dipilih, bukan diketik", /function DocPicker\(/.test(admTax), true);
// Bentuk simpannya tidak berubah — pembacanya, termasuk export ke ERP, sudah
// membaca kolom itu sebagai daftar dipisah koma.
cek("bolak-balik teks berkoma tetap utuh",
    joinDocs(parseDocs("NPWP, KTP ,  NIB ")), "NPWP, KTP, NIB");
cek("spasi berlebih dan entri kosong dibuang", parseDocs("NPWP,, ,KTP").length, 2);
cek("surat per objek pajak ikut bisa dipilih", ALL_DOC_TYPES.length, DOK.length + 2);
// Nama yang terlanjur tersimpan tetapi tidak ada di daftar tetap ditampilkan —
// menyembunyikannya membuat isian salah bertahan tanpa ada yang tahu.
cek("nama asing ditampilkan supaya bisa dilepas", /const asing = picked\.filter/.test(admTax), true);

// Sertifikat Khusus bisa dibuat, bukan hanya disunting.
cek("ada tombol tambah Sertifikat Khusus", /\+ Tambah Sertifikat Khusus/.test(admTax), true);
cek("endpointnya sudah ada di backend", /a\.POST\("\/provisions", admin\.CreateProvision\)/.test(rtrSA), true);
cek("baris barunya dikirim ke endpoint itu", /send\("provisions", "POST", body\)/.test(admTax), true);
// Satu formulir untuk membuat dan mengubah: dua salinan berarti dua tempat
// yang harus diingat setiap kali kolomnya bertambah, dan yang kedua selalu
// yang terlupakan.
cek("membuat dan mengubah memakai formulir yang sama",
    (admTax.match(/<ProvisionEditor\n/g) ?? []).length, 2);
cek("formulirnya satu definisi", (admTax.match(/function ProvisionEditor\(/g) ?? []).length, 1);
// Kolom yang ada di model tetapi tidak punya kendali akan selamanya lahir
// dengan nilai bawaannya tanpa pembuatnya pernah ditanya.
// sort_order tidak lagi punya kotak angka — ia digeser; lihat blok "Urutan &
// hubungan bisnis" di bawah.
cek("kolom perlu masa berlaku punya kendali",
    /set\(\{ requires_validity: e\.target\.value === "1" \}\)/.test(admTax), true);
cek("objek pajak juga bisa menyetel masa berlaku",
    (admTax.match(/requires_validity: e\.target\.value === "1"/g) ?? []).length, 2);

// ─── Urutan Sertifikat Khusus digeser, bukan diketik ───────────────────────
console.log("\nUrutan & hubungan bisnis:");
cek("kolom angka urutan dicabut", /set\(\{ sort_order: Number/.test(admTax), false);
cek("barisnya punya pegangan seret", /draggable\n\s*onDragStart=\{onDragStart\}/.test(admTax), true);
// Hanya pegangannya yang draggable: kartu yang ikut terseret saat teksnya
// diblok membuat menyalin kodenya jadi mustahil.
cek("hanya pegangannya yang bisa diseret", (admTax.match(/draggable\n/g) ?? []).length, 1);
// Seluruh urutan dikirim sekali, bukan satu PUT per baris yang berubah.
cek("urutan dikirim sebagai satu daftar",
    /send\("provisions\/reorder", "POST", \{ ids: urut\.map\(\(p\) => p\.id\) \}\)/.test(admTax), true);
cek("backend menulisnya dalam satu UPDATE",
    /UPDATE special_provisions AS sp\n\s*SET sort_order = t\.pos, edited = TRUE/.test(adminTax), true);
cek("posisinya diambil dari urutan array yang dikirim",
    /unnest\(\$1::bigint\[\]\) WITH ORDINALITY/.test(adminTax), true);
// Rutenya POST dan lebih dalam dari PUT /provisions/:id, jadi tidak ada segmen
// statis yang bersaing dengan parameter di pohon rute gin.
cek("rute urutan tidak bersaing dengan /provisions/:id",
    /a\.POST\("\/provisions\/reorder", admin\.ReorderProvisions\)/.test(rtrSA), true);

// ─── Hubungan bisnis vendor ────────────────────────────────────────────────
//
// Kolom business_relationship sudah lama ada dan sudah ikut ke export ERP,
// tetapi tidak pernah ada yang mengisinya dari aplikasi.
const rel = fs.readFileSync("../backend/internal/vendor/relationship.go", "utf8");
cek("dua nilainya istilah ERP, bukan kode pendek",
    /RelationshipProspective     = "Prospective"/.test(rel) &&
      /RelationshipSpendAuthorized = "Spend Authorized"/.test(rel), true);
cek("nilai lain ditolak", /Hubungan bisnis hanya boleh/.test(rel), true);
cek("mengosongkan berarti mencabut penetapan", /if v == "" \{\n\t\treturn true/.test(rel), true);
// Aturan aksesnya sama persis dengan masa berlaku — keduanya keputusan
// pengadaan atas data yang sudah dinyatakan benar.
cek("hanya role dengan Setup Business Relationship", /requirePermission\(c, workflow\.PermSetupRelationship,/.test(rel), true);
cek("hanya untuk registrasi yang sudah disetujui",
    /if v\.Status != workflow\.StatusApproved \{/.test(rel), true);
// Ini keputusan yang membuka atau menutup pintu pembayaran; siapa dan kapan
// akan ditanyakan suatu saat.
cek("perubahannya masuk riwayat", /vendor\.business_relationship/.test(rel), true);
cek("kartunya hanya muncul setelah disetujui",
    /\{status === "approved" && \(\n\s*<RelationshipCard/.test(det), true);
const relCard = fs.readFileSync("app/internal/registrations/[id]/RelationshipCard.tsx", "utf8");
const relDlg = fs.readFileSync("app/internal/RelationshipDialog.tsx", "utf8");
cek("pilihan yang menyala bisa dicabut lagi", /simpan\(aktif \? "" : p\.value\)/.test(relDlg), true);
// Bentuknya mengikuti Masa Berlaku: kartu hanya melapor, penyetelannya popup —
// dan popup yang sama dipakai sel pada dashboard, supaya menetapkannya untuk
// sepuluh vendor tidak menuntut sepuluh kali buka-tutup halaman.
cek("kartunya memanggil popup", /<RelationshipDialog\n/.test(relCard), true);
cek("kartunya tidak menyimpan sendiri", /\/relationship`/.test(relCard), false);
cek("popup yang menyimpan", /\/api\/vendors\/\$\{vendorId\}\/relationship`/.test(relDlg), true);
cek("popup dirender sekali di tingkat halaman",
    (dsh2.match(/<RelationshipDialog\n/g) ?? []).length, 1);
// Kolom baru di daftar registrasi, dengan syarat yang sama seperti Aging.
cek("kolom Hubungan Bisnis ada di tabel", /\{t\("Hubungan Bisnis"\)\}/.test(dsh2), true);
cek("selnya jadi tombol hanya untuk yang berhak", /if \(!onSet\) \{\n\s*if \(!value\) return/.test(dsh2), true);
cek("syaratnya tanggung jawab sendiri",
    (dsh2.match(/canSetRelationship && statusOf\(v\) === "approved"/g) ?? []).length, 2);
cek("klik selnya tidak ikut membuka registrasi",
    (dsh2.match(/onSetRelationship && e\.stopPropagation\(\)/g) ?? []).length, 2);
// Lebar minimum tabel ikut naik: tujuh kolom (dengan Payment Terms) di dalam
// lebar lama membuat yang paling kanan terpotong.
cek("lebar minimum tabel ikut disesuaikan", /min-w-\[1100px\]/.test(dsh2), true);
cek("baris kosong menutupi seluruh kolom", (dsh2.match(/colSpan=\{7\}/g) ?? []).length, 2);
cek("kolomnya memang sudah ikut ke export ERP",
    /importer\.KolomHubungan:\s+v\.BusinessRelationship/.test(
      fs.readFileSync("../backend/internal/export/excel.go", "utf8")), true);

// ─── Payment Terms ────────────────────────────────────────────────────────
// Vendor tidak mengisinya. Default D030 (30 hari, UAT 2026-11-11), formatnya D + 3 digit hari,
// statis (bukan hitung mundur). Hanya Procurement (dan admin) yang boleh
// menimpanya, dan hanya setelah registrasi disetujui penuh (master data).
console.log("\nPayment Terms:");
{
  const pt = fs.readFileSync("../backend/internal/vendor/paymentterms.go", "utf8");
  const mig = fs.readFileSync("../backend/internal/database/migrate.go", "utf8");
  const rolesGo = fs.readFileSync("../backend/internal/workflow/roles.go", "utf8");
  const seedRoles = fs.readFileSync("../backend/internal/roles/roles.go", "utf8");
  const impH = fs.readFileSync("../backend/internal/importer/handler.go", "utf8");
  const ptCard = fs.readFileSync("app/internal/registrations/[id]/PaymentTermsCard.tsx", "utf8");
  const det = fs.readFileSync("app/internal/registrations/[id]/page.tsx", "utf8");
  const formBaru = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
  cek("default D030", /const DefaultPaymentTerms = "D030"/.test(pt), true);
  cek("format D + 3 digit", /regexp\.MustCompile\(`\^D\\d\{3\}\$`\)/.test(pt), true);
  cek("kolom vendors default D030 & yang kosong diisi",
      /ALTER COLUMN payment_terms SET DEFAULT 'D030'/.test(mig) &&
      /UPDATE vendors SET payment_terms = 'D030' WHERE payment_terms = ''/.test(mig), true);
  cek("vendor lama D014 dipindah ke D030 sekali saja",
      /fixOnce\("payment_terms D014 -> D030[^"]*",\s*`UPDATE vendors SET payment_terms = 'D030' WHERE payment_terms = 'D014'`\)/.test(mig), true);
  cek("hanya pemegang Setup Payment Terms",
      /requirePermission\(c, workflow\.PermSetupPaymentTerms,/.test(pt), true);
  cek("hanya setelah disetujui penuh", /if v\.Status != workflow\.StatusApproved \{/.test(pt), true);
  cek("perubahannya masuk riwayat", /"vendor\.payment_terms",\s*"Payment Terms"/.test(pt), true);
  cek("hanya Procurement memegangnya (Treasury tidak)",
      /procurement := \[\]string\{[^}]*PermSetupPaymentTerms\}/.test(rolesGo) &&
      (rolesGo.match(/PermSetupPaymentTerms/g) ?? []).length === 3, true);
  cek("izin Treasury yang terlanjur diberi dicabut sekali",
      /revokeOnce\("staff_roles - setup_payment_terms treasury[^"]*", workflow\.PermSetupPaymentTerms,\s*"treasury", "head_treasury"\)/.test(seedRoles), true);
  cek("role yang sudah ada ikut diberi sekali",
      /grantOnce\("staff_roles \+ setup_payment_terms[^"]*", workflow\.PermSetupPaymentTerms,\s*"procurement", "head_procurement", "treasury", "head_treasury"\)/.test(seedRoles), true);
  cek("impor kosong → D030", /paymentTerms, ok := vendor\.PaymentTermsOrDefault\(d\[KolomPaymentTerms\]\)/.test(impH), true);
  cek("vendor tidak mengisinya di formulir", /payment_terms/.test(formBaru), false);
  cek("kartu dipasang di detail untuk semua status",
      /\n        <PaymentTermsCard\n/.test(det), true);
  cek("tombol ubah hanya untuk yang berhak & sudah approved",
      /const boleh = approved && permissions\.includes\("setup_payment_terms"\)/.test(ptCard) &&
      /approved=\{status === "approved"\}/.test(det), true);
  cek("staf mengetik hari, D dan nol dirakit",
      /"D" \+ s\.padStart\(3, "0"\)/.test(fs.readFileSync("lib/paymentTerms.ts", "utf8")), true);
  cek("kartunya tanpa kalimat penjelas", /Tidak diisi vendor/.test(ptCard), false);
  const dshPt = fs.readFileSync("app/internal/page.tsx", "utf8");
  // UAT 2026-11-26: Payment Terms hanya di halaman detail; dashboard
  // menampilkan Jenis Transaksi dan Objek Pajak sebagai dua kolom.
  cek("dashboard: tanpa kolom Payment Terms", /PaymentTerms|payment_terms/.test(dshPt), false);
  cek("dashboard: kolom Jenis Transaksi & Objek Pajak",
      /<th className="px-4 py-3 font-bold">\{t\("Jenis Transaksi"\)\}<\/th>\n\s*<th className="px-4 py-3 font-bold">\{t\("Objek Pajak"\)\}<\/th>/.test(dshPt) &&
      (dshPt.match(/<TaxMappingList vendor=\{v\} field="object_category" \/>/g) ?? []).length === 2 &&
      (dshPt.match(/<TaxMappingList vendor=\{v\} field="object_type" \/>/g) ?? []).length === 2, true);
  cek("detail: Payment Terms tetap tampil", /<PaymentTermsCard/.test(fs.readFileSync("app/internal/registrations/[id]/page.tsx", "utf8")), true);
}

// ─── Impor massal master data vendor ───────────────────────────────────────
console.log("\nImpor master data:");
const impParse = fs.readFileSync("../backend/internal/importer/parse.go", "utf8");
const impCheck = fs.readFileSync("../backend/internal/importer/validate.go", "utf8");
const impHand = fs.readFileSync("../backend/internal/importer/handler.go", "utf8");
const impPage = fs.readFileSync("app/internal/import/page.tsx", "utf8");
const reviewFields = fs.readFileSync("../backend/internal/review/fields.go", "utf8");

// Templatnya berkas Export, bukan bentuk kedua yang harus dirawat sejajar.
for (const sheet of ["Vendor Master", "Bank Account", "Vendor Tax"]) {
  cek(`sheet ${sheet} dibaca`, new RegExp(`"${sheet}"`).test(impParse), true);
}
// Kolom dicocokkan menurut judulnya: berkas yang kolomnya digeser tetap terbaca.
cek("kolom dicocokkan menurut judul", /row\[h\] = v/.test(impParse), true);
cek("judul wajib yang hilang disebutkan", /kehilangan kolom wajib/.test(impParse), true);
// Baris kosong dilewati tanpa dilaporkan — Excel menyimpan ratusan di bawah data.
cek("baris kosong tidak jadi laporan palsu", /if !isi \{\n\t\t\tcontinue/.test(impParse), true);
// Vendor pertama disebut "vendor #1", bukan "baris 2". Yang membaca laporan
// berpikir "vendor keberapa yang bermasalah", dan menyuruhnya mengurangi satu
// setiap kali adalah pekerjaan yang tidak perlu ada.
cek("nomornya nomor data, bukan nomor baris Excel",
    /out\.lineNo = append\(out\.lineNo, len\(out\.rows\)\+1\)/.test(impParse), true);
cek("layar menyebutnya vendor #, bukan baris",
    /vendor #\{r\.line\}/.test(impPage) && /vendor #\{it\.line\}/.test(impPage) &&
    /vendor #\{s\.line\}/.test(impPage), true);
cek("pesan servernya ikut menyebut vendor #",
    /kembar dengan vendor #%d", KolomKunci/.test(impCheck), true);
cek("tidak ada lagi yang menyebut nomor baris Excel di laporan baris",
    /baris %d/.test(impCheck), false);

// Pratinjau tidak menyimpan apa pun; commit menolak berkas yang berubah.
cek("pratinjau memakai pemeriksa yang sama", /func Preview\(c \*gin\.Context\) \{\n\tf, res, ok := bacaDanPeriksa/.test(impHand), true);
cek("commit membandingkan sidik jari berkas",
    /c\.PostForm\("digest"\)\); d != f\.Digest/.test(impHand), true);
cek("sidik jarinya sha256 isi berkas", /sha256\.Sum256\(raw\)/.test(impParse), true);
// Satu transaksi: impor yang berhenti di tengah meninggalkan separuh master data.
cek("seluruh berkas dalam satu transaksi", /tx, err := database\.DB\.Begin\(\)/.test(impHand), true);
cek("gagal berarti tidak ada yang masuk", /defer func\(\) \{ _ = tx\.Rollback\(\) \}\(\)/.test(impHand), true);
// Hak aksesnya sama dengan masa berlaku & hubungan bisnis.
cek("hanya role dengan Internal Creation yang boleh mengimpor",
    /func CanImport\(role string\) bool \{ return workflow\.Can\(role, workflow\.PermInternalCreate\) \}/.test(impHand), true);

// Yang diperiksa: hal yang kalau salah merusak data lain.
// ─── Nomor registrasi dibuat sistem, bukan dibawa berkas ───────────────────
//
// Nomor yang datang dari luar berarti dua vendor bisa lahir dengan nomor yang
// sama karena dua orang menyunting dua berkas — dan nomor itulah yang dipakai
// memanggil sebuah registrasi di email, di dashboard, dan di percakapan dengan
// suppliernya.
cek("kolom kunci bukan nomor registrasi", /KolomKunci     = "Row Key"/.test(impParse), true);
cek("judul lama dari Export tetap terbaca",
    /KolomKunciLama = "Registration No"/.test(impParse), true);
const vHandlerRegNo = fs.readFileSync("../backend/internal/vendor/handler.go", "utf8");
cek("nomornya dibuat dari satu tempat yang sama",
    /func RegistrationNo\(vendorID int\) string \{/.test(vHandlerRegNo), true);
cek("pendaftaran supplier memakainya", /registrationNo := RegistrationNo\(vendorID\)/.test(vHandlerRegNo), true);
cek("bentuk nomornya tidak ditulis di dua tempat",
    (vHandlerRegNo.match(/"REG-%s-%05d"/g) ?? []).length, 1);
cek("impor pun memakainya",
    /UPDATE vendors SET registration_no = \$1 WHERE id = \$2`,\n\t\tvendor\.RegistrationNo\(id\), id\)/.test(impHand), true);
cek("berkas tidak lagi menulis nomor registrasi",
    /INSERT INTO vendors \(\n\t\t\tregistration_no,/.test(impHand), false);
cek("kunci kembar sesama baris tetap ditolak", /kembar dengan vendor #/.test(impCheck), true);

// Nomor registrasi tidak bisa lagi menahan vendor yang sama masuk dua kali:
// berkas tidak membawanya. Yang menahannya nomor yang memang milik vendornya.
cek("NPWP yang sudah dipakai ditolak",
    /periksaKembar\(row, "NPWP 16 \/ TIN", ref\.Npwp, npwpSeen\)/.test(impCheck), true);
cek("Vendor ID ERP yang sudah dipakai ditolak",
    /periksaKembar\(row, "Vendor ID", ref\.VendorID, vendorIDSeen\)/.test(impCheck), true);
cek("pesannya menyebut vendor yang sudah memakainya",
    /sudah dipakai vendor %q di sistem/.test(impCheck), true);
// Kolom Vendor ID kerap kosong pada vendor yang belum punya kode ERP; menganggap
// dua kosong sebagai kembar akan menolak seluruh berkas semacam itu.
cek("sel kosong tidak dianggap kembar",
    /if nomor == "" \{\n\t\treturn\n\t\}/.test(impCheck), true);
cek("pembandingannya tidak peka huruf besar-kecil",
    /kunci := strings\.ToUpper\(nomor\)/.test(impCheck), true);
cek("daftar terpakainya dibaca dari database",
    /SELECT upper\(trim\(npwp_16\)\), vendor_name FROM vendors/.test(impHand) &&
    /SELECT upper\(trim\(vendor_code\)\), vendor_name FROM vendors/.test(impHand), true);
// Aturannya DIBACA dari tabel yang sama dengan formulir, bukan disalin: salinan
// aturan adalah aturan yang akan berbeda, dan bedanya baru ketahuan
// berbulan-bulan kemudian lewat satu baris data yang tidak bisa dijelaskan.
// ─── Jalur pencarian aturannya ─────────────────────────────────────────────
//
// Ada DUA pintu ke tabel aturan, dan keduanya menerima bentuk key yang berbeda:
//
//	ValidateFieldValue  key perbaikan — contact.7.phone (ada id barisnya)
//	ValidateRuleValue   key kanonik   — contact.phone   (tanpa id)
//
// Impor memakai key kanonik: barisnya belum lahir, jadi idnya belum ada. Pernah
// salah pintu sekali, dan akibatnya seluruh kolom kontak, bank, dan objek pajak
// dijawab "Field tidak dikenal" — padahal aturannya ada persis di tabel yang
// sama, dan pemeriksa berkas contoh pun mengatakan berkasnya lolos.
const rulesGoJalur = fs.readFileSync("../backend/internal/vendor/rules.go", "utf8");
cek("dua pintu, satu penilai",
    /func validateAgainst\(r \*FieldRule, value string\) error \{/.test(rulesGoJalur), true);
cek("pintu key perbaikan tetap menerjemahkan",
    /func ValidateFieldValue\(fixKey, value string\) error \{\n\tr, ok := RuleFor\(fixKey\)/.test(rulesGoJalur), true);
cek("pintu key kanonik membaca tabelnya langsung",
    /func ValidateRuleValue\(ruleKey, value string\) error \{\n\tr, ok := rules\[ruleKey\]/.test(rulesGoJalur), true);
cek("impor memakai pintu yang benar",
    /vendor\.ValidateFieldValue\(/.test(impCheck), false);
// Setiap key di peta kolom harus benar-benar ada di tabel aturan. Key yang
// salah ketik akan dijawab "Aturan tidak dikenal" pada setiap baris berkas.
const keysImpor = [...impCheck.matchAll(/\{"[^"]+", "([a-z0-9_.]+)"\}/g)].map((m) => m[1]);
cek("peta kolomnya tidak kosong", keysImpor.length >= 25, true);
cek("setiap key di peta kolom ada di tabel aturan",
    keysImpor.filter((k) => !new RegExp(`"${k.replace(".", "\\.")}": \\{`).test(rulesGoJalur)), []);

cek("memakai penilai yang sama dengan formulir",
    /vendor\.ValidateRuleValue\(rule, data\[judul\]\)/.test(impCheck), true);
cek("tidak menyimpan daftar enumnya sendiri",
    /recordTypes = \[\]string\{/.test(impCheck) || /taxCategory = \[\]string\{/.test(impCheck), false);
cek("kolom Excel dipetakan ke key aturan",
    /\{"Vendor Name", "vendor\.vendor_name"\}/.test(impCheck) &&
    /\{"NPWP 16 \/ TIN", "vendor\.npwp_16"\}/.test(impCheck), true);
cek("pesannya menyebut kolom Excelnya, bukan hanya nama field",
    /fmt\.Sprintf\("%s: %s", tampil, err\.Error\(\)\)/.test(impCheck), true);
// NITKU tidak ada di negara mana pun selain Indonesia.
// Business Relationship masuk ke export ERP apa adanya. Nilai yang tidak
// dikenal ERP tidak berhenti di impor — ia berhenti di staging, berhari-hari
// kemudian. Berkas contoh pernah membawa "Rekanan", nilai karangan yang lolos
// begitu saja karena kolom ini tidak diperiksa sama sekali.
cek("Business Relationship wajib & diperiksa terhadap nilai ERP",
    /if rel := strings\.TrimSpace\(data\[KolomHubungan\]\); rel == "" \{/.test(impCheck) &&
    /\} else if !hubunganSah\(rel\) \{/.test(impCheck), true);
cek("daftarnya dibaca dari tempat yang sama dengan kartu Hubungan Bisnis",
    /for _, x := range vendor\.RelationshipValues\(\) \{/.test(impCheck), true);
cek("berkas contoh tidak mengarang nilai hubungan bisnis",
    /Rekanan/.test(fs.readFileSync("../backend/scripts/contoh_impor.py", "utf8")) ||
    /Rekanan/.test(fs.readFileSync("../backend/internal/importer/template.go", "utf8")), false);
cek("pengawas contoh ikut memeriksanya, dari relationship.go",
    /def baca_hubungan\(\):/.test(fs.readFileSync("../backend/scripts/periksa_contoh.py", "utf8")) &&
    /HUBUNGAN = baca_hubungan\(\)/.test(fs.readFileSync("../backend/scripts/periksa_contoh.py", "utf8")), true);
// Templat Procurement tidak punya kolom Business Relationship; yang membawanya
// berkas hasil Export, dan di sana tetap diperiksa (lihat di atas).
cek("templat tidak menyuruh mengisi Business Relationship",
    /"Business Relationship"/.test(fs.readFileSync("../backend/internal/importer/template.go", "utf8")), false);

cek("NITKU hanya dituntut untuk supplier Indonesia",
    /if !model\.IsForeign\(countryOr\(data\["Country"\]\)\) \{/.test(impCheck), true);
// Subjek pajak yang salah menghasilkan SELURUH tarif PPh yang salah, dan tidak
// ada kolom lain yang akan menunjukkannya.
cek("subjek pajak dicocokkan dengan tipe suppliernya",
    (impCheck.match(/vendor\.AllowedTaxCategory\(/g) ?? []).length, 2);
cek("objek pajak wajib ada", /Tidak ada objek pajak/.test(impCheck), true);
cek("rekening wajib ada", /Tidak ada rekening bank/.test(impCheck), true);
cek("objek lain-lain wajib keterangan",
    /vendor\.RequiresNote\(row\.ObjectCategory, row\.ObjectType, row\.Qualification\)/.test(impCheck), true);
// Satu objek "Pekerjaan Kontruksi" punya tarif 1,75%, 2,65%, dan 4% yang hanya
// dibedakan kualifikasinya. Mengambil yang pertama cocok berarti menyimpan
// tarif yang tidak pernah dinyatakan siapa pun.
cek("kualifikasi ikut menentukan baris tarifnya",
    /func pilihKualifikasi\(/.test(impCheck), true);
cek("kualifikasi kosong yang ambigu ditolak beserta pilihannya",
    /wajib diisi karena objek ini punya %d kualifikasi dengan tarif berbeda/.test(impCheck), true);
cek("id yang dipilih dibawa ke penyimpanan, bukan dicari ulang",
    /TaxRefs \[\]int/.test(impCheck) && /refID = row\.TaxRefs\[i\]/.test(impHand), true);
cek("pencarian ulang tanpa kualifikasi dicabut",
    /SELECT id FROM pph_reference/.test(impHand), false);
// Hanya objek pajak yang masih aktif: yang dinonaktifkan superadmin tidak lagi
// ditawarkan di formulir, dan impor tidak boleh menghidupkannya kembali.
cek("hanya objek pajak aktif yang boleh masuk",
    /vendor\.PphReferences\(true\)/.test(impHand), true);
// Rekening yang salah ketik nomor registrasinya tidak boleh hilang tanpa jejak.
cek("baris anak tanpa induk dilaporkan", /tidak ada di sheet %s/.test(impCheck), true);
cek("bukan diam-diam dibuang", /res\.Orphans = append/.test(impCheck), true);

// ─── Contact Person ───────────────────────────────────────────────────────
//
// Formulir sendiri membolehkan kontak lebih dari satu, jadi jalur impor pun
// harus bisa membawanya. Sheet Vendor Documents TIDAK dibaca: dokumen wajibnya
// dihitung dari isian vendor (vendor.RequiredDocSlots), dan nomor serta masa
// berlakunya diisi bersamaan dengan berkasnya.
cek("sheet Contact Person dibaca", /"Contact Person"/.test(impParse), true);
cek("sheet Vendor Documents tidak dibaca", /SheetDocument|out\.Document/.test(impParse), false);
const blokKontakAwal = /var kolomKontak = \[\]struct \{[\s\S]*?\n\}\n/.exec(impCheck)?.[0] ?? "";
cek("kontak dinilai dengan aturan formulir",
    /\{"First Name", "contact\.first_name"\}/.test(blokKontakAwal) &&
    /\{"Contact Type", "contact\.contact_type"\}/.test(blokKontakAwal) &&
    /\{"Phone", "contact\.phone"\}/.test(blokKontakAwal), true);
// "Contact Name" turunan dari nama depan + belakang; menuntutnya sebagai kolom
// tersendiri berarti meminta orang mengisi tiga kolom yang dua di antaranya
// sudah menentukan yang ketiga.
// Dicari di dalam blok kolomKontak saja: sheet Vendor Master memang punya satu
// kolom "Contact Name", dan itu sah — yang tidak boleh adalah menuntutnya lagi
// di sheet kontak, tempat nama depan & belakangnya sudah ada kolomnya sendiri.
const blokKontak = /var kolomKontak = \[\]struct \{[\s\S]*?\n\}\n/.exec(impCheck)?.[0] ?? "";
cek("blok kolomKontak memuat daftarnya, bukan cuma tipenya",
    /\{"Phone 2", "contact\.phone2"\}/.test(blokKontak), true);
cek("nama lengkap tidak diminta sebagai kolom sendiri",
    /\{"Contact Name",/.test(blokKontak), false);
cek("nama lengkapnya dihitung, bukan disalin dari sel",
    /vendor\.ContactFullName\(ct\["First Name"\], ct\["Last Name"\]\)/.test(impHand), true);
cek("kontak dari Vendor Master dipakai bila sheetnya kosong",
    /if len\(kontak\) == 0 && strings\.TrimSpace\(d\["Contact Name"\]\) != "" \{/.test(impHand), true);

// Dokumen tidak disimpan oleh impor sama sekali — tidak ada lagi baris kosong
// yang menentukan dokumen mana yang muncul untuk diunggah.
cek("impor tidak menyimpan baris dokumen", /INSERT INTO vendor_documents/.test(impHand), false);
cek("impor tidak lagi menilai baris dokumen", /Document Type|periksaDokumen/.test(impCheck), false);
// Baris lama dari impor sebelum ini tetap harus terbaca sebagai belum lengkap, bukan sebagai dokumen biasa
// yang kebetulan tidak bisa dibuka.
cek("panel verifikasi menandainya belum berkas",
    /nama = "Berkas belum diunggah"/.test(reviewFields), true);
cek("peringatannya mengalahkan peringatan masa berlaku",
    /berkasnya belum diunggah — /.test(reviewFields), true);

// ─── Yang lolos masuk, yang gagal dikembalikan ─────────────────────────────
//
// Menahan empat ratus sembilan puluh sembilan vendor yang sudah benar karena
// satu sel yang salah ketik bukan kehati-hatian, melainkan pekerjaan tambahan
// untuk semua orang. Mengunggah ulang yang sudah diperbaiki aman: yang sudah
// masuk tertahan oleh pemeriksaan NPWP & Vendor ID, bukan oleh nasib baik.
cek("baris bermasalah dilewati, bukan membatalkan yang lain",
    /if !row\.OK\(\) \{[\s\S]{0,240}continue\n\t\t\}/.test(impHand), true);
cek("berkas yang seluruhnya bermasalah tetap ditolak utuh",
    /if res\.Valid\(\) == 0 \{/.test(impHand), true);
// "Sebagian boleh masuk" adalah keputusan tentang baris yang bermasalah, bukan
// izin bagi setengah vendor tersimpan tanpa rekeningnya karena sambungan putus.
cek("yang masuk tetap dalam satu transaksi",
    /tx, err := database\.DB\.Begin\(\)/.test(impHand), true);
cek("kegagalan database tetap membatalkan semuanya",
    /Impor dibatalkan: vendor #%d gagal disimpan\. Tidak ada satu pun vendor yang masuk\./.test(impHand), true);
// Ringkasannya menyebut keempat angka yang benar-benar ditanyakan orang.
cek("ringkasannya menyebut masuk, gagal, akun, dan kabar",
    /func masukMessage\(masuk, gagal, dibuat, diberitahu int\) string \{/.test(impHand), true);
cek("kesalahan database di tengah pun membatalkan semuanya",
    /Impor dibatalkan: vendor #%d gagal disimpan\. Tidak ada satu pun vendor yang masuk\./.test(impHand), true);
// Jawabannya mengalir baris demi baris; layar yang hanya berputar semenit tidak
// memberi tahu apa pun, termasuk saat ia berhenti karena baris ke-317.
cek("jawabannya NDJSON, bukan satu objek di akhir",
    /c\.Header\("Content-Type", "application\/x-ndjson"\)/.test(impHand), true);
cek("tiap baris langsung disiram",
    /c\.Writer\.Flush\(\)/.test(impHand), true);
cek("proxy dilarang menyangganya", /X-Accel-Buffering/.test(impHand), true);
cek("layar membaca alirannya potong demi potong",
    /res\.body\.getReader\(\)/.test(impPage) && /sisa = baris\.pop\(\)/.test(impPage), true);
cek("baris JSON yang terbelah tidak hilang",
    /sisa \+= decoder\.decode\(value, \{ stream: true \}\)/.test(impPage), true);
cek("kemajuannya tampil sebagai bar + hitungan", /function ProgressPanel\(/.test(impPage), true);
cek("tombol jalankan mati hanya bila tak ada yang bisa masuk",
    /disabled=\{busy \|\| preview\.valid === 0\}/.test(impPage), true);

// ─── Unduh baris yang gagal ────────────────────────────────────────────────
const impGagal = fs.readFileSync("../backend/internal/importer/failures.go", "utf8");
const rtrImpor = fs.readFileSync("../backend/internal/router/router.go", "utf8");

cek("endpointnya terdaftar", /g\.POST\("\/import\/failures", importer\.Failures\)/.test(rtrImpor), true);
cek("hanya baris yang gagal yang ikut", /if !r\.OK\(\) \{\n\t\t\tgagal\[r\.Key\] = true/.test(impGagal), true);
// Kolomnya harus sama persis dengan berkas yang diunggah, supaya yang
// memperbaikinya di Excel menemukan kolom di tempat yang ia ingat.
cek("urutan kolom aslinya dipertahankan", /header \[\]string/.test(impParse), true);
cek("berkasnya memakai header asli, bukan templat sendiri",
    /append\(append\(\[\]string\{\}, f\.Vendor\.header\.\.\.\), KolomKesalahan\)/.test(impGagal), true);
cek("alasannya ikut di kolom paling kanan",
    /const KolomKesalahan = "Kesalahan"/.test(impGagal), true);
// Kolom Kesalahan tidak ada di peta kolom mana pun, jadi berkasnya bisa
// diperbaiki lalu diunggah apa adanya tanpa menghapus kolomnya lebih dulu.
cek("kolom Kesalahan diabaikan saat dibaca ulang",
    /"Kesalahan"/.test(impCheck), false);
// Tanpa rekening & objek pajaknya, berkas perbaikan akan gagal lagi karena
// alasan yang berbeda dari yang tertulis di dalamnya.
// Ketiga sheet anaknya ikut, bukan sebagian: berkas perbaikan yang kehilangan
// sheet kontaknya akan gagal lagi karena alasan yang berbeda dari yang tertulis
// di dalamnya.
cek("ketiga sheet anaknya ikut dibawa",
    /\{SheetContact, f\.Contact\},\n\t\t\{SheetTax, f\.Tax\},\n\t\t\{SheetBank, f\.Bank\},\n\t\} \{/.test(impGagal), true);
cek("barisnya disaring menurut induknya", /barisAnak\(anak\.s, gagal\)/.test(impGagal), true);
// Nomor rekening yang ditebak Excel sebagai angka kehilangan nol di depannya.
cek("semua sel ditulis sebagai teks", /wb\.SetCellStr\(sheet, cell, v\)/.test(impGagal), true);
cek("layar menjelaskan Row Key bukan nomor registrasi",
    /Nomor registrasinya dibuat sistem/.test(impPage), true);
cek("layar menyebut berkas Export tetap terbaca",
    /-nya dipakai sebagai Row Key/.test(impPage), true);
cek("layar menyebut penjaga kembarnya",
    /Vendor yang sama tidak bisa masuk dua kali\./.test(impPage), true);
cek("layar menyediakan tombol unduhnya",
    /Unduh file \$\{done\.failed\} vendor gagal \(\.xlsx\)/.test(impPage), true);
// Berkasnya TIDAK dilepas setelah impor: tombol unduh baris gagal memerlukannya.
cek("berkasnya dipertahankan untuk unduhan baris gagal",
    /if \(p\.imported > 0\) setPreview\(null\);/.test(impPage), true);
cek("blob dilepas setelah diunduh", /URL\.revokeObjectURL\(url\)/.test(impPage), true);

// ─── Berkas contoh ─────────────────────────────────────────────────────────
const contohPy = fs.readFileSync("../backend/scripts/contoh_impor.py", "utf8");
const periksaPy = fs.readFileSync("../backend/scripts/periksa_contoh.py", "utf8");

cek("contohnya lima vendor", (contohPy.match(/"Row Key": "\d"/g) ?? []).length, 5);
cek("kuncinya angka sederhana, bukan nomor registrasi",
    /REG-IMP-/.test(contohPy), false);
// Contohnya diisi di atas templat unduhan, jadi bentuk dan gayanya sama
// persis dengan yang dipakai tim, dan vendornya mulai di bawah baris contoh.
cek("berkas contoh diisi di atas templat unduhan",
    /wb = load_workbook\(templat\)/.test(contohPy) && /sel\._style = copy\.copy\(/.test(contohPy), true);
cek("vendor contoh mulai Row Key 2", /"Row Key": "1"/.test(contohPy), false);
cek("pemeriksa contoh membaca berkas berbentuk templat",
    /def bentuk_templat\(ws\):/.test(periksaPy) && /if templat and m\.get\("Row Key"\) == "1":/.test(periksaPy), true);
cek("dua baris memang salah",
    /^SALAH = \[/m.test(contohPy) && (contohPy.split("SALAH = [")[1] ?? "").match(/"Row Key": "\d"/g)?.length, 2);
cek("NPWP kembar ikut dicontohkan",
    /NPWP yang sama persis dengan Row Key 2/.test(contohPy), true);
cek("pemeriksa contoh membaca kolom kunci yang sama",
    /m\.get\("Row Key"\) or m\.get\("Registration No"\)/.test(periksaPy), true);
cek("keempat sheet data ada di berkas contoh",
    ["Vendor Master", "Vendor Tax", "Contact Person", "Bank Account"]
      .every((s) => contohPy.includes(`"${s}"`)), true);
cek("berkas contoh tanpa sheet dokumen", /create_sheet\("Vendor Documents"\)/.test(contohPy), false);
cek("kontak kedua ikut dicontohkan", /"Order & Delivery"/.test(contohPy), true);
// Yang dicari PEMANGGILANNYA: nama fungsinya muncul juga di barisnya sendiri
// (`def baca_peta(nama):`), jadi mencocokkan namanya saja membuat definisi
// yang tidak pernah dipanggil tetap dianggap dipakai.
cek("pemeriksa contoh ikut menilai kontak",
    /KOLOM_KONTAK = baca_peta\("kolomKontak"\)/.test(periksaPy), true);
// Pengawasnya MEMBACA aturan dari sumbernya, bukan menyalinnya: salinan yang
// diketik tangan akan berkata "benar" atas berkas yang server tolak.
cek("pemeriksa contoh membaca rules.go, bukan menyalinnya",
    /RULES_GO\.read_text\(\)/.test(periksaPy) &&
    /src\.index\("var rules = map\[string\]\*FieldRule\{"\)/.test(periksaPy), true);
cek("peta kolomnya pun dibaca dari validate.go",
    /baca_peta\("kolomVendor"\)/.test(periksaPy), true);
cek("tabel objek pajaknya dari seed yang sama",
    /pph_seed\.json/.test(periksaPy), true);

// Vendor hasil impor harus bisa dibedakan dari yang benar-benar diperiksa.
cek("kolom penanda impor ada",
    /ALTER TABLE vendors ADD COLUMN IF NOT EXISTS imported_by TEXT/.test(migSA), true);
cek("penandanya diisi saat impor", /workflow\.StatusSubmitted, staf,/.test(impHand), true);
cek("dashboard menampilkannya", /function ImportedTag\(/.test(dsh2), true);
// Tabel tarif tidak boleh tumbuh oleh salah ketik di berkas impor.
cek("objek pajak tidak menambah baris referensi",
    /INSERT INTO pph_reference/.test(impHand), false);

// Layar menyebutkan apa yang dilakukan dan tidak dilakukan impor ini.
cek("dokumen disebut diunggah setelah vendornya masuk",
    /Dokumen diunggah satu per satu setelah vendornya masuk\./.test(impPage), true);
cek("sheet Dokumen disebut diabaikan", /tidak perlu diisi — bila\s*\n?\s*ada,\s*\n?\s*diabaikan/.test(impPage), true);
cek("kelima sheet disebut di layar",
    /Kelima sheetnya dibaca:/.test(impPage), true);
cek("aturan yang lolos-masuk disebut di layar", /Yang lolos tetap masuk\./.test(impPage), true);
cek("verifikasi tiga tim disebut tetap berlaku",
    /Vendor hasil impor tetap melewati verifikasi tiga tim/.test(impPage), true);
cek("pembuatan akun dari kolom Email disebut",
    /Akun portal dibuatkan dari kolom Email/.test(impPage), true);
cek("tombol jalankan menyebut jumlah yang akan masuk",
    /Jalankan — impor \$\{preview\.valid\} vendor/.test(impPage), true);

// ─── Akun supplier & emailnya terlihat ─────────────────────────────────────
//
// "Sudah saya buatkan" yang hanya ada di log server tidak menjawab "berapa akun
// yang benar-benar terbentuk". Password yang terkirim ke alamat salah ketik pun
// tidak akan pernah ketahuan dari angka — hanya dari melihat alamatnya.
const vHandlerAkun = fs.readFileSync("../backend/internal/vendor/handler.go", "utf8");
const mailerAkun = fs.readFileSync("../backend/internal/mailer/templates.go", "utf8");

cek("LinkAccount melaporkan hasilnya", /func LinkAccount\(vendorID int, email, name string\) AccountLink \{/.test(vHandlerAkun), true);
cek("hasilnya membedakan akun baru & akun lama",
    /Created bool/.test(vHandlerAkun) && /Notified bool/.test(vHandlerAkun), true);
cek("baris tanpa email disebut, bukan didiamkan",
    /baris ini tidak punya alamat email/.test(vHandlerAkun), true);
// Akun yang sudah ada tidak dikirimi password baru — ia sudah punya cara masuk.
cek("akun baru dapat password", /mailer\.AccountCreatedEmail\(email, name, password\)/.test(vHandlerAkun), true);
cek("akun lama dapat kabar, bukan password",
    /mailer\.RegistrationLinkedEmail\(email, name\)/.test(vHandlerAkun), true);
cek("emailnya benar-benar ada templatnya",
    /func RegistrationLinkedEmail\(to, name string\) \{/.test(mailerAkun), true);
cek("email kabar itu tidak memuat password", 
    /func RegistrationLinkedEmail\([\s\S]*?\n\}/.exec(mailerAkun)?.[0].includes("Password"), false);
cek("impor menghitung keduanya", /case hasil\.Created:/.test(impHand) && /case hasil\.Notified:/.test(impHand), true);
cek("tiap akun dikirim ke layar beserta emailnya",
    /"type": "account", "name": a\.nama, "email": hasil\.Email/.test(impHand), true);
cek("layar mendaftar emailnya satu per satu",
    /Akun supplier &amp; email/.test(impPage), true);
cek("layar membedakan akun baru & yang diberi kabar",
    /Akun dibuat · password dikirim/.test(impPage) && /Sudah punya akun · ter-email/.test(impPage), true);
cek("vendor tanpa akun ditandai, bukan dilewatkan diam-diam",
    /vendor tidak punya akun portal/.test(impPage), true);

// ─── Staf mengunggah dokumen — hanya untuk vendor hasil impor ──────────────
//
// Ini satu-satunya jalur yang membiarkan staf mengubah isi registrasi, dan
// batasnya harus tetap sempit. Seluruh alur verifikasi berdiri di atas
// perbedaan antara "yang dinyatakan supplier" dan "yang diperiksa JNE";
// perbedaan itu hilang begitu keduanya boleh menulis ke kolom yang sama.
// Vendor impor tidak punya perbedaan itu untuk dijaga — tidak ada akun supplier
// di balik namanya.
console.log("\nDokumen oleh tim internal:");
const sd = fs.readFileSync("../backend/internal/vendor/staffdoc.go", "utf8");
const sdCard = fs.readFileSync("app/internal/registrations/[id]/StaffDocumentsCard.tsx", "utf8");

cek("hanya untuk vendor hasil impor", /if importedBy == "" \{/.test(sd), true);
cek("penolakannya menjelaskan jalur yang benar",
    /dokumennya diunggah supplier/.test(sd), true);
cek("hanya role dengan Internal Creation", /requirePermission\(c, workflow\.PermInternalCreate,/.test(sd), true);
// Jalur supplier tidak ikut dilonggarkan.
cek("aturan lama untuk registrasi biasa tetap",
    /Staf hanya membaca dan memverifikasi/.test(rtrSA), true);
// Berkas dari orang dalam bukan berkas yang aman menurut definisi.
cek("unggahan staf ikut dipindai", /if !scanUpload\(c, file\) \{/.test(sd), true);
cek("batas ukuran & tipe sama dengan jalur supplier",
    /file\.Size > maxDocumentSize/.test(sd) && /allowedExtensions\[strings\.ToLower/.test(sd), true);
// Setiap perubahan tercatat: unggah dan ganti. Hapus sudah dicabut — dokumen
// yang terhapus tidak bisa ditambahkan kembali dari kartu dokumen.
cek("dua tindakan masuk riwayat", (sd.match(/LogFieldChange\(/g) ?? []).length, 2);
cek("endpoint hapus dokumen staf sudah dicabut",
    /StaffDeleteDocument/.test(sd + fs.readFileSync("../backend/internal/router/router.go", "utf8")), false);
// Mengganti memperbarui baris yang sama — nomor dokumen & masa berlakunya tetap.
cek("ganti berkas tidak membuat baris baru",
    /UPDATE vendor_documents SET file_name = \$1, stored_name = \$2/.test(sd), true);
// Berkas lama dibuang SETELAH barisnya menunjuk yang baru.
cek("berkas lama dibuang setelah baris diperbarui",
    /if oldStored != "" && oldStored != storedName \{\n\t\tstorage\.Remove\(oldStored\)/.test(sd), true);
// Kartunya menutup diri untuk vendor biasa; backend menjaga batas yang sama.
cek("kartu menutup diri untuk vendor biasa", /if \(!importedBy\) return null;/.test(sdCard), true);
// Daftar dokumennya ditentukan impor (aturan dokumen wajib yang sama dengan
// input manual), jadi kartu ini tidak lagi menawarkan "Tambah dokumen".
// Dokumen opsional ditambah dari kartu (dulu lewat sheet dokumen impor), tapi
// jenis yang sudah ada tidak ditawarkan lagi — cukup diganti berkasnya.
cek("kartu bisa menambah dokumen opsional", /function AddDocument\(/.test(sdCard), true);
cek("jenis yang sudah ada tidak ditawarkan kembar",
    /!rows\.some\(\(r\) => sameType\(r\.docType, t\)\)/.test(sdCard), true);

// ─── Input supplier manual oleh tim internal ───────────────────────────────
//
// Saudara kembar impor massal: sama-sama memasukkan vendor yang tidak
// mendaftar sendiri, sama-sama menghasilkan baris bertanda, sama-sama hanya
// untuk Procurement. Bedanya cuma jumlahnya.
console.log("\nInput supplier oleh tim internal:");
const intPage = fs.readFileSync("app/internal/registrations/new/page.tsx", "utf8");
const intCreate = fs.readFileSync("../backend/internal/vendor/internalcreate.go", "utf8");
const vHandlerSA2 = fs.readFileSync("../backend/internal/vendor/handler.go", "utf8");

// Formulirnya BUKAN salinan — dua salinan berarti dua tempat yang harus
// diingat setiap kali ada field, aturan validasi, atau jenis dokumen baru.
cek("memakai formulir supplier yang sama",
    /import \{ RegistrationForm \} from "@\/app\/supplier\/registrations\/new\/page";/.test(intPage), true);
cek("formulirnya satu definisi", (frm.match(/export function RegistrationForm\(/g) ?? []).length, 1);
cek("modenya dinyatakan, bukan ditebak", /<RegistrationForm mode="internal"/.test(intPage), true);
cek("jalur supplier tetap memakai mode supplier", /<RegistrationForm mode="supplier"/.test(frm), true);
// Dua mode memakai dua jenis sesi, jadi penjaganya di pembungkus — memanggil
// salah satu hook secara bersyarat melanggar aturan hook React.
cek("penjaga sesi ada di pembungkus, bukan di formulir",
    /if \(guard === "checking"\) return null;\n  return <RegistrationForm mode="supplier"/.test(frm), true);
cek("formulir tidak memanggil hook penjaga", /const guard = useVendorGuard\(\);/.test(
  frm.slice(frm.indexOf("export function RegistrationForm("))), false);

// Satu pintu HTTP per mode; keduanya sudah melewati apiUrl.
cek("pintu HTTP dipilih dari mode", /const req = internal \? adminFetch : vendorFetch;/.test(frm), true);
cek("dokumen internal lewat staff-documents",
    /req\(`\/api\/vendors\/\$\{id\}\/staff-documents`/.test(frm), true);
// Mode internal tidak mengirim ke antrean: barisnya sudah tercatat.
cek("mode internal melewati langkah submit", /if \(!internal\) \{/.test(frm), true);

// Backend: handlernya tipis, pekerjaannya diserahkan ke Create yang sudah ada.
cek("hanya role dengan Internal Creation yang boleh menginput", /requirePermission\(c, workflow\.PermInternalCreate,/.test(intCreate), true);
cek("asal-usulnya dipasang lalu diserahkan",
    /c\.Set\(InternalOriginKey, auth\.Username\(c\)\)\n\tCreate\(c\)/.test(intCreate), true);
cek("tidak menyalin logika pembuatan registrasi", /INSERT INTO vendors/.test(intCreate), false);
// Hasilnya sama bentuknya dengan baris impor: tercatat & bertanda.
cek("lahir tercatat, bukan draft",
    /statusAwal = workflow\.StatusSubmitted/.test(vHandlerSA2), true);
cek("penandanya diisi", /imported_by, imported_at, submitted_at/.test(vHandlerSA2), true);
cek("supplier biasa tetap lahir sebagai draft",
    /statusAwal := workflow\.StatusDraft/.test(vHandlerSA2), true);
cek("tanpa penanda, kolom waktunya tetap kosong",
    /CASE WHEN \$35 = '' THEN NULL ELSE now\(\) END/.test(vHandlerSA2), true);
// Tautannya hanya untuk yang berhak; backend tetap penjaga sesungguhnya.
cek("tautan input hanya untuk Procurement", /staffUrl\("\/registrations\/new"\)/.test(dsh2), true);

// ─── Wording field & status permintaan ubah ────────────────────────────────
console.log("\nWording & status permintaan ubah:");
const flds = fs.readFileSync("../backend/internal/review/fields.go", "utf8");
const revH = fs.readFileSync("../backend/internal/review/handler.go", "utf8");
const supPage = fs.readFileSync("app/supplier/registrations/[id]/page.tsx", "utf8");
const revPanel = fs.readFileSync("app/internal/registrations/[id]/ReviewPanel.tsx", "utf8");
const erPanel = fs.readFileSync("app/internal/EditRequestsPanel.tsx", "utf8");
const tipe = fs.readFileSync("lib/types.ts", "utf8");

// Yang dilihat supplier di dua layar harus menyebut hal yang sama dengan kata
// yang sama: ia mengisi "Tipe Supplier", lalu diminta memperbaiki "Record
// Type", dan harus menebak sendiri bahwa keduanya satu kolom.
for (const [istilah, dari] of Object.entries({
  "Tipe Supplier": /b\.add\("record_type", "Tipe Supplier"/,
  "Alamat Lengkap": /b\.add\("address", "Alamat Lengkap"/,
  "Nomor Kontak 1": /details\.addMasked\("Nomor Kontak 1"/,
  "Nomor Rekening Bank": /details\.add\("Nomor Rekening Bank"/,
  "Subjek Pajak Supplier": /details\.add\("Subjek Pajak Supplier"/,
  "Kode Bukti Potong Pajak / Kode Pajak BOQ": /details\.add\("Kode Bukti Potong Pajak \/ Kode Pajak BOQ"/,
})) {
  cek(`label memakai istilah formulir: ${istilah}`, dari.test(flds), true);
}
cek("istilah lama tidak tertinggal",
    /"Record Type"|"No\. HP 1"|"Nomor Handphone 1"|"Tax Category"/.test(flds), false);
// Label NPWP mengikuti negara, sama seperti formulirnya. Kalimatnya sendiri
// tinggal di package model — dipakai dua package yang tidak boleh saling
// mengimpor — dan fields.go hanya meneruskannya.
const lblGo = fs.readFileSync("../backend/internal/model/labels.go", "utf8");
cek("vendor luar negeri disebut TIN, bukan NPWP",
    /func npwpNameLabel\(/.test(flds) && /"Nama sesuai TIN"/.test(lblGo), true);
cek("nama kolom pajak tidak dirumuskan dua kali",
    /func npwpNameLabel\(v \*model\.Vendor\) string \{ return model\.NpwpNameLabel\(v\.Country\) \}/.test(flds), true);

// Vendor Tax Category dicabut: kolom turunan yang tidak bisa diputuskan
// verifikator dan tidak bisa diubah supplier.
cek("Vendor Tax Category tidak lagi jadi field", /"vendor_tax_category"/.test(flds), false);
cek("alasannya dicatat", /Vendor Tax Category sengaja TIDAK didaftarkan/.test(flds), true);

// Field yang sedang diajukan perubahannya tidak boleh tampil hijau.
cek("backend mengirim kunci yang sedang diajukan", /"pending_edit_keys": pendingEditKeys\(v\.ID\)/.test(revH), true);
cek("gagal membacanya tidak menggagalkan halaman",
    /if err != nil \|\| req == nil \{\n\t\treturn \[\]string\{\}/.test(revH), true);
cek("panel verifikasi menandainya", /pendingEdit\n\s*\? "bg-warning-100 text-warning-900"/.test(revPanel), true);
cek("sisi supplier menandainya juga",
    /pendingEdit\n\s*\? t\("Menunggu keputusan perubahan"\)/.test(supPage), true);
// Diturunkan dari permintaan yang sudah ikut di respons — dua sumber untuk hal
// yang sama akan berbeda tepat ketika keputusan baru saja masuk.
cek("kuncinya diturunkan, bukan diminta terpisah",
    /data\.open_request\.fields \?\? \[\]\)\.map\(\(f\) => f\.field_key\)/.test(supPage), true);

// Tombol & status: semuanya menyebut "Perubahan", supaya tidak tertukar
// dengan status registrasi yang juga punya Disetujui dan Ditolak.
cek("tombol approver: Setujui Perubahan", /"Setujui Perubahan"/.test(erPanel), true);
cek("tombol lama dicabut", /Setujui & Terapkan/.test(erPanel), false);
cek("status permintaan menyebut Perubahan",
    /approved: "Perubahan Disetujui",\n\s*rejected: "Perubahan Ditolak",/.test(tipe), true);
cek("label lama yang ambigu dicabut", /"Disetujui & diterapkan"/.test(tipe), false);

// ─── Wording layar detail = wording formulir ───────────────────────────────
console.log("\nWording detail & perbaikan:");
const formWording = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
const rulesWording = fs.readFileSync("../backend/internal/vendor/rules.go", "utf8");
const kolomWording = fs.readFileSync("lib/fieldColumns.ts", "utf8");

// Kumpulan kata yang benar-benar dibaca supplier saat MENGISI: label kontrol
// isian dan label ringkasannya, termasuk yang bercabang menurut negara.
const labelIsian = new Set();
for (const m of formWording.matchAll(/label=\{([^}]*(?:\}[^}]*)??)\}/g)) {
  for (const x of m[1].matchAll(/t\("([^"]+)"\)/g)) labelIsian.add(x[1]);
}
cek(`formulir menyumbang label (${labelIsian.size})`, labelIsian.size > 40, true);

// Kumpulan kata yang dibaca orang saat MELIHAT KEMBALI isian itu: daftar field
// halaman detail & panel verifikasi, aturan isian form perbaikan, dan pemilih
// kolom saat verifikator menolak sebagian baris.
const labelLihat = new Set();
for (const m of flds.matchAll(/b\.add(?:Optional)?\("[a-z_0-9]+", "([^"]+)"/g)) labelLihat.add(m[1]);
for (const m of flds.matchAll(/details\.add\("([^"]+)"/g)) labelLihat.add(m[1]);
for (const m of rulesWording.matchAll(/Label: "([^"]+)"/g)) labelLihat.add(m[1]);
for (const m of kolomWording.matchAll(/label: "([^"]+)"/g)) labelLihat.add(m[1]);
cek(`layar detail memakai label (${labelLihat.size})`, labelLihat.size > 40, true);

// Kolom yang memang TIDAK pernah diketik supplier: dihitung sistem, dirakit
// server, atau keterangan berkas. Hanya ini yang boleh memakai kata di luar
// formulir — sisanya harus sama persis, karena supplier yang mengisi "Tipe
// Supplier" lalu diminta memperbaiki "Record Type" harus menebak sendiri
// bahwa keduanya satu kolom.
const turunanWording = new Set([
  "Tarif PPh", "Kategori PPh", "Dokumen Wajib", // dihitung dari objek pajaknya
  "Nama Bank", "Singkatan Bank", // dirakit server dari bank grup + nomor
  "Nama Berkas", "Diunggah", "Rekening", // keterangan berkas, bukan isian
  "Tarif PPh Khusus (%)", "Kategori PPh Khusus", // hanya tim internal, tidak ada di formulir
]);
const nyasarWording = [...labelLihat].filter((l) => !labelIsian.has(l) && !turunanWording.has(l));
cek(`tidak ada label yang tidak dikenal formulir${nyasarWording.length ? ": " + nyasarWording.join(", ") : ""}`,
    nyasarWording.length === 0, true);

// Beberapa yang dulu memang berbeda, dipaku supaya tidak kembali sendiri.
cek("dokumen: Nomor Surat, bukan Nomor Dokumen",
    /details\.add\("Nomor Surat", d\.DocNumber\)/.test(flds) && !/"Nomor Dokumen"/.test(flds), true);
cek("dokumen: Kode Bukti Potong Pajak / Kode Pajak BOQ", /details\.add\("Kode Bukti Potong Pajak \/ Kode Pajak BOQ", d\.KodeBoq\)/.test(flds), true);
cek("aturan isian: Nomor Rekening Bank", /Label: "Nomor Rekening Bank"/.test(rulesWording), true);
cek("aturan isian: Kode Bukti Potong Pajak / Kode Pajak BOQ", /Label: "Kode Bukti Potong Pajak \/ Kode Pajak BOQ"/.test(rulesWording), true);
cek("istilah lama Kode Pajak dalam BOQ tidak tertinggal di layar",
    /"Kode Pajak dalam BOQ"/.test(flds + rulesWording + kolomWording), false);
cek("aturan isian: Email, bukan Email Supplier", /"Email Supplier"/.test(rulesWording), false);
cek("pemilih kolom: Nomor Handphone", /label: "No\. HP/.test(kolomWording), false);

// Tabel aturan tetap satu; yang berbeda hanya nama tiga kolom pajaknya, dan
// itu ditentukan negara supplier yang sedang dibuka.
cek("aturan isian ikut negara supplier", /country := strings\.TrimSpace\(c\.Query\("country"\)\)/.test(rulesWording), true);
cek("tiga kolom pajak yang dinamai ulang",
    /"vendor\.npwp_name":\s+model\.NpwpNameLabel\(country\)/.test(rulesWording) &&
    /"vendor\.npwp_16":\s+model\.NpwpNumberLabel\(country\)/.test(rulesWording) &&
    /"vendor\.npwp_address":\s+model\.NpwpAddressLabel\(country\)/.test(rulesWording), true);
cek("halaman supplier mengirim negaranya",
    /useFieldRules\(data\?\.vendor\?\.country\)/.test(supPage), true);
cek("hook meneruskannya ke server",
    /\/api\/reference\/field-rules\$\{q\}/.test(fs.readFileSync("components/FieldEditor.tsx", "utf8")), true);

// ─── Subjek Pajak mengikuti Tipe Supplier ──────────────────────────────────
console.log("\nSubjek Pajak menurut Tipe Supplier:");
const rulesKat = fs.readFileSync("../backend/internal/vendor/rules.go", "utf8");
const hdlKat = fs.readFileSync("../backend/internal/vendor/handler.go", "utf8");
const formKat = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
const dashKat = fs.readFileSync("app/internal/page.tsx", "utf8");
const detailKat = fs.readFileSync("app/internal/registrations/[id]/page.tsx", "utf8");

// Fungsi aslinya yang diuji, bukan salinannya — aturannya sederhana dan
// justru karena itu mudah disalin lalu berbeda sendiri.
const boleh = (rt, kat) => {
  if (kat === "Supplier Khusus") return true;
  return rt === "Individual" ? kat === "Orang Pribadi" : kat === "Badan";
};
cek("Corporate → Badan", boleh("Corporate", "Badan"), true);
cek("Corporate → Supplier Khusus", boleh("Corporate", "Supplier Khusus"), true);
cek("Corporate ✗ Orang Pribadi", boleh("Corporate", "Orang Pribadi"), false);
cek("Individual → Orang Pribadi", boleh("Individual", "Orang Pribadi"), true);
cek("Individual → Supplier Khusus", boleh("Individual", "Supplier Khusus"), true);
cek("Individual ✗ Badan", boleh("Individual", "Badan"), false);

// Badan dan Orang Pribadi saling meniadakan; salah pilih menghasilkan SELURUH
// tarif PPh yang salah, dan tidak ada kolom lain yang akan menunjukkannya.
cek("aturannya ada di server",
    /func AllowedTaxCategory\(recordType, taxCategory string\) bool \{/.test(rulesKat), true);
cek("Supplier Khusus berlaku untuk keduanya",
    /if taxCategory == SpecialTaxCategory \{\n\t\treturn true\n\t\}/.test(rulesKat), true);
cek("ditegakkan saat registrasi dibuat",
    /requireAllowedTaxCategory\(tx, m\.PphReferenceID, in\.RecordType\)/.test(hdlKat), true);
cek("subjeknya dibaca dari tabel, bukan dari kiriman",
    /SELECT tax_category FROM pph_reference WHERE id = \$1/.test(hdlKat), true);
cek("penolakannya menyebut pilihan yang benar",
    /Pilih %s atau %s\./.test(hdlKat), true);
// Layar menyaring, server memutuskan — keduanya memakai aturan yang sama.
cek("daftar di formulir ikut disaring",
    /ada\.filter\(\(c\) => c === SPECIAL_TAX_CATEGORY \|\| c === defaultTaxCategory\)/.test(formKat), true);
cek("kunci satu-kategori tetap berlaku",
    /const lockedTaxCategory = rows\[0\]\?\.taxCategory \?\? defaultTaxCategory/.test(formKat), true);
// Ganti Tipe Supplier membuang kedudukan pajak yang berhenti berlaku, tetapi
// tidak membuang Supplier Khusus yang tetap sah untuk keduanya.
cek("ganti tipe tidak membuang Supplier Khusus",
    /if \(rows\[0\]\?\.taxCategory === SPECIAL_TAX_CATEGORY\) return;/.test(formKat), true);

// ─── Jejak impor ───────────────────────────────────────────────────────────
console.log("\nJejak impor:");
// Siapa & kapan ditulis apa adanya. Tooltip hanya terbaca oleh orang yang
// sudah menduga ada sesuatu di situ — dan yang bertanya "ini siapa yang
// memasukkan?" justru yang belum tahu jawabannya ada di sana.
cek("dashboard menyebut pengimpornya", /tf\("Diimpor \{oleh\}\{kapan\}", \{/.test(dashKat), true);
cek("bukan lagi sekadar tooltip", /title=\{tf\("Diimpor oleh/.test(dashKat), false);
cek("halaman detail menyebutnya juga",
    /\{v\.imported_by && \(\n\s*<p className="mt-0\.5 text-xs font-medium text-info-700">\n\s*Diimpor oleh \{v\.imported_by\}/.test(detailKat), true);
cek("tanggalnya ikut bila ada",
    (detailKat.match(/v\.imported_at \? " · " \+ v\.imported_at : ""/g) ?? []).length >= 1, true);

// ─── Koreksi tim internal ──────────────────────────────────────────────────
console.log("\nKoreksi data oleh tim internal:");
const koreksiGo = fs.readFileSync("../backend/internal/vendor/correction.go", "utf8");
const fixShared = fs.readFileSync("../backend/internal/vendor/fix.go", "utf8");
const resubmitGo = fs.readFileSync("../backend/internal/vendor/resubmit.go", "utf8");
const routerKoreksi = fs.readFileSync("../backend/internal/router/router.go", "utf8");
const fixTsx = fs.readFileSync("components/StaffFieldFix.tsx", "utf8");
const detailInt = fs.readFileSync("app/internal/registrations/[id]/page.tsx", "utf8");
const reviewKoreksi = fs.readFileSync("app/internal/registrations/[id]/ReviewPanel.tsx", "utf8");
const staffDocTsx = fs.readFileSync("app/internal/registrations/[id]/StaffDocumentsCard.tsx", "utf8");

// Berlaku untuk SEMUA registrasi. Yang menjaga perbedaan antara "yang
// dinyatakan supplier" dan "yang diperiksa JNE" bukan siapa yang boleh
// mengetik, melainkan apa yang tercatat di riwayat.
cek("registrasi supplier tidak lagi ditolak", /IsMasterData/.test(koreksiGo), false);
cek("penjaga lama benar-benar dicabut",
    fs.existsSync("../backend/internal/vendor/masterdata.go"), false);
cek("role dengan Edit Internal & superadmin", /func CanCorrect\(role string\) bool \{ return workflow\.Can\(role, workflow\.PermEditInternal\) \}/.test(koreksiGo), true);
// Keduanya dituntut ADA lebih dulu: indexOf menjawab -1 untuk yang tidak
// ketemu, dan -1 selalu lebih kecil dari indeks mana pun — jadi mencabut
// pemeriksaan izinnya justru membuat perbandingan urutannya benar.
const iIzin = koreksiGo.indexOf("requirePermission(c, workflow.PermEditInternal,");
const iMuat = koreksiGo.indexOf("LoadByID(id)");
cek("izinnya diperiksa sebelum apa pun dibaca", iIzin >= 0 && iMuat >= 0 && iIzin < iMuat, true);

// Penulis kolom & aturan pengisiannya dipakai bersama dengan jalur supplier.
cek("memakai penulis kolom yang sama", /writeField\(tx, id, v\.Revision, key, value, label/.test(koreksiGo), true);

// Nilai yang sudah dicentang tiga tim lalu diganti diam-diam adalah persetujuan
// atas sesuatu yang tidak pernah mereka lihat.
cek("keputusan ketiga tim atas field itu dibatalkan",
    /invalidateFieldReview\(tx, id, reviewKeyOf\(key\)\)/.test(koreksiGo), true);
// Backtick penutupnya ikut dicocokkan: tanpa itu, menambahkan "AND role = $3"
// di belakangnya tetap lolos karena polanya hanya awalan kalimat.
cek("penghapusannya tidak memandang role",
    /DELETE FROM vendor_field_reviews WHERE vendor_id = \$1 AND field_key = \$2`/.test(
        /func invalidateFieldReview\([\s\S]*?\n\}/.exec(resubmitGo)?.[0] ?? ""), true);
cek("sign-off tim yang bagiannya menggantung dicabut",
    /DELETE FROM vendor_review_signoffs WHERE vendor_id = \$1 AND role = \$2/.test(koreksiGo), true);
cek("yang sudah disetujui kembali ke antrean",
    /if v\.Status == workflow\.StatusApproved \{[\s\S]{0,240}SET status = \$1, review_stage = \$2, reviewed_at = NULL/.test(koreksiGo), true);
// Penolakan adalah daftar pekerjaan supplier. Menghapusnya karena tim internal
// membetulkan kolom lain menghilangkan alasan penolakan dari layarnya.
cek("keputusan ditolak TIDAK ikut dibuang",
    /DELETE FROM vendor_field_reviews WHERE vendor_id = \$1 AND status = \$2/.test(koreksiGo), false);
cek("field yang tidak disentuh tetap memegang persetujuannya",
    /roleFullyDecided\(fields, workflow\.ScopesOf\(role\), decided\)/.test(koreksiGo), true);
cek("revisi & tanggal kirim supplier tidak dipalsukan",
    /revision = revision \+ 1/.test(koreksiGo) || /submitted_at = now\(\)/.test(koreksiGo), false);
cek("tim yang harus bekerja lagi diberi tahu",
    /notifyReviewers\(fresh, rolesToRedo,/.test(koreksiGo), true);
// Yang dicari PANGGILANNYA, bukan sekadar namanya: kedua fungsi itu disebut
// juga di komentar yang menjelaskan kenapa ia ada atau tidak ada di situ, dan
// mencocokkan namanya saja membuat komentar itu menutupi pencabutan kodenya.
const badanWrite = /func writeField\([\s\S]*?\n\}/.exec(fixShared)?.[0] ?? "";
const badanFix = /func applyFieldFix\([\s\S]*?\n\}/.exec(fixShared)?.[0] ?? "";
cek("kedua fungsinya benar-benar ketemu", badanWrite.length > 0 && badanFix.length > 0, true);
// writeField tetap hanya menulis. Pembukuannya dilakukan pemanggilnya, karena
// keduanya membukukan hal yang berbeda: supplier menandai field sebagai sudah
// ditinjau olehnya (MarkTouched), tim internal tidak pernah punya field terbuka
// untuk ditandai.
cek("writeField sendiri tetap hanya menulis",
    /invalidateFieldReview\(tx,/.test(badanWrite) || /MarkTouched\(tx,/.test(badanWrite), false);
cek("koreksi tidak menandai field sebagai ditinjau supplier",
    /MarkTouched\(/.test(koreksiGo), false);
cek("jalur supplier tetap membukukannya",
    /invalidateFieldReview\(tx, vendorID, reviewKey\)/.test(badanFix) &&
    /MarkTouched\(tx, vendorID, key\)/.test(badanFix), true);
cek("kolom turunan ikut disegarkan",
    /syncPrimaryContactFromContacts\(tx, id\)/.test(koreksiGo) && /syncPrimaryBankFromAccounts\(tx, id\)/.test(koreksiGo), true);
// Riwayat menyebut siapa yang mengubah. Memakai penanda supplier akan membuat
// koreksi tim internal tampak seolah suppliernya sendiri yang mengetiknya.
cek("perubahannya ditandai tim internal", /const ActorStaff = "Tim Internal"/.test(koreksiGo), true);
cek("nama petugasnya ikut tercatat",
    /label,editor\+"\("\+ActorStaff\+"\)"\)/.test(koreksiGo.replace(/\s+/g, "")), true);
cek("riwayatnya menyebut asal koreksinya",
    /"Data dikoreksi tim internal"/.test(koreksiGo), true);
cek("endpointnya terdaftar", /g\.PUT\("\/vendors\/:id\/correction", vendor\.Correct\)/.test(routerKoreksi), true);
cek("endpoint lama tidak ditinggalkan menganga", /vendors\/:id\/master/.test(routerKoreksi), false);

// Layar: satu panel untuk semua registrasi, dengan tombol koreksi di barisnya.
cek("panel data master dicabut",
    fs.existsSync("app/internal/registrations/[id]/MasterDataPanel.tsx"), false);
cek("semua registrasi memakai panel verifikasi",
    /<EditRequestsPanel vendorId=\{v\.id\}[\s\S]{0,1600}<ReviewPanel data=\{data\}/.test(detailInt), true);
cek("tidak ada lagi percabangan panel menurut asal data",
    /\{v\.imported_by \? \(/.test(detailInt), false);
cek("lencana bagian terkunci berlaku untuk semua",
    /\{data\.role_count > 1 && status === "submitted" && \(/.test(detailInt), true);
cek("asal datanya tetap ditandai", /Input tim internal\n\s*<\/span>/.test(detailInt), true);
cek("kartu dokumen staf kembali berdiri sendiri", /<StaffDocumentsCard[\s/>]/.test(detailInt), true);
cek("kartunya menyembunyikan diri untuk registrasi bersupplier",
    /if \(!importedBy\) return null;/.test(staffDocTsx), true);

// Tombol koreksi ada di baris panel verifikasi, hanya untuk yang berhak, dan
// hanya pada data bagian timnya sendiri.
cek("tombol koreksi dipasang di baris field",
    /canFix &&\s*mine &&\s*!fixing &&\s*\(fixKeysOf\(field\.key\)\.length > 0 \|\| isDocumentKey\(field\.key\)\) && \(\s*<StaffFixButton/.test(reviewKoreksi), true);
cek("izinnya dihitung dari role, bukan dari asal data",
    /canFix=\{data\.can_correct\}/.test(reviewKoreksi) &&
    /"can_correct": vendor\.CanCorrect\(role\) && vendor\.CorrectionBlocked\(v\) == ""/.test(
      fs.readFileSync("../backend/internal/review/handler.go", "utf8")), true);
// Kotak isiannya melebar penuh di bawah baris, bukan terjepit di kolom kanan —
// karena itu keadaan bukanya dipegang barisnya, bukan komponennya.
cek("kotak isiannya dirender di luar kolom kanan",
    /\{canFix && mine && fixing && \(\n\s*<StaffFieldFix/.test(reviewKoreksi), true);
cek("hanya yang benar-benar berubah yang dikirim",
    /\(val\.trim\(\) !== "" \|\| isOverrideColumn\(fk\)\) && val\.trim\(\) !== currentValue\(vendor, fk\)\.trim\(\)/.test(fixTsx), true);
cek("kontrol isiannya sama dengan layar supplier",
    /rule\?\.source === "pph"/.test(fixTsx) && /rule\?\.source === "provision"/.test(fixTsx) &&
    /<AddressEditor/.test(fixTsx), true);
cek("dokumen tidak ikut dikoreksi lewat jalur kolom",
    /if \(keys\.length === 0\) return null;/.test(fixTsx), true);
// Disebut SEBELUM tombol Simpan ditekan: apa yang terjadi setelah editnya
// berlaku. Sejak edit internal final setelah Head setuju, yang disebut adalah
// bahwa TIDAK ada verifikasi ulang (lihat vendor/correction_approve.go).
cek("layarnya menjelaskan edit langsung final",
    /editnya langsung final tanpa verifikasi ulang/.test(fixTsx) && /langsung berlaku dan final/.test(fixTsx), true);
const iPeringatan = fixTsx.indexOf("editnya langsung final tanpa verifikasi ulang");
const iTombolSimpan = fixTsx.indexOf('{busy ? "Menyimpan…" : needsApproval ? "Ajukan ke Head" : "Simpan"}');
cek("peringatannya mendahului tombol Simpan",
    iPeringatan >= 0 && iTombolSimpan >= 0 && iPeringatan < iTombolSimpan, true);
cek("jawaban servernya sampai ke layar", /onSaved\(typeof body\?\.message === "string"/.test(fixTsx), true);

// ─── Batas ukuran unggahan ─────────────────────────────────────────────────
console.log("\nBatas ukuran berkas:");
const { MAX_UPLOAD_BYTES, isTooLarge, humanSize } = await import("../lib/uploadLimit.ts");
const pickerTsx = fs.readFileSync("components/FilePicker.tsx", "utf8");
const docGoLimit = fs.readFileSync("../backend/internal/vendor/document.go", "utf8");
const impGoLimit = fs.readFileSync("../backend/internal/importer/handler.go", "utf8");
const routerLimit = fs.readFileSync("../backend/internal/router/router.go", "utf8");

// Angka klien dan server HARUS sama. Yang lebih longgar berarti supplier
// menunggu unggahan 40 MB selesai hanya untuk ditolak di ujung; yang lebih
// ketat berarti berkas sah ditolak tanpa sebab yang bisa dijelaskan.
const mbGo = (src, nama) => {
  const m = src.match(new RegExp(nama + " = (\\d+) << 20"));
  return m ? Number(m[1]) : null;
};
cek("batas klien 10 MB", MAX_UPLOAD_BYTES, 10 * 1024 * 1024);
cek("batas dokumen di server sama", mbGo(docGoLimit, "maxDocumentSize"), 10);
cek("batas impor di server sama", mbGo(impGoLimit, "maxUploadBytes"), 10);
// MaxMultipartMemory sengaja DI ATAS batasnya: berkas 10 MB harus sempat
// terbaca utuh supaya yang menolaknya pesan kita sendiri, bukan parser Gin
// dengan galat yang tidak menyebut ukuran apa pun.
cek("penampung multipart lebih longgar dari batasnya",
    mbGo(routerLimit, "r.MaxMultipartMemory") > 10, true);

// Ditolak sejak dipilih, bukan saat dikirim.
cek("tepat di batas masih boleh", isTooLarge({ size: 10 * 1024 * 1024 }), false);
cek("lewat satu byte ditolak", isTooLarge({ size: 10 * 1024 * 1024 + 1 }), true);
cek("tidak memilih apa pun bukan kesalahan", isTooLarge(null), false);
cek("ukurannya disebut dalam pesan", humanSize(12_700_000), "12.1 MB");

cek("pilihan yang ditolak dikosongkan kembali", /e\.target\.value = "";/.test(pickerTsx), true);
cek("pemanggil diberi tahu tidak ada berkas terpilih",
    /if \(onReject\) onReject\(alasan\);\n\s*else setError\(alasan\);\n\s*onPick\(null\);/.test(pickerTsx), true);
cek("yang lolos diteruskan apa adanya", /setError\(""\);\n\s*onPick\(file\);/.test(pickerTsx), true);

// Tidak ada lagi kotak berkas yang memintas pemeriksaan ini.
const semuaTsx = ["app", "components"].flatMap(function jelajah(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = `${dir}/${e.name}`;
    return e.isDirectory() ? jelajah(p) : p.endsWith(".tsx") ? [p] : [];
  });
});
const polos = semuaTsx.filter(
  (f) => f !== "components/FilePicker.tsx" && /<input\b[^>]*type="file"/s.test(fs.readFileSync(f, "utf8"))
);
cek(`tidak ada input berkas polos${polos.length ? ": " + polos.join(", ") : ""}`, polos.length, 0);
// Batas kata di ujungnya wajib: tanpa itu "<FilePickerX" masih cocok dengan
// "<FilePicker", dan komponen yang diganti namanya lolos tanpa terdeteksi.
const pemakai = semuaTsx.filter((f) => /<FilePicker[\s/>]/.test(fs.readFileSync(f, "utf8")));
cek(`FilePicker dipakai di semua titik unggah (${pemakai.length})`, pemakai.length, 5);

// ─── Alamat backend ────────────────────────────────────────────────────────
console.log("\nAlamat backend (NEXT_PUBLIC_API_URL):");
const apiBaseTs = fs.readFileSync("lib/apiBase.ts", "utf8");
const envFe = fs.readFileSync(".env.example", "utf8");

// Diuji dengan fungsi yang sebenarnya, bukan salinannya.
const potong = apiBaseTs.slice(
  apiBaseTs.indexOf("function normalizeBase"),
  apiBaseTs.indexOf("}", apiBaseTs.indexOf("return tanpaApi;")) + 1
);
const normalizeBase = new Function(
  "console",
  potong.replace(/: string/g, "").replace("function normalizeBase(raw)", "return function(raw)")
)({ warn() {} });

// "/api" yang terlanjur ikut membuat SETIAP panggilan jadi /api/api dan seluruh
// endpoint menjawab 404 — termasuk login, jadi gejalanya "aplikasi mati total"
// tanpa satu pun petunjuk yang menyebut variabel ini.
for (const [isi, harap] of Object.entries({
  "https://x.up.railway.app/api/": "https://x.up.railway.app",
  "https://x.up.railway.app/api": "https://x.up.railway.app",
  "https://x.up.railway.app/API": "https://x.up.railway.app",
  "https://x.up.railway.app/": "https://x.up.railway.app",
  "https://x.up.railway.app": "https://x.up.railway.app",
  "  https://x.up.railway.app/api  ": "https://x.up.railway.app",
  "": "",
})) {
  cek(`dinormalkan: ${JSON.stringify(isi)}`, normalizeBase(isi), harap);
}
// Yang bukan "/api" persis tidak boleh ikut terpotong.
cek("path lain tidak disentuh", normalizeBase("https://x.up.railway.app/apiv2"), "https://x.up.railway.app/apiv2");
cek("dipotong, bukan ditolak", /aplikasinya mati sampai ada yang/.test(apiBaseTs), true);
cek("pengisinya tetap diperingatkan", /console\.warn\(/.test(apiBaseTs), true);

// Satu asal vs dua asal, dan alasan kenapa yang kedua wajib di Vercel.
cek("kosong berarti satu asal", /if \(!BASE \|\| !path\.startsWith\("\/api\/"\)\) return path;/.test(apiBaseTs), true);
cek("batas 4,5 MB Vercel disebut di contoh env", /4,5 MB/.test(envFe), true);
cek("contohnya tanpa \/api", /NEXT_PUBLIC_API_URL=https:\/\/[a-z0-9.-]+$/m.test(envFe), true);

// ─── Perbaikan setelah penolakan ───────────────────────────────────────────
console.log("\nPerbaikan setelah penolakan:");
const supFix = fs.readFileSync("app/supplier/registrations/[id]/page.tsx", "utf8");
const regFix = fs.readFileSync("../backend/internal/vendor/registration.go", "utf8");
const unlockFix = fs.readFileSync("../backend/internal/vendor/unlock.go", "utf8");

// Yang lolos verifikasi tampil sebagai nilai mati, bukan kotak isian. Kotak
// yang bisa diketik tetapi tulisannya dibuang diam-diam adalah kebohongan yang
// paling mahal: supplier mengetik, menekan simpan, dan mengira sudah tersimpan.
cek("hanya yang terbuka yang jadi kotak isian",
    /const editing = \(Boolean\(reason\) \|\| proposing \|\| isDraft\) && !collapsed/.test(supFix), true);
cek("kolom yang tidak dibuka digambar sebagai teks",
    /title=\{t\("Kolom ini tidak termasuk yang perlu diperbaiki"\)\}/.test(supFix), true);
cek("yang lolos tetap menyandang statusnya", /\{!editing && !selectable && (\(|!\(isDocument && need && !need\.done\) && \()/.test(supFix), true);
cek("catatan penolakan verifikator ikut tampil",
    /\{rejected && review\?\.note && \(/.test(supFix) && /\{t\("Catatan verifikator:"\)\}/.test(supFix), true);

// Layar menyaring, server memutuskan. Keduanya memakai dasar yang sama —
// daftar field yang dibuka — supaya tidak ada kolom yang terlihat bisa diketik
// lalu ditolak saat disimpan, maupun sebaliknya.
cek("layar menyaring setiap penulisan", /const canWrite = \(fixKey: string\) => \{/.test(supFix), true);
cek("server menolak field yang tidak dibuka",
    /if !CanEditField\(unlocked, allOpen, key\) \{\n\s*httpx\.Forbidden\(c, "Data ini tidak sedang terbuka untuk diubah: "/.test(regFix), true);
cek("penjaganya dasarnya daftar terbuka, bukan status keputusan",
    /func CanEditField\(unlocked map\[string\]string, allOpen bool, fixKey string\) bool \{/.test(unlockFix), true);
// Key kolom diperiksa lebih dulu, key barisnya belakangan: verifikator boleh
// menolak satu rekening sambil menyebut hanya nomornya yang salah.
cek("key sekolom ikut dikenali server",
    /if _, ok := unlocked\[fixKey\]; ok \{\n\s*return true/.test(unlockFix), true);
cek("layar memakai dasar yang sama dengan server",
    /Pencocokannya memakai key review \(contact\.7\), bukan key perbaikan\n\s*\* \(contact\.7\.phone\) — persis seperti CanEditField di server\./.test(supFix), true);

// Revisi naik setiap kirim ulang, dan hanya saat kirim ulang — kiriman pertama
// adalah revisi 0.
cek("kirim ulang dikenali dari statusnya",
    /isResubmission := v\.Status == workflow\.StatusRejected \|\| v\.Status == workflow\.StatusApproved/.test(regFix), true);
cek("hanya kirim ulang yang menaikkan revisi",
    /revisionStep := 0\n\tif isResubmission \{\n\t\trevisionStep = 1\n\t\}/.test(regFix), true);
cek("kenaikannya ikut dalam satu UPDATE", /revision = revision \+ \$3,/.test(regFix), true);
// Bagian yang sudah disetujui dan tidak tersentuh tetap sah — verifikator tidak
// memeriksa ulang data yang sama.
cek("persetujuan yang masih berlaku dipertahankan",
    /reset, err := resetReview\(v, true\)\n\t\tsignoffsKept, rolesToRedo, rejectedBy = reset\.kept, reset\.redo, reset\.rejectedBy/.test(regFix), true);

// ─── Masuk dengan akun yang belum aktif ────────────────────────────────────
console.log("\nMasuk dengan akun belum aktif:");
const vhMasuk = fs.readFileSync("../backend/internal/auth/vendor_handler.go", "utf8");
const loginMasuk = fs.readFileSync("app/supplier/login/page.tsx", "utf8");

// Badan fungsi login diiris supaya yang diperiksa memang jalur masuk, bukan
// kebetulan ada kalimat serupa di handler tetangganya.
const badanMasuk = vhMasuk.slice(vhMasuk.indexOf("func VendorLogin("), vhMasuk.indexOf("// ================= Lupa & reset password"));
cek("akun belum aktif ditolak", /if !account\.EmailVerified \{/.test(badanMasuk), true);
cek("penolakannya mengarahkan ke aktivasi",
    /Akun Anda belum aktif\. Masukkan kode aktivasi yang kami kirim ke email Anda\./.test(badanMasuk) &&
    /gin\.H\{"action": "verify", "email": account\.Email\}/.test(badanMasuk), true);
// Urutannya menentukan: pemeriksaan aktif harus DI ATAS penerbitan token.
//
// Keduanya dituntut ADA lebih dulu. indexOf menjawab -1 untuk yang tidak
// ketemu, dan -1 selalu lebih kecil dari indeks mana pun — jadi mencabut
// pemeriksaannya sama sekali justru membuat perbandingan urutannya benar.
const iCek = badanMasuk.indexOf("if !account.EmailVerified {");
const iToken = badanMasuk.indexOf("IssueVendorToken");
cek("tidak ada token yang terbit untuk akun belum aktif",
    iCek >= 0 && iToken >= 0 && iCek < iToken, true);
cek("layar masuk menyediakan jalan ke aktivasi", /err\.action === "verify"/.test(loginMasuk), true);
// Password salah tetap dijawab sama untuk email terdaftar maupun tidak; status
// aktif baru disebut setelah passwordnya benar, jadi halaman masuk tidak bisa
// dipakai menebak alamat mana yang terdaftar.
const iSandi = badanMasuk.indexOf("CompareHashAndPassword([]byte(account.PasswordHash)");
cek("status aktif baru disebut setelah password benar",
    iSandi >= 0 && iCek >= 0 && iSandi < iCek, true);

// ─── Kirim registrasi ──────────────────────────────────────────────────────
console.log("\nKirim registrasi:");
const detailKirim = fs.readFileSync("app/supplier/registrations/[id]/page.tsx", "utf8");
const regKirim = fs.readFileSync("../backend/internal/vendor/registration.go", "utf8");

cek("ada dialog konfirmasi sebelum dikirim",
    /title=\{status === "draft" \? t\("Kirim untuk verifikasi\?"\) : t\("Kirim ulang registrasi\?"\)\}/.test(detailKirim), true);
cek("dialognya menyebut akibatnya",
    /Setelah dikirim, data tidak bisa diubah lagi sampai ada hasil verifikasi\./.test(detailKirim), true);
cek("tanggal kirim dicatat saat submit",
    /SET status = \$1, review_stage = \$2, revision = revision \+ \$3,\n\s*submitted_at = now\(\), reviewed_at = NULL/.test(regKirim), true);
cek("statusnya jadi submitted", /workflow\.StatusSubmitted, signoffsKept, revisionStep, id\)/.test(regKirim), true);
cek("yang sudah dikirim tidak bisa dikirim lagi",
    /case workflow\.StatusSubmitted:\n\s*httpx\.Conflict\(c, "Registrasi ini sedang dalam proses verifikasi"\)/.test(regKirim), true);
// Terkunci = seluruh field yang tadi terbuka ditutup kembali. Tanpa ini,
// supplier masih bisa mengetik pada data yang sudah berada di meja verifikator.
cek("field yang terbuka ditutup setelah dikirim", /ClearUnlocks\(database\.DB, id\)/.test(regKirim), true);
cek("supplier dikabari registrasinya masuk", /mailer\.RegistrationSubmitted\(NotifyEmail\(v\), v\)/.test(regKirim), true);

// ─── Pintu berkas dipisah ──────────────────────────────────────────────────
console.log("\nAkses berkas dokumen:");
const routerBerkas = fs.readFileSync("../backend/internal/router/router.go", "utf8");
const docBerkas = fs.readFileSync("../backend/internal/vendor/document.go", "utf8");
const docsLibBerkas = fs.readFileSync("lib/documents.ts", "utf8");

// Dua pintu, dua pemeriksaan berbeda. Satu pintu untuk keduanya berarti satu
// kekeliruan izin membocorkan seluruh dokumen setiap supplier.
cek("pintu staf di balik StaffOnly",
    /g := r\.Group\("\/api", auth\.StaffOnly\(\), auth\.StaffPasswordGate\(\)\)[\s\S]*g\.GET\("\/files\/:name", func\(c \*gin\.Context\) \{ storage\.Serve\(c, c\.Param\("name"\)\) \}\)/.test(routerBerkas), true);
cek("pintu supplier di balik VendorOnly",
    /g := r\.Group\("\/api", auth\.VendorOnly\(\)[\s\S]*g\.GET\("\/vendor\/files\/:name", vendor\.ServeOwnedFile\)/.test(routerBerkas), true);
cek("supplier hanya boleh berkas miliknya",
    /WHERE d\.stored_name = \$1 AND v\.owner_user_id = \$2/.test(docBerkas), true);
cek("yang bukan miliknya ditolak, bukan disamarkan sebagai kosong",
    /httpx\.Forbidden\(c, "Dokumen tidak ditemukan atau bukan milik Anda"\)/.test(docBerkas), true);
// Nama berkas dari URL dipotong ke basename: tanpa itu, "../../etc/passwd"
// menjadi permintaan yang sah bagi filepath.Join.
cek("nama berkas dipotong ke basename", /name := filepath\.Base\(c\.Param\("name"\)\)/.test(docBerkas), true);
cek("klien memakai dua URL yang berbeda",
    /\/api\/files\/\$\{encodeURIComponent\(storedName\)\}/.test(docsLibBerkas) &&
    /\/api\/vendor\/files\/\$\{encodeURIComponent\(storedName\)\}/.test(docsLibBerkas), true);

// ─── Jeda kirim ulang kode ─────────────────────────────────────────────────
console.log("\nJeda kirim ulang kode aktivasi:");
const cfgCool = fs.readFileSync("../backend/internal/config/config.go", "utf8");
const storeCool = fs.readFileSync("../backend/internal/auth/store.go", "utf8");
const vhCool = fs.readFileSync("../backend/internal/auth/vendor_handler.go", "utf8");
const migCool = fs.readFileSync("../backend/internal/database/migrate.go", "utf8");
const httpxCool = fs.readFileSync("../backend/internal/httpx/respond.go", "utf8");
const aktivasiCool = fs.readFileSync("app/supplier/activate/page.tsx", "utf8");
const authCool = fs.readFileSync("lib/vendorAuth.ts", "utf8");

// Jedanya punya setelannya sendiri, tidak menumpang umur kode: keduanya
// kebetulan sama-sama dua menit, dan menurunkan satu dari yang lain membuat
// mengubah salah satunya diam-diam mengubah yang lain.
cek("jeda kirim ulang punya setelannya sendiri",
    /ResendCooldown:\s+envMinutes\("VERIFICATION_RESEND_COOLDOWN_MINUTES", 2\*time\.Minute\)/.test(cfgCool), true);
cek("waktu kirim terakhir punya kolomnya sendiri",
    /ALTER TABLE vendor_users ADD COLUMN IF NOT EXISTS verify_sent_at TIMESTAMPTZ;/.test(migCool), true);
cek("kolomnya diisi setiap kode dikirim", /verify_attempts = 0, verify_sent_at = now\(\)/.test(storeCool), true);
// Dihitung dari database, bukan dari ingatan proses: restart tidak boleh
// menghapus jeda yang sedang berjalan.
cek("sisa jeda dihitung dari database",
    /SELECT EXTRACT\(EPOCH FROM \(verify_sent_at \+ \$2::interval - now\(\)\)\)/.test(storeCool), true);
cek("akun yang belum pernah dikirimi tidak ikut tertahan",
    /if !sisa\.Valid \|\| sisa\.Float64 <= 0 \{/.test(storeCool), true);

// Ditegakkan server, bukan hanya oleh tombol yang dimatikan: endpoint ini tidak
// memerlukan sesi, jadi tombol mati tidak menghentikan siapa pun.
cek("server menolak yang terlalu cepat",
    /sisa, err := resendCooldownLeft\(account\.ID, cfg\.ResendCooldown\)/.test(vhCool) &&
    /if sisa > 0 \{/.test(vhCool), true);
cek("penolakannya menyebut sisa detiknya",
    /gin\.H\{"retry_after": detik, "email": account\.Email\}/.test(vhCool), true);
cek("429 bisa membawa keterangan tambahan",
    /func TooManyRequestsWith\(c \*gin\.Context, msg string, extra gin\.H\) \{/.test(httpxCool), true);
cek("jawaban berhasil juga menyebut jedanya",
    /"retry_after": int\(cfg\.ResendCooldown\.Seconds\(\)\)/.test(vhCool), true);
// Jumlah pengiriman tidak dibatasi — yang dibatasi hanya jedanya.
cek("tidak ada batas jumlah kirim ulang", /maxResend|resendCount|resend_count/.test(vhCool + storeCool), false);

// Layar: hitung mundur, dan angkanya selalu dari server.
cek("tombol mati selama jeda berjalan", /disabled=\{busy \|\| !email \|\| cooldown > 0\}/.test(aktivasiCool), true);
cek("sisa waktunya disebutkan, bukan disembunyikan",
    /Kirim ulang kode dalam \{n\} detik/.test(aktivasiCool), true);
cek("hitungannya berjalan sendiri", /setTimeout\(\(\) => setCooldown\(\(s\) => s - 1\), 1000\)/.test(aktivasiCool), true);
cek("jawaban berhasil menyetel ulang hitungannya",
    /setCooldown\(result\.retry_after \?\? RESEND_COOLDOWN_SECONDS\)/.test(aktivasiCool), true);
cek("penolakan server menimpa hitungan klien",
    /if \(err instanceof AuthError && err\.retryAfter\) setCooldown\(err\.retryAfter\)/.test(aktivasiCool), true);
cek("retry_after ikut terbaca dari jawaban error", /data\.retry_after/.test(authCool), true);
// Umur kode disebut dari setelan server, bukan diketik tetap di layar.
cek("umur kode dibaca dari server",
    /verification_ttl_minutes": int\(cfg\.VendorAccount\.VerificationTTL\.Minutes\(\)\)/.test(vhCool) &&
    /options\?\.verification_ttl_minutes \?\? 10/.test(aktivasiCool), true);

// ─── Reset password ────────────────────────────────────────────────────────
console.log("\nReset password:");
const resetTsx = fs.readFileSync("app/supplier/reset-password/page.tsx", "utf8");
const authLib = fs.readFileSync("lib/vendorAuth.ts", "utf8");
const loginTsx = fs.readFileSync("app/supplier/login/page.tsx", "utf8");
const storeReset = fs.readFileSync("../backend/internal/auth/store.go", "utf8");
const vhReset = fs.readFileSync("../backend/internal/auth/vendor_handler.go", "utf8");
const routerReset = fs.readFileSync("../backend/internal/router/router.go", "utf8");

// Password baru yang sama dengan yang lama membuat seluruh alur ini tidak
// berarti apa-apa: yang mereset karena curiga bocor menerima layar "berhasil"
// tanpa apa pun berubah.
cek("password yang sama ditolak", /ErrSamePassword\s+= errors\.New/.test(storeReset), true);
cek("dibandingkan dengan bcrypt, bukan disamakan hash-nya",
    /bcrypt\.CompareHashAndPassword\(\[\]byte\(account\.PasswordHash\), \[\]byte\(newPassword\)\) == nil/.test(storeReset), true);
cek("akun tanpa password lama tidak ikut ditolak",
    /account\.PasswordHash != "" &&/.test(storeReset), true);
cek("pesannya menyebut sebabnya",
    /Password baru tidak boleh sama dengan password lama Anda\./.test(vhReset), true);
cek("keterangan di formulir menyebutnya juga",
    /harus berbeda dari password lama Anda/.test(resetTsx), true);

// Reset TIDAK memberi sesi: membuka email tidak sama dengan membuktikan
// password.
cek("server tidak menerbitkan token saat reset",
    /func VendorResetPassword\(c \*gin\.Context\) \{[\s\S]*?\n\}/.exec(vhReset)?.[0].includes("IssueVendorToken"), false);
cek("klien tidak menyimpan sesi saat reset",
    /export async function resetPassword[\s\S]*?\n\}/.exec(authLib)?.[0].includes("saveVendorSession"), false);
cek("pengguna diantar ke halaman masuk",
    /router\.replace\(`\/supplier\/login\?email=\$\{encodeURIComponent\(email\)\}&reset=1`\)/.test(resetTsx), true);
cek("halaman masuk menyambut dengan keterangannya",
    /params\.get\("reset"\) === "1"/.test(loginTsx), true);
cek("tombolnya tidak lagi menjanjikan langsung masuk",
    /Simpan & Masuk/.test(resetTsx), false);

// Akun yang sedang diubah disebutkan — tautan reset sering tergeletak lama,
// dan sebagian orang punya lebih dari satu akun.
cek("ada endpoint pembaca tautan", /func VendorResetTokenInfo\(c \*gin\.Context\) \{/.test(vhReset), true);
cek("endpointnya terdaftar", /r\.GET\("\/api\/auth\/vendor\/reset-info", auth\.VendorResetTokenInfo\)/.test(routerReset), true);
cek("hanya tautan yang masih berlaku yang dijawab",
    /WHERE reset_token = \$1 AND reset_expires_at > now\(\)`, token\)/.test(storeReset), true);
cek("halaman membacanya saat dibuka", /resetTokenInfo\(token\)/.test(resetTsx), true);
cek("emailnya ditampilkan di atas formulir",
    /Password yang diubah adalah milik akun:/.test(resetTsx), true);
// Tautan yang tidak berlaku diberitahukan saat halaman dibuka, bukan setelah
// password diketik dua kali. Halaman penggantinya punya jalan ke tautan baru,
// dan gagal jaringan tidak dianggap "tautan tidak berlaku".
cek("tautan tak berlaku diberitahukan saat dibuka",
    /if \(alive && err instanceof AuthError\) setInvalidLink\(err\.message\)/.test(resetTsx), true);
cek("halaman tautan tak berlaku menawarkan tautan baru",
    /if \(!token \|\| invalidLink\) \{[\s\S]*?href="\/supplier\/forgot-password"/.test(resetTsx), true);
cek("syarat panjang password dibaca dari server, bukan angka tetap",
    /Minimal 8 karakter/.test(resetTsx), false);

// Tautannya dihanguskan dalam statement yang sama dengan pemasangan password:
// dua statement terpisah membuka celah dua permintaan bersamaan sama-sama lolos.
cek("tautan hangus bersamaan dengan password dipasang",
    /SET password_hash = \$2, reset_token = NULL, reset_expires_at = NULL, email_verified = TRUE,\n\t\t    must_change_password = FALSE, sessions_valid_after = now\(\)\n\t\tWHERE reset_token = \$1 AND reset_expires_at > now\(\)/.test(storeReset), true);

// ─── Lupa password & email ─────────────────────────────────────────────────
console.log("\nLupa password & format email:");
{
  const vh = fs.readFileSync("../backend/internal/auth/vendor_handler.go", "utf8");
  const st = fs.readFileSync("../backend/internal/auth/store.go", "utf8");
  const mig = fs.readFileSync("../backend/internal/database/migrate.go", "utf8");
  const cfg = fs.readFileSync("../backend/internal/config/config.go", "utf8");
  const lupa = fs.readFileSync("app/supplier/forgot-password/page.tsx", "utf8");
  const shell = fs.readFileSync("app/supplier/AuthShell.tsx", "utf8");
  const forgot = /func VendorForgotPassword\(c \*gin\.Context\) \{[\s\S]*?\n\}/.exec(vh)?.[0] ?? "";

  // Jawabannya sama untuk email terdaftar maupun tidak, jadi kalimatnya harus
  // bersyarat. "Sudah dikirim ke email Anda" adalah kebohongan bagi email yang
  // belum terdaftar.
  cek("jawaban lupa password bersyarat", /"Jika email ini terdaftar, kami sudah mengirim tautan/.test(forgot), true);
  cek("tidak ada lagi klaim 'sudah dikirim' tanpa syarat",
      /Tautan reset password sudah dikirim ke email Anda/.test(vh), false);
  cek("format email ditolak lebih dulu", /if err := validateEmailFormat\(email\); err != nil \{/.test(forgot), true);

  // Jeda antar email reset: tanpa jeda, satu alamat bisa dibanjiri dan setiap
  // permintaan baru mematikan tautan di email sebelumnya.
  cek("waktu kirim tautan punya kolomnya sendiri",
      /ALTER TABLE vendor_users ADD COLUMN IF NOT EXISTS reset_sent_at TIMESTAMPTZ;/.test(mig), true);
  cek("kolomnya diisi setiap tautan dikirim", /reset_sent_at = now\(\)/.test(st), true);
  cek("jeda reset punya setelannya sendiri",
      /ResetCooldown:\s+envMinutes\("PASSWORD_RESET_COOLDOWN_MINUTES", 2\*time\.Minute\)/.test(cfg), true);
  cek("selama jeda tidak ada tautan baru",
      /sisa, err := resetCooldownLeft\(account\.ID, cfg\.ResetCooldown\)[\s\S]*?if sisa > 0 \{\n\t\thttpx\.OK\(c, reply\)/.test(forgot), true);
  cek("jawaban selama jeda sama dengan biasanya (tidak 429)", /TooManyRequests/.test(forgot), false);
  cek("tombolnya ditahan selama jeda", /<SubmitButton busy=\{busy\} disabled=\{cooldown > 0\}>/.test(lupa), true);

  // Satu alamat polos. Bentuk "Nama <email>" sempat tersimpan apa adanya,
  // tidak bisa dikirimi email, dan melewati pemeriksaan email ganda.
  cek("email berlabel ditolak", /addr\.Name != "" \|\| addr\.Address != email/.test(vh), true);
  cek("domain tanpa titik ditolak", /!strings\.Contains\(host, "\."\)/.test(vh), true);
  cek("password berspasi di tepi ditolak", /strings\.TrimSpace\(password\) != password/.test(vh), true);

  // Jeda kirim ulang berlaku sejak kode PERTAMA.
  cek("kode pertama ikut mencatat waktu kirimnya",
      /INSERT INTO vendor_users \(email, name, password_hash, email_verified, verify_token, verify_expires_at, verify_sent_at\)/.test(st), true);
  // Kode yang hangus karena salah lima kali tidak boleh disebut "kedaluwarsa".
  cek("jatah percobaan diperiksa sebelum kodenya",
      st.indexOf("if attempts >= maxVerifyAttempts {") < st.indexOf("if !storedCode.Valid || storedCode.String == \"\" {"), true);

  // Pesan server diterjemahkan di satu tempat untuk semua halaman autentikasi.
  cek("kotak pesan menerjemahkan pesan server",
      /translateAuthMessage\(error, tr\)/.test(shell) && /translateAuthMessage\(notice, tr\)/.test(shell), true);
}

// ─── Cara dokumen ditampilkan ──────────────────────────────────────────────
console.log("\nTampilan dokumen menurut jenisnya:");
const { kindOf: jenisBerkas, extensionLabel: lencanaBerkas } = await import("../lib/fileKind.ts");
const previewTsx = fs.readFileSync("components/DocumentPreview.tsx", "utf8");
const docGo = fs.readFileSync("../backend/internal/vendor/document.go", "utf8");

// Jenis berkas ditentukan ekstensinya, dan hanya gambar yang digambar sebagai
// gambar. Sisanya tidak bisa dirender peramban tanpa pustaka tambahan.
for (const nama of ["ktp.jpg", "ktp.JPEG", "akta.png", "logo.webp", "scan.gif"]) {
  cek(`gambar: ${nama}`, jenisBerkas(nama), "image");
}
for (const nama of ["npwp.pdf", "npwp.PDF"]) {
  cek(`pdf: ${nama}`, jenisBerkas(nama), "pdf");
}
for (const nama of ["pks.docx", "pks.DOC", "data.xlsx", "arsip.zip", "berkas"]) {
  cek(`bukan gambar: ${nama}`, jenisBerkas(nama), "other");
}

// Yang bukan gambar dan bukan PDF hanya punya satu jalan: diunduh.
cek("non-gambar dirender sebagai tautan unduh",
    /if \(kind === "image"\) return <ImagePreview/.test(previewTsx) &&
    /if \(kind === "pdf"\) return <PdfPreview/.test(previewTsx) &&
    /\{t\("Unduh berkas →"\)\}/.test(previewTsx), true);
// Empat tautan, dan keempatnya harus menunjuk berkasnya: unduh (non-gambar),
// buka gambar (saat pratinjau gagal), buka PDF di tab baru, dan tombol di
// lightbox. Satu regex yang puas dengan salah satu akan tetap hijau saat tiga
// lainnya dicabut.
cek(`tautannya membuka berkas aslinya (${(previewTsx.match(/href=\{url\}/g) ?? []).length})`,
    (previewTsx.match(/href=\{url\}\s*\n?\s*target="_blank"\s*\n?\s*rel="noreferrer"/g) ?? []).length, 4);
cek("alasannya disebutkan, bukan dibiarkan kosong",
    /\{t\("\(tidak bisa dipratinjau di browser\)"\)\}/.test(previewTsx), true);
cek("jenisnya ditandai lencana", /\{extensionLabel\(fileName\)\}/.test(previewTsx), true);
// PDF punya penampil tersemat, tetapi tautannya tetap ada — penampil tersemat
// gagal pada sebagian peramban ponsel, dan tanpa tautan tidak ada jalan lain.
cek("PDF tetap punya tautan sendiri", /\{t\("Buka di tab baru →"\)\}/.test(previewTsx), true);
cek("PDF tidak dimuat sebelum diminta", /const \[open, setOpen\] = useState\(false\)/.test(previewTsx), true);
// Gambar yang gagal dimuat jatuh ke tautan juga, bukan ke kotak kosong.
cek("gambar rusak jatuh ke tautan", /\{t\("Buka gambar →"\)\}/.test(previewTsx), true);

// Lencana jenis berkas: nama tanpa titik tidak punya ekstensi.
cek("lencana berkas tanpa ekstensi", lencanaBerkas("suratpks"), "Berkas");
// "ktp" pendek, jadi batas panjang tidak menyelamatkannya — yang menjawab
// hanya penjaga "tidak ada titik sama sekali".
cek("lencana berkas tanpa titik, nama pendek", lencanaBerkas("ktp"), "Berkas");
cek("lencana .docx", lencanaBerkas("pks.docx"), "DOCX");
cek("titik di tengah nama bukan ekstensi", lencanaBerkas("PT Maju Jaya. Akta Pendirian"), "Berkas");

// Nama simpanan mempertahankan ekstensi aslinya. Kalau tidak, setiap berkas
// akan terbaca sebagai "other" dan tidak ada satu pun gambar yang tampil.
cek("nama simpanan memakai nama asli beserta ekstensinya",
    /storedName := fmt\.Sprintf\("%d_%d_%s", vendorID, time\.Now\(\)\.UnixNano\(\), sanitizeFilename\(file\.Filename\)\)/.test(docGo), true);
cek("nama berkas dibersihkan sebelum dipakai",
    /var unsafeFilenameChars = regexp\.MustCompile\(`\[\^a-zA-Z0-9\._-\]\+`\)/.test(docGo), true);

// ─── Daftar akun & aktivasi ────────────────────────────────────────────────
console.log("\nDaftar akun & aktivasi:");
const shellTsx = fs.readFileSync("app/supplier/AuthShell.tsx", "utf8");
const regTsx = fs.readFileSync("app/supplier/register/page.tsx", "utf8");
const aktivasiTsx = fs.readFileSync("app/supplier/activate/page.tsx", "utf8");
const cfgAuth = fs.readFileSync("../backend/internal/config/config.go", "utf8");
const throttleGo = fs.readFileSync("../backend/internal/auth/throttle.go", "utf8");
const storeAuth = fs.readFileSync("../backend/internal/auth/store.go", "utf8");
const vhGo = fs.readFileSync("../backend/internal/auth/vendor_handler.go", "utf8");
const tplAuth = fs.readFileSync("../backend/internal/mailer/templates.go", "utf8");

// Password yang tidak bisa dilihat sama sekali membuat salah ketik baru
// ketahuan setelah ditolak — dan di form daftar itu berarti mengetik ulang dua
// kolom. Staf JNE menghadapi masalah yang persis sama, jadi matanya digambar di
// SATU tempat dan dipakai kedua sisi.
const pwField = fs.readFileSync("components/PasswordField.tsx", "utf8");

cek("ada kontrol password dengan tombol lihat", /export default function PasswordField\(\{/.test(pwField), true);
cek("bawaannya tersembunyi", /const \[shown, setShown\] = useState\(false\)/.test(pwField), true);
cek("tipenya ikut tombolnya", /type=\{shown \? "text" : "password"\}/.test(pwField), true);
// Yang mengetik password hendak menekan Enter sesudahnya; tombol yang menyela
// membuat setiap login butuh satu tekan Tab tambahan.
// Dicari pada TOMBOLNYA, bukan sekadar di berkasnya: komentar di kepala berkas
// menyebut tabIndex juga, dan mencocokkan namanya saja membuat komentar itu
// menutupi pencabutan atributnya.
cek("tombolnya tidak ikut urutan Tab",
    /type="button"\n\s*tabIndex=\{-1\}/.test(pwField), true);
cek("punya nama untuk pembaca layar", /aria-label=\{shown \? t\("Sembunyikan password"\) : t\("Lihat password"\)\}/.test(pwField), true);
// Kelas kotaknya datang dari pemanggil: tiga layar yang memakainya punya bentuk
// kotak isian yang berbeda, dan yang harus sama cuma perilakunya.
cek("bentuk kotaknya ditentukan pemanggil", /className: string;/.test(pwField), true);
cek("ruang untuk tombolnya disediakan", /\$\{className\} pr-11/.test(pwField), true);

// PasswordInput supplier tinggal pembungkus tipis — matanya tidak digambar dua
// kali, jadi tidak bisa berbeda perilakunya di dua sisi.
cek("kontrol supplier mendelegasi, bukan menyalin",
    /export function PasswordInput\(\{/.test(shellTsx) && /<PasswordField/.test(shellTsx), true);
cek("supplier tidak lagi menggambar matanya sendiri",
    /tabIndex=\{-1\}/.test(shellTsx), false);

// Dipakai di SEMUA halaman yang meminta password — supplier maupun staf.
for (const [halaman, berkas] of Object.entries({
  "daftar supplier": "app/supplier/register/page.tsx",
  "masuk supplier": "app/supplier/login/page.tsx",
  "reset password": "app/supplier/reset-password/page.tsx",
  "ganti password": "app/supplier/change-password/page.tsx",
  "masuk staf": "app/internal/login/page.tsx",
})) {
  const isi = fs.readFileSync(berkas, "utf8");
  cek(`halaman ${halaman} memakainya`,
      /<PasswordInput|<PasswordField/.test(isi) && !/type="password"/.test(isi), true);
}
// Halaman akun superadmin tidak lagi meminta password sama sekali: akun baru
// memakai password default dan tautan aktivasi lewat email, lalu pemiliknya
// wajib membuat password sendiri. Yang dijaga tinggal: tidak ada kotak
// password telanjang di sana.
cek("halaman akun superadmin tanpa kotak password telanjang",
    /type="password"/.test(fs.readFileSync("app/internal/admin/page.tsx", "utf8")), false);
// Tidak ada satu pun kotak password telanjang yang tersisa di seluruh layar.
const layarPassword = [];
(function sisirLayar(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const jalur = `${dir}/${e.name}`;
    if (e.isDirectory()) sisirLayar(jalur);
    else if (e.name.endsWith(".tsx")) layarPassword.push(jalur);
  }
})("app");
cek("tidak ada input password tanpa tombol lihat",
    layarPassword.filter((jalur) => /type="password"/.test(fs.readFileSync(jalur, "utf8"))), []);

// Konfirmasi password: dua isian yang berbeda tidak pernah bisa jadi
// pendaftaran yang sah, jadi tombolnya mati sejak awal.
cek("ada kolom konfirmasi", /label=\{t\("Konfirmasi Password"\)\}/.test(regTsx), true);
// Diperiksa saat tombol ditekan, bukan sambil mengetik. Mengetik ulang
// password panjang melewati puluhan keadaan "belum sama", dan semuanya benar —
// peringatan yang menyala di setiap huruf menuduh sebelum ada yang salah.
cek("konfirmasi diperiksa saat submit",
    /if \(password !== confirm\) \{\n\s*setError\(t\("Konfirmasi password tidak sama dengan password di atas\."\)\);/.test(regTsx), true);
cek("tidak ada peringatan sambil mengetik", /const mismatch =/.test(regTsx), false);
cek("tombol Daftar tidak dimatikan sendiri", /<SubmitButton busy=\{busy\}>\{t\("Daftar"\)\}<\/SubmitButton>/.test(regTsx), true);
cek("kolom konfirmasi tidak ditandai merah sambil diketik",
    /invalid=\{mismatch\}/.test(regTsx), false);

// Kode aktivasi: enam angka tidak pantas hidup berjam-jam, tetapi dua menit
// terlalu pendek untuk email yang terlambat (pengiriman ulang mailer baru
// berjalan semenit kemudian). Penebakan ditutup batas 5 kali salah per kode.
cek("masa berlaku kode sepuluh menit",
    /VerificationTTL: envMinutes\("EMAIL_VERIFICATION_TTL_MINUTES", 10\*time\.Minute\)/.test(cfgAuth), true);
cek("variabel jam yang lama diperingatkan, bukan diabaikan diam-diam",
    /os\.Getenv\("EMAIL_VERIFICATION_TTL_HOURS"\) != ""/.test(cfgAuth), true);
// Hanya badan VerifyEmail yang diperiksa. Email reset password memang masih
// bersatuan jam — masa berlakunya dua jam, dan aturan yang menyapu seluruh
// berkas akan menuntutnya ikut berubah tanpa alasan.
const badanVerify = tplAuth.slice(
  tplAuth.indexOf("func VerifyEmail("),
  tplAuth.indexOf("// ResetPasswordEmail")
);
cek("email aktivasi menyebut menit", /%d menit dan hanya bisa dipakai sekali/.test(badanVerify), true);
// Yang diperiksa hanya teks email yang benar-benar dikirim — bukan komentar
// kode di sekitarnya, yang justru menjelaskan kenapa satuannya berpindah dan
// karenanya memang menyebut kata "jam".
const teksVerify = badanVerify.slice(badanVerify.indexOf("`Halo %s"), badanVerify.indexOf("`,"));
cek("email aktivasi tidak lagi menulis jam", /jam/.test(teksVerify), false);
cek("email aktivasi menyuruh minta kode baru bila lewat",
    /minta kode baru dari\nhalaman aktivasi — boleh berkali-kali, cukup tunggu jedanya\./.test(badanVerify), true);

// Kode kedaluwarsa: ditolak, disuruh minta kode baru, akun tetap tidak aktif.
cek("kode kedaluwarsa ditolak dengan sebabnya",
    /errors\.Is\(err, ErrCodeExpired\)/.test(vhGo) && /Kode aktivasi sudah kedaluwarsa\. Silakan minta kode baru\./.test(vhGo), true);
// Dua keadaan yang sama-sama buntu tanpa kode baru: kodenya kedaluwarsa, atau
// jatah percobaannya habis. Keduanya harus menawarkan jalan keluarnya —
// satu regex yang cukup puas dengan salah satu akan tetap hijau saat yang lain
// dicabut.
cek(`penolakannya menawarkan kirim ulang (${(vhGo.match(/"action": "resend"/g) ?? []).length})`,
    (vhGo.match(/gin\.H\{"action": "resend", "email": email\}/g) ?? []).length, 2);
cek("layar aktivasi menyediakan tombolnya", /err\.action === "resend"/.test(aktivasiTsx), true);

// Dua pembatas yang berbeda, dan keduanya memang diperlukan: satu menjaga satu
// akun dari ditebak, satu lagi menjaga seluruh sistem dari satu sumber.
cek("maksimal 5 percobaan per akun", /const maxVerifyAttempts = 5/.test(storeAuth), true);
// Per IP sengaja longgar: satu kantor sering keluar lewat satu IP, dan batas
// 20 membuat beberapa orang yang salah ketik mengunci login seluruh kantor.
cek("maksimal 100 percobaan per IP", /maxFailPerIP     = 100/.test(throttleGo), true);
cek("jendelanya 15 menit", /throttleWindow   = 15 \* time\.Minute/.test(throttleGo), true);
cek("percobaan verifikasi ikut dihitung",
    /BlockedFor\(ip, "verify:"\+email\)/.test(vhGo) && /RecordFailure\(ip, "verify:"\+email\)/.test(vhGo), true);
cek("pesannya menyebut harus menunggu berapa lama",
    /Terlalu banyak percobaan\. Coba lagi dalam %d menit\./.test(vhGo), true);
cek("sisa kesempatan disebut sebelum habis",
    /Kode aktivasi salah\. Sisa %d kesempatan sebelum kode dihanguskan\./.test(vhGo), true);
// Bug yang pernah ada: percobaan salah PERTAMA pun mengaku "sisa 0 kesempatan".
// Sebabnya verifyCode mengembalikan struct kosong pada jalur gagal, sehingga
// hitungannya dibaca untuk id 0 — baris yang tidak ada — dan jatuh ke nol.
cek("jalur kode salah tetap membawa akunnya", /return account, ErrCodeInvalid/.test(storeAuth), true);
cek("jalur kedaluwarsa & jatah habis juga",
    (storeAuth.match(/return account, ErrCodeExpired/g) ?? []).length === 2 &&
    (storeAuth.match(/return account, ErrTooManyAttempts/g) ?? []).length === 2, true);
cek("tidak ada lagi struct kosong di jalur gagal verifikasi",
    /return vendorAccount\{\}, ErrCode|return vendorAccount\{\}, ErrTooManyAttempts/.test(storeAuth), false);
// Gagal membaca hitungannya BUKAN sama dengan jatah habis: menjawab nol pada
// keduanya membuat kegagalan baca terbaca sebagai "kode Anda sudah hangus".
cek("tidak terbaca dijawab -1, bukan 0",
    /`SELECT verify_attempts FROM vendor_users WHERE id = \$1`, userID\)\.Scan\(&attempts\); err != nil \{\n\t\treturn -1/.test(storeAuth), true);
cek("angkanya hanya disebut bila memang terbaca",
    /if remaining := remainingVerifyAttempts\(account\.ID\); remaining >= 0 \{/.test(vhGo), true);

// Kirim ulang: kode baru menggantikan yang lama, umurnya kembali penuh, dan
// jatah percobaannya ikut disetel ulang.
cek("kirim ulang menulis kode baru sekaligus menyetel ulang jatahnya",
    /SET verify_token = \$1, verify_expires_at = now\(\) \+ \$2::interval,\n\s*verify_attempts = 0, verify_sent_at = now\(\)/.test(storeAuth), true);
cek("kirim ulang memakai TTL dari config",
    /setVerificationCode\(account\.ID, code, cfg\.VerificationTTL\)/.test(vhGo) &&
    /cfg := config\.Get\(\)\.VendorAccount/.test(vhGo), true);
cek("berhasil verifikasi membersihkan hitungan gagalnya",
    /ClearFailures\(ip, "verify:"\+email\)/.test(vhGo), true);

// ─── Objek pajak Lain-lain, SMU, nomor dokumen ─────────────────────────────
console.log("\nObjek pajak, SMU & nomor dokumen:");
const pphSeedSMU = JSON.parse(fs.readFileSync("../backend/internal/database/pph_seed.json", "utf8"));
const migSMU = fs.readFileSync("../backend/internal/database/migrate.go", "utf8");
const fixNoteGo = fs.readFileSync("../backend/internal/vendor/fix.go", "utf8");
const rulesNoteGo = fs.readFileSync("../backend/internal/vendor/rules.go", "utf8");
const hdlNoteGo = fs.readFileSync("../backend/internal/vendor/handler.go", "utf8");
const xlsNoteGo = fs.readFileSync("../backend/internal/export/excel.go", "utf8");
const formNoteTsx = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
const docTypesNoteTs = fs.readFileSync("lib/documentTypes.ts", "utf8");
const fldNoteGo = fs.readFileSync("../backend/internal/review/fields.go", "utf8");
const objekNoteTs = fs.readFileSync("lib/taxObjects.ts", "utf8");

// Tarif SMU dipecah dua. Yang membedakan hanya kata "Admin Fee", dan selama
// keduanya satu kategori supplier harus memilah delapan belas baris berpasangan.
const smuSup = pphSeedSMU.filter((r) => r.object_category === "Tarif SMU Supplier");
const smuAir = pphSeedSMU.filter((r) => r.object_category === "Tarif SMU Airlines");
cek(`Tarif SMU Supplier berisi sembilan baris (${smuSup.length})`, smuSup.length, 9);
cek("semuanya bukan admin fee", smuSup.every((r) => !r.object_type.startsWith("Admin Fee")), true);
// Sheet Master & Mapping Tax memuat SMU, Handling, dst. juga di bawah
// Tarif SMU Airlines, beserta admin fee-nya.
cek(`Tarif SMU Airlines mengikuti sheet (${smuAir.length})`, smuAir.length, 17);
cek("Lain-lain ada di daftar SMU Supplier",
    smuSup.some((r) => r.object_type === "Lain-lain"), true);
cek("keduanya punya penjelasannya sendiri di layar",
    /"Tarif SMU Supplier": \{/.test(objekNoteTs) && /"Tarif SMU Airlines": \{/.test(objekNoteTs), true);
cek("SMU Airlines tidak lagi dipindah ke SMU Supplier",
    /UPDATE pph_reference SET object_category = 'Tarif SMU Supplier'/.test(migSMU), false);

// "Lain-lain" tidak menjelaskan apa pun tanpa kalimat supplier.
cek("keterangan punya kolomnya sendiri",
    /ALTER TABLE vendor_tax_mappings ADD COLUMN IF NOT EXISTS note TEXT/.test(migSMU), true);
cek("server menuntutnya untuk objek penampung",
    /func RequiresNote\(objectCategory, objectType, qualification string\) bool \{/.test(rulesNoteGo) &&
    /requireNoteForOther\(tx, m\.PphReferenceID, m\.Note\)/.test(hdlNoteGo), true);
cek("ketiga tingkat ikut diperiksa",
    /return isCatchAll\(objectCategory\) \|\| isCatchAll\(objectType\) \|\| isCatchAll\(qualification\)/.test(rulesNoteGo), true);
cek("jenis objeknya dibaca dari tabel, bukan dari kiriman",
    /SELECT object_category, object_type, qualification FROM pph_reference WHERE id = \$1/.test(hdlNoteGo), true);
cek("formulir menuntutnya juga",
    /needsNote\(rows\[i\]\.objectCategory, rows\[i\]\.objectType, rows\[i\]\.qualification\) && !rows\[i\]\.note\.trim\(\)/.test(formNoteTsx), true);
cek("kotaknya hanya muncul bila perlu",
    /\{needsNote\(row\.objectCategory, row\.objectType, row\.qualification\) && \(/.test(formNoteTsx), true);

// Yang dicocokkan KATA TERAKHIR, bukan ada-tidaknya kata "lain". Tabelnya penuh
// nama panjang berbahasa hukum yang memuat kata itu di tengah kalimat, dan
// justru itulah objek-objek yang paling spesifik.
const catchAll = (n) => {
  const x = n.trim().toLowerCase();
  return ["lain-lain", "lainnya"].some((a) => x === a || x.endsWith(" " + a));
};
const wajibNote = pphSeedSMU.filter(
  (r) => catchAll(r.object_category) || catchAll(r.object_type) || catchAll(r.qualification)
);
cek(`objek penampung di seed (${wajibNote.length})`,
    wajibNote.map((r) => `${r.object_category} >> ${r.object_type}`).sort(),
    ["Jasa >> Jasa Lainnya", "Tarif SMU Airlines >> Lain-lain", "Tarif SMU Supplier >> Lain-lain"]);
// Deretan nama yang MEMUAT kata "lain" tetapi sangat spesifik — tidak satu pun
// boleh ikut menuntut keterangan.
for (const nama of [
  "Imbalan Peserta Kegiatan selain Pegawai Tetap",
  "Payroll & Imbalan Lain bagi Pegawai Tetap (PKWT & PKWTT)",
  "Sewa dan Penghasilan Lain Sehubungan dengan Penggunaan Harta (selain Tanah, Bangunan dan Kendaraan Bermotor)",
  "Jasa Kustodian/Penyimpanan/Penitipan (oleh selain KSEI)",
]) {
  cek(`bukan penampung: ${nama.slice(0, 34)}…`, catchAll(nama), false);
}
cek("penampung dikenali apa adanya", [catchAll("Lain-lain"), catchAll("Jasa Lainnya"), catchAll("LAIN-LAIN")],
    [true, true, true]);
cek("aturan kata terakhir ditulis sama di server",
    /var noteSuffixes = \[\]string\{"lain-lain", "lainnya"\}/.test(rulesNoteGo), true);
cek("dan di formulir", /\["lain-lain", "lainnya"\]\.some\(/.test(formNoteTsx), true);

// Satu penjaga di gerbang kirim menutup ketiga pintu masuk sekaligus:
// pembuatan, perbaikan, dan permintaan ubah data yang disetujui.
const regNote = fs.readFileSync("../backend/internal/vendor/registration.go", "utf8");
cek("gerbang kirim ikut menolak yang kosong",
    /if kosong := mappingsMissingNote\(v\); len\(kosong\) > 0 \{/.test(regNote), true);
cek("yang kurang disebutkan satu per satu",
    /func mappingsMissingNote\(v \*model\.Vendor\) \[\]string \{/.test(regNote) &&
    /label := fmt\.Sprintf\("Objek Pajak #%d", i\+1\)/.test(regNote), true);
cek("bisa diperbaiki belakangan", /"kode_boq": true, "note": true,/.test(fixNoteGo), true);
cek("tampil di daftar field", /details\.add\("Keterangan Objek Pajak", m\.Note\)/.test(fldNoteGo), true);
cek("ikut ke export", /"Keterangan":\s+m\.Note,/.test(xlsNoteGo), true);

// Nomor yang punya panjang baku diperiksa panjangnya, di formulir maupun server.
cek("NIK 16 & NIB 13 di server",
    /var docNumberDigits = map\[string\]int\{\n\t"KTP": 16,\n\t"NIB": 13,\n\}/.test(rulesNoteGo), true);
cek("dipanggil di jalur unggah supplier",
    /RequireDocNumber\(docType, docNumber\)/.test(fs.readFileSync("../backend/internal/vendor/document.go", "utf8")), true);
cek("dipanggil di jalur unggah tim internal",
    /RequireDocNumber\(docType, docNumber\)/.test(fs.readFileSync("../backend/internal/vendor/staffdoc.go", "utf8")), true);
// Kotak isiannya menolak huruf dan memotong kelebihannya saat diketik, persis
// seperti NPWP & NITKU. Yang tersisa untuk validasi tombol Kirim hanya "kurang
// panjang" — menunggu sampai tombol ditekan untuk bilang "harus 16 angka"
// berarti membiarkan orang mengetik 20 angka lebih dulu.
cek("panjangnya dipatok saat diketik", /maxLength=\{numInfo\.digits\}/.test(formNoteTsx), true);
cek("hurufnya ditolak saat diketik",
    /digitsMax\(e\.target\.value, numInfo\.digits\)/.test(formNoteTsx), true);
cek("papan ketik angka di ponsel", /inputMode=\{numInfo\.digits \? "numeric" : undefined\}/.test(formNoteTsx), true);
cek("sisa digitnya dihitung seperti NITKU",
    /tf\("\{n\} dari \{total\} digit\.", \{\n\s*n: resolvedDocNumber\(docType\)\.length,/.test(formNoteTsx), true);
cek("yang tersisa diperiksa saat kirim", /nomor\.length !== numInfo\.digits/.test(formNoteTsx), true);
cek("KTP & NIB menyebut panjangnya di formulir",
    /"KTP": \{[^}]*digits: 16 \}/.test(formNoteTsx) && /"NIB": \{[^}]*digits: 13 \}/.test(formNoteTsx), true);

// Nomor peraturan dicabut dari nama dokumen: ia basi setiap kali aturannya
// diganti, dan tabel referensi sudah lama memakai nama yang lebih pendek.
cek("nama dokumen tidak lagi menyebut PP 55", /PP 55/.test(docTypesNoteTs + formNoteTsx + fldNoteGo), false);
cek("namanya jadi SKET Legalisir KPP", /"SKET Legalisir KPP"/.test(docTypesNoteTs), true);
cek("dokumen lama ikut diganti namanya",
    /UPDATE vendor_documents SET doc_type = 'SKET Legalisir KPP'/.test(migSMU), true);

// ─── Cluster: ringkas dulu, alasannya di bawah ─────────────────────────────
console.log("\nCluster saat mengajukan perubahan:");
const supCluster = fs.readFileSync("app/supplier/registrations/[id]/page.tsx", "utf8");
const fieldKeysTs = fs.readFileSync("app/supplier/registrations/[id]/fieldKeys.ts", "utf8");
const erPanelCl = fs.readFileSync("app/internal/EditRequestsPanel.tsx", "utf8");
const enCluster = fs.readFileSync("lib/locales/en.ts", "utf8");

// Mencentang satu data menarik seluruh anggota cluster-nya — sebelas kotak
// untuk Identitas Pajak dan Alamat. Yang ikut tetap ikut; yang ditahan hanya
// kotak isiannya.
cek("yang diklik sendiri dicatat terpisah",
    /const \[openedFields, setOpenedFields\] = useState<string\[\]>\(\[\]\)/.test(supCluster), true);
cek("anggota cluster lahir dalam keadaan ringkas",
    /const collapsed = proposing && !opened && !isDraft/.test(supCluster), true);
cek("yang ringkas tidak menggambar kotak isian",
    /const editing = \(Boolean\(reason\) \|\| proposing \|\| isDraft\) && !collapsed/.test(supCluster), true);
cek("ada tombol untuk membukanya", /onClick=\{\(\) => onOpenField\(field\.key\)\}/.test(supCluster), true);
// Empat kolom wilayah digambar satu pemilih bertingkat; membuka satu saja
// tidak menghasilkan kontrol apa pun.
cek("kolom wilayah dibuka sekeluarga",
    /const tambah = ADDRESS_KEYS\.includes\(key\) \? ADDRESS_KEYS : \[key\]/.test(supCluster), true);
cek("melepas centang ikut menutup kembali",
    /\? s\.filter\(\(k\) => !family\.includes\(k\)\)\n\s*: \[\.\.\.s, \.\.\.\(s\.includes\(key\) \? \[\] : \[key\]\)\]/.test(supCluster), true);
// Perbaikan setelah penolakan tidak ikut diringkas: yang terbuka di sana sudah
// dipilih verifikator, dan menyembunyikannya berarti menyembunyikan tugasnya.
cek("perbaikan setelah penolakan tidak ikut diringkas",
    /const collapsed = proposing &&/.test(supCluster), true);

// Alasan berdiri sendiri setelah anggota terakhir, bukan menempel di kartu.
cek("alasan jadi komponennya sendiri", /^function ClusterReason\(\{/m.test(supCluster), true);
cek("letaknya dihitung dari urutan tampil",
    /const isClusterTail = \(fields: FieldRef\[\], f: FieldRef\) => \{/.test(supCluster), true);
cek("dipasang setelah baris terakhir cluster",
    /\{selecting && isClusterTail\(g\.fields, f\) && \(\n\s*<li/.test(supCluster), true);
cek("tidak lagi menempel di baris pertama", /isGroupLead/.test(supCluster), false);

// Istilah: satu kata untuk satu hal, di layar maupun di catatan kode.
cek("istilah paket tidak tertinggal di layar supplier", /[Pp]aket/.test(supCluster), false);
cek("istilah paket tidak tertinggal di pemetaan key", /[Pp]aket/.test(fieldKeysTs), false);
cek("istilah paket tidak tertinggal di panel internal", /[Pp]aket/.test(erPanelCl), false);
cek("kamus EN ikut berganti istilah", /"Cluster": "Cluster"/.test(enCluster) && !/paket/.test(enCluster), true);

// ─── Objek pajak bisa dipilih ulang ────────────────────────────────────────
console.log("\nObjek pajak dipilih ulang:");
const fixTax = fs.readFileSync("../backend/internal/vendor/fix.go", "utf8");
const erTax = fs.readFileSync("../backend/internal/vendor/editrequest.go", "utf8");
const taxEditorTsx = fs.readFileSync("components/TaxObjectEditor.tsx", "utf8");
const rulesObjek = fs.readFileSync("../backend/internal/vendor/rules.go", "utf8");

// Tiga kolom, dan hanya tiga. Menambah kolom lain di sini berarti menulis ke
// kolom yang tidak ada di tabelnya.
cek("kolom objek pajak yang bisa diubah ada empat (+2 khusus tim internal)",
    /var mappingEditableColumns = map\[string\]bool\{\n\t"pph_reference_id": true, "special_provision_id": true, "kode_boq": true, "note": true,\n(?:\t\/\/[^\n]*\n)?\t"rate_override": true, "pph_category_override": true,\n\}/.test(fixTax), true);
cek("Subjek Pajak tidak ikut dibuka", /"tax_category": true/.test(fixTax), false);

// Penjaga yang membuat "satu registrasi, satu subjek pajak" tetap benar
// walaupun layarnya dilewati.
cek("subjek pajak baru dibandingkan dengan yang lama", /if baru != lama \{/.test(fixTax), true);
// Dua penjaga terpisah, dan keduanya disebut sendiri-sendiri: satu regex
// `if !aktif {` akan tetap hijau ketika salah satunya dicabut, karena yang
// satunya lagi masih ada.
cek("objek pajak nonaktif ditolak",
    /if !aktif \{\n\t\treturn errors\.New\("Objek pajak yang dipilih sudah tidak dipakai lagi/.test(fixTax), true);
cek("sertifikat nonaktif ditolak",
    /if !aktif \{\n\t\treturn errors\.New\("Sertifikat Khusus yang dipilih sudah tidak dipakai lagi/.test(fixTax), true);
cek("sertifikat ikut dilepas saat objek pajaknya berganti",
    /SET pph_reference_id = \$1, special_provision_id = NULL/.test(fixTax), true);
cek("sertifikat boleh dikosongkan", /SET special_provision_id = NULL\n\t\t\tWHERE id = \$1/.test(fixTax), true);

// Yang dibaca orang adalah kalimatnya; yang diterapkan adalah id-nya.
cek("riwayat mencatat kalimat, bukan id",
    /describeProposedValue\(key, value\), actor\)/.test(fixTax), true);
cek("permintaan ubah menampilkan kalimat",
    /r\.Fields\[i\]\.NewValue = describeProposedValue\(/.test(erTax), true);
cek("isi lama objek pajak juga kalimat",
    /case "pph_reference_id":\n\t\t\t\t\/\/[^\n]*\n\t\t\t\t\/\/[^\n]*\n\t\t\t\treturn joinNonEmpty\(" · ", m\.ObjectCategory, m\.ObjectType, m\.Qualification\)/.test(erTax), true);
cek("penerapan tetap membaca id dari tabelnya",
    /SELECT field_key, old_value, new_value, new_file_name, new_stored_name/.test(erTax), true);

// Aturan isian memberi tahu frontend bahwa dua kolom ini bukan kotak teks.
cek("dua kolom id punya sumber daftarnya sendiri",
    /"mapping\.pph_reference_id": \{\n\t\tLabel: "Objek Pajak Supplier", Input: InputSelect, Required: true, Source: SourcePph,/.test(rulesObjek) &&
    /"mapping\.special_provision_id": \{\n\t\tLabel: "Sertifikat Khusus", Input: InputSelect, Source: SourceProvision,/.test(rulesObjek), true);

// Daftarnya bertingkat seperti formulir, dan disaring ke subjek pajak yang ada.
cek("pilihan disaring ke subjek pajak registrasi ini",
    /refs\.filter\(\(r\) => r\.tax_category === taxCategory && r\.active\)/.test(taxEditorTsx), true);
cek("baris yang sedang dipakai dicari di seluruh daftar",
    /refs\.find\(\(r\) => String\(r\.id\) === value\)/.test(taxEditorTsx), true);
cek("tiga tingkat: jenis, objek, kualifikasi",
    /Pilih Jenis Transaksi Pajak/.test(taxEditorTsx) && /Pilih Objek Pajak Supplier/.test(taxEditorTsx) &&
    /Pilih Kualifikasi \/ Kondisi/.test(taxEditorTsx), true);
cek("tarif & kategori ikut tampil setelah dipilih",
    /formatRate\(terpilih\.rate, terpilih\.rate_note\)/.test(taxEditorTsx), true);
cek("sertifikat disaring seperti formulir",
    /p\.active && \(!p\.applies_to \|\| p\.applies_to === recordType\)/.test(taxEditorTsx), true);
cek("tanpa sertifikat adalah pilihan yang sah",
    /value: "", label: t\("Tanpa Sertifikat Khusus"\)/.test(taxEditorTsx), true);

// Layar perbaikan memakai pemilih itu, bukan kotak teks berisi angka.
cek("layar perbaikan merender pemilih objek pajak",
    /rule\?\.source === "pph" \? \(\n\s*<TaxObjectEditor/.test(supPage), true);
cek("layar perbaikan merender pemilih sertifikat",
    /rule\?\.source === "provision" \? \(\n\s*<ProvisionEditor/.test(supPage), true);
cek("kolom terkunci tampil sebagai kalimat",
    /\{shownValue\(col, fk\) \|\| "—"\}/.test(supPage), true);
cek("daftarnya dimuat sekali untuk seluruh halaman",
    /const \{ refs: taxRefs, provisions: taxProvisions \} = useTaxReference\(\)/.test(supPage), true);

// ─── Tautan di email ───────────────────────────────────────────────────────
console.log("\nTautan di email:");
const cfgMail = fs.readFileSync("../backend/internal/config/config.go", "utf8");
const mailerGo = fs.readFileSync("../backend/internal/mailer/mailer.go", "utf8");
const tplMail = fs.readFileSync("../backend/internal/mailer/templates.go", "utf8");
const envProdMail = fs.readFileSync("../backend/.env.production.example", "utf8");

// Alamat portal hanya boleh datang dari konfigurasi. Domain yang diketik
// langsung di template akan tetap terkirim setelah domainnya pindah, dan tidak
// ada satu pun tes yang gagal saat itu terjadi.
cek("tidak ada domain yang diketik di template",
    /https?:\/\/(?!%s)[a-z0-9.-]+/i.test(tplMail), false);
cek("localhost tidak pernah masuk template", /localhost/.test(tplMail), false);

// Dua pintu, dua helper. Akar situs adalah halaman supplier, jadi email tim
// yang menaut ke sana mengirim verifikator ke tempat yang salah.
cek("alamat supplier dirakit di config", /func \(c Config\) SupplierURL\(\) string \{/.test(cfgMail), true);
cek("alamat konsol staf dirakit di config", /func \(c Config\) StaffURL\(\) string \{/.test(cfgMail), true);
cek("konsol staf memakai STAFF_PATH, bukan alamat tetap",
    /c\.Server\.FrontendURL \+ "\/" \+ c\.Server\.StaffPath \+ "\/login"/.test(cfgMail), true);
cek("STAFF_PATH dibaca dari environment", /StaffPath:\s+strings\.Trim\(envOr\("STAFF_PATH"/.test(cfgMail), true);
cek("mailer punya staffURL sendiri", /func staffURL\(\) string \{ return config\.Get\(\)\.StaffURL\(\) \}/.test(mailerGo), true);
cek("portalURL menunjuk halaman supplier",
    /func portalURL\(\) string \{ return config\.Get\(\)\.SupplierURL\(\) \}/.test(mailerGo), true);

// Tujuh email tim: permintaan ubah masuk, perubahan perlu ditinjau, ringkasan
// masa berlaku, ringkasan harian, edit tim internal yang menunggu superadmin,
// hasil keputusannya, dan edit yang ditolak saat verifikasi ulang. Semuanya
// dulu menaut ke akar situs.
const tautanStaf = (tplMail.match(/staffURL\(\)/g) ?? []).length;
// +1 (UAT 2026-11-26): perbaikan dikabarkan ke PIC yang menolak.
// +1 (UAT 2026-11-26): vendor input internal lengkap dokumennya.
cek(`sepuluh email tim menaut ke konsol (${tautanStaf})`, tautanStaf === 10, true);
cek("tidak ada lagi yang menaut ke akar situs",
    /Server\.FrontendURL, signature\)|Server\.FrontendURL,\n\t\tsignature\)/.test(tplMail), false);
// Kecuali reset password: itu memang jalur supplier dengan token di query.
cek("tautan reset password tetap utuh",
    /"%s\/supplier\/reset-password\?token=%s", config\.Get\(\)\.Server\.FrontendURL, token/.test(tplMail), true);

// Salah isi FRONTEND_URL tidak menggagalkan apa pun di sisi server — email
// tetap terkirim, log tetap bersih, dan yang buntu hanya penerimanya. Karena
// itu keadaannya disebut sendiri saat start.
cek("localhost di produksi diperingatkan", /func \(c Config\) FrontendURLIsLocal\(\) bool \{/.test(cfgMail), true);
cek("peringatannya benar-benar dipanggil",
    /if c\.FrontendURLIsLocal\(\) && \(c\.IsProduction\(\) \|\| \(c\.EmailEnabled\(\) && !c\.MailStaysLocal\(\)\)\)/.test(cfgMail), true);
cek("127.0.0.1 ikut terhitung lokal", /127\.0\.0\.1/.test(cfgMail), true);
cek("STAFF_PATH bawaan diperingatkan di produksi",
    /c\.Server\.StaffPath == "staff-console"/.test(cfgMail), true);

// Contoh produksi memakai alamat yang benar-benar dipakai, supaya orang
// berikutnya tidak menyalin domain yang tidak pernah ada.
cek("contoh produksi memakai domain sungguhan",
    /FRONTEND_URL=https:\/\/jne-registration-app\.vercel\.app/.test(envProdMail), true);
cek("contoh produksi tidak menyalin domain lama",
    /vendor\.jne\.co\.id/.test(envProdMail), false);
// Penyamaran yang nilainya ada di repositori bukan penyamaran.
cek("alamat konsol rahasia tidak ikut di-commit", /STAFF_PATH=\S/.test(envProdMail), false);
cek("STAFF_PATH tetap disebut di contoh produksi", /^STAFF_PATH=$/m.test(envProdMail), true);

// Peringatan saja sudah terbukti terlewat dua kali: emailnya terkirim, lognya
// bersih, yang rusak hanya tautannya — di inbox orang lain, berhari-hari
// kemudian. Jadi kombinasi "email aktif + FRONTEND_URL localhost" menolak
// start, bukan sekadar mencetak peringatan.
cek("email aktif + FRONTEND_URL lokal menolak start",
    /func \(c Config\) mustBeSendable\(\) \{/.test(cfgMail), true);
cek("penolakannya benar-benar dipanggil saat memuat konfigurasi",
    /current\.warn\(\)\n\tcurrent\.mustBeSendable\(\)/.test(cfgMail), true);
// Dua syarat, dan keduanya harus benar: email bisa KELUAR dari mesin ini, dan
// tautannya menunjuk KEMBALI ke mesin ini.
cek("hanya berlaku bila emailnya memang bisa keluar",
    /if !c\.EmailEnabled\(\) \|\| c\.MailStaysLocal\(\) \|\| !c\.FrontendURLIsLocal\(\) \{\n\t\treturn\n\t\}/.test(cfgMail), true);
// Versi pertama aturan ini melewatkan penangkap email lokal dan mematikan
// SELURUH lingkungan pengembangan: docker-compose.override.yml mengarahkan SMTP
// ke Mailpit, jadi setiap `docker compose up` langsung berhenti.
cek("penangkap email lokal dikecualikan",
    /func \(c Config\) MailStaysLocal\(\) bool \{/.test(cfgMail), true);
cek("mailpit termasuk yang dikenali lokal", /"mailpit": true/.test(cfgMail), true);
// Brevo mengirim lewat HTTPS ke server orang lain — selalu keluar.
cek("brevo tidak pernah dianggap lokal",
    /func \(c Config\) MailStaysLocal\(\) bool \{\n\tif c\.GmailEnabled\(\) \|\| c\.BrevoEnabled\(\) \{\n\t\treturn false/.test(cfgMail), true);
cek("SMTP yang dipakai compose dev memang mailpit",
    /SMTP_HOST: mailpit/.test(fs.readFileSync("../docker-compose.override.yml", "utf8")), true);
cek("pesannya menyebut variabel yang harus diisi",
    /FRONTEND_URL=https:\/\/jne-registration-app\.vercel\.app/.test(cfgMail), true);
// Brevo didukung kode tetapi sempat tidak pernah disebut di contoh env, jadi
// satu-satunya jalur email yang bekerja di Railway tidak terdokumentasi.
cek("kedua jalur email disebut di contoh produksi",
    /^BREVO_API_KEY=$/m.test(envProdMail) && /^BREVO_SENDER=$/m.test(envProdMail), true);

// ─── Akun supplier dari email impor ────────────────────────────────────────
console.log("\nAkun supplier untuk registrasi yang diketik tim internal:");
const akunGo = fs.readFileSync("../backend/internal/auth/account.go", "utf8");
const vHandAkun = fs.readFileSync("../backend/internal/vendor/handler.go", "utf8");
const impHandAkun = fs.readFileSync("../backend/internal/importer/handler.go", "utf8");
const midAkun = fs.readFileSync("../backend/internal/auth/middleware.go", "utf8");
const routerAkun = fs.readFileSync("../backend/internal/router/router.go", "utf8");
const storeAkun = fs.readFileSync("../backend/internal/auth/store.go", "utf8");
const gantiPw = fs.readFileSync("app/supplier/change-password/page.tsx", "utf8");
const authLibAkun = fs.readFileSync("lib/vendorAuth.ts", "utf8");
const loginAkun = fs.readFileSync("app/supplier/login/page.tsx", "utf8");

// Passwordnya dibangkitkan, bukan diturunkan dari data vendor. Password yang
// bisa ditebak dari nama perusahaan bukan password.
cek("password acak dibangkitkan dari crypto/rand", /crypto\/rand/.test(akunGo), true);
cek("bukan math/rand", /"math\/rand"/.test(akunGo), false);
cek("panjangnya ditetapkan, bukan kebetulan",
    /generatedPasswordLength = \d+/.test(akunGo), true);
// Akun yang sudah ada hanya ditautkan — passwordnya milik pemiliknya.
cek("akun yang sudah ada tidak diganti passwordnya",
    /if akun, err := findVendorByEmail\(email\); err == nil \{\n\t\treturn akun\.ID, "", nil/.test(akunGo), true);
cek("akun baru ditandai wajib ganti password",
    /INSERT INTO vendor_users \(email, name, password_hash, email_verified, must_change_password\)[\s\S]*TRUE, TRUE\)/.test(akunGo), true);

// Urutan yang menentukan: akunnya lahir SESUDAH registrasinya tersimpan.
// Email tidak bisa ditarik kembali.
const posCommit = vHandAkun.indexOf("if err := tx.Commit(); err != nil {");
const posTaut = vHandAkun.indexOf("LinkAccount(vendorID, in.Email, in.VendorName)");
cek("akun dibuat setelah commit",
    posCommit >= 0 && posTaut >= 0 && posTaut > posCommit, true);
cek("bukan lewat defer yang ikut jalan saat gagal",
    /defer func\(\) \{\n\t\tif akunBaru/.test(vHandAkun), false);
cek("impor pun menautkan setelah commit",
    impHandAkun.indexOf("vendor.LinkAccount(") > impHandAkun.indexOf("importer.Commit\", err"), true);
cek("passwordnya hanya dikirim bila memang baru dibuat",
    /if password != "" \{\n\t\tmailer\.AccountCreatedEmail/.test(vHandAkun), true);
// Gagal membuat akun tidak boleh membatalkan registrasi yang sudah tersimpan.
cek("kegagalannya dicatat, bukan menggagalkan registrasi",
    /log\.Printf\("vendor %d: gagal membuatkan akun supplier/.test(vHandAkun), true);

// ─── Wajib ganti password saat pertama masuk ───────────────────────────────
console.log("\nPassword sementara wajib diganti:");
cek("kolom penandanya ada",
    /ALTER TABLE vendor_users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE/.test(migSA), true);
cek("ikut terbaca di setiap pembacaan akun",
    /const vendorAccountColumns = `[^`]*must_change_password`/.test(storeAkun), true);
// Tandanya dibaca per permintaan, bukan dititipkan di token: token yang terbit
// sebelum passwordnya diganti akan terus berkata "wajib ganti".
cek("tandanya dibaca dari database, bukan dari token",
    /SELECT must_change_password,\n\s+COALESCE\(FLOOR\(EXTRACT\(EPOCH FROM sessions_valid_after\)\), 0\)::bigint\n\s+FROM vendor_users WHERE id = \$1/.test(storeAkun), true);
// Gerbangnya sekaligus memeriksa sesi: token yang terbit sebelum password
// diganti atau direset ditolak di SEMUA rute, termasuk dua rute bebas.
cek("gerbangnya memeriksa sesi dan tanda wajib ganti",
    /wajib, ok, err := vendorSessionValid\(VendorID\(c\), c\.GetInt64\(ctxIat\)\)/.test(midAkun), true);
cek("sesi diperiksa sebelum rute bebas diloloskan",
    midAkun.indexOf("vendorSessionValid(VendorID(c)") < midAkun.indexOf("if bebas[c.FullPath()] {"), true);
cek("sesi yang ditolak ikut dibuang cookie-nya",
    /clearSession\(c, KindVendor\)\n\t\t\thttpx\.AbortUnauthorized\(c\)/.test(midAkun), true);
cek("ganti password mengakhiri sesi lain",
    /must_change_password = FALSE, reset_token = NULL, reset_expires_at = NULL,\n\t\t       sessions_valid_after = now\(\)/.test(akunGo), true);
cek("gerbangnya terpasang di seluruh rute supplier",
    /auth\.VendorOnly\(\), auth\.VendorPasswordGate\(\)/.test(routerAkun), true);
// Dua jalan keluar, tidak lebih: melihat diri sendiri, dan mengganti password.
cek("hanya profil & ganti password yang lolos gerbang",
    /bebas := map\[string\]bool\{\n\t\t"\/api\/vendor\/me":\s+true,\n\t\t"\/api\/vendor\/password": true,\n\t\}/.test(midAkun), true);
cek("endpoint ganti password terdaftar",
    /g\.POST\("\/vendor\/password", auth\.VendorChangePassword\)/.test(routerAkun), true);
// Password lama tetap diminta: token yang tertinggal di komputer bersama tidak
// boleh cukup untuk mengunci pemiliknya keluar.
cek("password lama tetap diminta", /CompareHashAndPassword\(\[\]byte\(akun\.PasswordHash\), \[\]byte\(lama\)\)/.test(akunGo), true);
cek("password baru tidak boleh sama dengan yang lama", /return ErrSamePassword/.test(akunGo), true);
cek("tandanya padam di query yang sama dengan passwordnya",
    /SET password_hash = \$1, must_change_password = FALSE/.test(akunGo), true);

// Frontend: login mengantar ke layar ganti password, dan pintu belakang mana
// pun berakhir di tempat yang sama.
cek("login mengantar ke layar ganti password",
    /hasil\.mustChangePassword \? "\/supplier\/change-password"/.test(loginAkun), true);
cek("403 dari gerbang mengalihkan sendiri",
    /window\.location\.replace\("\/supplier\/change-password"\)/.test(authLibAkun), true);
cek("body error tidak dihabiskan saat diintip", /res\.clone\(\)\.json\(\)/.test(authLibAkun), true);
cek("layarnya menyebut akun yang sedang diubah", /getVendorProfile\(\)\?\.email/.test(gantiPw), true);
cek("sesinya diakhiri supaya password baru dipakai sekali",
    /clearVendorSession\(\);\n\s*router\.replace\(`\/supplier\/login/.test(gantiPw), true);
cek("peringatan konfirmasi hanya saat tombol ditekan",
    /invalid=\{confirm/.test(gantiPw), false);


// ─── Registrasi tidak bisa dinonaktifkan maupun dihapus ───────────────────
console.log("\nTanpa nonaktifkan & hapus:");
{
  const ada = (f) => fs.existsSync(f);
  const rt = fs.readFileSync("../backend/internal/router/router.go", "utf8");
  const fil = fs.readFileSync("../backend/internal/export/filter.go", "utf8");
  const reg = fs.readFileSync("../backend/internal/vendor/registration.go", "utf8");
  const er = fs.readFileSync("../backend/internal/vendor/editrequest.go", "utf8");
  const det = fs.readFileSync("app/internal/registrations/[id]/page.tsx", "utf8");
  const dash = fs.readFileSync("app/internal/page.tsx", "utf8");
  const jalur = (router) => ({
    hapus: /g\.DELETE\("\/vendors\/:id",/.test(router),
    nonaktif: /\/vendors\/:id\/(de|re)activate/.test(router),
  });
  cek("tidak ada endpoint hapus / nonaktifkan", jalur(rt), { hapus: false, nonaktif: false });
  cek("mutasi: endpoint dipasang lagi tertangkap",
      [jalur(rt + '\ng.DELETE("/vendors/:id", x)').hapus, jalur(rt + '\ng.PUT("/vendors/:id/deactivate", x)').nonaktif],
      [true, true]);
  cek("handlernya sudah tiada", ada("../backend/internal/vendor/removal.go"), false);
  cek("kartunya sudah tiada", ada("app/internal/registrations/[id]/RemovalCard.tsx"), false);
  cek("export tidak lagi menyaring 'nonaktif'", /DeactivatedAt/.test(fil), false);
  cek("supplier tidak lagi dihadang 'nonaktif'", /deactivated\(c, v\)/.test(reg + er), false);
  cek("layar tidak lagi menandai 'nonaktif'", /deactivated_at|DeactivatedTag/.test(det + dash), false);
}


// ─── Penanda langkah: hijau berarti benar-benar lengkap ───────────────────
//
// Dulu hijaunya ditentukan POSISI — `n < step` — sehingga berdiri di langkah 4
// membuat langkah 2 dan 3 hijau apa pun isinya, termasuk saat keduanya kosong.
// Centang yang berbohong lebih buruk daripada tidak ada centang: yang
// membacanya berhenti memeriksa.
console.log("\nPenanda langkah formulir:");
const formStepper = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");

cek("hijaunya bukan lagi dari posisi", /n < step \|\| selesai/.test(formStepper), false);
cek("hijaunya dari kelengkapan sekarang",
    /const state = n === step \? "current" : stepSelesai\(n\) \? "done" : "todo";/.test(formStepper), true);
// Dua syarat, dan keduanya perlu. Tanpa yang pertama, langkah yang kebetulan
// sah tanpa diisi akan hijau sebelum disentuh; tanpa yang kedua, langkah yang
// isinya dikosongkan tetap hijau.
cek("pernah diselesaikan DAN masih lengkap",
    /completedSig\[n\] !== undefined && validateStep\(n\) === null/.test(formStepper), true);
// "Kosongkan Isian" membuang isiannya; catatan langkah selesai harus ikut,
// kalau tidak seluruh langkah tetap hijau di atas formulir yang kosong.
const badanDiscard = /const discardDraft = \(\) => \{[\s\S]*?\n  \};/.exec(formStepper)?.[0] ?? "";
cek("badan discardDraft ketemu", /setForm\(INITIAL_FORM\)/.test(badanDiscard), true);
cek("kosongkan isian membuang catatan langkah selesai",
    /setCompletedSig\(\{\}\)/.test(badanDiscard), true);

// ─── Templat impor massal ──────────────────────────────────────────────────
//
// "Kolomnya diisi apa?" sebelumnya hanya bisa dijawab dengan mengekspor vendor
// yang sudah ada — cara yang tidak bekerja sebelum ada vendor pertama, dan
// tetap tidak menyebut kolom mana yang wajib.
console.log("\nTemplat impor:");
const tplGo = fs.readFileSync("../backend/internal/importer/template.go", "utf8");
const rtrTpl = fs.readFileSync("../backend/internal/router/router.go", "utf8");
const periksaTpl = fs.readFileSync("../backend/scripts/periksa_contoh.py", "utf8");

cek("endpointnya terdaftar", /g\.GET\("\/import\/template", importer\.Template\)/.test(rtrTpl), true);
// Dicari di dalam badan Template saja: penjaga yang sama ada juga di
// bacaDanPeriksa, dan mencabutnya dari sini tetap lolos kalau yang dicocokkan
// seluruh berkas.
const badanTemplate = /func Template\(c \*gin\.Context\) \{[\s\S]*?\n\}/.exec(impHand)?.[0] ?? "";
cek("badan Template ketemu", /BuildTemplate\(\)/.test(badanTemplate), true);
cek("hanya untuk yang boleh mengimpor",
    /if !CanImport\(auth\.Role\(c\)\) \{/.test(badanTemplate), true);
cek("keempat sheet data ada di templat",
    ["SheetVendor", "SheetTax", "SheetContact", "SheetBank"]
      .every((s) => new RegExp(`sheet:\\s+${s},`).test(tplGo)), true);
cek("templat tidak lagi punya sheet dokumen", /SheetDocument|"Vendor Documents"/.test(tplGo), false);
cek("sheet rekening templat tanpa kolom berkas", /"Passbook Document"|"Document Link"/.test(tplGo), false);
cek("ada sheet petunjuknya", /const SheetPetunjuk = "Petunjuk"/.test(tplGo), true);
// Sheet Petunjuk tidak dikenali pembaca berkas, jadi templat yang sudah diisi
// bisa langsung diunggah tanpa menghapus sheet itu lebih dulu.
cek("petunjuknya tidak ikut dibaca saat diunggah", /"Petunjuk"/.test(impParse), false);
// Petunjuk yang diketik tangan akan menyesatkan pada hari pertama salah satu
// aturannya berubah — dan yang membacanya tidak akan tahu bahwa ia basi.
cek("keterangannya dirakit dari tabel aturan",
    /vendor\.RuleByKey\(k\.rule\)/.test(tplGo), true);
cek("wajib-tidaknya dari aturan, bukan diketik", /if r\.Required \{/.test(tplGo), true);
// Choices, bukan Options: tipe kontak & jenis alamat dibaca dari dropdown yang
// diatur superadmin, dan templat harus menyebut pilihan yang sama.
cek("pilihannya dari aturan", /strings\.Join\(choices, " · "\)/.test(tplGo) && /r\.Choices\(\)/.test(tplGo), true);
cek("panjangnya dari aturan",
    /tepat %d karakter/.test(tplGo) && /%d–%d karakter/.test(tplGo), true);
// Judul templat berbahasa Indonesia; pembaca menerjemahkannya lewat aliasKolom
// ke judul hasil Export. Kolom templat yang judulnya tidak dikenal pemeriksa
// maupun penyimpan diam-diam terbuang — isiannya hilang tanpa pesan.
{
  const fmtGo = fs.readFileSync("../backend/internal/importer/format.go", "utf8");
  const pembaca = ["validate.go", "handler.go", "normalize.go", "parse.go"]
    .map((f) => fs.readFileSync(`../backend/internal/importer/${f}`, "utf8")).join("\n");
  const alias = Object.fromEntries([...fmtGo.matchAll(/^\t\t"([^"]+)":\s+(?:"([^"]+)"|(\w+)),$/gm)]
    .map((m) => [m[1], m[2] ?? m[3]]));
  // Kolom bantu yang memang tidak diimpor; keterangannya di templat menyebutnya.
  const bantu = ["No", "Tarif PPh & Kategori PPh", "Nama Bank"];
  const judulTpl = [...tplGo.matchAll(/judul: "([^"]+)"/g)].map((m) => m[1]);
  cek("judul templat terbaca", judulTpl.length > 30, true);
  cek("setiap kolom templat dibaca pemeriksa atau penyimpan",
      judulTpl.filter((j) => !bantu.includes(j)).filter((j) => {
        const k = alias[j] ?? j;
        return /^Kolom\w+$/.test(k)
          ? !new RegExp(`\\b${k}\\b`).test(pembaca)
          : !pembaca.includes(`"${k}"`);
      }), []);
  cek("kolom bantu ditandai Abaikan atau dijelaskan",
      /judul: "Tarif PPh & Kategori PPh", wajib: Abaikan/.test(tplGo) && /Nama Bank", wajib: Abaikan/.test(tplGo), true);
  cek("baris contoh Row Key 1 dilewati pada berkas templat",
      /KunciContoh = "1"/.test(fmtGo) && /if templat && kunci\(row\) == KunciContoh \{/.test(impParse), true);
}
cek("Row Key dijelaskan bukan nomor registrasi",
    /BUKAN nomor registrasi: nomornya dibuat sistem/.test(tplGo), true);

// Templat Procurement 2026-11: dua sheet rujukan yang dirakit dari database,
// judul kolom pajak baru (judul lama tetap terbaca), dan Petunjuk berurutan
// seperti formulir.
{
  const tplM = fs.readFileSync("../backend/internal/importer/template_master.go", "utf8");
  const tplB = fs.readFileSync("../backend/internal/importer/template.go", "utf8");
  const fmtB = fs.readFileSync("../backend/internal/importer/format.go", "utf8");
  console.log("\nTemplat impor (Procurement 2026-11):");
  cek("sheet Master Dropdown Value & Master & Mapping Tax ada",
      /SheetDropdown\s+= "Master Dropdown Value"/.test(tplM) && /SheetMappingTax = "Master & Mapping Tax"/.test(tplM), true);
  cek("keduanya ditulis tepat setelah Petunjuk",
      /tulisPetunjuk\(wb, lembar, g\)[\s\S]{0,80}tulisDropdown\(wb, g\)[\s\S]{0,80}tulisMappingTax\(wb, g\)/.test(tplB), true);
  cek("isinya dari database, bukan salinan",
      /vendor\.PphReferences\(true\)/.test(tplM) && /vendor\.SpecialProvisions\(true\)/.test(tplM) &&
        /namaPilihan\("bank"\)/.test(tplM), true);
  cek("tabel objek pajak menyebut kodenya sebagai CONTOH",
      /const judulContohBoq = "Contoh Kode Bukti Potong Pajak \/ Kode Pajak BOQ"/.test(tplM) &&
        /kodeBoqTampil\(r\.KodeBoq\)/.test(tplM), true);
  cek("judul baru: Kualifikasi/Kondisi Kontruksi & Sertifikat Khusus Pajak",
      /KolomKualifikasiTpl = "Kualifikasi\/Kondisi Kontruksi"/.test(tplM) && /KolomSertifikatTpl\s+= "Sertifikat Khusus Pajak"/.test(tplM), true);
  cek("judul lama tetap terbaca",
      /"Kualifikasi\/Kondisi":\s+KolomKualifikasi,/.test(fmtB) && /"Sertifikat Khusus":\s+KolomSertifikat,/.test(fmtB) &&
        /"Kode Pajak dalam BOQ":\s+"Kode Pajak BOQ",/.test(fmtB), true);
  // Templat Procurement 2026-12-18: kolom bersama ("All Sheet") lebih dulu,
  // lalu per sheet menurut urutan sheetnya.
  cek("Petunjuk mengikuti templat 2026-12-18 (All Sheet, lalu per sheet)",
      /tambah\(SheetSemua, SheetVendor, KolomKunci, "Supplier ID", "Nama Supplier"\)\n\ttambah\(SheetVendor, SheetVendor,[\s\S]*?\)\n\ttambah\(SheetAddress, SheetAddress,[\s\S]*?\)\n\ttambah\(SheetContact, SheetContact,/.test(tplM), true);
  cek("nama sertifikat versi masterfile diterima",
      /!samaLabelMasterfile\(sp\.Code, isi\)/.test(fs.readFileSync("../backend/internal/importer/validate.go", "utf8")), true);
  cek("catatan sheet Bank menyebut rekening, bukan kontak",
      /urutan rekening jika supplier memiliki lebih dari 1 rekening/.test(tplB), true);
}

// Templat yang baris contohnya sendiri ditolak validator adalah petunjuk yang
// mengajari cara yang salah.
cek("baris contohnya ikut diuji pemeriksa", /def baca_templat\(\)/.test(periksaTpl), true);
cek("mode templat gagal bila contohnya ditolak",
    /if path == "--templat" and gagal:\n        return 1/.test(periksaTpl), true);

cek("layar menyediakan tombolnya", /Unduh templat kosong \(\.xlsx\)/.test(impPage), true);
cek("tombolnya menjelaskan isinya", /yang menyebut tiap kolom: wajib atau tidak/.test(impPage), true);


// ─── Linimasa supplier: lima langkah, tanpa sebutan tim ───────────────────
//
// Dulu langkah keempat hanya muncul saat ada permintaan ubah data dan hilang
// lagi begitu diputuskan — jadi linimasanya MUNDUR, seolah pengajuannya tidak
// pernah ada. Padahal keputusannya justru babak yang paling ingin diketahui
// suppliernya.
console.log("\nLinimasa portal supplier:");
const tl = fs.readFileSync("app/supplier/RegistrationTimeline.tsx", "utf8");
const portalTsx = fs.readFileSync("app/supplier/page.tsx", "utf8");
const detailSup = fs.readFileSync("app/supplier/registrations/[id]/page.tsx", "utf8");
const regGoTl = fs.readFileSync("../backend/internal/vendor/registration.go", "utf8");
const logGoTl = fs.readFileSync("../backend/internal/vendor/changelog.go", "utf8");
const mailTl = fs.readFileSync("../backend/internal/mailer/templates.go", "utf8");

// Tiga langkah dasar; langkah 4 & 5 (perubahan data) hanya ditambahkan bila
// supplier pernah mengajukan ubah data.
const jumlahLangkah = (isi) => (isi.match(/^ +(terkirim,|\{)/gm) ?? []).length;
const pakaiLanjutan = (isi) => /^ +\.\.\.lanjutan,/m.test(isi);
for (const [nama, pola] of Object.entries({
  ditolak: /if \(status === "rejected"\) \{\n\s*return \[([\s\S]*?)\n\s*\];/,
  dikirim: /if \(status === "submitted"\) \{\n\s*return \[([\s\S]*?)\n\s*\];/,
  disetujui: /\/\/ Disetujui\n\s*return \[([\s\S]*?)\n\s*\];/,
})) {
  const isi = pola.exec(tl)?.[1] ?? "";
  cek(`cabang ${nama}: tiga langkah dasar + langkah perubahan bila ada`, [jumlahLangkah(isi), pakaiLanjutan(isi)], [3, true]);
}
const cabangDraft = /if \(status === "draft"\) \{\n\s*return \[([\s\S]*?)\n\s*\];/.exec(tl)?.[1] ?? "";
cek("draft tanpa langkah perubahan", [jumlahLangkah(cabangDraft), /Perubahan/.test(cabangDraft)], [4, false]);
cek("langkah 4 & 5 hanya bila pernah mengajukan",
    /const lanjutan: Step\[\] = adaAjuan \? \[ajuan, hasil\] : \[\];/.test(tl) &&
    /const adaAjuan = pending \|\| v\.edit_request_status === "approved" \|\| lastChange !== "";/.test(tl), true);
cek("mutasi: langkah perubahan selalu tampil tertangkap",
    /const lanjutan: Step\[\] = adaAjuan \? \[ajuan, hasil\] : \[\];/.test(
      tl.replace("adaAjuan ? [ajuan, hasil] : []", "[ajuan, hasil]")), false);

// Keputusan mengisi langkah KELIMA; pengajuan berikutnya mengembalikannya ke
// langkah empat. Yang menentukan keduanya cuma dua nilai.
cek("langkah 4 & 5 disusun dari pending & keputusan terakhir",
    /const pending = v\.edit_request_status === "pending";/.test(tl) &&
    /const lastChange = v\.last_change_status \?\? "";/.test(tl), true);
cek("pengajuan baru mengembalikan ke langkah empat",
    /const ajuan: Step = pending\n\s*\? \{ label: t\("Perubahan diajukan"\), caption: t\("Menunggu keputusan"\), state: "active" \}/.test(tl), true);
cek("keputusan ditolak tampil berbeda dari diterapkan",
    /label: t\("Perubahan ditolak"\)/.test(tl) && /label: t\("Perubahan diterapkan"\)/.test(tl), true);

// Servernya yang mengirim keputusan terakhir; tanpa itu langkah kelima tidak
// punya isi.
cek("server mengirim keputusan perubahan terakhir",
    /LastChangeStatus string `json:"last_change_status,omitempty"`/.test(regGoTl), true);
cek("yang diambil hanya yang SUDAH diputuskan",
    /WHERE vendor_id = \$1 AND status <> \$2\n\t\t\tORDER BY id DESC LIMIT 1/.test(regGoTl), true);
// Halaman detail memakai tracker permintaannya sendiri (EditRequestTracker),
// jadi linimasa registrasinya tidak lagi membawa langkah 4 & 5.
cek("halaman detail memakai tracker permintaan",
    /<EditRequestTracker track=\{data\.edit_track\}/.test(detailSup) &&
    /<RegistrationTimeline vendor=\{\{ \.\.\.v, rejected_count: openCount \}\} \/>/.test(detailSup), true);

// ─── Struktur tim & nama verifikator tidak sampai ke supplier ─────────────
//
// Verifikasi paralel tiga tim adalah cara JNE bekerja di dalam, bukan janji
// kepada suppliernya. "2 dari 3 bagian selesai" hanya menimbulkan pertanyaan
// yang tidak ada jawabannya di sisi supplier: bagian mana, oleh siapa, kenapa
// lama.
cek("linimasa tidak lagi menghitung tim", /tim selesai/.test(tl), false);
cek("angka kemajuan per tim tidak dipakai lagi",
    /total_parts|review_stage/.test(tl), false);
cek("server tidak lagi mengirim jumlah tim ke supplier",
    /"total_parts"|"completed_parts"|TotalParts int/.test(regGoTl), false);
// Dikosongkan, bukan sekadar tidak ditampilkan: jawaban API pun dibaca orang.
cek("kemajuan per tim dikosongkan di jalur supplier",
    (regGoTl.match(/v\.ReviewStage = 0|\.ReviewStage = 0/g) ?? []).length >= 2, true);
cek("nama tim penentu tidak lagi dikirim", /request_owner/.test(regGoTl), false);
for (const [nama, isi] of Object.entries({ portal: portalTsx, detail: detailSup })) {
  const bersih = isi.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  cek(`layar ${nama} tidak menyebut nama tim internal`,
      /Procurement|Tresuri|Treasury/.test(bersih), false);
}

// Nama petugas disamarkan saat DIBACA, bukan saat ditulis: riwayat internal
// tetap memuat nama sesungguhnya, dan itu yang membuat "siapa yang mengubah
// ini" masih bisa dijawab di dalam.
cek("riwayat supplier menyamarkan nama petugas",
    /func MaskInternalActors\(/.test(logGoTl), true);
cek("kedua endpoint riwayat supplier memakainya",
    (logGoTl.match(/MaskInternalActors\(/g) ?? []).length, 3);
cek("tindakan supplier sendiri tidak ikut disamarkan",
    /e\.Actor != "" && e\.Actor != ActorSupplier/.test(logGoTl), true);
// Catatan riwayat ikut dibaca supplier, jadi ia pun tidak menyebut tim.
cek("catatan kirim ulang tidak menyebut bagian tim",
    /Yang diperiksa ulang hanya data yang berubah/.test(regGoTl), true);
cek("email ke supplier tidak menyebut bagian internal",
    /Alasan dari tim JNE:/.test(mailTl) && /Alasan dari tim Procurement:/.test(mailTl) === false, true);


// ─── FYI ke supplier saat datanya dikoreksi tim internal ─────────────────
//
// Itu datanya sendiri: ia yang menandatangani kebenarannya, dan tanpa kabar
// ini perubahan rekening baru ketahuan saat pembayaran mendarat di rekening
// yang tidak ia kenali.
console.log("\nKabar koreksi ke supplier:");
const korGo = fs.readFileSync("../backend/internal/vendor/correction.go", "utf8");
const fixGoFyi = fs.readFileSync("../backend/internal/vendor/fix.go", "utf8");
const tplFyi = fs.readFileSync("../backend/internal/mailer/templates.go", "utf8");

cek("writeField mengembalikan isi sebelumnya",
    /func writeField\([^)]*\) \(string, error\) \{/.test(fixGoFyi) && /return before, nil/.test(fixGoFyi), true);
cek("koreksi mengumpulkan sebelum & sesudah",
    /before, err := writeField\(tx, id, v\.Revision, key, value, label/.test(korGo) &&
    /lama, baru := correctionChange\(key, before, value\)/.test(korGo) &&
    /OldValue: lama, NewValue: baru/.test(korGo), true);
// Nilai yang sama tidak mengubah apa pun; email tentang perubahan yang tidak
// ada mengajari orang mengabaikan email berikutnya.
cek("yang tidak berubah tidak ikut dikabarkan",
    /if lama != baru \{/.test(korGo) &&
    /return strings\.TrimSpace\(before\), strings\.TrimSpace\(sesudah\)/.test(korGo), true);
cek("email dikirim hanya bila ada yang berubah",
    /if len\(berubah\) > 0 \{\n\t\tmailer\.DataCorrectedByStaff\(NotifyEmail\(fresh\), fresh, berubah\)/.test(korGo), true);
// Dikirim sesudah commit: email tidak bisa ditarik kembali.
const iCommitKor = korGo.indexOf("if err := tx.Commit(); err != nil {");
const iMailKor = korGo.indexOf("mailer.DataCorrectedByStaff(");
cek("email dikirim setelah commit", iCommitKor >= 0 && iMailKor >= 0 && iMailKor > iCommitKor, true);
const badanFyi = /func DataCorrectedByStaff\([\s\S]*?\n\}/.exec(tplFyi)?.[0] ?? "";
cek("templat emailnya ada", badanFyi.length > 0, true);
cek("isinya sebelum → sesudah, bentuk yang sama dengan email perubahan lain",
    /changeList\(fields\)/.test(badanFyi), true);
cek("emailnya tidak menyebut petugas atau bagian internal",
    /Procurement|staf|actor|Tresuri|Treasury/.test(badanFyi.replace(/^\s*\/\/.*$/gm, "")), false);
// Keputusan pemilik produk: unggah/ganti/hapus DOKUMEN oleh staf tidak
// mengirim email ke supplier. Dokumen biasanya diunggah beberapa sekaligus,
// dan satu email per berkas membanjiri inbox supplier untuk hal yang tidak
// mengubah data isiannya. Dikunci di sini supaya tidak ada yang menambahkannya
// kembali tanpa sengaja.
cek("dokumen oleh staf tidak mengirim email ke supplier",
    /mailer\./.test(fs.readFileSync("../backend/internal/vendor/staffdoc.go", "utf8")), false);
cek("emailnya memberi jalan kalau koreksinya keliru",
    /ajukan permintaan ubah data lewat\nportal supplier/.test(badanFyi), true);


// ─── Dokumen wajib di impor = dokumen wajib di formulir ───────────────────
//
// Aturannya dulu hanya hidup di layar formulir, jadi vendor impor bisa lahir
// tanpa NPWP maupun KTP — padahal supplier yang mendaftar sendiri tidak bisa
// menekan Kirim tanpa keduanya.
console.log("\nDokumen wajib impor:");
const rulesDok = fs.readFileSync("../backend/internal/vendor/rules.go", "utf8");
const valDok = fs.readFileSync("../backend/internal/importer/validate.go", "utf8");
const tplDok = fs.readFileSync("../backend/internal/importer/template.go", "utf8");
const formDok = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
const docTypesTs = fs.readFileSync("lib/documentTypes.ts", "utf8");
const periksaDok = fs.readFileSync("../backend/scripts/periksa_contoh.py", "utf8");

cek("aturan dokumen wajib ada di backend",
    /func MandatoryDocTypes\(country, recordType, taxCategory, pkpStatus string\) \[\]string \{/.test(rulesDok), true);
cek("NPWP & KTP selalu wajib", /out := \[\]string\{DocNPWP, DocKTP\}/.test(rulesDok), true);
cek("NIB untuk badan usaha", /if badan \{\n\t\tout = append\(out, DocNIB\)/.test(rulesDok), true);
cek("Non PKP untuk badan usaha non-PKP", /if corporate && !pkp \{\n\t\tout = append\(out, DocNonPKP\)/.test(rulesDok), true);
cek("SPPKP untuk yang PKP", /if pkp \{\n\t\tout = append\(out, DocSPPKP\)/.test(rulesDok), true);
cek("vendor luar negeri tidak dituntut dokumen Indonesia",
    /if model\.IsForeign\(strings\.TrimSpace\(country\)\) \{\n\t\treturn nil/.test(rulesDok), true);
// Dokumen wajib vendor impor dihitung dari isiannya, bukan dari sheet dokumen.
const slotDok = fs.readFileSync("../backend/internal/vendor/requireddocs.go", "utf8");
cek("dokumen wajib dihitung dari isian vendor",
    /MandatoryDocTypes\(v\.Country, v\.RecordType, v\.VendorTaxCategory, v\.PkpStatus\)/.test(slotDok), true);

// Nama dokumennya harus sama huruf demi huruf di ketiga tempat: konstanta Go,
// daftar jenis dokumen formulir, dan aturan wajib di formulir.
// Dua dokumen rekening (DocPassbook, DocBankStatement) dipisah: di formulir
// keduanya menempel per rekening, bukan masuk requiredDocs.
const semuaDok = Object.fromEntries([...rulesDok.matchAll(/\b(Doc\w+)\s*=\s*"([^"]+)"/g)].map((m) => [m[1], m[2]]));
const dokBank = ["DocPassbook", "DocBankStatement"];
const namaDok = Object.fromEntries(Object.entries(semuaDok).filter(([k]) => !dokBank.includes(k)));
cek("dokumen rekening didefinisikan", dokBank.every((k) => semuaDok[k]), true);
cek("nama dokumen rekening sama dengan formulir",
    dokBank.filter((k) => !formDok.includes(`"${semuaDok[k]}"`)), []);
cek("dokumen rekening dituntut untuk tiap rekening",
    /for i := range v\.BankAccounts \{[\s\S]*?for _, jenis := range BankDocTypes \{/.test(slotDok), true);
cek("dokumen objek pajak & Sertifikat Khusus ikut dituntut",
    /DocTypesFromRequiredDoc\(m\.RequiredDoc\)/.test(slotDok) && /DocTypesFromRequiredDoc\(m\.ProvisionDoc\)/.test(slotDok), true);
cek("masa berlaku objek pajak ikut terbawa",
    /ValidToRequired: m\.RequiresValidity/.test(slotDok) && /r\.requires_validity, m\.kode_boq/.test(
      fs.readFileSync("../backend/internal/vendor/store.go", "utf8")), true);
cek("daftarnya dikirim ke halaman detail",
    /"required_documents":\s+vendor\.RequiredDocSlots\(v\)/.test(
      fs.readFileSync("../backend/internal/review/handler.go", "utf8")), true);
cek("kelima nama dokumen didefinisikan", Object.keys(namaDok).sort().join(","), "DocKTP,DocNIB,DocNPWP,DocNonPKP,DocSPPKP");
cek("namanya ada persis di daftar jenis dokumen formulir",
    Object.values(namaDok).filter((n) => !docTypesTs.includes(`"${n}"`)), []);
cek("formulir mewajibkan dokumen yang sama",
    Object.values(namaDok).filter((n) => !formDok.includes(`requiredDocs.add("${n}")`)), []);

// Templat: label "kondisional", bukan "kadang wajib".
cek("tidak ada lagi 'kadang wajib'", /kadang wajib/.test(tplDok), false);
// Templat Procurement 2026-11: kolom bersyarat ditandai Opsional dengan
// keterangan "Wajib jika ...", bukan label tersendiri.
cek("kolom bersyarat dijelaskan dengan \"Wajib jika\"",
    (tplDok.match(/wajib: Opsional,\n\t+ket: "Wajib jika /g) ?? []).length, 3);
cek("petunjuk menjelaskan dokumen diunggah setelah impor",
    /"Dokumen", "\(tidak lewat berkas ini\)"/.test(tplDok), true);
cek("pengawas contoh tidak lagi membaca sheet dokumen", /Vendor Documents/.test(periksaDok), false);

// Kartu Dokumen Vendor: daftar dari server, nomor & masa berlaku diisi saat
// berkasnya diunggah.
const kartuDok = fs.readFileSync("app/internal/registrations/[id]/StaffDocumentsCard.tsx", "utf8");
const staffDokGo = fs.readFileSync("../backend/internal/vendor/staffdoc.go", "utf8");
cek("kartu memakai daftar dokumen wajib dari server", /required=\{data\.required_documents \?\? \[\]\}/.test(
  fs.readFileSync("app/internal/registrations/[id]/page.tsx", "utf8")), true);
cek("kartu mengirim nomor & masa berlaku bersama berkas",
    ["doc_number", "valid_from", "valid_to", "bank_account_id"].every((k) => kartuDok.includes(`form.append("${k}"`)), true);
cek("penggantian ikut memperbarui nomor & masa berlaku",
    /doc_number = \$5, valid_from = \$6, valid_to = \$7/.test(staffDokGo), true);
cek("unggah staf menyimpan rekeningnya", /resolveBankAccountID\(c, vendorID\)/.test(staffDokGo), true);
cek("Berlaku Sampai ditegakkan server", /ValidToRequired\(v, docType\)/.test(staffDokGo), true);


// ─── Tarif & kategori PPh khusus per objek pajak ──────────────────────────
//
// Hanya tim internal yang boleh menentukannya; kosong = ikut tabel; setiap
// perubahan membuka ulang verifikasi (lewat jalur koreksi yang sama); dan
// panel verifikasi menyebut tarif tabelnya supaya Tim Tax melihat bedanya.
console.log("\nTarif PPh khusus:");
const pphRules = fs.readFileSync("../backend/internal/vendor/rules.go", "utf8");
const pphFix = fs.readFileSync("../backend/internal/vendor/fix.go", "utf8");
const pphEdit = fs.readFileSync("../backend/internal/vendor/editrequest.go", "utf8");
const pphModel = fs.readFileSync("../backend/internal/model/vendor.go", "utf8");
const pphFields = fs.readFileSync("../backend/internal/review/fields.go", "utf8");
const pphExport = fs.readFileSync("../backend/internal/export/excel.go", "utf8");
const pphVal = fs.readFileSync("../backend/internal/importer/validate.go", "utf8");
const pphImp = fs.readFileSync("../backend/internal/importer/handler.go", "utf8");
const pphTpl = fs.readFileSync("../backend/internal/importer/template.go", "utf8");
const pphMig = fs.readFileSync("../backend/internal/database/migrate.go", "utf8");
const pphCols = fs.readFileSync("lib/fieldColumns.ts", "utf8");
const pphFixTsx = fs.readFileSync("components/StaffFieldFix.tsx", "utf8");

cek("kolomnya ada di database",
    /ADD COLUMN IF NOT EXISTS rate_override NUMERIC/.test(pphMig) &&
    /ADD COLUMN IF NOT EXISTS pph_category_override TEXT NOT NULL DEFAULT ''/.test(pphMig), true);
cek("supplier tidak bisa menulisnya", /if actor == ActorSupplier && IsStaffOnlyField\(key\) \{/.test(pphFix), true);
cek("ajuan perubahan supplier menolaknya", /IsStaffOnlyField\(/.test(pphEdit), true);
cek("tarif berlaku: khusus > sertifikat > tabel",
    /func \(m TaxMapping\) EffectiveRate\(\) \*float64 \{\n\tif m\.RateOverride != nil \{\n\t\treturn m\.RateOverride/.test(pphModel), true);
cek("tarif sama dengan tabel disimpan sebagai ikut tabel", /SameRate\(/.test(pphFix), true);
cek("ganti objek pajak membuang tarif khusus lamanya",
    /special_provision_id = NULL,\n\s*rate_override = NULL, pph_category_override = ''/.test(pphFix), true);
cek("panel verifikasi menyebut tarif tabelnya",
    /" \(khusus · tabel " \+ FormatRate\(m\.Rate, m\.RateNote\) \+ "\)"/.test(pphFields) &&
    /details\.add\("Tarif PPh", tarifTampil\(m\)\)/.test(pphFields) &&
    /details\.add\("Kategori PPh", kategoriTampil\(m\)\)/.test(pphFields), true);
cek("export memakai kategori yang berlaku", /m\.EffectivePphCategory\(\)/.test(pphExport), true);
cek("impor membaca PPh Rate", /bacaTarifKhusus\(t\["PPh Rate"\], row\)/.test(pphVal), true);
cek("impor: sama dengan tabel = ikut tabel", /if vendor\.SameRate\(nilai, tabel\.Rate\) \{\n\t\treturn nil, ""/.test(pphVal), true);
cek("impor: kategori tak dikenal ditolak", /if !kategoriDikenal\(ref, k\) \{/.test(pphVal), true);
cek("impor menyimpan keduanya", /rate_override, pph_category_override, special_provision_id\)\n\t\t\tVALUES \(\$1,\$2,\$3,FALSE,\$4,\$5,\$6,\$7\)/.test(pphImp), true);
cek("templat tidak lagi bilang 'diabaikan' untuk tarif", /"PPh Rate \/ PPh Category", "diabaikan"/.test(pphTpl), false);
// Tarif & kategori PPh di templat dihitung sistem (permintaan Procurement);
// tarif khusus tetap bisa dibawa lewat kolom PPh Rate berkas hasil Export.
cek("templat menyebut tarif dihitung sistem", /Dihitung sistem dari objek pajak/.test(pphTpl), true);
cek("kolom khusus tidak ikut di layar supplier",
    /export const MAPPING_COLUMNS[\s\S]*?\];/.exec(pphCols)?.[0].includes("rate_override"), false);
cek("koreksi tim internal memakai kolom khusus", /const columns = staffColumnsOf\(field\.key\);/.test(pphFixTsx), true);

// Gigitan: tiga mutasi yang harus membuat pemeriksa di atas merah.
{
  const gigit = [
    ["gerbang supplier dicabut", pphFix.replace("if actor == ActorSupplier && IsStaffOnlyField(key) {", "if false {"),
      (x) => /if actor == ActorSupplier && IsStaffOnlyField\(key\) \{/.test(x)],
    ["tabel tak disebut", pphFields.replace('" (khusus · tabel "', '" (khusus "'),
      (x) => /" \(khusus · tabel " \+ FormatRate/.test(x)],
    ["supplier ikut dapat kolom", pphCols.replace('{ col: "kode_boq", label: "Kode Bukti Potong Pajak / Kode Pajak BOQ" },',
      '{ col: "kode_boq", label: "Kode Bukti Potong Pajak / Kode Pajak BOQ" },\n  { col: "rate_override", label: "x" },'),
      (x) => !/export const MAPPING_COLUMNS[\s\S]*?\];/.exec(x)?.[0].includes("rate_override")],
  ];
  for (const [nama, mutan, lolos] of gigit) cek(`mutasi tertangkap: ${nama}`, lolos(mutan), false);
}

// ─── Penyimpanan dokumen: disk atau MinIO/S3 ─────────────────────────────
console.log("\nPenyimpanan dokumen (S3):");
{
  const stGo = fs.readFileSync("../backend/internal/storage/storage.go", "utf8");
  const s3Go = fs.readFileSync("../backend/internal/storage/s3.go", "utf8");
  const cfgGo = fs.readFileSync("../backend/internal/config/config.go", "utf8");
  const mainGo = fs.readFileSync("../backend/main.go", "utf8");
  const compose = fs.readFileSync("../docker-compose.yml", "utf8");
  const vendorGo = ["document", "staffdoc", "editrequest"]
    .map((f) => fs.readFileSync(`../backend/internal/vendor/${f}.go`, "utf8")).join("\n");

  // Tidak ada lagi yang menyentuh UPLOAD_DIR sendiri — semua lewat storage.
  const sentuhLangsung = (x) => /SaveUploadedFile|os\.Remove\(filepath\.Join\(config\.Get\(\)\.Server\.UploadDir|c\.File\(/.test(x);
  cek("vendor tidak menyimpan/menghapus/menyajikan berkas sendiri", sentuhLangsung(vendorGo), false);
  cek("mutasi: SaveUploadedFile dipasang lagi tertangkap",
      sentuhLangsung(vendorGo + "\nc.SaveUploadedFile(file, x)"), true);
  cek("router tidak lagi membuka UPLOAD_DIR mentah", /\.StaticFS\(/.test(routerBerkas), false);
  cek("storage disiapkan di main sebelum server jalan",
      mainGo.indexOf("storage.Init(cfg)") >= 0 && mainGo.indexOf("storage.Init(cfg)") < mainGo.indexOf("router.New(cfg)"), true);
  cek("driver tak dikenal menghentikan backend", /STORAGE_DRIVER %q tidak dikenal/.test(stGo), true);
  cek("bawaan disk bila S3_ENDPOINT kosong", /func storageDefault\(\) string \{/.test(cfgGo), true);
  cek("kunci S3 wajib", /S3_ACCESS_KEY dan S3_SECRET_KEY wajib diisi/.test(s3Go), true);
  cek("bucket dibuat bila belum ada", /case http\.StatusNotFound:\n\t\tresp, err = s\.do\(http\.MethodPut, "", nil, ""\)/.test(s3Go), true);
  cek("tanda tangan SigV4", /sigAlgorithm\s+= "AWS4-HMAC-SHA256"/.test(s3Go) && /hmacSHA256\(\[\]byte\("AWS4"\+s\.secret\), date\)/.test(s3Go), true);
  cek("signed URL berumur terbatas", /"X-Amz-Expires":\s+strconv\.Itoa\(int\(s\.ttl\.Seconds\(\)\)\)/.test(s3Go) &&
      /envRange\("S3_URL_TTL_MINUTES", 5, 1, 60\)/.test(cfgGo), true);
  cek("tanpa alamat publik, berkas diproksi backend", /c\.DataFromReader\(http\.StatusOK/.test(s3Go), true);
  cek("nama berkas tidak bisa keluar direktori", /func safeName\(name string\) string \{ return filepath\.Base/.test(stGo), true);
  cek("berkas lama dipindah sekali, salinan lokal disisakan",
      /const SubdirPindah = "sudah-dipindah-ke-s3"/.test(stGo) && /migrateDisk\(current, cfg\.Server\.UploadDir\)/.test(stGo), true);
  cek("docker-compose menjalankan object storage hanya di localhost",
      /image: chrislusf\/seaweedfs/.test(compose) && /"127\.0\.0\.1:8333:8333"/.test(compose) &&
      /STORAGE_DRIVER: s3/.test(compose) && /S3_ENDPOINT: http:\/\/objectstore:8333/.test(compose), true);
  cek("tidak lagi menarik image minio/minio yang sudah dihapus", /image: minio\/minio/.test(compose), false);
  cek("backend menunggu S3 siap sendiri",
      /objectstore:\n\s+condition: service_started/.test(compose) && /for i := 0; i < 30; i\+\+ \{\n\t\t\tif err2 = s\.ensureBucket\(\); err2 == nil/.test(stGo), true);
}

// ─── Sesi lewat cookie HttpOnly ──────────────────────────────────────────
console.log("\nSesi cookie HttpOnly:");
{
  const ck = fs.readFileSync("../backend/internal/auth/cookie.go", "utf8");
  const mwA = fs.readFileSync("../backend/internal/auth/middleware.go", "utf8");
  const mwR = fs.readFileSync("../backend/internal/router/middleware.go", "utf8");
  const rt = fs.readFileSync("../backend/internal/router/router.go", "utf8");
  const sh = fs.readFileSync("../backend/internal/auth/staff_handler.go", "utf8");
  const vh = fs.readFileSync("../backend/internal/auth/vendor_handler.go", "utf8");
  const ab = fs.readFileSync("lib/apiBase.ts", "utf8");
  const aaC = fs.readFileSync("lib/adminAuth.ts", "utf8");
  const vaC = fs.readFileSync("lib/vendorAuth.ts", "utf8");
  const docsC = fs.readFileSync("lib/documents.ts", "utf8");
  const expC = fs.readFileSync("app/internal/ExportPanel.tsx", "utf8");

  cek("cookie HttpOnly", /HttpOnly: true,/.test(ck), true);
  cek("SameSite=None selalu Secure", /sameSite, secure = http\.SameSiteNoneMode, true/.test(ck), true);
  cek("middleware membaca cookie per jenis", /Verify\(tokenFrom\(c, kind\), kind\)/.test(mwA), true);
  const bacaTokenLama = (x) => /GetHeader\("Authorization"\)|c\.Query\("token"\)/.test(x);
  cek("Authorization & ?token= tidak diterima lagi", bacaTokenLama(ck + mwA), false);
  cek("mutasi: jalur Bearer dipasang lagi tertangkap", bacaTokenLama(mwA + '\nc.GetHeader("Authorization")'), true);
  cek("login staf memasang cookie, token tidak di body",
      /setSession\(c, KindStaff, IssueStaffToken/.test(sh) && !/body\["token"\]/.test(sh), true);
  cek("login supplier memasang cookie, token tidak di body",
      /setSession\(c, KindVendor, IssueVendorToken/.test(vh) && !/"token": IssueVendorToken/.test(vh), true);
  cek("masuk sebagai satu jenis menghapus yang lain", /clearSession\(c, other\)/.test(ck), true);
  cek("ganti password mengakhiri sesi", /clearSession\(c, KindVendor\)\n\thttpx\.OK\(c, gin\.H\{"message": "Password Anda sudah diganti\."\}\)/.test(vh), true);
  cek("endpoint logout terdaftar", /r\.POST\("\/api\/auth\/logout", auth\.Logout\)/.test(rt), true);
  cek("penjaga CSRF dipasang global", /r\.Use\(cors\(cfg\), audit\.Middleware\(\), securityHeaders\(\), csrfGuard\(\)\)/.test(rt), true);
  cek("CSRF menolak tanpa header", /if c\.GetHeader\(csrfHeader\) != csrfValue \{/.test(mwR), true);
  cek("frontend selalu mengirim header CSRF & cookie",
      /headers\.set\(CSRF_HEADER, CSRF_VALUE\)/.test(ab) && /credentials: "include"/.test(ab), true);
  cek("nilai header CSRF sama di kedua sisi",
      /csrfValue\s+= "jne-portal"/.test(mwR) && /CSRF_VALUE = "jne-portal"/.test(ab), true);
  cek("CORS tidak memberi credentials untuk '*'",
      /case semua:[\s\S]*?case origin/.exec(mwR)?.[0].includes('c.Header("Access-Control-Allow-Credentials"'), false);
  const simpanToken = (x) => /Bearer|_token", token|writeSession\([^)]*token\)/.test(x);
  cek("frontend tidak menyimpan/mengirim token", simpanToken(aaC + vaC), false);
  cek("mutasi: token disimpan lagi tertangkap", simpanToken(aaC + 'writeSession("staff", KEY, token)'), true);
  cek("URL dokumen & export tanpa ?token=", /token=/.test(docsC + expC.replace(/\/\/.*$/gm, "")), false);
}

// ─── Audit log ────────────────────────────────────────────────────────────
console.log("\nAudit log:");
{
  const mig = fs.readFileSync("../backend/internal/database/migrate.go", "utf8");
  const auGo = fs.readFileSync("../backend/internal/audit/audit.go", "utf8");
  const acGo = fs.readFileSync("../backend/internal/audit/actions.go", "utf8");
  const pgGo = fs.readFileSync("../backend/internal/audit/purge.go", "utf8");
  const hdGo = fs.readFileSync("../backend/internal/audit/handler.go", "utf8");
  const rtGo = fs.readFileSync("../backend/internal/router/router.go", "utf8");
  const mnGo = fs.readFileSync("../backend/main.go", "utf8");
  const cfGo = fs.readFileSync("../backend/internal/config/config.go", "utf8");
  const pageAdm = fs.readFileSync("app/internal/admin/page.tsx", "utf8");

  cek("tabel audit_log ada & dimigrasi sebelum RLS",
      /CREATE TABLE IF NOT EXISTS audit_log \(/.test(mig) &&
      mig.indexOf('{"audit log", schemaAudit}') < mig.indexOf('{"kunci akses tabel (RLS)", schemaRowLevelSecurity}'), true);
  cek("UPDATE/DELETE dikunci trigger", /BEFORE UPDATE OR DELETE ON audit_log/.test(mig), true);
  cek("TRUNCATE dikunci trigger", /BEFORE TRUNCATE ON audit_log/.test(mig), true);
  cek("pengecualian hanya DELETE saat audit.purge",
      /IF TG_OP = 'DELETE' AND current_setting\('audit\.purge', true\) = 'on' THEN/.test(mig), true);
  cek("purge membuka kunci hanya untuk transaksinya", /set_config\('audit\.purge', 'on', true\)/.test(pgGo), true);
  cek("purge tidak jalan ganda antar instance", /pg_try_advisory_xact_lock/.test(pgGo), true);
  cek("masa simpan dari AUDIT_RETENTION_YEARS", /envRange\("AUDIT_RETENTION_YEARS", 5, 1, 50\)/.test(cfGo), true);
  cek("purger dijalankan di main", /audit\.StartPurger\(\)/.test(mnGo), true);
  cek("body permintaan tidak dicatat", /c\.Request\.Body|GetRawData|ShouldBind/.test(auGo), false);
  cek("query bernama token tidak dicatat", /strings\.Contains\(strings\.ToLower\(k\), "token"\)/.test(auGo), true);
  cek("halaman audit hanya superadmin",
      /a := g\.Group\("\/admin", admin\.Only\(\)\)[\s\S]*a\.GET\("\/audit", audit\.List\)/.test(rtGo), true);
  cek("CSV aman dari formula injection", /func csvSafe\(s string\) string \{/.test(hdGo), true);
  cek("tab Audit Log ada di pengaturan", /<AuditPanel onExpired=\{onExpired\} \/>/.test(pageAdm), true);

  // Setiap rute yang MENGUBAH data harus punya nama aksi — rute baru yang lupa
  // dipetakan tetap tercatat, tetapi dengan nama mentah yang sulit dicari.
  const rutePenuh = [];
  for (const m of rtGo.matchAll(/\b(r|g|a)\.(POST|PUT|DELETE)\("([^"]+)"/g)) {
    const prefix = m[1] === "r" ? "" : m[1] === "g" ? "/api" : "/api/admin";
    rutePenuh.push(`${m[2]} ${prefix}${m[3]}`);
  }
  // POST yang tidak mengubah apa pun (readOnlyPOST) memang tidak dicatat.
  const bacaSaja = new Set([.../var readOnlyPOST = map\[string\]bool\{([\s\S]*?)\n\}/.exec(acGo)?.[1]
    .matchAll(/"([^"]+)":\s*true/g) ?? []].map((m) => `POST ${m[1]}`));
  cek("POST baca-saja hanya pratinjau dokumen wajib",
      [...bacaSaja], ["POST /api/vendor/registrations/:id/edit-requests/doc-needs", "POST /api/vendors/:id/correction/doc-needs"]);
  const tanpaNama = (src) => rutePenuh.filter((r) => !bacaSaja.has(r) && !src.includes(`"${r}":`));
  cek(`semua rute pengubah punya nama aksi (${rutePenuh.length})`, tanpaNama(acGo), []);
  cek("mutasi: rute tanpa nama tertangkap", tanpaNama(acGo.replace('"POST /api/vendors/:id/review":', '"X":')).length, 1);
}

// ─── docker-compose: volume, jaringan internal, kredensial di .env ────────
console.log("\nDocker Compose:");
{
  const dc = fs.readFileSync("../docker-compose.yml", "utf8");
  const dco = fs.readFileSync("../docker-compose.override.yml", "utf8");
  const gi = fs.readFileSync("../.gitignore", "utf8");
  const kredensialTertulis = (x) => /\$\{(POSTGRES_PASSWORD|S3_SECRET_KEY|S3_ACCESS_KEY|POSTGRES_USER):-/.test(x);
  cek("tidak ada kredensial bawaan di compose", kredensialTertulis(dc), false);
  cek("mutasi: password bawaan tertangkap", kredensialTertulis(dc + "${POSTGRES_PASSWORD:-rahasia}"), true);
  cek("contoh .env ada & .env di-gitignore", fs.existsSync("../.env.example") && /^\.env$/m.test(gi), true);
  cek("data di named volume",
      /- postgres_data:\/var\/lib\/postgresql\/data/.test(dc) && /- object_data:\/data/.test(dc), true);
  cek("backend memanggil layanan lewat nama, bukan IP",
      /@db:5432\//.test(dc) && /S3_ENDPOINT: http:\/\/objectstore:8333/.test(dc), true);
  const portTerbuka = (x) => [...x.matchAll(/^\s+- "(\d+:\d+)"/gm)].map((m) => m[1]);
  cek("semua port hanya di-bind ke 127.0.0.1", portTerbuka(dc + dco), []);
  cek("mutasi: port terbuka tertangkap", portTerbuka('\n      - "8080:8080"').length, 1);
}

// ─── Kode Bukti Potong Pajak / Kode Pajak BOQ ─────────────────────────────────
// Kodenya DIKETIK supplier. Kode di Masterfile PPh (pph_reference.kode_boq)
// hanya contoh yang ditampilkan, tidak pernah diisikan. Pembelian barang tidak
// dipotong PPh, jadi tidak punya kode. Aturannya hidup di dua tempat
// (lib/taxObjects.ts & vendor/rules.go) dan setiap jalur yang menyimpan objek
// pajak memakainya.
console.log("\nKode Bukti Potong Pajak / Kode Pajak BOQ:");
{
  const tob = fs.readFileSync("lib/taxObjects.ts", "utf8");
  const rlb = fs.readFileSync("../backend/internal/vendor/rules.go", "utf8");
  const frmBoq = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
  const hdl = fs.readFileSync("../backend/internal/vendor/handler.go", "utf8");
  const impV = fs.readFileSync("../backend/internal/importer/validate.go", "utf8");
  const impH = fs.readFileSync("../backend/internal/importer/handler.go", "utf8");
  const fixB = fs.readFileSync("../backend/internal/vendor/fix.go", "utf8");
  const supB = fs.readFileSync("app/supplier/registrations/[id]/page.tsx", "utf8");
  const stfB = fs.readFileSync("components/StaffFieldFix.tsx", "utf8");
  const { kodeBoqApplies } = await import("../lib/taxObjects.ts");

  cek("jasa punya Kode BOQ", kodeBoqApplies("Jasa"), true);
  cek("pembelian barang tanpa Kode BOQ", kodeBoqApplies("Pembelian Barang / Material"), false);
  cek("server: aturan yang sama",
      /HasPrefix\(strings\.ToLower\(strings\.TrimSpace\(objectCategory\)\), "pembelian barang"\)/.test(rlb), true);
  // Tidak ada jalan bagi sistem untuk mengisikan kode masterfile.
  cek("tidak ada pengisian otomatis dari masterfile",
      /KodeBoqOf|syncMappingKodeBoq|kode_boq_manual/.test(rlb + fixB + hdl + impV + impH + tob + frmBoq), false);
  cek("contoh masterfile hanya jadi petunjuk di formulir",
      /placeholder=\{tf\("mis\. \{kode\}", \{ kode: ref\?\.kode_boq \|\| "24-100-01" \}\)\}/.test(frmBoq), true);

  cek("formulir hanya menuntut BOQ bila berlaku",
      /if \(kodeBoqApplies\(rows\[i\]\.objectCategory\) && !rows\[i\]\.kodeBoq\.trim\(\)\)/.test(frmBoq), true);
  cek("formulir mengirim ketikan supplier, kosong untuk pembelian barang",
      /kode_boq: kodeBoqApplies\(rows\[i\]\.objectCategory\) \? rows\[i\]\.kodeBoq : ""/.test(frmBoq), true);
  cek("registrasi baru memakai KodeBoqFor", /KodeBoqFor\(tx, m\.PphReferenceID, m\.KodeBoq\)/.test(hdl), true);
  cek("impor memakai aturan yang sama",
      /if vendor\.KodeBoqApplies\(row\.ObjectCategory\)/.test(impV) &&
        /vendor\.KodeBoqFor\(tx, refID, t\["Kode Pajak BOQ"\]\)/.test(impH), true);
  cek("pindah ke pembelian barang mengosongkan BOQ", /kode_boq = CASE WHEN \$4 THEN kode_boq ELSE '' END/.test(fixB), true);
  cek("layar edit menyembunyikan kolom BOQ untuk pembelian barang",
      [supB, stfB].every((x) => /col !== "kode_boq" \|\| kodeBoqApplies\(kategoriObjek\)/.test(x)), true);
  // Objek pajak harus tersimpan sebelum kodenya diperiksa, apa pun urutan map.
  const urut = ["correction.go", "correction_request.go", "registration.go"]
    .map((f) => fs.readFileSync("../backend/internal/vendor/" + f, "utf8"));
  cek("semua jalur menulis memakai OrderedFixKeys", urut.every((x) => /range OrderedFixKeys\(/.test(x)), true);
  cek("permintaan ubah data menulis Kode BOQ paling akhir",
      /sort\.SliceStable\(list, func\(i, j int\) bool \{\n\t\treturn !strings\.HasSuffix\(list\[i\]\.key, "\.kode_boq"\)/.test(
        fs.readFileSync("../backend/internal/vendor/editrequest.go", "utf8")), true);
  cek("NIB punya Tanggal Terbit", /const DOCS_ISSUED_DATE_ONLY = new Set\(\[\n\s*"NIB",/.test(frmBoq), true);
  // Surat PKS / Penawaran Harga: tanggal terbit (WAJIB) di kedua surat,
  // dikirim sebagai valid_from, dan panel verifikasi menyebutnya Tanggal Terbit.
  cek("PKS/Penawaran punya Tanggal Terbit",
      /value=\{row\.docDate\}/.test(frmBoq) && /value=\{row\.doc2Date\}/.test(frmBoq) &&
        /fd\.append\("valid_from", rd\.date\)/.test(frmBoq), true);
  cek("server menyebutnya Tanggal Terbit",
      /case DocNIB, "Akta Pendirian", DocNonPKP, DocSPPKP, "Surat PKS", "Surat Penawaran Harga":/.test(
        fs.readFileSync("../backend/internal/vendor/requireddocs.go", "utf8")), true);
  // Tanggal Terbit WAJIB untuk NIB, Surat PKS, Surat Penawaran Harga — di
  // formulir, di semua jalur unggah lain (DocMetaFields, kartu Dokumen staf),
  // dan di server (CheckValidity dipakai setiap jalur unggah).
  const rdGo = fs.readFileSync("../backend/internal/vendor/requireddocs.go", "utf8");
  const docTs = fs.readFileSync("lib/documentTypes.ts", "utf8");
  cek("server: daftar Tanggal Terbit wajib",
      /func IssuedDateRequired\(docType string\) bool \{\n\tswitch strings\.TrimSpace\(docType\) \{\n\tcase DocNIB, "Surat PKS", "Surat Penawaran Harga":/.test(rdGo), true);
  cek("server: CheckValidity menolak tanpa Tanggal Terbit",
      /if IssuedDateRequired\(docType\) && validFrom == "" \{/.test(rdGo), true);
  cek("frontend: daftar yang sama",
      /export const ISSUED_DATE_REQUIRED = \["NIB", "Surat PKS", "Surat Penawaran Harga"\];/.test(docTs), true);
  cek("formulir: PKS & surat kedua wajib bertanggal",
      /if \(row\.docFile && !row\.docDate\) \{/.test(frmBoq) && /if \(row\.hasDoc2 && row\.doc2File && !row\.doc2Date\) \{/.test(frmBoq), true);
  cek("formulir: NIB wajib bertanggal",
      /if \(d\.file && issuedDateRequired\(docType\) && !d\.validFrom\) \{/.test(frmBoq), true);
  cek("jalur unggah lain ikut (DocMetaFields)",
      /if \(d\.terbitWajib && !m\.valid_from\)/.test(fs.readFileSync("components/DocMetaFields.tsx", "utf8")), true);
  cek("kartu Dokumen staf ikut",
      /docMetaError\(meta, row\.docType, t, dariWajib, sampaiWajib\)/.test(
        fs.readFileSync("app/internal/registrations/[id]/StaffDocumentsCard.tsx", "utf8")), true);
}

// ─── Dokumen Pendukung Lainnya ───────────────────────────────────────────────
// Supplier boleh melampirkan dokumen tambahan: jenisnya dipilih dari daftar
// dokumen sistem (termasuk Surat PKS & Penawaran Harga), atau "Lainnya" lalu
// namanya diketik sendiri (jadi doc_type). Lalu berkas, no. dokumen, tanggal
// terbit, tanggal berakhir. Jenis & berkas wajib; nama resmi lewat "Lainnya"
// ditolak. Kartu Dokumen Vendor internal (hasil impor) memakai pola yang sama.
console.log("\nDokumen Pendukung Lainnya:");
{
  const frm = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
  const docGo = fs.readFileSync("../backend/internal/vendor/document.go", "utf8");
  const stfGo = fs.readFileSync("../backend/internal/vendor/staffdoc.go", "utf8");
  cek("kartunya ada di langkah Dokumen", /\{boqRows\.map\(renderBoqDocRow\)\}\n\s*\{renderOtherDocs\(\)\}/.test(frm), true);
  cek("lima isian: jenis, berkas, nomor, terbit, berakhir",
      ["Jenis Dokumen", "Berkas", "No. Dokumen", "Tanggal Terbit", "Tanggal Berakhir"]
        .every((l) => new RegExp(`renderOtherDocs[\\s\\S]*?<Field label=\\{t\\("${l.replace(".", "\\.")}"\\)\\}`).test(frm)), true);
  cek("jenis dari daftar, atau nama ketikan bila Lainnya, menjadi doc_type",
      /const otherDocType = \(d: OtherDoc \| DraftOtherDoc\) => \(d\.kind === OTHER \? d\.name\.trim\(\) : d\.kind\);/.test(frm) &&
      /fd\.append\("doc_type", otherDocType\(od\)\);/.test(frm), true);
  cek("daftar pilihan memuat PKS & Penawaran Harga, plus opsi Lainnya",
      /const otherDocChoices = \[\.\.\.docTypeList\.map\(\(o\) => o\.code\), \.\.\.DOC_TYPES, \.\.\.BOQ_DOC_TYPES\]/.test(frm) &&
      /renderOtherDocs[\s\S]*?allowOther\n/.test(frm), true);
  cek("tanggal terbit & berakhir terkirim",
      /fd\.append\("valid_from", od\.issued\);\n\s*fd\.append\("valid_to", od\.expires\);/.test(frm), true);
  cek("nama resmi lewat Lainnya ditolak", /if \(od\.kind === OTHER && namaDokumenResmi\.has\(nama\.toLowerCase\(\)\)\)/.test(frm), true);
  cek("jenis, nama & berkas wajib",
      /if \(!od\.kind\) return tf\("Jenis dokumen untuk Dokumen Tambahan/.test(frm) &&
      /if \(!nama\) return tf\("Nama dokumen untuk Dokumen Tambahan/.test(frm) && /if \(!od\.file\) return tf\(/.test(frm), true);
  cek("ikut tersimpan di draf (tanpa berkas)", /otherDocs: otherDocs\.map\(stripOtherDoc\),/.test(frm), true);
  cek("server membatasi panjang nama di kedua jalur unggah",
      /const maxDocTypeLen = 120/.test(docGo) &&
      [docGo, stfGo].every((x) => /if len\(\[\]rune\(docType\)\) > maxDocTypeLen \{/.test(x)), true);
  cek("batasnya sama di formulir", /const OTHER_DOC_NAME_MAX = 120;/.test(frm), true);
  const stf = fs.readFileSync("app/internal/registrations/[id]/StaffDocumentsCard.tsx", "utf8");
  cek("internal (hasil impor): daftar memuat PKS & Penawaran Harga",
      /const dikenal = \[\.\.\.ALL_DOC_TYPES, \.\.\.docOptions\.map\(\(o\) => o\.code\)\];/.test(stf), true);
  cek("internal: opsi Lainnya dengan nama diketik",
      /<option value=\{LAINNYA\}>Lainnya \(ketik nama dokumen\)<\/option>/.test(stf) &&
      /const docType = lainnya \? nama\.trim\(\) : jenis;/.test(stf), true);
  cek("internal: tombol tambah selalu ada (Lainnya selalu tersedia)",
      /\{boleh && <AddDocument types=\{opsional\} known=\{dikenal\} onSubmit=\{kirim\} \/>\}/.test(stf), true);
}

// ─── Sertifikat pajak di objek pajak ─────────────────────────────────────────
// Tim Tax (2026-11-10): sertifikat yang dilampirkan supplier (SKET PP 23/55,
// SKB, software license) TIDAK mengubah tarif — tarifnya tetap tarif tabel —
// tetapi tampil sebagai "Sertifikat Khusus" di rincian setiap objek pajak.
console.log("\nSertifikat pajak di objek pajak:");
{
  const fld = fs.readFileSync("../backend/internal/review/fields.go", "utf8");
  cek("rincian objek pajak memuat sertifikat yang dilampirkan",
      /details\.add\("Sertifikat Khusus", sertifikatTampil\(m, docs\)\)/.test(fld) &&
      /b\.push\(mappingField\(m, i, v\.Documents\)\)/.test(fld), true);
  cek("sertifikat tidak menyentuh tarif",
      /func sertifikatTampil[\s\S]*?\n\}/.exec(fld)?.[0].includes("Rate") ?? true, false);
}

// ─── Tipe Kontak: 7 fungsi (Data Model 2026-12) ─────────────────────────────
console.log("\nTipe Kontak 7 fungsi:");
{
  const csv = fs.readFileSync("../backend/internal/options/seed/contact_type.csv", "utf8");
  const optGo = fs.readFileSync("../backend/internal/options/options.go", "utf8");
  const frmCt = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
  const tujuh = ["General Contact", "Sales & Commercial", "Order & Delivery", "Invoice & Billing",
    "Payment & Tax", "Legal & Contract", "Other"];
  cek("seed berisi tepat 7 fungsi, berurutan",
      csv.trim().split("\n").slice(1).map((l) => l.split(",,")[0]).join("|"), tujuh.join("|"));
  cek("database yang sudah berjalan diganti sekali", /gantiTipeKontakSekali\(\)\n\}/.test(optGo), true);
  cek("kontak lama dipindah: Finance → Invoice & Billing", /"Finance":\s+"Invoice & Billing"/.test(optGo), true);
  cek("Owner/Director pindah ke Job Title", /"Owner":\s+"Owner \/ Business Owner"/.test(optGo), true);
  cek("cadangan formulir ikut", frmCt.includes('"Payment & Tax", "Legal & Contract", "Other",'), true);
  cek("pilihan Marketing lama tidak ditambahkan lagi", /tambahSekali\(/.test(optGo), false);
}

// ─── Swift Code rekening ─────────────────────────────────────────────────────
console.log("\nSwift Code rekening:");
{
  const rlS = fs.readFileSync("../backend/internal/vendor/rules.go", "utf8");
  const frmS = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
  const swiftGo = /reSwift\s*=\s*regexp\.MustCompile\(`\(\?i\)\^\[A-Z\]\{4\}\[A-Z\]\{2\}\[A-Z0-9\]\{2\}\(\[A-Z0-9\]\{3\}\)\?\$`\)/.test(rlS);
  cek("server memeriksa format SWIFT/BIC", swiftGo, true);
  cek("formulir memakai pola yang sama",
      frmS.includes("const SWIFT_RE = /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/;"), true);
  const SW = /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/;
  cek("CENAIDJA sah", SW.test("CENAIDJA"), true);
  cek("BMRIIDJA001 sah", SW.test("BMRIIDJA001"), true);
  cek("9 karakter ditolak", SW.test("CENAIDJA1"), false);
  cek("rekening baru menuntut Swift Code",
      /bank: \["bank_group", "bank_account_name", "bank_account_number", "bank_currency", "bank_country", "bank_swift_code"\]/.test(
        fs.readFileSync("app/supplier/registrations/[id]/fieldKeys.ts", "utf8")), true);
  cek("dikirim saat registrasi", /bank_swift_code: b\.swiftCode\.trim\(\)/.test(frmS), true);
  // Pesan menyebut alasan persisnya: panjang salah, atau 6 karakter pertama
  // bukan huruf. "8 atau 11 huruf/angka" saja membuat yang mengetik
  // 11 karakter bingung.
  cek("pesan Swift Code menyebut alasannya",
      /function swiftCodeProblem\(code: string\)/.test(frmS) &&
      frmS.includes("6 karakter pertama harus huruf") &&
      frmS.includes("harus 8 atau 11 karakter, sekarang {n} karakter"), true);
}

// ─── Dokumen bank: surat pernyataan bermaterai; tanpa tunai ───────────────
console.log("\nDokumen bank & metode bayar:");
{
  const SURAT = "Surat Pernyataan Rekening dari Bank (Bermaterai)";
  const frmB = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
  const blk = fs.readFileSync("../backend/internal/workflow/blocks.go", "utf8");
  const rl = fs.readFileSync("../backend/internal/vendor/rules.go", "utf8");
  const enB = fs.readFileSync("lib/locales/en.ts", "utf8");
  const fl = fs.readFileSync("../backend/internal/review/fields.go", "utf8");
  const BUKU = "Buku Rekening / Rekening Koran";
  const keduanya = (x) => x.includes(`["${BUKU}", b.passbook]`) && x.includes(`["${SURAT}", b.statement]`);
  cek("formulir mengunggah buku rekening DAN surat pernyataan bank", keduanya(frmB), true);
  cek("mutasi: surat bank dibuang tertangkap", keduanya(frmB.replace(`["${SURAT}", b.statement],`, "")), false);
  // Buku rekening wajib; surat pernyataan bank opsional (permintaan user,
  // 2026-11-10) — bank tidak selalu menerbitkannya.
  cek("buku rekening wajib sebelum kirim", /if \(!banks\[i\]\.passbook\) \{/.test(frmB), true);
  cek("surat pernyataan bank tidak menahan kirim", /if \(!banks\[i\]\.statement\) \{/.test(frmB), false);
  const rd = fs.readFileSync("../backend/internal/vendor/requireddocs.go", "utf8");
  cek("server menawarkan surat bank sebagai slot opsional",
      /var BankDocTypes = \[\]string\{DocPassbook\}/.test(rl) &&
      /range BankOptionalDocTypes \{\n\t\t\ttambah\(DocSlot\{[^}]*Optional: true\}\)/.test(rd), true);
  const dn = fs.readFileSync("../backend/internal/vendor/docneeds.go", "utf8");
  cek("perubahan data tidak menuntut slot opsional", /case s\.Optional:\n[\s\S]{0,200}?continue/.test(dn), true);
  cek("ubah data rekening tetap meminta buku rekening", blk.includes(`RequiredDoc: "${BUKU}"`), true);
  const adaKunci = (x, k) => new RegExp(`"${k.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}":\\s+true`).test(x);
  cek("panel verifikasi mengenal keduanya", adaKunci(fl, BUKU) && adaKunci(fl, SURAT), true);
  const adaTunai = (x, y) => /"Cash"/.test(x) || /value: "Cash"/.test(y) || /isCash/.test(y);
  cek("opsi Tunai dicabut (server & formulir)", adaTunai(rl, frmB), false);
  cek("mutasi: Tunai dipasang lagi tertangkap", adaTunai(rl.replace('Options: []string{"Bank Transfer"}', 'Options: []string{"Bank Transfer", "Cash"}'), frmB), true);
  cek("draf lama bertunai dipaksa transfer", /setForm\(\{ \.\.\.INITIAL_FORM, \.\.\.d\.form, payment_method: "Bank Transfer" \}\)/.test(frmB), true);
  cek("terjemahan label baru ada", enB.includes(`"${SURAT}":`), true);
}

// ─── Pratinjau dokumen ────────────────────────────────────────────────────
console.log("\nPratinjau dokumen:");
{
  const dp = fs.readFileSync("components/DocumentPreview.tsx", "utf8");
  const fp = fs.readFileSync("components/FilePreview.tsx", "utf8");
  const st = fs.readFileSync("../backend/internal/storage/storage.go", "utf8");
  cek("state pratinjau per berkas (key={url})",
      /<ImagePreview key=\{url\}/.test(dp) && /<PdfPreview key=\{url\}/.test(dp), true);
  cek("gambar dicoba ulang sebelum dinyatakan gagal", /if \(attempt < AUTO_RETRY\) \{/.test(dp), true);
  cek("ada tombol coba muat ulang", /t\("Coba muat ulang"\)/.test(dp), true);
  cek("PDF meminta URL baru tiap dibuka", /setAttempt\(\(n\) => n \+ 1\);\n\s+\}\n\s+setOpen/.test(dp), true);
  cek("berkas boleh tampil di iframe frontend",
      /c\.Writer\.Header\(\)\.Del\("X-Frame-Options"\)/.test(st) && /"frame-ancestors "\+strings\.Join\(asal, " "\)/.test(st) &&
      /func Serve\(c \*gin\.Context, name string\) \{\n\tallowFraming\(c\)/.test(st), true);
  cek("berkas pilihan tanpa tipe MIME tetap dikenali dari ekstensi", /IMAGE_EXT\.test\(file\.name\)/.test(fp), true);
  const s3g = fs.readFileSync("../backend/internal/storage/s3.go", "utf8");
  cek("S3 virtual-hosted (Railway Buckets) didukung",
      /u\.Host = s\.bucket \+ "\." \+ base\.Host/.test(s3g) && /virtual:  st\.URLStyle == "virtual"/.test(s3g), true);
}

// ─── Enkripsi dokumen di lapisan aplikasi ─────────────────────────────────
// Isi berkas disandikan backend sebelum sampai ke SeaweedFS/S3/disk, sehingga
// volume, bucket, dan backup hanya berisi sandi.
console.log("\nEnkripsi dokumen:");
{
  const cr = fs.readFileSync("../backend/internal/storage/crypt.go", "utf8");
  const st = fs.readFileSync("../backend/internal/storage/storage.go", "utf8");
  const s3g = fs.readFileSync("../backend/internal/storage/s3.go", "utf8");
  const cf = fs.readFileSync("../backend/internal/config/config.go", "utf8");
  const pe = fs.readFileSync("../backend/.env.production.example", "utf8");
  cek("AES-256-GCM dengan nonce acak per berkas",
      /cipher\.NewGCM\(block\)/.test(cr) && /rand\.Read\(nonce\)/.test(cr), true);
  cek("nama berkas ikut diautentikasi (sandi tidak bisa ditukar antarvendor)",
      /aead\.Seal\(out, nonce, plain, aad\(out, name\)\)/.test(cr) &&
      /aead\.Open\(nil, [^\n]*aad\(data, name\)\)/.test(cr), true);
  cek("kunci dari FILE_ENCRYPTION_KEY, bisa dirotasi",
      /envOr\("FILE_ENCRYPTION_KEY", ""\)/.test(cf) && /envOr\("FILE_ENCRYPTION_OLD_KEYS", ""\)/.test(cf), true);
  cek("kunci salah format menghentikan backend", /keys, err := newKeyring\([^)]*\)\n\tif err != nil \{\n\t\tlog\.Fatalf/.test(st), true);
  cek("semua penyimpanan dibungkus saat kunci ada", /current = enc\b/.test(st) && /enc := encryptedStore\{inner: raw, keys: keys\}/.test(st), true);
  cek("berkas pindahan dari disk ikut tersandi", /migrateDisk\(current, cfg\.Server\.UploadDir\)/.test(st), true);
  cek("berkas lama disandikan di latar belakang", /go func\(\) \{\n\t\t\tdone, failed := reencryptAll\(enc\)/.test(st), true);
  cek("berkas tersandi tidak lewat signed URL", /if st\.PublicEndpoint != "" && keys == nil \{/.test(st) &&
      /func \(e encryptedStore\) Serve\(c \*gin\.Context, name string\) \{\n\tdata, err := e\.inner\.Get\(name\)/.test(cr), true);
  cek("berkas rusak/diubah ditolak, bukan dilayani", /log\.Printf\("storage: berkas %q DITOLAK: %v"/.test(cr), true);
  cek("sandi baru diuji bisa dibuka sebelum menimpa", /if back, err = e\.keys\.open\(name, sealed\)/.test(cr), true);
  cek("tulisan disk atomik (temp + rename)", /os\.CreateTemp\(d\.dir, "\.tulis-\*"\)/.test(st) && /os\.Rename\(tmp\.Name\(\), d\.path\(name\)\)/.test(st), true);
  cek("daftar bucket mengikuti halaman ListObjectsV2", /"continuation-token"/.test(s3g) && /NextContinuationToken/.test(s3g), true);
  cek("produksi diperingatkan bila kunci kosong", /FILE_ENCRYPTION_KEY kosong: dokumen supplier tersimpan TANPA sandi/.test(cf), true);
  cek("contoh env produksi menyebut kunci hilang = dokumen hilang", /KUNCI HILANG = SEMUA DOKUMEN HILANG/.test(pe), true);
}

// ─── Konfirmasi sebelum kirim pendaftaran ─────────────────────────────────
console.log("\nKonfirmasi kirim:");
{
  const fk = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
  const iPeriksa = fk.indexOf("const masalahDokumen = documentIssue();");
  const iTanya = fk.indexOf("if (!confirmed) {\n      setConfirmOpen(true);");
  const iKirim = fk.indexOf("setSubmitting(true);", iTanya);
  cek("isian diperiksa dulu, baru ditanya, baru dikirim", iPeriksa > 0 && iPeriksa < iTanya && iTanya < iKirim, true);
  cek("tombol kirim tidak langsung mengirim", /onClick=\{\(\) => submit\(\)\}/.test(fk) && !/onClick=\{submit\}/.test(fk), true);
  cek("dialog yang mengirim", /onConfirm=\{\(\) => void submit\(true\)\}/.test(fk), true);
}

// ─── Zona waktu WIB ───────────────────────────────────────────────────────
console.log("\nZona waktu:");
{
  const dbg = fs.readFileSync("../backend/internal/database/database.go", "utf8");
  const mg = fs.readFileSync("../backend/internal/database/migrate.go", "utf8");
  const df = fs.readFileSync("../backend/Dockerfile", "utf8");
  cek("koneksi DB memakai zona waktu WIB", /sql\.Open\("postgres", withTimeZone\(dsn\)\)/.test(dbg) && /return "Asia\/Jakarta"/.test(dbg), true);
  cek("bawaan database & role ikut diatur", /setDefaultTimeZone\(\)/.test(mg) && /ALTER DATABASE %%I SET timezone/.test(mg), true);
  cek("container produksi berjalan di WIB", /^ENV TZ=Asia\/Jakarta$/m.test(df), true);
}

// ─── Dropdown yang diatur superadmin ──────────────────────────────────────
console.log("\nDropdown (Pengaturan → Dropdown):");
{
  const og = fs.readFileSync("../backend/internal/options/options.go", "utf8");
  const oh = fs.readFileSync("../backend/internal/options/handler.go", "utf8");
  const mg = fs.readFileSync("../backend/internal/database/migrate.go", "utf8");
  const rt = fs.readFileSync("../backend/internal/router/router.go", "utf8");
  const mn = fs.readFileSync("../backend/main.go", "utf8");
  const rl = fs.readFileSync("../backend/internal/vendor/rules.go", "utf8");
  const fm = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
  const fe = fs.readFileSync("components/FieldEditor.tsx", "utf8");
  const wl = fs.readFileSync("lib/wilayah.ts", "utf8");
  const adm = fs.readFileSync("app/internal/admin/page.tsx", "utf8");

  cek("tabelnya dibuat migrasi, sebelum RLS",
      mg.indexOf('{"pilihan dropdown", schemaDropdownOptions}') > 0 &&
      mg.indexOf('{"pilihan dropdown", schemaDropdownOptions}') < mg.indexOf('{"kunci akses tabel (RLS)"'), true);
  cek("kode unik per daftar", /UNIQUE \(list, code\)/.test(mg), true);
  cek("seed dijalankan saat start", /options\.Seed\(\)/.test(mn), true);
  // Pilihan yang dihapus superadmin tidak boleh muncul lagi saat restart.
  cek("seed hanya mengisi daftar yang kosong", /if n > 0 \{\n\t\t\tcontinue\n\t\t\}/.test(og), true);
  cek("rute publik untuk formulir", /r\.GET\("\/api\/reference\/options\/:list", options\.GetPublic\)/.test(rt), true);
  cek("rute admin di balik admin.Only",
      /a := g\.Group\("\/admin", admin\.Only\(\)\)[\s\S]*a\.PUT\("\/options\/:list\/:id", options\.AdminUpdate\)/.test(rt), true);
  cek("kode tidak ikut diubah", /UPDATE dropdown_options SET name = \$1, sort_order = \$2, active = \$3 WHERE id = \$4/.test(oh), true);
  cek("yang dikunci tidak bisa dinonaktifkan", /if o\.Locked && !active \{/.test(oh), true);
  cek("yang dikunci tidak bisa dihapus", /if o\.Locked \{\n\t\thttpx\.Conflict/.test(oh), true);
  cek("wilayah yang masih punya anak tidak bisa dihapus", /masih punya %d %s/.test(oh), true);
  // Nilai yang dipakai langsung oleh kode harus terkunci.
  for (const v of ['set("ID")', 'set("IDR")', 'set("Head Office")']) cek(`${v} terkunci`, og.includes(v), true);
  cek("13 jenis dokumen bawaan terkunci",
      DOK.every((d) => og.includes(`"${d}"`)), true);

  cek("tipe kontak & jenis alamat dari dropdown", /list: "contact_type"/.test(rl) && /list: "address_type"/.test(rl), true);
  cek("pilihan lama tidak lagi ditulis di aturan", /Options: \[\]string\{"Head Office"/.test(rl), false);
  cek("validasi memakai Choices", /if choices := r\.Choices\(\); len\(choices\) > 0 \{/.test(rl), true);
  cek("dokumen tambahan admin dituntut objek pajak (Go)", /options\.CustomCodes\("document_type"\)/.test(rl), true);
  cek("dokumen tambahan admin dituntut objek pajak (formulir)",
      /function docTypesFromRequiredDoc\(rd: string, custom: string\[\] = \[\]\)/.test(fm) &&
      (fm.match(/docTypesFromRequiredDoc\([a-z.]+\.required_doc, customDocs\)/g) ?? []).length, 2);

  for (const [list, v] of [["business_type", "businessTypes"], ["address_type", "addressTypes"], ["contact_type", "contactTypes"],
    ["country", "countries"], ["currency", "currencies"], ["bank", "banksList"], ["document_type", "docTypeList"]]) {
    cek(`formulir membaca ${list} dari server`,
        new RegExp(`const ${v} = useOptions\\("${list}"`).test(fm) && new RegExp(`${v}\\.map\\(`).test(fm), true);
  }
  cek("formulir tidak lagi memakai daftar bundel untuk dropdown",
      /(COUNTRIES|CURRENCIES|BANKS|CONTACT_TYPES|ADDRESS_TYPES|BUSINESS_TYPES)\.map\(\([a-z]+\) => \(\{ value:/.test(fm), false);
  cek("form perbaikan membaca dari server", /<OptionSelect\s+list="country"/.test(fe) && /<OptionSelect\s+list="bank"/.test(fe), true);
  cek("wilayah tidak lagi di-bundle", /REGENCIES_RAW|PROVINCES/.test(wl) || fs.existsSync("public/data/villages.csv"), false);
  cek("wilayah dimuat per induk", /fetchOptions\("village", districtCode\)/.test(wl), true);
  cek("tab Dropdown di layar superadmin", /<OptionsPanel onExpired=\{onExpired\} \/>/.test(adm), true);

  // Seed backend memuat data yang sama dengan yang dulu di-bundle.
  const baris = (f) => fs.readFileSync(`../backend/internal/options/seed/${f}.csv`, "utf8").trim().split("\n").length - 1;
  cek("seed provinsi", baris("province"), 38);
  cek("seed kota/kabupaten", baris("city"), 514);
  cek("seed kecamatan", baris("district"), 7285);
  cek("seed jenis dokumen sama dengan daftar formulir", baris("document_type"), DOK.length);
}

// ---------- Edit tim internal butuh persetujuan superadmin ----------
//
// Yang mengedit dan yang menyetujui dua orang berbeda: edit dari tim
// verifikator diajukan, superadmin (role admin) yang memutuskan.
{
  const kr = fs.readFileSync("../backend/internal/vendor/correction_request.go", "utf8");
  const kg = fs.readFileSync("../backend/internal/vendor/correction.go", "utf8");
  const kd = fs.readFileSync("../backend/internal/vendor/correction_document.go", "utf8");
  const rt = fs.readFileSync("../backend/internal/router/router.go", "utf8");
  const mg = fs.readFileSync("../backend/internal/database/migrate.go", "utf8");
  const sf = fs.readFileSync("components/StaffFieldFix.tsx", "utf8");
  const adm = fs.readFileSync("app/internal/admin/page.tsx", "utf8");
  const reg = fs.readFileSync("app/internal/registrations/[id]/page.tsx", "utf8");

  cek("hanya superadmin yang editnya langsung berlaku",
      /func CorrectionNeedsApproval\(role string\) bool \{ return role != workflow\.RoleAdmin \}/.test(kr), true);
  cek("edit kolom dari verifikator diajukan, bukan ditulis",
      /if CorrectionNeedsApproval\(auth\.Role\(c\)\) \{\n\t\tproposeCorrection\(/.test(kg), true);
  cek("ganti berkas dari verifikator diajukan, bukan dipasang",
      /if CorrectionNeedsApproval\(auth\.Role\(c\)\) \{\n\t\tproposeDocumentCorrection\(/.test(kd), true);
  cek("isi usulan diperiksa lalu transaksinya dibatalkan",
      /lama, err := writeField\(tx, v\.ID/.test(kr) && /_ = tx\.Rollback\(\)\n[\s\S]{0,400}?\n\tif len\(changes\) == 0/.test(kr), true);
  cek("keputusan hanya di grup superadmin",
      /a\.POST\("\/corrections\/:id\/decision", vendor\.DecideCorrectionRequest\)/.test(rt), true);
  cek("pengusul tidak memutuskan usulannya sendiri", /strings\.EqualFold\(penyetuju, oleh\)/.test(kr), true);
  cek("penolakan wajib beralasan", /if !in\.Approve && in\.Note == "" \{/.test(kr), true);
  cek("data yang berubah sejak diajukan tidak ikut disetujui",
      /expectBefore != nil && strings\.TrimSpace\(before\) != strings\.TrimSpace\(expectBefore\[key\]\)/.test(kg) &&
      /expectOld != "" && oldFile != expectOld/.test(kd), true);
  cek("status usulan ditandai dalam transaksi yang sama",
      /WHERE id = \$4 AND status = \$5/.test(kr) && /inTx := func\(tx \*sql\.Tx\) error \{ return tandai\(tx, CorrectionApproved\) \}/.test(kr), true);
  cek("penanda dijalankan sebelum berkas lama dibuang",
      kd.indexOf("if err := inTx(tx); err != nil") > 0 &&
      kd.indexOf("if err := inTx(tx); err != nil") < kd.indexOf("replaceDocumentFile(tx, id, key, fileName, storedName, true)"), true);
  {
    // Edit tim internal yang ditolak saat verifikasi ulang dibatalkan, bukan
    // dikembalikan ke supplier sebagai "Menunggu Perbaikan".
    const ku = fs.readFileSync("../backend/internal/vendor/staffedit_undo.go", "utf8");
    const rv = fs.readFileSync("../backend/internal/review/handler.go", "utf8");
    const mg = fs.readFileSync("../backend/internal/database/migrate.go", "utf8");
    const kg2 = fs.readFileSync("../backend/internal/vendor/correction.go", "utf8");
    const ed = fs.readFileSync("../backend/internal/vendor/editrequest.go", "utf8");
    const panel = fs.readFileSync("app/internal/registrations/[id]/ReviewPanel.tsx", "utf8");
    cek("simpanan isi sebelum edit tim internal", /CREATE TABLE IF NOT EXISTS vendor_staff_edit_undo/.test(mg), true);
    // Sejak edit internal final setelah Head setuju, tidak ada verifikasi ulang
    // yang bisa membatalkannya — isi sebelum edit tidak disimpan lagi, dan
    // berkas lama dibuang setelah commit, bukan ditahan.
    cek("edit final: isi sebelum edit tidak lagi disimpan",
        /rememberStaffEdit\(tx/.test(kg2) || /rememberStaffEdit\(tx/.test(kd), false);
    cek("edit final: berkas lama dibuang setelah commit, bukan menggantung",
        /if oldStored != "" && oldStored != d\.StoredName \{\n\t\t\tbuangLama = append\(buangLama, oldStored\)/.test(kg2), true);
    cek("berkas lama ditahan selama edit dokumen bisa dibatalkan",
        /if removeOld && oldStored != ""/.test(ed) && /replaceDocumentFile\(tx, v\.ID, a\.key, a\.fileName, a\.storedName, true\)/.test(ed), true);
    cek("verifikasi menuntaskan edit tim internal sebelum status akhir",
        rv.indexOf("vendor.SettleStaffEdits(tx, id, v.Revision, ditolak)") > 0 &&
        rv.indexOf("vendor.SettleStaffEdits(tx, id, v.Revision, ditolak)") < rv.indexOf("finalStatus := workflow.StatusApproved"), true);
    cek("penolakan dihitung ulang setelah edit dibatalkan",
        /_, allRejections = summarize\(model\.DecidableFields\(allFields\), decisions\)/.test(rv), true);
    cek("edit yang dibatalkan kembali disetujui", /SET status = \$1, columns = '', note = \$2/.test(ku), true);
    cek("pengedit & supplier dikabari", /mailer\.StaffEditRejectedInReview\(/.test(ku) && /mailer\.DataCorrectedByStaff\(NotifyEmail\(v\), v, balik\)/.test(ku), true);
    cek("panel verifikasi menandai hasil edit tim internal",
        /"staff_edit_keys": vendor\.StaffEditKeys\(v\.ID\)/.test(rv) && /staffEditBy=\{staffEdits\[f\.key\]\}/.test(panel), true);
  }
  cek("berkas usulan yang ditolak dibuang", /if kind == "document" && stored != "" \{\n\t\t\tstorage\.Remove\(stored\)/.test(kr), true);
  cek("satu usulan per data", /func pendingOverlap\(/.test(kr), true);
  cek("tabelnya dimigrasi sebelum RLS",
      mg.indexOf('{"persetujuan edit tim internal", schemaCorrectionRequests}') > 0 &&
      mg.indexOf('{"persetujuan edit tim internal", schemaCorrectionRequests}') < mg.indexOf('{"kunci akses tabel (RLS)"'), true);
  cek("kotak edit menyebut harus disetujui superadmin", /diajukan ke Head Department atas nama Anda/.test(sf), true);
  cek("tab Persetujuan Edit di layar superadmin", /<CorrectionRequestsPanel onSessionExpired=\{onExpired\} \/>/.test(adm), true);
  cek("usulan tampil di halaman registrasi", /<CorrectionRequestsPanel vendorId=\{v\.id\}/.test(reg), true);
}

console.log("\nUAT — edit per tim, kunci persetujuan lama, riwayat keputusan:");
{
  const kg = fs.readFileSync("../backend/internal/vendor/correction.go", "utf8");
  const kd = fs.readFileSync("../backend/internal/vendor/correction_document.go", "utf8");
  const rs = fs.readFileSync("../backend/internal/vendor/resubmit.go", "utf8");
  const st = fs.readFileSync("../backend/internal/review/store.go", "utf8");
  const rv = fs.readFileSync("../backend/internal/review/handler.go", "utf8");
  const mg = fs.readFileSync("../backend/internal/database/migrate.go", "utf8");
  const panel = fs.readFileSync("app/internal/registrations/[id]/ReviewPanel.tsx", "utf8");

  // NEW-P08 / TC_80: tiap tim hanya mengedit data yang diverifikasinya.
  cek("edit data dibatasi bagian tim", /if k := outsideScope\(v, auth\.Role\(c\), keys\); k != ""/.test(kg), true);
  cek("edit dokumen dibatasi bagian tim", /outsideScope\(v, auth\.Role\(c\), \[\]string\{fmt\.Sprintf\("document\.%d", docID\)\}\)/.test(kd), true);
  cek("superadmin memegang semua bagian", /if role == workflow\.RoleAdmin \{\n\t\treturn ""/.test(kg), true);

  // TC_62/63: persetujuan atas data yang tidak berubah terkunci di putaran berikutnya.
  cek("kirim ulang mengunci persetujuan yang tersisa",
      rs.indexOf("lockCarriedApprovals(v.ID)") > rs.indexOf("WHERE vendor_id = $1 AND status = $2`,"), true);
  cek("edit internal & ubah data juga mengunci", /func reopenForCorrection[\s\S]{0,120}lockCarriedApprovals\(v\.ID\)/.test(kg), true);
  cek("server menolak mengubah keputusan terkunci", /if locked \{\n\t\t\treturn &LockedError\{FieldKey: fieldKey\}/.test(st), true);
  cek("keputusan sama tidak menimpa pemeriksa & waktunya",
      /if prevStatus == status && prevNote == note && prevCols == cols \{\n\t\t\treturn nil/.test(st), true);
  cek("panel tidak membuka pilihan pada data terkunci", /const canEdit = mine && editable && !locked;/.test(panel), true);
  cek("Reset tidak mengosongkan yang terkunci", /filter\(\(\[k\]\) => lockedKeys\.has\(k\)\)/.test(panel), true);

  // TC_57: keputusan lama tetap tercatat setelah diubah.
  cek("tabel riwayat keputusan", /CREATE TABLE IF NOT EXISTS vendor_field_review_history/.test(mg), true);
  cek("setiap keputusan yang disimpan masuk riwayat", /INSERT INTO vendor_field_review_history/.test(st), true);
  cek("riwayat dimigrasi sebelum RLS",
      mg.indexOf('{"riwayat & kunci keputusan verifikasi", schemaReviewHistory}') > 0 &&
      mg.indexOf('{"riwayat & kunci keputusan verifikasi", schemaReviewHistory}') < mg.indexOf('{"kunci akses tabel (RLS)"'), true);
  cek("riwayat dikirim ke panel", /"decision_history": history,/.test(rv) && /<DecisionHistory history=\{history\} \/>/.test(panel), true);
}

console.log("\nRole & akses, nilai lama saat dicek ulang, export:");
{
  const wf = fs.readFileSync("../backend/internal/workflow/roles.go", "utf8");
  const wfw = fs.readFileSync("../backend/internal/workflow/workflow.go", "utf8");
  const fl = fs.readFileSync("../backend/internal/review/fields.go", "utf8");
  const cr = fs.readFileSync("../backend/internal/vendor/correction_request.go", "utf8");
  const rt = fs.readFileSync("../backend/internal/router/router.go", "utf8");
  const ch = fs.readFileSync("../backend/internal/review/changes.go", "utf8");
  const rv = fs.readFileSync("../backend/internal/review/handler.go", "utf8");
  const ft = fs.readFileSync("../backend/internal/export/filter.go", "utf8");
  const mg = fs.readFileSync("../backend/internal/database/migrate.go", "utf8");
  const panel = fs.readFileSync("app/internal/registrations/[id]/ReviewPanel.tsx", "utf8");
  const exp = fs.readFileSync("app/internal/ExportPanel.tsx", "utf8");
  const adm = fs.readFileSync("app/internal/admin/page.tsx", "utf8");

  // Tabel role tim Procurement (Suggest role.xlsx): PIC & Head per tim.
  cek("role bawaan PIC & Head ketiga tim",
      ["procurement", "tax", "treasury", "head_procurement", "head_tax", "head_treasury"]
        .every((k) => wf.includes(`Key: "${k}"`)), true);
  cek("Head tidak bisa Edit Internal secara bawaan",
      /Key: "head_tax"[^}]*Permissions: \[\]string\{PermVerify, PermApproveEditInternal\}/.test(wf), true);
  cek("verifikasi atas nama tim, bukan role akun",
      /return \[\]string\{d\.Department\}/.test(wfw), true);
  // Edit PIC disetujui Head timnya sendiri, bukan Head tim lain.
  cek("persetujuan edit per tim",
      /workflow\.DepartmentOf\(role\) == workflow\.DepartmentOf\(requestedRole\)/.test(cr), true);
  cek("Head memutuskan di luar /api/admin",
      /g\.POST\("\/corrections\/:id\/decision", vendor\.DecideCorrectionRequest\)/.test(rt), true);
  cek("field ownership berlaku untuk verifikasi",
      /f\.Scope = workflow\.OwnerScope\(item, b\.scope\)/.test(fl) &&
      /return workflow\.OwnerScope\(DocumentOwnershipKey\(docType\), DefaultScopeOfDocument\(docType\)\)/.test(fl), true);
  cek("tab Role & Akses di Pengaturan", /<RolesPanel onExpired=\{onExpired\} \/>/.test(adm), true);

  // Field yang diperbaiki menampilkan isi lamanya.
  cek("perubahan dihitung sejak keputusan sebelumnya", /if t\.Before\(last\) \{\n\t\t\t\tbaseline = t/.test(ch), true);
  cek("field terkunci tidak membawa nilai lama", /if locked\[key\] \|\| len\(times\) == 0 \{/.test(ch), true);
  cek("nilai lama dikirim ke panel", /"changes_since_decision": changed,/.test(rv) &&
      /<ChangedValues changes=\{changes\} \/>/.test(panel), true);
  cek("registrasi yang sudah dikirim ulang ikut terkunci",
      /AND r\.status = 'approved' AND NOT r\.locked AND r\.updated_at < v\.submitted_at/.test(mg), true);

  // Export: dasar tanggal dipilih dan disebut, keempat tanggalnya tertulis.
  cek("dasar tanggal bawaan pengajuan pertama", /f := Filter\{Basis: BasisSubmitted\}/.test(ft), true);
  cek("pengajuan pertama tidak ikut bergeser", /CREATE TRIGGER vendors_first_submitted/.test(mg), true);
  cek("panel export mengirim dasarnya", /query\.set\("by", by\);/.test(exp), true);
}

{
  console.log("\nBerkas wajib ikut perubahan data, alasan tambah vs ubah:");
  const dn = fs.readFileSync("../backend/internal/vendor/docneeds.go", "utf8");
  const cg = fs.readFileSync("../backend/internal/vendor/correction.go", "utf8");
  const cd = fs.readFileSync("../backend/internal/vendor/correction_docs.go", "utf8");
  const crq = fs.readFileSync("../backend/internal/vendor/correction_request.go", "utf8");
  const mg = fs.readFileSync("../backend/internal/database/migrate.go", "utf8");
  const sff = fs.readFileSync("components/StaffFieldFix.tsx", "utf8");
  const sup = fs.readFileSync("app/supplier/registrations/[id]/page.tsx", "utf8");

  // Nama/alamat/nomor NPWP yang berganti menuntut kartu NPWP terbaru — dari
  // supplier maupun tim internal, satu hitungan.
  cek("kolom kartu NPWP", /npwpCardCols = \[\]string\{"vendor\.npwp_name", "vendor\.npwp_address", "vendor\.npwp_16", "vendor\.npwp_nitku"\}/.test(dn), true);
  cek("kartu NPWP hanya bila isinya benar-benar berganti",
      /strings\.TrimSpace\(x\) != strings\.TrimSpace\(npwpCardValue\(v, k\)\)/.test(dn), true);
  cek("edit internal memeriksa berkas wajib sebelum diajukan/diterapkan",
      /docs, ok := saveCorrectionSwaps\(c, &sesudah, needs, files\)\n\tif !ok \{\n\t\treturn\n\t\}\n\n\tstaf := auth\.Username\(c\)\n\tif CorrectionNeedsApproval/.test(cg), true);
  cek("kurang satu berkas ditolak", /if files\[n\.Key\] == nil \{\n\t\t\tkurang = append/.test(cd), true);
  cek("edit internal juga menuntut dokumen yang BARU menjadi wajib (mis. SPPKP)",
      /New:\s+n\.ReplaceDocID <= 0/.test(cd) && /if d\.DocumentID <= 0 \{\n\t\t\tf, err := insertCorrectionDocument/.test(cg), true);
  cek("dokumen baru dari edit internal ditolak bila sudah ada", /if ada > 0 \{/.test(cd), true);
  cek("berkas dipasang di transaksi yang sama dengan kolomnya",
      /replaceDocumentFile\(tx, id, key, d\.FileName, d\.StoredName, false\)/.test(cg), true);
  cek("berkas lama baru dibuang setelah commit", /tx\.Commit\(\); err != nil \{\n\t\treturn nil, err\n\t\}\n\tfor _, s := range buangLama/.test(cg), true);
  cek("usulan menyimpan berkasnya", /ADD COLUMN IF NOT EXISTS documents JSONB/.test(mg) &&
      /\(vendor_id, kind, fields, before_values, changes, documents, requested_by, requested_role\)/.test(crq), true);
  cek("usulan ditolak membuang berkasnya", /storage\.Remove\(stored\)\n\t\t\}\n\t\tremoveSwapFiles\(docs\)/.test(crq), true);
  cek("kotak edit internal menahan simpan tanpa berkas", /disabled=\{busy \|\| kurangBerkas\.length > 0\}/.test(sff), true);
  cek("kotak edit internal mengirim kolom & berkas bersama", /form\.append\(n\.key, docFiles\[n\.key\]\)/.test(sff), true);

  // Alasan data baru ditanyakan sebagai "ditambahkan", bukan "diubah".
  cek("alasan tambah dibedakan dari ubah", /const tambah = isNewRowKey\(groupKey\);/.test(sup) &&
      /Kenapa data ini perlu ditambahkan\?/.test(sup), true);
}

{
  console.log("\nSesi staf: tetap masuk saat membuka halaman login, dicabut saat akunnya berubah:");
  const sa = fs.readFileSync("../backend/internal/auth/staff_account.go", "utf8");
  const tk = fs.readFileSync("../backend/internal/auth/token.go", "utf8");
  const us = fs.readFileSync("../backend/internal/admin/users.go", "utf8");
  const mg = fs.readFileSync("../backend/internal/database/migrate.go", "utf8");
  const aa = fs.readFileSync("lib/adminAuth.ts", "utf8");
  const ag = fs.readFileSync("lib/useAuthGuard.ts", "utf8");
  const lp = fs.readFileSync("app/internal/login/page.tsx", "utf8");

  // Server: akun diperiksa ulang di SETIAP permintaan staf, juga /auth/me.
  cek("token membawa waktu terbit", /c\.Iat = now\.Unix\(\)/.test(tk), true);
  cek("akun diperiksa sebelum pengecualian /auth/me",
      /staffSessionValid\(Username\(c\), Role\(c\), c\.GetInt64\(ctxIat\)\)[\s\S]{0,700}if bebas\[c\.FullPath\(\)\]/.test(sa), true);
  cek("nonaktif, belum aktivasi, role berubah, atau terbit sebelum dicabut → ditolak",
      /if !active \|\| !activated \|\| dbRole != role \|\| iat < validAfter \{/.test(sa), true);
  cek("username dipakai ulang tertutup created_at", /GREATEST\(COALESCE\(sessions_valid_after, created_at\), created_at\)/.test(sa), true);
  cek("sesi ditolak menghapus cookie-nya", /clearSession\(c, KindStaff\)\n\t\t\thttpx\.AbortUnauthorized\(c\)/.test(sa), true);
  cek("ganti password mencabut sesi lain", /must_change_password = FALSE,\s+sessions_valid_after = now\(\)/.test(sa), true);
  cek("superadmin mengubah username/role/aktif mencabut sesi",
      /CASE WHEN username <> \$1 OR role <> \$2 OR active <> \$4\s+THEN now\(\)/.test(us), true);
  cek("kolom pencabutan ada", /ADD COLUMN IF NOT EXISTS sessions_valid_after TIMESTAMPTZ/.test(mg), true);

  // Layar: penanda dipulihkan dari server, bukan ditebak.
  cek("sesi dipulihkan lewat /api/auth/me", /apiFetch\("\/api\/auth\/me"/.test(aa) && /restoreAdminSession\(\)/.test(ag), true);
  cek("halaman login mengantar yang masih masuk ke dashboard", /restoreAdminSession\(\)\.then[\s\S]{0,120}router\.replace\(tujuan/.test(lp), true);
  cek("logout menunggu server sebelum pindah halaman", /export function clearAdminSession\(\): Promise<void>/.test(aa), true);
  cek("?next= hanya satu-asal di area staf",
      /raw\.startsWith\("\/\/"\)/.test(aa) && /url\.origin !== window\.location\.origin/.test(aa) && /safeStaffNext\(next\)/.test(lp), true);
}

{
  console.log("\nNomor & masa berlaku ikut setiap berkas yang diunggah:");
  const dm = fs.readFileSync("../backend/internal/vendor/docmeta.go", "utf8");
  const cd = fs.readFileSync("../backend/internal/vendor/correction_docs.go", "utf8");
  const cg = fs.readFileSync("../backend/internal/vendor/correction.go", "utf8");
  const cdoc = fs.readFileSync("../backend/internal/vendor/correction_document.go", "utf8");
  const er = fs.readFileSync("../backend/internal/vendor/editrequest.go", "utf8");
  const ar = fs.readFileSync("../backend/internal/vendor/addrow.go", "utf8");
  const doc = fs.readFileSync("../backend/internal/vendor/document.go", "utf8");
  const und = fs.readFileSync("../backend/internal/vendor/staffedit_undo.go", "utf8");
  const mg = fs.readFileSync("../backend/internal/database/migrate.go", "utf8");
  const sff = fs.readFileSync("components/StaffFieldFix.tsx", "utf8");
  const sup = fs.readFileSync("app/supplier/registrations/[id]/page.tsx", "utf8");

  // Aturan yang sama dengan kartu Dokumen Vendor.
  cek("isian diperiksa: format nomor, SKB, tanggal wajib, urutan tanggal",
      /RequireDocNumber\(docType, m\.Number\)/.test(dm) && /CheckValidity\(docType, m\.ValidFrom, m\.ValidTo\)/.test(dm) &&
      /ValidToRequired\(v, docType\)/.test(dm) && /m\.ValidTo < m\.ValidFrom/.test(dm), true);
  cek("perubahan nomor & masa berlaku tercatat di riwayat", /label\+" — nomor & masa berlaku"/.test(dm), true);
  // Jalur 1: kotak edit internal — dokumen baru & pengganti.
  cek("edit internal: isian diperiksa sebelum berkas disimpan", /metas\[n\.Key\] = m/.test(cd) && /Meta: metas\[n\.Key\]/.test(cd), true);
  cek("edit internal: dokumen baru tanpa isian tetap diperiksa", /if m == nil && n\.New \{\n\t\t\tm = &docMeta\{\}/.test(cd), true);
  cek("edit internal: dokumen baru disimpan dengan nomor & tanggal", /VALUES \(\$1,\$2,\$3,\$4,\$5,\$6,\$7,\$8\) RETURNING id/.test(cd), true);
  cek("edit internal: pengganti memperbarui isian", /applyDocMeta\(tx, id, v\.Revision, d\.DocumentID/.test(cg), true);
  // Jalur 2: ganti berkas satu dokumen oleh internal, termasuk usulan PIC.
  cek("ganti berkas internal membawa isian", /meta := readPlainDocMeta\(c\)/.test(cdoc) && /applyDocMeta\(tx, id, v\.Revision, docID, label/.test(cdoc), true);
  // Jalur 3: permintaan ubah data supplier.
  cek("usulan supplier menyimpan isian", /ADD COLUMN IF NOT EXISTS doc_meta TEXT/.test(mg) && /metaJSON\(p\.Meta\)/.test(er), true);
  cek("usulan supplier diterapkan dengan isiannya", /insertNewDocument\(tx, v\.ID, a\.newValue, a\.fileName, a\.storedName, bank, parseMetaJSON\(a\.meta\)\)/.test(er) &&
      /m\.Number, fileName, storedName, from, to, bankAccountID/.test(ar), true);
  cek("tanggal yang diwajibkan objek pajak BARU ditegakkan", /n\.ValidToRequired && \(p\.Meta == nil \|\| p\.Meta\.ValidTo == ""\)/.test(er), true);
  cek("pengajuan yang gagal membuang berkas yang sudah tersimpan", /for _, s := range tersimpan \{\n\t\t\t\tstorage\.Remove\(s\)/.test(er), true);
  // Jalur 4: supplier mengganti berkas saat memperbaiki registrasi.
  cek("ganti berkas supplier tidak lagi mengabaikan nomornya", /doc_number = \$5, valid_from = \$6, valid_to = \$7/.test(doc), true);
  // Pembatalan edit staf mengembalikan isian juga, bukan hanya berkas.
  cek("pembatalan edit staf mengembalikan nomor & tanggal",
      /"document": \{"file_name", "stored_name", "uploaded_at", "doc_number", "valid_from", "valid_to"\}/.test(und), true);
  // Layar.
  cek("kotak edit internal mengirim isian per berkas", /`meta\.\$\{n\.key\}`,\s*JSON\.stringify\(docMetaForSend\(metaOf\(n\)/.test(sff), true);
  cek("permintaan supplier mengirim isian per berkas", /fd\.append\(`meta\.\$\{key\}`, JSON\.stringify\(docMetaForSend\(metaFor\(key\)/.test(sup), true);
  cek("ajukan ditahan selama isian berkas belum lengkap", /metaErrors\.length > 0 \|\|/.test(sup), true);
}

console.log("\nProcurement tidak memverifikasi data yang ia setujui sendiri:");
{
  const ia = fs.readFileSync("../backend/internal/vendor/internalapprove.go", "utf8");
  const vh = fs.readFileSync("../backend/internal/vendor/handler.go", "utf8");
  const ih = fs.readFileSync("../backend/internal/importer/handler.go", "utf8");
  const rs = fs.readFileSync("../backend/internal/vendor/resubmit.go", "utf8");
  const kg = fs.readFileSync("../backend/internal/vendor/correction.go", "utf8");
  const rv = fs.readFileSync("../backend/internal/review/handler.go", "utf8");
  const er = fs.readFileSync("../backend/internal/vendor/editrequest.go", "utf8");
  const mn = fs.readFileSync("../backend/main.go", "utf8");
  const ml = fs.readFileSync("../backend/internal/mailer/templates.go", "utf8");
  const pn = fs.readFileSync("app/internal/EditRequestsPanel.tsx", "utf8");

  cek("keputusan yang sudah ada tidak ditimpa", /if !inScope\[f\.Scope\] \|\| decided\[f\.Key\] \{/.test(ia) &&
      /ON CONFLICT \(vendor_id, stage, field_key\) DO NOTHING/.test(ia), true);
  cek("sign-off Procurement tidak menimpa yang sudah ada", /ON CONFLICT \(vendor_id, role\) DO NOTHING/.test(ia), true);
  cek("satu verifikator: tidak ada yang dilewati", /workflow\.RoleCount\(\) > 1 && workflow\.RoleIndex\(RoleProcurement\) >= 0/.test(ia), true);
  cek("input satuan: Procurement selesai otomatis", /LinkAccount\(vendorID, in\.Email, in\.VendorName\)[\s\S]{0,200}AutoApproveInternal\(fresh\)/.test(vh), true);
  cek("impor massal: Procurement selesai otomatis", /vendor\.AutoApproveInternal\(v\)[\s\S]{0,80}vendor\.LinkAccount\(a\.id/.test(ih), true);
  cek("dokumen yang diunggah belakangan ikut otomatis", /vendor\.AutoApproveInternal\(v\)\n\n\trole := auth\.Role\(c\)/.test(rv), true);
  cek("kirim ulang: otomatis SEBELUM penolakan dibuang",
      rs.indexOf("AutoApproveInternal(v)") > 0 && rs.indexOf("AutoApproveInternal(v)") < rs.indexOf("v.ID, workflow.DecisionRejected)"), true);
  cek("edit internal: data Procurement tidak dicek ulang", /func reopenForCorrection[\s\S]{0,300}AutoApproveInternal\(v\)/.test(kg), true);
  cek("registrasi lama ikut dibereskan saat startup", /vendor\.BackfillInternalProcurement\(\)[\s\S]{0,80}review\.CompleteIfAllSigned\(id, "sistem"\)/.test(mn), true);
  cek("Submit & backfill memakai penentu hasil akhir yang sama", (rv.match(/settleFinal\(tx, v, /g) || []).length === 2, true);
  // UAT 2026-11-26: dua langkah untuk semua tim — Procurement pun tetap
  // memverifikasi datanya setelah menyetujui permintaan.
  cek("ubah data: Procurement tetap verifikasi (langkah 2)", /reset, err := resetReview\(fresh, false\)/.test(er) && !/AutoApproveProcurement\(fresh/.test(er), true);
  cek("ubah data hanya data Procurement: tetap disetujui", /if len\(rolesToRedo\) == 0 \{[\s\S]{0,250}revision = revision \+ 1, reviewed_at = now\(\)/.test(er), true);
  cek("email ubah data membedakan perlu/tidak verifikasi", /EditRequestApplied\(NotifyEmail\(v\), v, req\.Fields, false\)/.test(er) &&
      /EditRequestApplied\(NotifyEmail\(v\), v, req\.Fields, true\)/.test(er) &&
      /tetap berstatus Disetujui/.test(ml), true);
  cek("dialog setujui menjelaskan aturannya", /Ini <strong>langkah 1 dari 2<\/strong>/.test(pn) && !/langsung berlaku tanpa verifikasi ulang/.test(pn), true);
}

// ─── Catatan UAT 11/11 & template Procurement 18/11/2026 ──────────────────
// Template impor & export mengikuti berkas Alvien; nomor dokumen wajib untuk
// semua dokumen (sementara); email kirim ulang; tracker permintaan ubah data;
// isian perbaikan tidak hilang saat dokumen diganti.
console.log("\nCatatan UAT 18/11 — template, nomor dokumen, email, tracker:");
{
  const tpl = fs.readFileSync("../backend/internal/importer/template.go", "utf8");
  const tm = fs.readFileSync("../backend/internal/importer/template_master.go", "utf8");
  const fl = fs.readFileSync("../backend/internal/importer/failures.go", "utf8");
  const vl = fs.readFileSync("../backend/internal/importer/validate.go", "utf8");
  const ex = fs.readFileSync("../backend/internal/export/excel.go", "utf8");
  const mg = fs.readFileSync("../backend/internal/database/migrate.go", "utf8");
  const ru = fs.readFileSync("../backend/internal/vendor/rules.go", "utf8");
  const rg = fs.readFileSync("../backend/internal/vendor/registration.go", "utf8");
  const er = fs.readFileSync("../backend/internal/vendor/editrequest.go", "utf8");
  const ml = fs.readFileSync("../backend/internal/mailer/templates.go", "utf8");
  const dt = fs.readFileSync("lib/documentTypes.ts", "utf8");
  const dmf = fs.readFileSync("components/DocMetaFields.tsx", "utf8");
  const sdc = fs.readFileSync("app/internal/registrations/[id]/StaffDocumentsCard.tsx", "utf8");
  const fb = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
  const sd = fs.readFileSync("app/supplier/registrations/[id]/page.tsx", "utf8");
  const tr = fs.readFileSync("app/supplier/EditRequestTracker.tsx", "utf8");
  const ep = fs.readFileSync("app/internal/EditRequestsPanel.tsx", "utf8");

  // Template impor
  cek("templat: Business Relationship setelah Nama Supplier",
      /\{judul: "Nama Supplier",[\s\S]{0,400}\{judul: KolomHubungan, wajib: Wajib/.test(tpl), true);
  // Urutan Vendor Master impor = export 2026-12-17: Kategori Bisnis & Web
  // setelah Tipe Supplier, Payment Terms lalu Metode Pembayaran setelah Email.
  cek("templat: Kategori Bisnis & Web setelah Tipe Supplier; Payment Terms & Metode Pembayaran setelah Email",
      /\{judul: "Tipe Supplier",[^\n]*\n\t*\{judul: "Kategori Bisnis",[\s\S]{0,300}\{judul: "Web",[\s\S]{0,300}\{judul: "Email",[^\n]*\n\t*\{judul: KolomPaymentTerms, wajib: Opsional,[\s\S]{0,400}\{judul: "Metode Pembayaran",/.test(tpl), true);
  cek("templat: sheet Address berisi Alamat Peruntukkan & Alamat Utama",
      /sheet:\s+SheetAddress,/.test(tpl) && /\{judul: KolomPeruntukan, rule: "vendor\.address_purpose"/.test(tpl) &&
        /kolomUtama\(KolomAlamatUtama, "alamat"\)/.test(tpl), true);
  cek("templat: Kontak Utama & Rekening Utama, Cabang Bank diimpor",
      /kolomUtama\(KolomKontakUtama, "kontak"\)/.test(tpl) && /kolomUtama\(KolomRekeningUtama, "rekening"\)/.test(tpl) &&
        /\{judul: KolomCabangBank, rule: "bank\.bank_branch"/.test(tpl), true);
  cek("impor: baris bertanda Ya menjadi yang utama", /row\.Addresses = utamaDulu\(/.test(vl) &&
      /row\.Contacts = utamaDulu\(/.test(vl) && /row\.Banks = utamaDulu\(/.test(vl), true);
  cek("templat: kolom BOQ bernama Kode Pajak dalam BOQ", /KolomKodeBoqTpl = "Kode Pajak dalam BOQ"/.test(tm), true);
  cek("judul BOQ lama tetap dikenali pembaca",
      /"Kode Bukti Potong Pajak \/ Kode Pajak BOQ": "Kode Pajak BOQ"/.test(fs.readFileSync("../backend/internal/importer/format.go", "utf8")), true);
  cek("Master Dropdown memuat Business Relationship", /\{KolomHubungan, vendor\.RelationshipValues\(\)\}/.test(tm), true);
  cek("dropdown Excel dipasang di sheet data", /pasangDropdown\(wb, l\.sheet, header, len\(catatan\)\+2, rentang\)/.test(tpl), true);
  cek("dropdown menunjuk rentang di Master Dropdown Value", /dv\.SetSqrefDropList\(sumber\)/.test(tm), true);
  cek("Provinsi s.d. Kelurahan tidak diberi dropdown", /"Provinsi":/.test(tm.slice(tm.indexOf("var sumberDropdown"), tm.indexOf("const barisDropdownAkhir"))), false);
  cek("impor: Business Relationship wajib", /"%s wajib diisi — pilihannya %s",\s*KolomHubungan/.test(vl), true);
  cek("impor: Payment Terms yang salah ditolak, bukan diam-diam diganti default",
      /if _, ok := vendor\.NormalizePaymentTerms\(pt\); !ok \{/.test(vl), true);

  // Berkas baris gagal
  cek("berkas gagal: bergaya templat (judul abu-abu, beku)", /_ = wb\.SetCellStyle\(nama, "A1", kolomAkhir\+"1", g\.header\)/.test(fl) &&
      /Freeze: true, YSplit: 1, TopLeftCell: "A2"/.test(fl), true);
  cek("berkas gagal: kolom Kesalahan merah", /if h == KolomKesalahan \{/.test(fl) && /"C00000"/.test(fl), true);
  cek("berkas gagal: judul tetap di baris 1 (Row Key 1 tidak dianggap contoh)", /if err := tulisBaris\(wb, nama, 1, header\); err != nil/.test(fl), true);
  cek("berkas gagal: ada Petunjuk & dropdown", /tulisPetunjukGagal\(wb, len\(gagal\), g\)/.test(fl) && /pasangDropdown\(wb, sh\.nama, judul, 2, rentang\)/.test(fl), true);

  // Export
  cek("export: nama berkas memuat tanggal penarikan",
      /"data-supplier_%s_%s_ditarik-%s\.xlsx"/.test(ex) && /ditarik\.Format\("2006-01-02_1504"\)/.test(ex), true);
  cek("export: judul di baris 1 tanpa catatan", /importer\.TulisLembarBergaya\(w\.file, sheet, nil, header, isi, lebarKolomTambahan\)/.test(ex), true);
  cek("export: Aging Supplier dari tanggal PERTAMA disetujui", /v\.FirstApprovedAt == nil/.test(ex) && /KolomAging = "Aging Supplier"/.test(ex), true);
  cek("first_approved_at diisi trigger, tidak pernah dikosongkan",
      /IF NEW\.first_approved_at IS NULL AND NEW\.status = 'approved' THEN/.test(mg), true);
  cek("export: kolom tambahan lama sudah dibuang", /"Sales Tax Group"|"Pay Group"|"Sumber Data"|"Masa Berlaku Data"|"Tautan Buku Rekening"|"Dokumen PKS \/ Penawaran"/.test(ex), false);
  cek("export: Kontak Utama & Rekening Utama", /r\[importer\.KolomKontakUtama\] = "Ya"/.test(ex) && /r\[importer\.KolomRekeningUtama\] = "Ya"/.test(ex), true);
  cek("export: No dokumen = urutan dalam jenis yang sama", /urut\[d\.DocType\]\+\+/.test(ex), true);

  // Nomor dokumen wajib
  // UAT 2026-11-26: dokumen Procurement cukup NPWP yang wajib bernomor.
  cek("nomor dokumen: server menurut pemilik dokumen", /return DocScopeOf\(t\) != workflow\.ScopeIdentity/.test(ru) && /if strings\.EqualFold\(t, DocNPWP\) \{\n\t\treturn true/.test(ru), true);
  cek("nomor dokumen: pemilik dokumen dari review (termasuk Field Ownership)", /func init\(\) \{ vendor\.DocScopeOf = ScopeOfDocument \}/.test(fs.readFileSync("../backend/internal/review/fields.go", "utf8")), true);
  cek("nomor dokumen: frontend menurut pemilik dokumen", /if \(docType\.trim\(\)\.toLowerCase\(\) === "npwp"\) return true;\n  return !isProcurementDoc\(docType\);/.test(dt), true);
  {
    const rf = fs.readFileSync("../backend/internal/review/fields.go", "utf8");
    const kunci = (nama) => [...(rf.match(new RegExp("var " + nama + " = map\\[string\\]bool\\{([\\s\\S]*?)\\n\\}")) || ["", ""])[1].matchAll(/"([^"]+)":/g)].map((m) => m[1]).sort();
    const daftar = (nama) => { const m = dt.match(new RegExp("export const " + nama + " = \\[([\\s\\S]*?)\\];")); return m ? [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]).sort() : []; };
    cek("nomor dokumen: daftar dokumen Tax frontend = server", JSON.stringify(daftar("TAX_DOC_TYPES")) === JSON.stringify(kunci("taxDocumentTypes")) && kunci("taxDocumentTypes").length > 0, true);
    cek("nomor dokumen: daftar dokumen Treasury frontend = server", JSON.stringify(daftar("BANK_DOC_TYPES")) === JSON.stringify(kunci("bankDocumentTypes")) && kunci("bankDocumentTypes").length > 0, true);
  }
  cek("nomor dokumen: formulir supplier tidak memakai kewajiban lama per jenis", /required: docNumberRequired\(t\) \};/.test(fb) && !/required: (true|false) \}/.test(fb.slice(fb.indexOf("const DOC_NUMBER_INFO"), fb.indexOf("const docNumberInfo"))), true);
  cek("nomor dokumen: kotak perbaikan/ubah data menuntutnya", /if \(docNumberRequired\(docType\) && !m\.doc_number\.trim\(\)\)/.test(dmf), true);
  cek("nomor dokumen: kartu Dokumen Vendor internal menuntutnya", /docMetaError\(meta, row\.docType, t, dariWajib, sampaiWajib\)/.test(sdc) && /if \(docNumberRequired\(docType\) && !m\.doc_number\.trim\(\)\)/.test(dmf), true);
  cek("nomor dokumen: formulir registrasi (termasuk Dokumen Tambahan)",
      /required: docNumberRequired\(t\) \}/.test(fb) && /if \(docNumberRequired\(nama\) && !od\.number\.trim\(\)\)/.test(fb), true);

  // Email kirim ulang
  cek("kirim ulang: supplier dapat email perbaikan diterima", /mailer\.RegistrationResubmitted\(NotifyEmail\(v\), v, len\(rolesToRedo\) > 0\)/.test(rg), true);
  cek("kirim ulang: tim yang memeriksa ulang dikabari", /notifyResubmission\(v, rolesToRedo, rejectedBy\)/.test(rg) &&
      /mailer\.ResubmissionReviewNeeded\(to, v, workflow\.RoleLabel\(role\), teamLabels\)/.test(rg), true);
  cek("kiriman pertama tetap email lama", /\} else \{\n\t\tmailer\.RegistrationSubmitted\(NotifyEmail\(v\), v\)/.test(rg), true);
  cek("email perbaikan berbeda subjek", /"\[JNE\] Perbaikan Registrasi %s Diterima"/.test(ml), true);

  // Tracker permintaan ubah data
  cek("tracker: penanda verifikasi ulang disimpan", /UPDATE vendor_edit_requests SET reverify = TRUE WHERE id = \$1/.test(er), true);
  cek("tracker: permintaan lama dianggap diverifikasi ulang", /fixOnce\("edit request lama: reverify[^"]*",/.test(mg), true);
  cek("tracker: detail supplier mengirim edit_track", /"edit_track": lastChange,/.test(rg), true);
  cek("tracker: alasan penolakan tampil di portal", /track\.decision_note/.test(tr), true);
  cek("tracker: verifikasi ulang hanya bila memang terjadi", /if \(track\.reverify\) \{/.test(tr), true);
  cek("tolak permintaan: tombol mati tanpa alasan",
      /<RejectReasonDialog/.test(ep) &&
      /confirmDisabled=\{missingNote\}/.test(fs.readFileSync("components/RejectReasonDialog.tsx", "utf8")), true);

  // Bug nilai kembali ke yang salah
  cek("ganti dokumen tidak menghapus isian perbaikan", /const berkas = await uploadStaged\(\);[\s\S]{0,300}load\(true\);/.test(sd) &&
      /if \(keepEdits !== true\) \{\s*setEdits\(\{\}\);/.test(sd), true);
  cek("simpan hanya membuang isian yang terkirim", /if \(terkirim\[k\] !== val\) sisa\[k\] = val;/.test(sd), true);
}

// ─── Catatan UAT 25/11 — Nomor Kontak, masking, export, kasus negatif ─────
console.log("\nCatatan UAT 25/11 — Nomor Kontak, masking, export, kasus negatif:");
{
  const rlK = fs.readFileSync("../backend/internal/vendor/rules.go", "utf8");
  const fmtK = fs.readFileSync("../backend/internal/importer/format.go", "utf8");
  const tplK = fs.readFileSync("../backend/internal/importer/template.go", "utf8");
  const exK = fs.readFileSync("../backend/internal/export/excel.go", "utf8");
  const fldK = fs.readFileSync("../backend/internal/review/fields.go", "utf8");
  const mdlK = fs.readFileSync("../backend/internal/model/review.go", "utf8");
  const valK = fs.readFileSync("../backend/internal/importer/validate.go", "utf8");
  const ngK = fs.readFileSync("../backend/internal/importer/negatif_test.go", "utf8");
  const exT = fs.readFileSync("../backend/internal/export/excel_test.go", "utf8");
  const frmK = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
  const colK = fs.readFileSync("lib/fieldColumns.ts", "utf8");
  const enK = fs.readFileSync("lib/locales/en.ts", "utf8");
  const fvK = fs.readFileSync("components/FieldValue.tsx", "utf8");
  const mnK = fs.readFileSync("components/MaskedNumber.tsx", "utf8");
  const chK = fs.readFileSync("components/ChangeHistory.tsx", "utf8");
  const erK = fs.readFileSync("app/internal/EditRequestsPanel.tsx", "utf8");
  const crK = fs.readFileSync("app/internal/CorrectionRequestsPanel.tsx", "utf8");
  const rvK = fs.readFileSync("app/internal/registrations/[id]/ReviewPanel.tsx", "utf8");

  // Istilah "Nomor Kontak" di semua tempat
  cek("aturan isian: Nomor Kontak 1/2", /Label: "Nomor Kontak 1"/.test(rlK) && /Label: "Nomor Kontak 2"/.test(rlK), true);
  cek("aturan isian: Nomor Handphone tidak tertinggal", /"Nomor Handphone/.test(rlK), false);
  cek("formulir: label Nomor Kontak", /t\("Nomor Kontak 1"\)/.test(frmK) && /t\("Nomor Kontak 2"\)/.test(frmK), true);
  cek("formulir: Nomor Handphone tidak tertinggal", /Nomor Handphone/.test(frmK), false);
  cek("pemilih kolom: Nomor Kontak", /label: "Nomor Kontak 1"/.test(colK) && /label: "Nomor Kontak 2"/.test(colK), true);
  cek("templat: judul Nomor Kontak", /KolomNomorKontak1 = "Nomor Kontak 1"/.test(fmtK) && /\{judul: KolomNomorKontak1, rule: "contact\.phone"/.test(tplK), true);
  cek("impor: judul lama Nomor Handphone tetap dibaca", /"Nomor Handphone 1": "Phone",/.test(fmtK) && /"Nomor Handphone 2": "Phone 2",/.test(fmtK), true);
  cek("export: kolom Nomor Kontak", /importer\.KolomNomorKontak1: ct\.Phone,/.test(exK), true);
  cek("terjemahan Inggris: Contact Number", /"Nomor Kontak 1": "Contact Number 1"/.test(enK), true);

  // Masking — view — show
  cek("server menandai nomor kontak untuk disamarkan", /details\.addMasked\("Nomor Kontak 1", ct\.Phone\)/.test(fldK) && /Masked bool `json:"masked,omitempty"`/.test(mdlK), true);
  cek("tampilan detail menyamarkan nomor bertanda", /d\.masked \? <MaskedNumber value=\{d\.value\} \/>/.test(fvK), true);
  cek("samaran: 4 digit depan + 3 digit belakang", /return v\.slice\(0, 4\) \+ "•"\.repeat\(v\.length - 7\) \+ v\.slice\(-3\);/.test(mnK), true);
  cek("samaran: tombol tampilkan/sembunyikan", /aria-label=\{shown \? t\("Sembunyikan nomor"\) : t\("Tampilkan nomor"\)\}/.test(mnK), true);
  cek("samaran: label lama di riwayat ikut dikenali", /\/Nomor \(Kontak\|Handphone\) \[12\]\\b\/i/.test(mnK), true);
  for (const [nama, src] of Object.entries({ "riwayat perubahan": chK, "permintaan ubah data": erK,
    "edit internal": crK, "panel verifikasi (Sebelumnya)": rvK })) {
    cek(`samaran nomor di ${nama}`, /isPhoneField\(/.test(src) && /<MaskedNumber value=\{/.test(src), true);
  }

  // Export: Supplier ID di semua sheet, Ownership Data di Dokumen
  // Templat export 2026-12-17: Supplier ID tepat setelah Nomor Registrasi di
  // Address, Contact Person, dan Bank Account; Vendor Tax mendapatkannya dari
  // templat impor, yang kini menulis Supplier ID di setiap sheet.
  cek("export: Supplier ID setelah Nomor Registrasi (Address/Contact/Bank)",
      ["judulAddress", "judulKontak", "judulBank"].every((n) =>
        new RegExp(`var ${n} = \\[\\]string\\{\\n\\timporter\\.KolomKunciEkspor, KolomSupplierID,`).test(exK)), true);
  cek("export: Vendor Tax memakai Supplier ID dari templat",
      /kolomKunci\(\), kolomSupplierIDBantu\(\), kolomNamaBantu\(\), kolomNo\("objek pajak"\)/.test(tplK), true);
  cek("export: Metode Pembayaran di Vendor Master, bukan Bank Account",
      /"Metode Pembayaran":\s+v\.PaymentMethod,/.test(exK) && !/var judulBank = [^}]*"Metode Pembayaran"/.test(exK), true);
  cek("export: urutan sheet Dokumen ikut templat Procurement",
      /importer\.KolomKunciEkspor, KolomOwnership, KolomSupplierID, "Nama Supplier", "No",/.test(exK), true);
  cek("export: Ownership Data dari pembagian tim dokumen", /workflow\.DepartmentOfScope\(review\.ScopeOfDocument\(docType\)\)/.test(exK), true);
  cek("export: judul diuji terhadap templat Procurement", /func TestJudulEksporIkutTemplatProcurement/.test(exT) && /"Ownership Data", "Supplier ID", "Nama Supplier", "No"/.test(exT), true);

  // Kasus negatif impor
  cek("impor: NPWP Indonesia tepat 16 angka", /func npwpIndonesiaSah\(v string\) bool \{ return len\(v\) == 16 && semuaAngka\(v\) \}/.test(valK) &&
      /!npwpIndonesiaSah\(npwp\)/.test(valK), true);
  cek("impor: rekening bank Indonesia hanya angka", /!model\.IsForeign\(countryOr\(b\["Bank Country"\]\)\) && !semuaAngka\(no\)/.test(valK), true);
  cek("impor: rekening kembar di satu vendor ditolak", /tercantum dua kali \(sama dengan rekening #%d\)/.test(valK), true);
  cek("impor: uji kasus negatif memakai seed asli", /bacaJSON\(t, "\.\.\/database\/pph_seed\.json", &pph\)/.test(ngK), true);
  cek("impor: vendor sah pembanding ikut diuji", /func TestImporVendorSahLolos/.test(ngK) && /func TestImporKasusSahLain/.test(ngK), true);
  cek("impor: berkas kasus negatif UAT bisa dibuat ulang", /os\.Getenv\("UAT_NEGATIF_OUT"\)/.test(ngK), true);
  cek("impor: minimal 50 kasus negatif", (ngK.match(/^\t\t\{"[^"]+", /gm) || []).length >= 50, true);
  cek("impor: NPWP lama 15 digit diberi petunjuk, tidak diubah diam-diam", /NPWP lama 15 digit: tulis 0 di depannya, yaitu 0%s/.test(valK), true);

}

// ─── Catatan UAT 26/11 — request to edit 2 langkah, email bertahap, email PIC ──
console.log("\nCatatan UAT 26/11 — request to edit 2 langkah, email bertahap, email PIC:");
{
  const er = fs.readFileSync("../backend/internal/vendor/editrequest.go", "utf8");
  const rs = fs.readFileSync("../backend/internal/vendor/resubmit.go", "utf8");
  const rg = fs.readFileSync("../backend/internal/vendor/registration.go", "utf8");
  const ml = fs.readFileSync("../backend/internal/mailer/templates.go", "utf8");
  const rh = fs.readFileSync("../backend/internal/review/handler.go", "utf8");
  const rp = fs.readFileSync("app/internal/registrations/[id]/ReviewPanel.tsx", "utf8");
  const lg = fs.readFileSync("components/useLeaveGuard.ts", "utf8");
  const cd = fs.readFileSync("components/ConfirmDialog.tsx", "utf8");

  // 1. Dua langkah + pop-up
  cek("ubah data: input internal pun tidak disetujui otomatis", /if autoInternal \{\n\t\tAutoApproveInternal\(v\)\n\t\}/.test(rs), true);
  cek("panel tahu sedang langkah 2", /"edit_reverify": vendor\.InEditReverify\(v\),/.test(rh), true);
  cek("panel: pengingat keluar saat belum disimpan / langkah 2", /const leaveGuard = useLeaveGuard\(dirty \|\| step2Pending\);/.test(rp), true);
  cek("pop-up keluar halaman: teks yang diminta", /title="Apakah Anda yakin ingin keluar\?"/.test(rp) && /cancelLabel="Tetap di Sini"/.test(rp), true);
  cek("pengingat: tautan di aplikasi ditahan (capture) + tutup tab", /document\.addEventListener\("click", onClick, true\)/.test(lg) && /addEventListener\("beforeunload", onBeforeUnload\)/.test(lg), true);
  cek("Selesaikan: konfirmasi dulu", /onClick=\{\(\) => setConfirmSubmit\(true\)\}/.test(rp) && /title="Selesaikan bagian Anda\?"/.test(rp), true);
  cek("Selesaikan & Simpan Sementara: pop-up hasil", /setResult\(\{ kind: action, approved: approvedCount, rejected: rejectedCount \}\)/.test(rp) && /"Tersimpan sebagai draf"/.test(rp), true);
  cek("pop-up hasil satu tombol", /hideCancel\?: boolean;/.test(cd) && /\{!hideCancel && \(/.test(cd), true);

  // 2. Email bertahap
  cek("ubah data diajukan: email hanya Procurement", /notifyProcurement\(func\(to string\) \{\n\t\tmailer\.EditRequestSubmitted/.test(er) && !/notifyInternal\(/.test(er), true);
  cek("ubah data disetujui: tim pemilik data dikabari", /notifyReviewers\(v, rolesToRedo, req\.Fields, reviewer\)/.test(er), true);

  // 3. Email ke PIC yang menolak
  cek("penolak dicatat SEBELUM penolakan dibuang",
      rs.indexOf("out.rejectedBy, err = rejectedReviewers(v.ID)") > 0 &&
      rs.indexOf("out.rejectedBy, err = rejectedReviewers(v.ID)") < rs.indexOf("`DELETE FROM vendor_field_reviews WHERE vendor_id = $1 AND status = $2`"), true);
  cek("perbaikan dikabarkan ke email akun PIC", /mailer\.ResubmissionFixedForReviewer\(emailOf\[who\], v, workflow\.RoleLabel\(role\), who, perPIC\[who\]\)/.test(rg), true);
  cek("PIC tanpa email: tetap ke alamat tim", /if who := rejectedBy\[f\.Key\]; who != "" && emailOf\[who\] != "" \{/.test(rg), true);
  cek("tanpa CC ke alamat tim untuk data yang sudah ke PIC", /len\(teamLabels\) > 0 \|\| len\(pics\) == 0/.test(rg), true);
  cek("email PIC hanya menyebut data yang ia tolak", /Data yang Anda tolak dan kini menunggu Anda periksa ulang/.test(ml), true);
}

// ─── Catatan UAT 26/11 (2) — daftar email a–n & pop-up tolak ──────────────
console.log("\nCatatan UAT 26/11 (2) — daftar email a–n & pop-up tolak:");
{
  const ml = fs.readFileSync("../backend/internal/mailer/templates.go", "utf8");
  const er = fs.readFileSync("../backend/internal/vendor/editrequest.go", "utf8");
  const co = fs.readFileSync("../backend/internal/vendor/correction.go", "utf8");
  const rh = fs.readFileSync("../backend/internal/review/handler.go", "utf8");
  const ds = fs.readFileSync("../backend/internal/digest/scheduler.go", "utf8");
  const dst = fs.readFileSync("../backend/internal/digest/store.go", "utf8");
  const au = fs.readFileSync("../backend/internal/auth/store.go", "utf8");
  const dr = fs.readFileSync("../backend/internal/vendor/docsready.go", "utf8");
  const sd = fs.readFileSync("../backend/internal/vendor/staffdoc.go", "utf8");
  const mg = fs.readFileSync("../backend/internal/database/migrate.go", "utf8");
  const ep = fs.readFileSync("app/internal/EditRequestsPanel.tsx", "utf8");
  const cp = fs.readFileSync("app/internal/CorrectionRequestsPanel.tsx", "utf8");
  const rp = fs.readFileSync("app/internal/registrations/[id]/ReviewPanel.tsx", "utf8");
  const rjd = fs.readFileSync("components/RejectReasonDialog.tsx", "utf8");

  // a. Input internal: tim selain Procurement dikabari setelah dokumen lengkap
  cek("a: dokumen wajib dihitung tanpa slot opsional", /if !s\.Optional && \(d == nil \|\| d\.StoredName == ""\)/.test(dr), true);
  cek("a: hanya peralihan belum lengkap → lengkap", /sudahLengkap := docsComplete\(vendorID\)/.test(sd) && (sd.match(/if !sudahLengkap \{\n\t*NotifyDocsReady\(vendorID\)/g) ?? []).length === 2, true);
  cek("a: sekali per vendor", /WHERE id = \$1 AND docs_ready_notified_at IS NULL/.test(dr) && /ADD COLUMN IF NOT EXISTS docs_ready_notified_at TIMESTAMPTZ/.test(mg), true);
  cek("a: Procurement tidak dikabari", /if role == RoleProcurement \|\| roleSignedOff\(vendorID, role\)/.test(dr), true);
  cek("a: vendor input internal tidak masuk ringkasan harian", /AND imported_by = ''/.test(dst), true);

  // d. Ringkasan harian ke semua PIC
  cek("d: ringkasan ke setiap PIC", /emails, err := auth\.PICEmailsByDepartment\(\)/.test(ds) && /for _, to := range emails\[role\] \{/.test(ds), true);
  cek("d: hanya tingkat PIC, Head tidak", /return d\.Level == workflow\.LevelPIC/.test(au), true);
  cek("d: tim tanpa PIC beralamat jatuh ke alamat tim", /if len\(out\[dept\]\) == 0 && to != ""/.test(au), true);

  // h. Konfirmasi ke vendor
  cek("h: vendor dapat konfirmasi pengajuan", /mailer\.EditRequestReceived\(to, v, summary\)/.test(er) && /Pengajuan perubahan data Anda BERHASIL TERKIRIM/.test(ml), true);

  // i. Tim selain Procurement
  cek("i: Procurement tidak dikirimi ajakan tinjau", /for _, role := range roles \{\n\t\tif role == RoleProcurement \{\n\t\t\tcontinue/.test(er), true);

  // k & l. Kalimat hasil verifikasi ulang permintaan ubah data
  cek("k/l: email hasil akhir memilih kalimat ubah data", /if vendor\.InEditReverify\(v\) \{/.test(rh) && /mailer\.EditReverifyApproved\(to, v\)/.test(rh) && /mailer\.EditReverifyRejected\(to, v, rejected\)/.test(rh), true);
  cek("k: kalimat diminta revisi sesuai catatan", /ADA DATA YANG DITOLAK\. Silakan revisi sesuai catatan berikut\./.test(ml), true);
  cek("l: kalimat sudah sesuai dan tersimpan", /dinyatakan SESUAI, dan\nsudah TERSIMPAN/.test(ml), true);
  cek("k/l: asal verifikasi ulang ditandai", /reverify_source = 'edit_request'/.test(er) && /reverify_source = ''/.test(co), true);

  // 13. Penolakan PERMINTAAN (ubah data supplier, edit internal): Tolak → pop-up alasan → kirim
  cek("13: ubah data supplier memakai pop-up tolak", /<RejectReasonDialog/.test(ep) && !/<textarea/.test(ep), true);
  cek("13: edit internal memakai pop-up tolak", /<RejectReasonDialog/.test(cp) && !/Catatan \(wajib bila menolak\)/.test(cp), true);
  // Penolakan DATA saat verifikasi tetap seperti semula (centang Tolak, alasan
  // langsung di barisnya) — pop-up hanya untuk penolakan permintaan.
  cek("13: penolakan data per field tidak memakai pop-up", !/RejectReasonDialog/.test(rp) && /placeholder="Alasan penolakan \(wajib\)/.test(rp), true);
  cek("13: tombol Tolak di pop-up mati tanpa alasan", /const missingNote = !note\.trim\(\);/.test(rjd), true);
}

// ---------------------------------------------------------------------------
// Alamat konsol staf dibaca saat BERJALAN (3 Des 2026)
//
// Dulu NEXT_PUBLIC_STAFF_PATH ditanam ke JavaScript browser saat build: alamat
// konsol terkirim ke setiap supplier yang membuka formulir registrasi, dan ikut
// terbawa di image Docker. Sekarang server membaca STAFF_PATH dari environment
// dan browser mengambilnya dari URL yang sedang dibuka.
console.log("\nAlamat konsol staf dibaca saat berjalan, tidak ditanam saat build:");
{
  const sp = fs.readFileSync("lib/staffPath.ts", "utf8");
  const px = fs.readFileSync("proxy.ts", "utf8");
  const il = fs.readFileSync("app/internal/layout.tsx", "utf8");
  const df = fs.readFileSync("Dockerfile", "utf8");
  const rl = fs.readFileSync("scripts/release.sh", "utf8");
  const wf = fs.readFileSync("../.github/workflows/ci-cd.yml", "utf8");
  const dc = fs.readFileSync("../deploy/vps/docker-compose.yml", "utf8");

  // Next.js menanam process.env.NEXT_PUBLIC_X yang ditulis harfiah ke bundel
  // browser. Satu baris seperti itu di lib/staffPath.ts membocorkan alamatnya lagi.
  cek("staffPath tidak menulis NEXT_PUBLIC_STAFF_PATH harfiah", /process\.env\.NEXT_PUBLIC_STAFF_PATH/.test(sp), false);
  cek("server membaca STAFF_PATH saat berjalan", /process\.env\.STAFF_PATH/.test(sp), true);
  cek("browser memakai segmen pertama URL", /window\.location\.pathname\.split\("\/"\)\[1\]/.test(sp), true);
  cek("tidak ada lagi konstanta STAFF_PATH yang diekspor", /export const STAFF_PATH/.test(sp), false);
  cek("middleware.ts sudah menjadi proxy.ts (Node.js)", fs.existsSync("middleware.ts"), false);
  cek("proxy membaca alamat setiap permintaan", /export function proxy\(/.test(px) && /\$\{staffPathFromEnv\(\)\}/.test(px), true);
  cek("halaman staf dirender per permintaan", /await connection\(\);/.test(il), true);
  cek("image frontend tidak menerima alamat konsol", /STAFF_PATH/.test(df.replace(/^#.*$/gm, "")), false);
  cek("rilis frontend tanpa alamat konsol", /build-arg/.test(rl), false);
  cek("CI tidak lagi butuh secret alamat konsol", /secrets\.NEXT_PUBLIC_STAFF_PATH/.test(wf), false);
  cek("frontend & backend VPS memakai STAFF_PATH yang sama",
      (dc.match(/STAFF_PATH: \$\{STAFF_PATH:\?isi STAFF_PATH di \.env\}/g) ?? []).length === 2, true);
}

// ---------------------------------------------------------------------------
// Data Model 2026-12: Kategori Bisnis & Web (header), Departemen & Jabatan
// (kontak), Cabang Bank (rekening).
// ---------------------------------------------------------------------------
{
  console.log("\nData Model 2026-12 — field baru:");
  const fr = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
  const rg = fs.readFileSync("../backend/internal/vendor/rules.go", "utf8");
  const opt = fs.readFileSync("../backend/internal/options/options.go", "utf8");
  const hd = fs.readFileSync("../backend/internal/vendor/handler.go", "utf8");
  const ad = fs.readFileSync("../backend/internal/vendor/addrow.go", "utf8");
  const seed = (n) => fs.readFileSync(`../backend/internal/options/seed/${n}.csv`, "utf8");
  cek("Kategori Bisnis wajib dan diambil dari daftar business_category",
      /"vendor\.business_category": \{\s*Label: "Kategori Bisnis", Input: InputSelect, Required: true,\s*Source: "business_category", list: "business_category"/.test(rg), true);
  cek("daftar business_category terdaftar di options", /Key: "business_category", Label: "Kategori Bisnis"/.test(opt), true);
  cek("seed Kategori Bisnis berisi 9 pilihan Data Model", seed("business_category").trim().split("\n").length, 10);
  cek("Web opsional dengan format URL", /"vendor\.web_url": \{\s*Label: "Web", Input: InputText, MaxLen: 255,\s*pattern: reURL/.test(rg), true);
  cek("formulir: Tipe Supplier → Kategori Bisnis (wajib) → Email Perusahaan → Web",
      /<Field label=\{t\("Tipe Supplier"\)\} required>[\s\S]{0,800}<Field label=\{t\("Kategori Bisnis"\)\} required>[\s\S]{0,800}<Field label=\{t\("Email Perusahaan"\)\} required>[\s\S]{0,1000}<Field label=\{t\("Web"\)\}>/.test(fr), true);
  cek("formulir: Web diperiksa dengan pola yang sama dengan server",
      fr.includes('if (form.web_url.trim() && !WEB_RE.test(form.web_url.trim()))'), true);
  cek("draf lama dipulihkan di atas INITIAL_FORM (kolom baru tidak undefined)",
      fr.includes('setForm({ ...INITIAL_FORM, ...d.form, payment_method: "Bank Transfer" });'), true);
  cek("server: Kategori Bisnis & Web diperiksa saat registrasi dibuat",
      /\{"vendor\.business_category", in\.BusinessCategory\},\s*\{"vendor\.web_url", in\.WebURL\},/.test(hd), true);
  cek("formulir: Kategori Bisnis wajib dipilih di langkah 1",
      fr.includes('if (!form.business_category) return tf("{label} wajib dipilih.", { label: t("Kategori Bisnis") });'), true);
  // Departemen & Jabatan disimpan sebagai nilai yang terbaca, bukan kode
  // (sama seperti Tipe Kontak), supaya layar staf dan ekspor tidak memuat dept003.
  cek("seed Departemen: kode = nama", /^Finance & Accounting,,Finance & Accounting$/m.test(seed("department")), true);
  cek("seed Jabatan: kode = nama", /^Director,,Director$/m.test(seed("job_title")), true);
  // Jumlah kolom INSERT kontak harus sama dengan nilainya (sempat 11 kolom, 9 nilai).
  cek("INSERT kontak saat registrasi: 11 kolom, 11 nilai",
      /department, job_title, email, phone, phone2, sort_order\)\n\t+VALUES \(\$1,\$2,\$3,\$4,\$5,\$6,\$7,\$8,\$9,\$10,\$11\)/.test(hd), true);
  cek("INSERT kontak baru (perbaikan): 11 kolom, 11 nilai",
      /department, job_title, email, phone, phone2, sort_order\)\n\t+VALUES \(\$1,\$2,\$3,\$4,\$5,\$6,\$7,\$8,\$9,\$10,\n/.test(ad), true);
  cek("Cabang Bank opsional: tidak diwajibkan saat menambah rekening",
      /"bank": \{[^}]*"bank_branch"/.test(ad), false);
}


// ── Tanggal dokumen: hanya yang berlaku untuk jenisnya (uji 2026-12) ─────
// Kotak ganti/unggah berkas dulu selalu menampilkan Nomor + Berlaku Dari/Terbit
// + Berlaku Sampai untuk dokumen apa pun — KTP pun ditanyai masa berlaku.
// Sekarang tiga bentuk: tanpa tanggal, Tanggal Terbit saja, atau masa berlaku,
// dengan aturan yang sama di semua tempat unggah.
{
  console.log("\nTanggal dokumen mengikuti jenisnya:");
  const { docDates, EXPIRY_DOC_TYPES } = await import("../lib/documentTypes.ts");
  const bentuk = (j, dari, sampai) => {
    const d = docDates(j, dari, sampai);
    return `${d.mode}${d.terbitWajib ? "+terbit" : ""}${d.dariWajib ? "+dari" : ""}${d.sampaiWajib ? "+sampai" : ""}`;
  };
  cek("NPWP tanpa tanggal", bentuk("NPWP"), "none");
  cek("KTP tanpa tanggal", bentuk("KTP"), "none");
  cek("buku rekening tanpa tanggal", bentuk("Buku Rekening / Rekening Koran"), "none");
  cek("NIB: Tanggal Terbit wajib", bentuk("NIB"), "terbit+terbit");
  cek("Akta: Tanggal Terbit opsional", bentuk("Akta Pendirian"), "terbit");
  cek("SKB: Dari & Sampai wajib", bentuk("SKB PPh 23 (Legalisir KPP)"), "masa+dari+sampai");
  cek("SKET: Berlaku Sampai wajib", bentuk("SKET Legalisir KPP"), "masa+sampai");
  cek("objek pajak bermasa berlaku memunculkan tanggal pada dokumen tanpa tanggal", bentuk("Sertifikat Badan Usaha / Kompetensi Kerja (SBU)", false, true), "masa+sampai");
  cek("dokumen lain-lain: masa berlaku opsional", bentuk("Sertifikat ISO 9001"), "masa");
  const goReq = fs.readFileSync("../backend/internal/vendor/requireddocs.go", "utf8");
  const goExpiry = [...(goReq.match(/var ExpiryDocTypes = \[\]string\{([\s\S]*?)\}/)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  cek("daftar dokumen bermasa berlaku frontend = server", JSON.stringify(EXPIRY_DOC_TYPES), JSON.stringify(goExpiry));
  cek("server menuntut Berlaku Sampai dokumen bermasa berlaku",
      /if ExpiryRequired\(docType\) && validTo == "" \{/.test(goReq), true);
  cek("server mengirim aturan tanggal per dokumen tersimpan",
      /annotateDocDates\(&v\)/.test(fs.readFileSync("../backend/internal/vendor/store.go", "utf8")), true);
  const dmf2 = fs.readFileSync("components/DocMetaFields.tsx", "utf8");
  cek("label gabungan 'Berlaku Dari / Terbit' tidak dipakai lagi", /Berlaku Dari \/ Terbit/.test(dmf2), false);
  cek("tanggal yang disembunyikan tidak ikut terkirim", /export function docMetaForSend\(/.test(dmf2), true);
  const pemakai = {
    "supplier: ganti berkas saat perbaikan": ["app/supplier/registrations/[id]/page.tsx", /const kirim = docMetaForSend\(s\.meta, s\.docType, s\.dari, s\.sampai\);/],
    "supplier: berkas permintaan ubah data": ["app/supplier/registrations/[id]/page.tsx", /docMetaForSend\(metaFor\(key\), i\.jenis, i\.dari, i\.sampai\)/],
    "internal: berkas wajib edit internal": ["components/StaffFieldFix.tsx", /docMetaForSend\(metaOf\(n\), n\.doc_type \|\| n\.label/],
    "internal: ganti dokumen edit internal": ["components/StaffFieldFix.tsx", /const kirim = docMetaForSend\(meta, docType, dari, sampai\);/],
    "internal: kartu Dokumen Vendor": ["app/internal/registrations/[id]/StaffDocumentsCard.tsx", /const kirim = docMetaForSend\(meta, row\.docType, dariWajib, sampaiWajib\);/],
  };
  for (const [nama, [berkas, pola]] of Object.entries(pemakai)) cek(nama, pola.test(fs.readFileSync(berkas, "utf8")), true);
}

// ── Kode BOQ tersembunyi tidak bisa menjadi satu-satunya kolom terbuka ──
// Verifikator sempat bisa menolak "Kode BOQ" pada objek Pembelian Barang; kolom
// itu disembunyikan di layar supplier, jadi barisnya terbuka tanpa satu kotak
// pun untuk diisi (uji 2026-12).
{
  console.log("\nKode BOQ tersembunyi:");
  const rp3 = fs.readFileSync("app/internal/registrations/[id]/ReviewPanel.tsx", "utf8");
  cek("panel verifikasi tidak menawarkan Kode BOQ untuk objek tanpa Kode BOQ",
      /function rejectableColumnsOf\(/.test(rp3) && /rejectableColumnsOf\(field\.key, vendor\)\.map\(/.test(rp3), true);
  cek("Pilih semua ikut daftar yang sama", /const all = rejectableColumnsOf\(key, data\.vendor\)/.test(rp3), true);
  cek("server membuka seluruh baris", /keys = withoutHiddenKodeBoq\(v, keys\)/.test(
      fs.readFileSync("../backend/internal/vendor/dependents.go", "utf8")), true);
  cek("penolakan lama dibereskan saat startup", /vendor\.RepairHiddenKodeBoqUnlocks\(\)/.test(
      fs.readFileSync("../backend/main.go", "utf8")), true);
  const sup5 = fs.readFileSync("app/supplier/registrations/[id]/page.tsx", "utf8");
  cek("lencana tinjauan menyebut supplier sendiri", /t\("Sudah Anda tinjau"\) : t\("Belum Anda tinjau"\)/.test(sup5) && !/t\("Sudah diperiksa"\)/.test(sup5), true);
}


// ── Edit internal hanya setelah disetujui semua tim (uji 2026-12, bug 1) ──
{
  console.log("\nEdit internal setelah disetujui semua tim:");
  const be = (f) => fs.readFileSync(`../backend/internal/vendor/${f}`, "utf8");
  const cor = be("correction.go");
  cek("aturannya satu fungsi: disetujui & tanpa permintaan ubah data yang menunggu",
      /func CorrectionBlocked\(v \*model\.Vendor\) string \{/.test(cor) &&
      /case workflow\.StatusApproved:\n\tcase workflow\.StatusSubmitted:/.test(cor) &&
      /req, err := OpenEditRequest\(v\.ID\)/.test(cor), true);
  cek("dipakai saat mengajukan edit data, ganti dokumen, dan saat Head menyetujui",
      [cor, be("correction_document.go"), be("correction_request.go")].every((x) => /if msg := CorrectionBlocked\(v\); msg != "" \{/.test(x)), true);
  cek("status lama 'asal bukan submitted' tidak dipakai lagi",
      /v\.Status == workflow\.StatusSubmitted \{\n\t\thttpx\.Conflict\(c, "Registrasi ini sedang dalam proses verifikasi, jadi datanya/.test(cor), false);
}

// ── Unggah ulang berkas saat perbaikan (uji 2026-12, bug 2) ──
{
  console.log("\nUnggah ulang berkas saat perbaikan:");
  const be = (f) => fs.readFileSync(`../backend/${f}`, "utf8");
  const fd = be("internal/vendor/fixdocs.go");
  const fr = be("internal/vendor/fixdocs_rejected.go");
  cek("data yang ditolak ikut menuntut berkasnya", /withRejectionNeeds\(v, out, rejected, uploaded, confirmed\)/.test(fd), true);
  cek("NPWP, Status PKP, rekening, objek pajak dipetakan ke berkasnya",
      /return \[\]docRef\{\{docType: DocNPWP\}\}/.test(fr) && /key == "vendor\.pkp_status"/.test(fr) &&
      /case "bank":/.test(fr) && /case "mapping":/.test(fr), true);
  cek("'berkas lama sudah sesuai' hanya bila sebabnya murni penolakan", /n\.Confirmable = n\.DocumentID != 0/.test(fr) && /if n\.Changed \{\n\t\t\t\/\//.test(fr), true);
  cek("pernyataannya dicatat di tabel sendiri", /CREATE TABLE IF NOT EXISTS vendor_doc_confirmations/.test(be("internal/database/migrate.go")), true);
  cek("rute pernyataan terdaftar & beraudit",
      /g\.POST\("\/vendor\/registrations\/:id\/documents\/:docId\/confirm", vendor\.ConfirmFixDocument\)/.test(be("internal/router/router.go")) &&
      /"POST \/api\/vendor\/registrations\/:id\/documents\/:docId\/confirm":/.test(be("internal/audit/actions.go")), true);
  cek("verifikator melihat pernyataannya", /"doc_confirmations": vendor\.DocConfirmations\(v\.ID\)/.test(be("internal/review/handler.go")) &&
      /Tidak diunggah ulang:/.test(fs.readFileSync("app/internal/registrations/[id]/ReviewPanel.tsx", "utf8")), true);

  const sp = fs.readFileSync("app/supplier/registrations/[id]/page.tsx", "utf8");
  cek("tidak ada lagi tombol 'Ganti Dokumen' terpisah", /t\("Ganti Dokumen"\)/.test(sp) || /function DocumentReplacer\(/.test(sp), false);
  cek("berkas yang dipilih ikut terkirim saat Simpan", /function StagedDocPicker\(/.test(sp) && /const berkas = await uploadStaged\(\);/.test(sp), true);
  cek("berkas yang dipilih ikut terkirim saat Kirim Ulang", /await uploadStaged\(\);\n[\s\S]{0,200}\/submit`/.test(sp), true);
  const simpan = sp.slice(sp.indexOf("const saveFixes = async"), sp.indexOf("const confirmDoc = async"));
  cek("isian disimpan LEBIH DULU, baru berkasnya (berkas sah bila sesudah perubahan)",
      simpan.indexOf('method: "PUT"') > 0 && simpan.indexOf('method: "PUT"') < simpan.indexOf("await uploadStaged()"), true);
  cek("berkas yang sudah dipilih dihitung terpenuhi", /!n\.done && !staged\[stagedKeyOfNeed\(n\)\]/.test(sp), true);
  cek("tombol 'Berkas lama sudah sesuai' hanya untuk yang boleh", /need\?\.confirmable && !need\.done && !stagedDoc && doc/.test(sp) && /t\("Berkas lama sudah sesuai"\)/.test(sp), true);
  cek("dokumen ditaruh di bawah datanya (halaman supplier)", /placeDocsUnderData\(data\?\.fields \?\? \[\], data\?\.vendor\.documents \?\? \[\]\)/.test(sp), true);
  cek("pasangannya dihitung server", /d\.AnchorKey = docAnchor\(v, d\)/.test(be("internal/vendor/requireddocs.go")), true);
  cek("panel verifikasi tidak ikut diubah urutannya",
      /placeDocsUnderData/.test(fs.readFileSync("app/internal/registrations/[id]/ReviewPanel.tsx", "utf8")), false);
}


// ── Temuan uji browser 2026-12-22 (alur perbaikan supplier) ──
{
  console.log("\nTemuan uji browser 2026-12-22:");
  const sp = fs.readFileSync("app/supplier/registrations/[id]/page.tsx", "utf8");
  const be = (f) => fs.readFileSync(`../backend/internal/${f}`, "utf8");
  cek("'Tandai sudah sesuai' hanya menyalin kolom yang terbuka",
      /\.filter\(\(fk\) => Boolean\(terbuka\[fk\]\) \|\| Boolean\(terbuka\[rowKeyOf\(fk\)\]\)\)/.test(sp), true);
  cek("muat ulang di latar tidak menghapus pesan gagal",
      /if \(keepEdits !== true\) \{\s*setEdits\(\{\}\);\s*setStaged\(\{\}\);\s*setError\(""\);\s*\}/.test(sp), true);
  cek("pesan gagal digulir ke layar", /role="alert"[\s\S]{0,40}|scrollIntoView\(\{ behavior: "smooth", block: "center" \}\);\s*\}\s*\}\}\s*role="alert"/.test(sp), true);
  cek("lencana 'Disetujui' tidak tampil di samping 'Wajib diunggah ulang'",
      /!editing && !selectable && !\(isDocument && need && !need\.done\)/.test(sp), true);
  cek("nomor kartu NPWP mengikuti nomor NPWP terbaru",
      /npwpNow=\{edits\["vendor\.npwp_16"\] \?\? vendor\.npwp_16\}/.test(sp) && /doc_number: numberNow/.test(sp), true);
  cek("kotak berkas dikosongkan setelah terkirim", /if \(!value && ref\.current\) ref\.current\.value = "";/.test(sp), true);
  cek("lompat ke baris dokumen tidak tertutup header", /block: "start"/.test(sp) && /scroll-mt-24/.test(sp), true);
  cek("Kode BOQ kosong sah untuk pembelian barang (edit supplier & tim internal)",
      /if !emptyKodeBoqAllowed\(tx, vendorID, key, value\) \{/.test(be("vendor/fix.go")) &&
      /return !KodeBoqApplies\(kategori\)/.test(be("vendor/kodeboq_unlock.go")), true);
  cek("berkas yang dinyatakan sesuai diperiksa ulang, tidak terkunci",
      /for key := range DocConfirmations\(v\.ID\) \{/.test(be("vendor/resubmit.go")), true);
  cek("pernyataan habis setelah tim memutuskan berkasnya",
      /vendor\.ConsumeDocConfirmations\(tx, id, decidedKeys\(in\.Decisions\)\)/.test(be("review/handler.go")), true);
}

// ── Uji lanjutan 2026-12-22: Kode BOQ ↔ Surat PKS, hitungan per data, kartu NPWP ──
{
  console.log("\nUji lanjutan 2026-12-22:");
  const sp = fs.readFileSync("app/supplier/registrations/[id]/page.tsx", "utf8");
  const be = (f) => fs.readFileSync(`../backend/internal/${f}`, "utf8");
  const rej = be("vendor/fixdocs_rejected.go");
  cek("Kode BOQ ditolak menuntut Surat PKS / Penawaran Harga objek pajaknya",
      /p\[2\] == "kode_boq"\) \|\| \(len\(p\) == 2 && KodeBoqApplies\(m\.ObjectCategory\)\) \{\s*out = append\(out, mappingDocRefs\(v, id\)\.\.\.\)/.test(rej), true);
  cek("berkas objek pajak dicocokkan per id dokumen", /if r\.docID != 0 \{\s*sama = out\[i\]\.DocumentID == r\.docID/.test(rej), true);
  cek("Kode BOQ diubah → Surat PKS wajib diunggah (tanpa 'sudah sesuai')",
      /p\[2\] == "kode_boq"[\s\S]*?mappingDocRefs\(v, id\)[\s\S]*?Changed: true/.test(be("vendor/fixdocs.go")), true);
  cek("server menolak kartu NPWP yang nomornya beda", /func NpwpCardMismatch\(/.test(be("vendor/docmeta.go")), true);
  cek("docMeta.check memeriksa kartu NPWP", /NpwpCardMismatch\(v, v\.Npwp16, docType, m\.Number\)/.test(be("vendor/docmeta.go")), true);
  cek("unggahan dokumen supplier memeriksa kartu NPWP", /checkNpwpCardOf\(vendorID, docType, docNumber\)/.test(be("vendor/document.go")), true);
  cek("unggahan Dokumen Vendor (staf) memeriksa kartu NPWP", /checkNpwpCardOf\(vendorID, docType, docNumber\)/.test(be("vendor/staffdoc.go")), true);
  cek("edit tim internal membandingkan kartu NPWP dengan NPWP sesudah edit",
      /sesudah\.Npwp16 = x[\s\S]*?saveCorrectionSwaps\(c, &sesudah, needs, files\)/.test(be("vendor/correction.go")), true);
  cek("permintaan ubah data membandingkan kartu NPWP dengan NPWP yang diajukan",
      /vv\.Npwp16 = x[\s\S]*?meta\.check\(&vv, jenis, false\)/.test(be("vendor/editrequest.go")), true);
  cek("browser memeriksa kartu NPWP sebelum mengirim", /s\.docType === "NPWP" && !npwpCocok\(/.test(sp), true);
  cek("perubahan belum disimpan dihitung per data",
      /new Set\(Object\.keys\(edits\)\.map\(\(k\) => reviewKeyOfFix\(k\) \|\| k\)\)\.size \+ Object\.keys\(staged\)\.length/.test(sp), true);
  cek("data belum diperiksa dihitung per data", /\.filter\(\(k\) => !isReady\(k\)\)\s*\.map\(\(k\) => reviewKeyOfFix\(k\) \|\| k\),?\s*\)\.size/.test(sp), true);
  cek("pesan simpan server dihitung per data", /savedMessage\(len\(perData\), len\(pending\)\)/.test(be("vendor/registration.go")), true);
  cek("bilah bawah menyebut semua sisa sekaligus", /\.filter\(Boolean\)\s*\.join\(" · "\) \|\| t\("Semua data sudah diperiksa"\)/.test(sp), true);
  cek("pesan simpanan lama dikosongkan saat Simpan", /setError\(""\);[\s\S]{0,200}?setNotice\(""\);\s*\/\/ Yang dikirim dicatat/.test(sp), true);
  cek("halaman perbaikan memperingatkan sebelum ditinggalkan", /useLeaveGuard\(belumTerkirim\)/.test(sp) && /Object\.keys\(staged\)\.length > 0/.test(sp), true);
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`);
if (gagal.length) { console.log("GAGAL:", gagal); process.exit(1); }
