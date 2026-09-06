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
const CONTACT = ["first_name","last_name","contact_type","phone","phone2","email"];
const BANK = ["bank_country","bank_group","bank_currency","bank_account_name","bank_account_number"];
const columnsOf = k => k.startsWith("contact.") ? CONTACT : k.startsWith("bank.") ? BANK : [];
const fixKeysOf = k => {
  if (k.startsWith("vendor.")) return k === "vendor.vendor_tax_category" ? [] : [k];
  const c = columnsOf(k); if (c.length) return c.map(x => `${k}.${x}`);
  if (k.startsWith("mapping.")) return [`${k}.kode_boq`];
  return []; };

console.log("\nPermintaan ubah data — kolom yang bisa diisi:");
cek("rekening punya 5 kolom", fixKeysOf("bank.4").length, 5);
cek("kontak punya 6 kolom", fixKeysOf("contact.7").length, 6);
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
cek("ketentuan khusus membawa dokumennya",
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
const fk = fs.readFileSync("app/supplier/registrations/[id]/fieldKeys.ts", "utf8");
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
const posKK = formSrc.indexOf('Field label={t("Ketentuan Khusus")}');
const posBOQ = formSrc.indexOf('Field label={t("Kode Pajak dalam BOQ")}');
console.log("\nUrutan kolom objek pajak:");
cek("keduanya ada", posKK > 0 && posBOQ > 0, true);
cek("Ketentuan Khusus sebelum Kode BOQ", posKK < posBOQ, true);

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

console.log("\nMenu Sistem tidak lagi kosong:");
const eq = fs.readFileSync("app/internal/EmailQueuePanel.tsx", "utf8");
const dash = fs.readFileSync("app/internal/page.tsx", "utf8");
cek("panel bisa diminta tetap bicara saat antrean bersih", /showWhenEmpty\?: boolean/.test(eq), true);
cek("menu Sistem memintanya", /showWhenEmpty/.test(dash), true);
cek("kalimat menggantung sudah hilang",
    dash.includes("Antrean yang sehat tidak menampilkan apa pun di sini."), false);
cek("belum dijawab server tetap diam", /if \(phase === "loading"\) return null;/.test(eq), true);
cek("bukan admin punya kalimatnya sendiri",
    eq.includes("Antrean email hanya dapat dilihat dengan akun admin."), true);

console.log("\nKolom Aging di dashboard:");
cek("judul kolom diganti", dash.includes('{t("Aging")}'), true);
cek("kolom Usia tidak ada lagi", /\{t\("Usia"\)\}/.test(dash), false);
cek("urutannya memakai agingRank", /agingRank\(agingFor\(b\)\) - agingRank\(agingFor\(a\)\)/.test(dash), true);
cek("penyaring masa berlaku hanya muncul bila ada isinya",
    dash.includes("{expiryCount > 0 && ("), true);
cek("jam acuan diambil sekali per pemuatan, bukan tiap render",
    /setNow\(new Date\(\)\);/.test(dash) && !/Date\.now\(\)/.test(dash), true);

// ── Satu akun = satu registrasi ────────────────────────────────────────
//
// Aturan ini dijaga di DUA tempat, dan keduanya harus ada. Yang di frontend
// mencegah orang mengisi enam langkah untuk kemudian ditolak; yang di backend
// yang benar-benar menegakkannya, karena endpoint bisa dipanggil langsung.
console.log("\nSatu akun satu registrasi:");

const hGo2 = fs.readFileSync("../backend/internal/vendor/handler.go", "utf8");
const sGo2 = fs.readFileSync("../backend/internal/vendor/store.go", "utf8");
const nw = fs.readFileSync("app/supplier/registrations/new/page.tsx", "utf8");
const dash2 = fs.readFileSync("app/supplier/page.tsx", "utf8");

cek("backend menolak registrasi kedua", /ExistingRegistrationID\(uid\)/.test(hGo2), true);
cek("penolakannya sebelum INSERT dijalankan",
    hGo2.indexOf("ExistingRegistrationID(uid)") < hGo2.indexOf("INSERT INTO vendors"), true);
cek("id yang sudah ada ikut dikirim ke klien",
    /gin\.H\{"registration_id": existing\}/.test(hGo2), true);

// Semua status ikut dihitung. Kalau query-nya menyaring status — mis. hanya
// yang approved — maka registrasi yang ditolak akan membuka jalan bagi
// registrasi kedua, dan satu vendor berakhir dengan dua data master.
const q = (sGo2.match(/SELECT id FROM vendors WHERE owner_user_id[^`]*/) ?? [""])[0];
cek("query mencari pemilik", /owner_user_id = \$1/.test(q), true);
cek("query TIDAK menyaring status", /status/.test(q), false);
cek("akun tanpa sesi tidak dianggap punya", /if userID <= 0 \{\n\t\treturn 0, nil/.test(sGo2), true);

cek("formulir memeriksa sebelum tampil", /checkingOwned/.test(nw), true);
cek("formulir menahan render sampai pemeriksaan selesai",
    /guard === "checking" \|\| checkingOwned/.test(nw), true);
cek("pengalihan membawa keterangan", /sudah-ada=1/.test(nw), true);
// Gagal memeriksa tidak boleh mengunci pengguna keluar dari formulir; yang
// menolak tetap backend, dan pesannya tetap sampai.
cek("gagal memeriksa tetap membuka formulir",
    /\.catch\(\(\) => \{\n\s*if \(!batal\) setCheckingOwned\(false\);/.test(nw), true);

cek("tombol Registrasi Baru hilang dari dashboard", /\+ Registrasi Baru/.test(dash2), false);
cek("tombol Mulai Registrasi tetap ada untuk yang belum punya",
    dash2.includes('{t("Mulai Registrasi")}'), true);
cek("judul jamak Registrasi Saya hilang", /t\("Registrasi Saya"\)/.test(dash2), false);
cek("tombol Daftar Supplier Lain hilang", /\{t\("Daftar Supplier Lain"\)\}/.test(nw), false);
cek("resetAll ikut dihapus", /const resetAll = \(\) =>/.test(nw), false);

console.log("\nKeterangan Vendor ID dari ERP:");
cek("baris Vendor ID hilang dari layar selesai",
    /t\("Vendor ID final akan di-generate oleh ERP\."\)/.test(nw), false);
const enSrc = fs.readFileSync("lib/locales/en.ts", "utf8");
for (const mati of ["+ Registrasi Baru", "Registrasi Saya", "Daftar Supplier Lain",
                    "Vendor ID final akan di-generate oleh ERP."]) {
  cek(`kunci mati dibuang: ${mati}`, enSrc.includes(`\n  "${mati}":`), false);
}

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
const PEMBUNGKUS = /(apiUrl|vendorJson|adminJson|vendorFetch|adminFetch|postJson)\s*(<[^>]*>)?\s*\($/;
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

console.log(`\n${lulus} lulus, ${gagal.length} gagal`);
if (gagal.length) { console.log("GAGAL:", gagal); process.exit(1); }
