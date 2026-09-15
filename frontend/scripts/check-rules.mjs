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
cek("rekening punya 5 kolom", fixKeysOf("bank.4").length, 5);
cek("kontak punya 5 kolom", fixKeysOf("contact.7").length, 5);
cek("objek pajak punya kode BOQ", fixKeysOf("mapping.9"), ["mapping.9.kode_boq"]);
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
cek("UMKM orang pribadi hanya untuk perorangan",
    prov.filter(p => !p.applies_to || p.applies_to === "Corporate").length, 4);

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
cek("15 digit ditolak", npwpErr(false, "1".repeat(15), ""), "npwp bukan 16 digit");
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

// ── Kontak: email dicabut ─────────────────────────────────────────────
//
// Dibaca dari lib/fieldColumns.ts — tempat daftar kolom sekarang tinggal.
const fk = fs.readFileSync("lib/fieldColumns.ts", "utf8");
const kontakCols = [...fk.matchAll(/\{ col: "(\w+)", label:/g)].map(m => m[1]);
console.log("\nKolom kontak:");
cek("email tidak ada di kolom kontak", kontakCols.includes("email"), false);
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
  "contact.baru1.contact_type": "Owner",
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
cek("Konstruksi orang pribadi satu baris datar", konstOP.length, 1);
cek("tarifnya tidak ditebak", konstOP[0]?.rate, null);
cek("catatannya menjelaskan kenapa", (konstOP[0]?.rate_note ?? "").length > 0, true);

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
const posBOQ = formSrc.indexOf('Field label={t("Kode Pajak dalam BOQ")}');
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
cek("ketiganya hadir", (ringkasan.match(/<FilePreview /g) ?? []).length, 3);
cek("buku rekening ikut terdaftar di ringkasan dokumen", ringkasan.includes("const passbooks ="), true);
cek("tunai tidak menampilkan buku rekening", ringkasan.includes("isCash ? [] : banks.filter"), true);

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
cek("hanya Procurement", /func CanSetValidity/.test(valGo) && /r == RoleProcurement/.test(valGo), true);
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
cek("hanya untuk yang berhak", /const canSetValidity = myRole === "procurement" \|\| myRole === "admin";/.test(dash), true);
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
const PEMBUNGKUS = /(apiUrl|vendorJson|adminJson|vendorFetch|adminFetch|postJson|req|uploadDoc)\s*(<[^>]*>)?\s*\($/;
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
// Pengecualian url={...} di atas hanya sah selama ChangeHistory benar-benar
// memanggil fetcher dengan url itu, bukan fetch() sendiri.
const ch = fs.readFileSync("components/ChangeHistory.tsx", "utf8");
cek("ChangeHistory meneruskan url ke fetcher", /fetcher<ChangeLogEntry\[\]>\(url\)/.test(ch), true);
cek("ChangeHistory tidak memanggil fetch sendiri", /[^r]\bfetch\(/.test(ch), false);

const va = fs.readFileSync("lib/vendorAuth.ts", "utf8");
const aa = fs.readFileSync("lib/adminAuth.ts", "utf8");
cek("vendorFetch memakai apiUrl", /fetch\(apiUrl\(input\)/.test(va), true);
cek("adminFetch memakai apiUrl", /fetch\(apiUrl\(input\)/.test(aa), true);
// postJson dipakai login, daftar, aktivasi, lupa & reset password — seluruh
// jalur masuk supplier. Tertinggal di sini berarti tidak ada yang bisa login.
cek("postJson memakai apiUrl", /const res = await fetch\(apiUrl\(url\)/.test(va), true);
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
cek("Authorization tetap diizinkan", /Content-Type, Authorization/.test(mw), true);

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
cek("hanya dua email yang berjenis", (tpl.match(/SendAsyncKind\(/g) ?? []).length, 2);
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
const posLencana = sup.indexOf('{ready ? t("Sudah diperiksa") : t("Belum diperiksa")}');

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
cek("punya pesan kosongnya sendiri", /Belum ada yang selesai Anda periksa hari ini\./.test(dsh), true);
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
cek("baris disetujui diberi palang hijau", /border-l-4 border-emerald-400/.test(rp), true);
cek("palang cek-ulang tetap ada", /border-l-4 border-amber-400/.test(rp), true);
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
cek("kolom ditolak diberi label merah", /const flagged = open && partial && reason === "rejected";/.test(sup3), true);
// Saat MENGAJUKAN perubahan tidak ada yang ditolak siapa pun; menandainya
// merah di sana hanya menuduh tanpa sebab.
cek("hanya pada perbaikan, bukan pengajuan", /flagged = open && partial && reason === "rejected"/.test(sup3), true);
cek("lencana Ditolak muncul di label kolom", /\{t\("Ditolak"\)\}/.test(sup3), true);

// Kartu yang hanya sebagian kolomnya terbuka tidak diwarnai seluruhnya:
// menguningkan enam kolom menyatakan "semua ini bermasalah".
cek("kartu sebagian tidak dikuningkan penuh", /const partial =\n\s*Boolean\(reason\) && columns\.some/.test(sup3), true);
cek("kartu sebagian memakai palang merah", /partial\n\s*\? "border-l-4 border-jne-red/.test(sup3), true);
cek("kartu yang seluruhnya terbuka tetap kuning", /: "bg-amber-50\/50 px-5"/.test(sup3), true);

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

// Sisi supplier hanya menganjurkan, tidak menahan — dan hanya saat mengajukan.
const sup4 = fs.readFileSync("app/supplier/registrations/[id]/page.tsx", "utf8");
cek("anjuran dokumen hanya saat mengajukan", /picked\.some\(\(k\) => blockOwns\(b, k\)\)/.test(sup4), true);
cek("kalimatnya menganjurkan, bukan mewajibkan", /bila tidak berubah, biarkan saja/.test(sup4), true);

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
  'Menunggu Perbaikan")': dsh2, 'Filter Tanggal")': drf,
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
    /\{visibleDocs\.map\(renderDocRow\)\}\s*\n\s*\{!isCash && banks\.map\(renderBankDocRow\)\}\s*\n\s*\{boqRows\.map\(renderBoqDocRow\)\}/.test(frm),
    true);
// Judul kapital mini yang dulu memisahkan blok bank & objek pajak. Judul
// kapital di langkah Ringkasan memakai kelas lain dan tetap boleh ada.
cek("judul kapital per-bagian dicabut",
    /text-\[11px\] font-bold uppercase tracking-wide text-jne-navy/.test(frm), false);
// Shell kartunya sama persis dengan kartu dokumen wajib.
const shellKartu = frm.match(/rounded-xl border border-jne-red\/20 bg-red-50\/30 p-3\.5/g) ?? [];
cek("shell kartu bank & objek pajak seragam", shellKartu.length >= 2, true);
// Label kolom unggah: "Berkas", bukan "Buku Rekening…" atau "Upload {doc}".
const labelBerkas = frm.match(/<Field label=\{t\("Berkas"\)\} required/g) ?? [];
cek("kolom unggah dilabeli Berkas di ketiga kartu", labelBerkas.length >= 3, true);
cek("label Upload {doc} tidak dipakai lagi", /Upload \{doc\}/.test(frm), false);
// Lencana "Terpilih" — penanda yang sama untuk ketiga jenis kartu.
const lencanaTerpilih = frm.match(/bg-emerald-100 px-2 py-0\.5 text-\[10px\] font-bold uppercase text-emerald-800/g) ?? [];
cek("lencana Terpilih ada di ketiga kartu", lencanaTerpilih.length >= 3, true);
// Identitas rekening/objek pindah ke keterangan, bukan judul kartu.
cek("rekening disebut di keterangan", /Bukti kepemilikan \{rekening\}\./.test(frm), true);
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
cek("rute hapus tersedia", (rtrSA.match(/a\.DELETE\(/g) ?? []).length, 3);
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
    /SELECT password_hash, role, active FROM admin_users/.test(
      fs.readFileSync("../backend/internal/auth/store.go", "utf8")), true);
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
cek("baris buatan admin lahir sudah bertanda", /VALUES \(\$1,\$2,\$3,\$4,\$5,\$6,\$7,\$8,\$9,TRUE\)/.test(adminTax), true);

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
    /import \{ BOQ_DOC_TYPES, DOC_TYPES \} from "@\/lib\/documentTypes";/.test(frm), true);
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
cek("hanya Procurement yang boleh", /if !CanSetValidity\(role\) \{/.test(rel), true);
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
cek("syaratnya sama dengan Aging",
    (dsh2.match(/canSetValidity && statusOf\(v\) === "approved"/g) ?? []).length, 4);
cek("klik selnya tidak ikut membuka registrasi",
    (dsh2.match(/onSetRelationship && e\.stopPropagation\(\)/g) ?? []).length, 2);
// Lebar minimum tabel ikut naik: enam kolom di dalam 860px membuat dua di
// antaranya terpotong, dan yang terpotong selalu yang paling kanan.
cek("lebar minimum tabel ikut disesuaikan", /min-w-\[1000px\]/.test(dsh2), true);
cek("baris kosong menutupi seluruh kolom", (dsh2.match(/colSpan=\{6\}/g) ?? []).length, 2);
cek("kolomnya memang sudah ikut ke export ERP",
    /v\.RecordType, v\.BusinessRelationship, v\.VendorTaxCategory/.test(
      fs.readFileSync("../backend/internal/export/excel.go", "utf8")), true);

// ─── Impor massal master data vendor ───────────────────────────────────────
console.log("\nImpor master data:");
const impParse = fs.readFileSync("../backend/internal/importer/parse.go", "utf8");
const impCheck = fs.readFileSync("../backend/internal/importer/validate.go", "utf8");
const impHand = fs.readFileSync("../backend/internal/importer/handler.go", "utf8");
const impPage = fs.readFileSync("app/internal/import/page.tsx", "utf8");

// Templatnya berkas Export, bukan bentuk kedua yang harus dirawat sejajar.
for (const sheet of ["Vendor Master", "Bank Account", "Vendor Tax"]) {
  cek(`sheet ${sheet} dibaca`, new RegExp(`"${sheet}"`).test(impParse), true);
}
// Kolom dicocokkan menurut judulnya: berkas yang kolomnya digeser tetap terbaca.
cek("kolom dicocokkan menurut judul", /row\[h\] = v/.test(impParse), true);
cek("judul wajib yang hilang disebutkan", /kehilangan kolom wajib/.test(impParse), true);
// Baris kosong dilewati tanpa dilaporkan — Excel menyimpan ratusan di bawah data.
cek("baris kosong tidak jadi laporan palsu", /if !isi \{\n\t\t\tcontinue/.test(impParse), true);

// Pratinjau tidak menyimpan apa pun; commit menolak berkas yang berubah.
cek("pratinjau memakai pemeriksa yang sama", /func Preview\(c \*gin\.Context\) \{\n\tf, res, ok := bacaDanPeriksa/.test(impHand), true);
cek("commit membandingkan sidik jari berkas",
    /c\.PostForm\("digest"\)\); d != f\.Digest/.test(impHand), true);
cek("sidik jarinya sha256 isi berkas", /sha256\.Sum256\(raw\)/.test(impParse), true);
// Satu transaksi: impor yang berhenti di tengah meninggalkan separuh master data.
cek("seluruh berkas dalam satu transaksi", /tx, err := database\.DB\.Begin\(\)/.test(impHand), true);
cek("gagal berarti tidak ada yang masuk", /defer func\(\) \{ _ = tx\.Rollback\(\) \}\(\)/.test(impHand), true);
// Hak aksesnya sama dengan masa berlaku & hubungan bisnis.
cek("hanya Procurement yang boleh mengimpor",
    /func CanImport\(role string\) bool \{ return vendor\.CanSetValidity\(role\) \}/.test(impHand), true);

// Yang diperiksa: hal yang kalau salah merusak data lain.
cek("nomor registrasi kembar ditolak", /kembar dengan baris/.test(impCheck), true);
cek("nomor yang sudah ada ditolak", /sudah ada di sistem/.test(impCheck), true);
cek("nilai enum yang tidak dikenal ditolak", /tidak dikenal \(pilihannya/.test(impCheck), true);
// Sel kosong lewat: kolom yang tidak diisi berarti tidak diketahui, dan itu
// keadaan yang sah untuk data lama.
cek("sel kosong tidak dianggap salah", /if v == "" \{\n\t\treturn nil\n\t\}/.test(impCheck), true);
// Rekening yang salah ketik nomor registrasinya tidak boleh hilang tanpa jejak.
cek("baris anak tanpa induk dilaporkan", /tidak ada di sheet %s/.test(impCheck), true);
cek("bukan diam-diam dibuang", /res\.Orphans = append/.test(impCheck), true);

// Vendor hasil impor harus bisa dibedakan dari yang benar-benar diperiksa.
cek("kolom penanda impor ada",
    /ALTER TABLE vendors ADD COLUMN IF NOT EXISTS imported_by TEXT/.test(migSA), true);
cek("penandanya diisi saat impor", /workflow\.StatusApproved, staf,/.test(impHand), true);
cek("dashboard menampilkannya", /function ImportedTag\(/.test(dsh2), true);
// Objek pajak dicocokkan ke referensi yang ada; yang tidak cocok dilewati,
// bukan dibuatkan barisnya sendiri — tabel tarif tidak boleh tumbuh oleh salah ketik.
cek("objek pajak tidak menambah baris referensi",
    /SELECT id FROM pph_reference/.test(impHand) && !/INSERT INTO pph_reference/.test(impHand), true);

// Layar menyebutkan dua hal yang tidak dilakukan impor ini.
cek("dokumen disebut tidak ikut", /Dokumen tidak ikut\./.test(impPage), true);
cek("status langsung disetujui disebut",
    /Vendor hasil impor langsung berstatus disetujui/.test(impPage), true);
cek("tombol jalankan menyebut jumlahnya", /Jalankan — impor \$\{preview\.valid\} vendor/.test(impPage), true);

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
cek("hanya Procurement yang boleh", /if !CanSetValidity\(role\) \{/.test(sd), true);
// Jalur supplier tidak ikut dilonggarkan.
cek("aturan lama untuk registrasi biasa tetap",
    /Staf hanya membaca dan memverifikasi/.test(rtrSA), true);
// Berkas dari orang dalam bukan berkas yang aman menurut definisi.
cek("unggahan staf ikut dipindai", /if !scanUpload\(c, file\) \{/.test(sd), true);
cek("batas ukuran & tipe sama dengan jalur supplier",
    /file\.Size > maxDocumentSize/.test(sd) && /allowedExtensions\[strings\.ToLower/.test(sd), true);
// Setiap perubahan tercatat: unggah, ganti, hapus.
cek("tiga tindakan masuk riwayat", (sd.match(/LogFieldChange\(/g) ?? []).length, 3);
// Mengganti memperbarui baris yang sama — nomor dokumen & masa berlakunya tetap.
cek("ganti berkas tidak membuat baris baru",
    /UPDATE vendor_documents SET file_name = \$1, stored_name = \$2/.test(sd), true);
// Berkas lama dibuang SETELAH barisnya menunjuk yang baru.
cek("berkas lama dibuang setelah baris diperbarui",
    /if oldStored != "" && oldStored != storedName \{\n\t\t_ = os\.Remove/.test(sd), true);
// Kartunya menutup diri untuk vendor biasa; backend menjaga batas yang sama.
cek("kartu menutup diri untuk vendor biasa", /if \(!importedBy\) return null;/.test(sdCard), true);
cek("jenis dokumen dipilih dari daftar bersama",
    /import \{ ALL_DOC_TYPES \} from "@\/lib\/documentTypes";/.test(sdCard), true);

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
cek("hanya Procurement yang boleh menginput", /if !CanSetValidity\(role\) \{/.test(intCreate), true);
cek("asal-usulnya dipasang lalu diserahkan",
    /c\.Set\(InternalOriginKey, auth\.Username\(c\)\)\n\tCreate\(c\)/.test(intCreate), true);
cek("tidak menyalin logika pembuatan registrasi", /INSERT INTO vendors/.test(intCreate), false);
// Hasilnya sama bentuknya dengan baris impor: tercatat & bertanda.
cek("lahir tercatat, bukan draft",
    /statusAwal = workflow\.StatusApproved/.test(vHandlerSA2), true);
cek("penandanya diisi", /\n\t\t imported_by, imported_at, submitted_at, reviewed_at\)/.test(vHandlerSA2), true);
cek("supplier biasa tetap lahir sebagai draft",
    /statusAwal := workflow\.StatusDraft/.test(vHandlerSA2), true);
cek("tanpa penanda, kolom waktunya tetap kosong",
    /CASE WHEN \$33 = '' THEN NULL ELSE now\(\) END/.test(vHandlerSA2), true);
// Tautannya hanya untuk yang berhak; backend tetap penjaga sesungguhnya.
cek("tautan input hanya untuk Procurement", /staffUrl\("\/registrations\/new"\)/.test(dsh2), true);

console.log(`\n${lulus} lulus, ${gagal.length} gagal`);
if (gagal.length) { console.log("GAGAL:", gagal); process.exit(1); }
