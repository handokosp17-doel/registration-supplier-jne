"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PphReference, SpecialProvision, formatRate } from "@/lib/types";
import { fetchProvinces, fetchRegencies, fetchDistricts, fetchVillages, Wilayah } from "@/lib/wilayah";
import { Option, useOptions } from "@/lib/options";
import ExtraAddressCard, { ExtraAddress, emptyExtraAddress, extraAddressError } from "@/components/ExtraAddressCard";
import { COUNTRIES, INDONESIA, countryName, isIndonesia } from "@/lib/countries";
import { CURRENCIES } from "@/lib/currencies";
import { kodeBoqApplies, taxObjectHint } from "@/lib/taxObjects";
import { optionalDocsFor } from "@/lib/optionalDocs";
import FilePreview from "@/components/FilePreview";
import FilePicker from "@/components/FilePicker";
import ConfirmDialog from "@/components/ConfirmDialog";
import { BANKS, bankAbbr, makeNamaBank } from "@/lib/banks";
import { clearVendorSession, getVendorProfile, vendorFetch, VendorProfile } from "@/lib/vendorAuth";
import { useVendorGuard } from "@/lib/useAuthGuard";
import { adminFetch } from "@/lib/adminAuth";
import { staffUrl } from "@/lib/staffPath";
import { clearDraft, describeSavedAt, draftKey, formatSavedAt, loadDraft, saveDraft } from "@/lib/formDraft";
import SearchableSelect, { OTHER } from "@/components/SearchableSelect";
import LanguageToggle from "@/components/LanguageToggle";
import { useI18n } from "@/lib/i18n";
import { BOQ_DOC_TYPES, DOC_TYPES, docNumberRequired, issuedDateRequired, validFromRequired } from "@/lib/documentTypes";
import { apiFetch } from "@/lib/apiBase";

// Jenis surat yang menyertai Kode BOQ (pilih salah satu per objek pajak).

// Surat lawannya (untuk surat kedua): PKS <-> Penawaran Harga.
const otherBoqDoc = (t: string) => (t === "Surat PKS" ? "Surat Penawaran Harga" : "Surat PKS");

interface MappingRow {
  taxCategory: string;
  objectCategory: string;
  objectType: string;
  qualification: string;
  kodeBoq: string;
  /**
   * Keterangan bebas; wajib bila objek pajaknya bernama "Lain-lain".
   *
   * "Lain-lain" adalah jawaban yang jujur di tabel master dan tidak berarti
   * apa-apa di sebuah registrasi — tanpa kalimat ini, verifikator melihat dua
   * baris "Lain-lain" yang tidak bisa dibedakan.
   */
  note: string;
  /** id Sertifikat Khusus; 0 = tarif normal. Berlaku untuk semua kategori. */
  provisionId: number;
  // Dokumen per-BOQ (tanpa tanggal berlaku): bila kodeBoq diisi, wajib upload
  // Surat PKS ATAU Surat Penawaran Harga. Bisa ditambah surat kedua (jenis lawannya).
  // Ter-link ke mapping via mapping_id saat submit.
  docType: string;
  docFile: File | null;
  // Nomor Surat wajib diisi (tanpa kecuali) untuk keabsahan & kerapian administrasi
  // pengadaan barang/jasa — baik Surat PKS maupun Surat Penawaran Harga.
  docNumber: string;
  /** Tanggal terbit surat (YYYY-MM-DD), disimpan di valid_from. Opsional. */
  docDate: string;
  hasDoc2: boolean;
  doc2Type: string;
  doc2File: File | null;
  doc2Number: string;
  doc2Date: string;
}

const emptyRow = (taxCategory: string): MappingRow => ({
  taxCategory,
  objectCategory: "",
  objectType: "",
  qualification: "",
  kodeBoq: "",
  note: "",
  provisionId: 0,
  docType: "Surat PKS",
  docFile: null,
  docNumber: "",
  docDate: "",
  hasDoc2: false,
  doc2Type: "Surat Penawaran Harga",
  doc2File: null,
  doc2Number: "",
  doc2Date: "",
});

const uniq = (arr: string[]) => Array.from(new Set(arr));

// ===== Sanitasi input =====
const digitsOnly = (v: string, max: number) => v.replace(/[^0-9]/g, "").slice(0, max);
// NPWP 16 digit dan NITKU 22 digit — keduanya murni angka dengan panjang tetap.
// Batasnya dipasang di penyaringnya sendiri, bukan hanya di maxLength, supaya
// menempel nomor dari clipboard pun ikut terpotong.
// Subjek pajak yang berlaku untuk tipe supplier mana pun.
//
// Ia bukan kedudukan perpajakan melainkan jenis transaksinya — tarif SMU,
// pelayaran, charter — jadi badan usaha maupun perorangan sama-sama bisa
// memilihnya. Dua yang lain (Badan, Orang Pribadi) saling meniadakan dan
// ditentukan Tipe Supplier.
const SPECIAL_TAX_CATEGORY = "Supplier Khusus";

const NPWP_LEN = 16;
const NITKU_LEN = 22;
const digitsMax = (v: string, max: number) => v.replace(/[^0-9]/g, "").slice(0, max);

// ===== Jenis Usaha Supplier =====
// Digabung dengan Nama Supplier menjadi satu nilai saat submit (mis. "PT Maju Jaya").
//
// Daftar dropdown di bawah diatur superadmin (Pengaturan → Dropdown) dan
// dibaca lewat lib/options; yang ditulis di sini hanya isian awalnya selama
// jawaban server belum datang.
const BUSINESS_TYPES: Option[] = ["PT", "CV", "UD", "Firma", "Koperasi", "Yayasan", "Perorangan", "PO"].map(
  (v) => ({ code: v, name: v })
);

// ===== Contact Person =====
// "Owner" ada terutama untuk supplier perorangan: pemiliknya sendiri yang jadi
// contact person, dan tidak satu pun jabatan lain menggambarkannya.
// Jenis alamat. Nilai yang tersimpan tetap Bahasa Inggris karena itu yang
// dikenal ERP; labelnya saja yang diterjemahkan.
const ADDRESS_TYPES: Option[] = [
  { code: "Head Office", name: "Kantor Pusat" },
  { code: "Branch Office", name: "Kantor Cabang" },
  { code: "Personal", name: "Personal" },
];

// Peruntukan Alamat (Data Model 2026-12). Sama seperti Jenis Alamat: kodenya
// istilah ERP/Oracle, namanya yang tampil. Daftar sebenarnya diatur admin.
const ADDRESS_PURPOSES: Option[] = [
  { code: "Main Office", name: "Kantor Utama" },
  { code: "Billing Office", name: "Kantor Penagihan" },
  { code: "Shipping Office", name: "Kantor Pengiriman" },
  { code: "Tax Office", name: "Kantor Pajak" },
  { code: "Remittance Office", name: "Kantor Pembayaran" },
  { code: "Correspondence Office", name: "Kantor Korespondensi" },
  { code: "Registered Office", name: "Kantor Terdaftar" },
  { code: "Other", name: "Lainnya" },
];

const CONTACT_TYPES: Option[] = [
  "General Contact", "Sales & Commercial", "Order & Delivery", "Invoice & Billing",
  "Payment & Tax", "Legal & Contract", "Other",
].map((v) => ({
  code: v,
  name: v,
}));
const BANK_OPTIONS: Option[] = BANKS.map((b) => ({ code: b.abbr, name: b.name }));
const DOC_TYPE_OPTIONS: Option[] = DOC_TYPES.map((d) => ({ code: d, name: d }));
const MAX_CONTACTS = 3;
const CONTACT_OTHER_MAX_LENGTH = 120;
interface Contact {
  type: string;
  department: string; // Kode dropdown atau nilai manual untuk Other
  jobTitle: string; // Kode dropdown atau nilai manual untuk Other
  firstName: string;
  lastName: string;
  phone: string; // Nomor Kontak 1 (wajib, numerik)
  phone2: string; // Nomor Kontak 2 (opsional, numerik)
  email: string; // Email CP — email kerja kontak ini (wajib)
  /** True bila Email CP disamakan dengan Email Perusahaan. */
  sameAsCompanyEmail?: boolean;
}
const emptyContact = (): Contact => ({ type: "", department: "", jobTitle: "", firstName: "", lastName: "", phone: "", phone2: "", email: "" });

// Format email sederhana, sama dengan aturan server (reEmail di rules.go).
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
// Alamat web, sama dengan aturan server (reURL di rules.go): https:// opsional.
const WEB_RE = /^(https?:\/\/)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}(:\d{1,5})?(\/\S*)?$/i;

const otherOptionCode = (options: Option[]) =>
  options.find((o) => o.name.trim().toLowerCase() === "other")?.code ?? "";

const selectedOptionCode = (value: string, options: Option[]) => {
  if (!value || options.some((o) => o.code === value)) return value;
  return otherOptionCode(options) || value;
};

const isOtherOptionSelected = (value: string, options: Option[]) => {
  const other = otherOptionCode(options);
  return !!other && selectedOptionCode(value, options) === other;
};

const manualOtherValue = (value: string, options: Option[]) =>
  value && otherOptionCode(options) && !options.some((o) => o.code === value) ? value : "";

const selectedOptionValue = (selection: string, current: string, options: Option[]) =>
  selection === otherOptionCode(options) ? manualOtherValue(current, options) || selection : selection;

// ===== Rekening bank =====
//
// Jumlahnya bebas, tanpa batas atas. Rekening pertama adalah rekening utama —
// itu yang masuk ke kolom bank di data master vendor.
//
// Buku rekening ikut di dalam rekeningnya, bukan di langkah Dokumen: dengan
// beberapa rekening, "Buku Rekening" tanpa keterangan tidak bisa dipasangkan
// ke rekening mana pun. Pola yang sama dipakai objek pajak untuk Surat PKS.
interface BankAccount {
  bankGroup: string;
  /** Singkatan bank, sumber 3 huruf "Nama Bank". Disimpan karena tidak bisa
   *  diturunkan dari namanya: "Bank BJB (Jabar Banten)" bersingkatan BJB. */
  code3: string;
  accountName: string;
  accountNumber: string;
  currency: string;
  country: string;
  /** SWIFT/BIC bank: 8 atau 11 huruf/angka, disimpan huruf besar. */
  swiftCode: string;
  bankBranch: string;
  passbook: File | null;
  /** Surat pernyataan rekening dari bank, bermaterai — opsional, di samping buku rekening yang wajib. */
  statement: File | null;
}

/** SWIFT/BIC: 4 huruf bank, 2 huruf negara, 2 huruf/angka lokasi, 3 opsional cabang. */
const SWIFT_RE = /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/;

/**
 * Alasan persis Swift Code ditolak, bukan satu kalimat umum: "8 atau 11
 * huruf/angka" saja membuat orang yang mengetik 11 karakter bingung kenapa
 * ditolak — padahal yang salah 6 karakter pertamanya, yang wajib huruf.
 */
function swiftCodeProblem(code: string): "" | "length" | "letters" {
  if (code.length !== 8 && code.length !== 11) return "length";
  if (!/^[A-Z]{6}/.test(code)) return "letters";
  return SWIFT_RE.test(code) ? "" : "letters";
}

const emptyBankAccount = (): BankAccount => ({
  bankGroup: "",
  code3: "",
  accountName: "",
  accountNumber: "",
  currency: "IDR",
  country: INDONESIA,
  swiftCode: "",
  bankBranch: "",
  passbook: null,
  statement: null,
});

// Nilai sentinel untuk opsi "Lainnya (ketik manual)" pada dropdown.

// ===== Dokumen pendukung =====
// Semua dokumen yang tampil bersifat WAJIB — daftarnya ditentukan oleh logika:
// - NPWP: wajib untuk supplier Indonesia (buku rekening ada di langkah 4)
// - KTP: selalu wajib. Untuk perorangan itu identitas suppliernya; untuk badan
//   usaha itu KTP PIC/Direksi yang menandatangani.
// - NIB: Kategori "Badan" ATAU Tipe "Corporate". Akta Pendirian ikut tampil di
//   situ tetapi OPSIONAL.
// - Surat Keterangan Non PKP: Status PKP = Non-PKP. WAJIB untuk Corporate,
//   OPSIONAL untuk Individual — perorangan kerap tidak punya suratnya sama
//   sekali, dan menuntutnya berarti menghentikan pendaftaran mereka di situ.
//   Formatnya mengikuti format masing-masing supplier, bukan format JNE.
// - Surat Pengukuhan PKP (SPPKP): Status PKP = PKP. Wajib untuk semua, karena
//   surat itulah yang menjadikan seseorang PKP.
// - Surat PKS / Surat Penawaran Harga: per objek pajak yang Kode BOQ-nya diisi (di kartu terpisah)
// - SKET Legalisir KPP (+tanggal berlaku & berakhir), SBU, Bukti Setor, SKB, dll: dari mapping pajak terpilih

// Klasifikasi kebutuhan tanggal per jenis dokumen:
// 1) Statis, tidak kedaluwarsa — cukup satu "Tanggal Terbit" (disimpan di field validFrom).
//    NIB ikut di sini: Data Model menampilkan "Issue Date NIB" untuk supplier
//    Corporate, sama seperti dokumen NIB-nya sendiri.
const DOCS_ISSUED_DATE_ONLY = new Set([
  "NIB",
  "Akta Pendirian",
  "Surat Keterangan Non PKP",
  "Surat Pengukuhan PKP (SPPKP)",
]);
// 2) Punya masa berlaku — Valid To (Tanggal Berakhir) esensial & wajib, Valid From (Tanggal Berlaku) opsional.
// Form DGT dan SKD/COR berlaku maksimal 12 bulan (PER-25/PJ/2018); begitu
// lewat, tarifnya kembali ke 20% penuh. Tanggal berakhirnya karena itu penting.
const DOCS_NEED_EXPIRY = new Set([
  "SKET Legalisir KPP",
  "Form DGT",
  "Surat Keterangan Domisili (SKD) / Certificate of Residence (COR)",
]);

/**
 * Objek pajak yang wajib diberi keterangan.
 *
 * Cerminan RequiresNote di server — keduanya menjawab pertanyaan yang sama, dan
 * yang menolak sungguhan tetap server.
 *
 * Yang diperiksa KATA TERAKHIR namanya, bukan ada-tidaknya kata "lain" di
 * dalamnya. Tabel referensi penuh nama panjang berbahasa hukum yang memuat kata
 * itu di tengah kalimat — "Imbalan Peserta Kegiatan selain Pegawai Tetap",
 * "Sewa dan Penghasilan Lain Sehubungan dengan Penggunaan Harta" — dan justru
 * itulah objek-objek yang paling spesifik.
 *
 * Ketiga tingkat diperiksa karena penampung bisa muncul di tingkat mana pun.
 */
function isCatchAll(name: string): boolean {
  const n = name.trim().toLowerCase();
  return ["lain-lain", "lainnya"].some((akhiran) => n === akhiran || n.endsWith(" " + akhiran));
}

function needsNote(objectCategory: string, objectType: string, qualification: string): boolean {
  return isCatchAll(objectCategory) || isCatchAll(objectType) || isCatchAll(qualification);
}

// Terjemahkan required_doc dari Masterfile ke jenis dokumen upload
// `custom` = jenis dokumen tambahan superadmin. Ia tidak punya kata kunci di
// atas; ia dituntut bila namanya disebut persis di kolom required_doc —
// cerminan vendor.DocTypesFromRequiredDoc.
function docTypesFromRequiredDoc(rd: string, custom: string[] = []): string[] {
  const out: string[] = [];
  if (rd.includes("Sertifikat")) out.push("Sertifikat Badan Usaha / Kompetensi Kerja (SBU)");
  if (rd.includes("SKET")) out.push("SKET Legalisir KPP");
  if (rd.includes("Bukti Setor")) out.push("Bukti Setor PPh 0,5%");
  if (rd.includes("SKB")) out.push("SKB PPh 23 (Legalisir KPP)");
  if (rd.includes("Surat Pernyataan")) out.push("Surat Pernyataan Software License");
  for (const jenis of rd.split(",").map((x) => x.trim())) {
    const sama = (x: string) => x.toLowerCase() === jenis.toLowerCase();
    if (jenis && !out.some(sama)) {
      const found = custom.find(sama);
      if (found) out.push(found);
    }
  }
  return out;
}

const FILE_ACCEPT = ".pdf,.doc,.docx,.jpg,.jpeg,.png";

interface DocEntry {
  checked: boolean;
  file: File | null;
  validFrom: string;
  validTo: string;
  documentNumber: string;
}
const emptyDoc: DocEntry = { checked: false, file: null, validFrom: "", validTo: "", documentNumber: "" };

/**
 * Dokumen tambahan. Jenisnya dipilih dari daftar dokumen sistem yang belum
 * punya kartu di formulir ini (termasuk Surat PKS & Penawaran Harga); bila tidak
 * ada di daftar, supplier memilih "Lainnya" lalu mengetik namanya sendiri, yang
 * disimpan apa adanya sebagai jenis dokumen. Jenis dan berkas wajib; nomor dan
 * kedua tanggal diisi bila dokumennya memang punya (atau bila jenisnya
 * menuntut, mis. Tanggal Terbit untuk NIB/PKS).
 */
interface OtherDoc {
  /** Jenis dari daftar, OTHER = "Lainnya" (nama diketik di `name`), "" = belum dipilih. */
  kind: string;
  name: string;
  file: File | null;
  number: string;
  issued: string;
  expires: string;
}
const emptyOtherDoc = (): OtherDoc => ({ kind: "", name: "", file: null, number: "", issued: "", expires: "" });
/** Jenis dokumen yang dikirim: pilihan daftar, atau nama ketikan bila "Lainnya". */
const otherDocType = (d: OtherDoc | DraftOtherDoc) => (d.kind === OTHER ? d.name.trim() : d.kind);
/** Berkas per rekening — kartunya sendiri, jadi namanya tidak boleh dipakai Dokumen Lainnya. */
const BANK_DOC_NAMES = ["Buku Rekening / Rekening Koran", "Surat Pernyataan Rekening dari Bank (Bermaterai)"];
/** Batas panjang nama — sama dengan maxDocTypeLen di backend/internal/vendor/document.go. */
const OTHER_DOC_NAME_MAX = 120;

// Label, placeholder & kewajiban field "Nomor Dokumen" per jenis dokumen — mengikuti
// identitas/nomor resmi yang melekat pada tiap dokumen (NPWP, NIK, NIB, Nomor Akta, dst.).
// Kewajibannya tidak ditulis per jenis: aturannya satu tempat — docNumberRequired
// (lib/documentTypes.ts), cerminan vendor/rules.go. Sejak UAT 2026-11-26 dokumen
// milik Procurement selain NPWP nomornya boleh dikosongkan; dokumen Tax dan
// Treasury tetap wajib bernomor.
// `digits` = panjang persis nomornya, bila nomor itu memang punya panjang baku.
// NIK selalu 16 angka dan NIB selalu 13; nomor surat dan nomor akta tidak punya
// bentuk baku sama sekali, jadi keduanya dibiarkan bebas.
const DOC_NUMBER_INFO: Record<
  string,
  { label: string; placeholder: string; digits?: number }
> = {
  "NPWP": { label: "Nomor NPWP", placeholder: "16 digit" },
  "KTP": { label: "NIK sesuai KTP yang diunggah", placeholder: "16 digit", digits: 16 },
  "NIB": { label: "Nomor Induk Berusaha (NIB)", placeholder: "13 digit", digits: 13 },
  "Akta Pendirian": { label: "Nomor Akta / SK Kemenkumham", placeholder: "mis. No. Akta ... / AHU-XXXXX..." },
  "Surat Keterangan Non PKP": { label: "Nomor Surat", placeholder: "Nomor surat keterangan Non PKP" },
  "Surat Pengukuhan PKP (SPPKP)": { label: "Nomor Surat", placeholder: "Nomor surat pengukuhan PKP" },
  "Sertifikat Badan Usaha / Kompetensi Kerja (SBU)": { label: "Nomor Sertifikat / Nomor Registrasi", placeholder: "Nomor sertifikat SBU" },
  "SKET Legalisir KPP": { label: "Nomor Surat Keterangan", placeholder: "KET-xxx/KPP..." },
  "Bukti Setor PPh 0,5%": { label: "NTPN / NTPB", placeholder: "16 digit alfanumerik" },
  "SKB PPh 23 (Legalisir KPP)": { label: "Nomor SKB", placeholder: "SKB-xxx/..." },
  "Surat Pernyataan Software License": { label: "Nomor Surat", placeholder: "Nomor surat pernyataan" },
  "Form DGT": { label: "Nomor Referensi", placeholder: "Nomor referensi Form DGT" },
  "Surat Keterangan Domisili (SKD) / Certificate of Residence (COR)": { label: "Nomor Referensi", placeholder: "Nomor referensi SKD / COR" },
};
const docNumberInfo = (t: string) => {
  const info = DOC_NUMBER_INFO[t] ?? { label: "Nomor Dokumen", placeholder: "" };
  return { ...info, required: docNumberRequired(t) };
};

const inputBase =
  "rounded-lg border border-jne-border bg-white px-3 py-2.5 text-sm text-zinc-800 shadow-sm transition-all duration-200 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20 placeholder:text-zinc-400";
const inputCls = `w-full ${inputBase}`;
const labelCls = "mb-1.5 block text-xs font-semibold text-jne-navy/70 uppercase tracking-wide";

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className={labelCls}>
        {label} {required && <span className="text-jne-red">*</span>}
      </label>
      {children}
    </div>
  );
}

// ===== Langkah wizard =====
const STEPS = [
  "Data Supplier",
  "Contact Person",
  "Nama & Identitas Pajak",
  "Data Bank",
  "Dokumen",
  "Kirim",
];

// ===== Isian formulir =====

const INITIAL_FORM = {
  business_type: "", // Jenis Usaha Supplier (PT, CV, dst.)
  vendor_name: "", // Nama Supplier (tanpa prefix jenis usaha)
  record_type: "Corporate",
  address_type: "Head Office",
  address_purpose: "", // Peruntukan Alamat Utama (opsional)
  address: "",
  country: INDONESIA,
  province: "",
  city: "",
  district: "",
  village: "",
  postal_code: "",
  email: "", // satu email untuk supplier
  business_category: "", // Kategori Bisnis (daftar business_category), wajib
  web_url: "", // situs web perusahaan, opsional
  fax: "",
  npwp_name: "",
  npwp_address: "",
  // Jawaban ya/tidak untuk vendor luar negeri. Disimpan sebagai teks supaya
  // ikut ke draf apa adanya, seperti isian lain.
  has_dgt: "",
  has_skd: "",
  npwp_16: "",
  npwp_nitku: "",
  pkp_status: "Non-PKP",
  payment_method: "Bank Transfer",
  // Kolom rekening tidak ada di sini lagi: satu vendor boleh punya banyak
  // rekening, dan daftarnya dipegang state `banks` yang terpisah.
};

type FormState = typeof INITIAL_FORM;

// ===== Bentuk draf =====
//
// Berkas tidak ikut. Yang tersimpan hanya apa yang bisa diketik ulang tanpa
// membuka lemari arsip; berkasnya sendiri dicatat namanya saja, lalu diminta
// ulang saat supplier kembali.

type DraftRow = Omit<MappingRow, "docFile" | "doc2File">;
type DraftDoc = Omit<DocEntry, "file">;
type DraftOtherDoc = Omit<OtherDoc, "file">;
type DraftBank = Omit<BankAccount, "passbook" | "statement">;

interface DraftData {
  step: number;
  form: FormState;
  contacts: Contact[];
  /** Alamat tambahan (kartu #2 dst.). Draf lama belum punya ini. */
  extraAddresses?: ExtraAddress[];
  banks: DraftBank[];
  rows: DraftRow[];
  docs: Record<string, DraftDoc>;
  /** Draf lama belum punya ini. */
  otherDocs?: DraftOtherDoc[];
  provinceCode: string;
  regencyCode: string;
  districtCode: string;
  btManual: boolean;
  villageManual: boolean;
  /** True bila Alamat NPWP disamakan dengan Alamat Lengkap. */
  sameNpwpAddress?: boolean;
}

// Ditulis kolom per kolom, bukan destructuring sisa: kalau suatu hari ada field
// baru yang memuat berkas, ia tidak ikut tersimpan diam-diam.
const stripRow = (r: MappingRow): DraftRow => ({
  taxCategory: r.taxCategory,
  objectCategory: r.objectCategory,
  objectType: r.objectType,
  qualification: r.qualification,
  kodeBoq: r.kodeBoq,
  note: r.note,
  provisionId: r.provisionId,
  docType: r.docType,
  docNumber: r.docNumber,
  docDate: r.docDate,
  hasDoc2: r.hasDoc2,
  doc2Type: r.doc2Type,
  doc2Number: r.doc2Number,
  doc2Date: r.doc2Date,
});

const stripBank = (b: BankAccount): DraftBank => ({
  bankGroup: b.bankGroup,
  code3: b.code3,
  accountName: b.accountName,
  accountNumber: b.accountNumber,
  currency: b.currency,
  country: b.country,
  swiftCode: b.swiftCode,
  bankBranch: b.bankBranch,
});

const stripOtherDoc = (d: OtherDoc): DraftOtherDoc => ({
  kind: d.kind,
  name: d.name,
  number: d.number,
  issued: d.issued,
  expires: d.expires,
});

const stripDoc = (d: DocEntry): DraftDoc => ({
  checked: d.checked,
  validFrom: d.validFrom,
  validTo: d.validTo,
  documentNumber: d.documentNumber,
});

/** Bentuk formulir yang belum disentuh sama sekali — tidak layak disimpan. */
const PRISTINE_DRAFT = JSON.stringify({
  step: 1,
  form: INITIAL_FORM,
  contacts: [emptyContact()],
  banks: [stripBank(emptyBankAccount())],
  rows: [stripRow(emptyRow("Badan"))],
  docs: {},
  otherDocs: [],
  provinceCode: "",
  regencyCode: "",
  districtCode: "",
  btManual: false,
  villageManual: false,
} satisfies DraftData);

/**
 * Siapa yang sedang mengisi formulir ini.
 *
 *   supplier  — pemilik datanya sendiri. Hasilnya draft, lalu masuk antrean
 *               verifikasi tiga tim.
 *   internal  — tim Procurement mengisikan untuk supplier yang tidak mendaftar
 *               sendiri. Hasilnya langsung tercatat dan ditandai, persis seperti
 *               baris yang masuk lewat impor massal — lihat catatan panjang di
 *               backend/internal/vendor/staffdoc.go tentang kenapa keduanya
 *               harus tetap bisa dibedakan.
 */
export type FormMode = "supplier" | "internal";

export default function NewRegistrationPage() {
  // Form ini hanya untuk supplier yang sudah masuk, supaya setiap registrasi
  // punya pemilik dan statusnya bisa dipantau.
  const guard = useVendorGuard();
  const [profile, setProfile] = useState<VendorProfile | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setProfile(getVendorProfile());
  }, []);

  // Penjaga sesi dipindahkan ke pembungkus, bukan di dalam formulirnya: dua
  // mode memakai dua jenis sesi, dan memanggil salah satu hook secara
  // bersyarat melanggar aturan hook React.
  if (guard === "checking") return null;
  return <RegistrationForm mode="supplier" account={profile?.email ?? ""} />;
}

export function RegistrationForm({ mode, account }: { mode: FormMode; account: string }) {
  const router = useRouter();
  const { t, tf } = useI18n();
  const internal = mode === "internal";

  // Satu pintu HTTP untuk kedua mode. Keduanya sudah melewati apiUrl dan
  // menyisipkan token sesinya masing-masing.
  const req = internal ? adminFetch : vendorFetch;

  // Jalur unggah dokumen berbeda per mode. Yang internal melewati
  // staff-documents, yang hanya terbuka untuk vendor bertanda hasil input
  // internal — penjaganya ada di backend/internal/vendor/staffdoc.go.
  //
  // Alamatnya ditulis utuh di dalam pemanggilnya, bukan dirakit lalu dioper:
  // scripts/check-rules.mjs memastikan setiap "/api/..." menempel pada fungsi
  // yang sudah melewati apiUrl, dan merakitnya lebih dulu membuat pemeriksa itu
  // buta.
  const uploadDoc = (id: number, fd: FormData) =>
    internal
      ? req(`/api/vendors/${id}/staff-documents`, { method: "POST", body: fd })
      : req(`/api/vendors/${id}/documents`, { method: "POST", body: fd });

  const [refs, setRefs] = useState<PphReference[]>([]);
  const [provisions, setProvisions] = useState<SpecialProvision[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  /** Dialog "yakin kirim?" — terbuka setelah seluruh isian lolos pemeriksaan. */
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  // Navigasi wizard (1..6)
  const [step, setStep] = useState(1);
  const [done, setDone] = useState<{
    id: number;
    registration_no: string;
    uploaded: number;
    failed: number;
    submitted: boolean;
  } | null>(null);

  const [form, setForm] = useState<FormState>(INITIAL_FORM);
  const [sameNpwpAddress, setSameNpwpAddress] = useState(false);

  // Daftar dropdown yang diatur superadmin.
  const businessTypes = useOptions("business_type", BUSINESS_TYPES);
  const addressTypes = useOptions("address_type", ADDRESS_TYPES);
  const addressPurposes = useOptions("address_purpose", ADDRESS_PURPOSES);
  // Alamat tambahan (kartu #2 dst.). Alamat Utama = isian address_* di form.
  const [extraAddresses, setExtraAddresses] = useState<ExtraAddress[]>([]);
  const setExtraAddress = (i: number, patch: Partial<ExtraAddress>) =>
    setExtraAddresses((as) => as.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  const contactTypes = useOptions("contact_type", CONTACT_TYPES);
  const businessCategories = useOptions("business_category");
  const departments = useOptions("department");
  const jobTitles = useOptions("job_title");
  const countries = useOptions("country", COUNTRIES);
  const currencies = useOptions("currency", CURRENCIES);
  const banksList = useOptions("bank", BANK_OPTIONS);
  const docTypeList = useOptions("document_type", DOC_TYPE_OPTIONS);
  const addressTypeLabel = (v: string) => addressTypes.find((x) => x.code === v)?.name ?? v;

  // Dropdown wilayah, dimuat dari server per tingkat.
  const [provinceCode, setProvinceCode] = useState("");
  const [regencyCode, setRegencyCode] = useState("");
  const [districtCode, setDistrictCode] = useState("");
  const [provinces, setProvinces] = useState<Wilayah[]>([]);
  // Kota disimpan bersama kode provinsinya: daftar provinsi sebelumnya tidak
  // boleh sempat terpilih saat provinsi berganti.
  const [loadedCities, setLoadedCities] = useState<{ province: string; list: Wilayah[] }>({ province: "", list: [] });
  useEffect(() => {
    let alive = true;
    fetchProvinces()
      .then((p) => alive && setProvinces(p))
      .catch(() => alive && setMessage({ ok: false, text: t("Gagal memuat data Provinsi.") }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    let alive = true;
    if (provinceCode && provinceCode !== OTHER) {
      fetchRegencies(provinceCode)
        .then((list) => alive && setLoadedCities({ province: provinceCode, list }))
        .catch(() => alive && setMessage({ ok: false, text: t("Gagal memuat data Kota/Kabupaten.") }));
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provinceCode]);
  const cities = useMemo(
    () => (loadedCities.province === provinceCode ? loadedCities.list : []),
    [loadedCities, provinceCode]
  );
  const [districts, setDistricts] = useState<Wilayah[]>([]);
  const [villages, setVillages] = useState<Wilayah[]>([]);
  const [loadingKec, setLoadingKec] = useState(false);
  const [loadingKel, setLoadingKel] = useState(false);
  // Mode "ketik manual" (opsi Lainnya) untuk Jenis Usaha & Kelurahan (level daun).
  const [btManual, setBtManual] = useState(false);
  const [villageManual, setVillageManual] = useState(false);

  // Level di bawah otomatis jadi input teks bila induknya memakai mode manual.
  const cityManual = regencyCode === OTHER;
  const distManual = cityManual || districtCode === OTHER;

  // Contact person: 1-3 kontak. Kontak pertama = kontak utama (nomornya jadi primary).
  const [contacts, setContacts] = useState<Contact[]>([emptyContact()]);
  const setContact = (i: number, patch: Partial<Contact>) =>
    setContacts((cs) => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  // Pastikan ada `count` kontak (untuk radio "Apakah ada kontak ke-N? Iya").
  const ensureContacts = (count: number) =>
    setContacts((cs) => {
      if (cs.length >= count) return cs;
      const next = [...cs];
      while (next.length < count) next.push(emptyContact());
      return next;
    });
  // Batasi jumlah kontak (untuk "Tidak").
  const truncateContacts = (count: number) => setContacts((cs) => cs.slice(0, Math.max(1, count)));

  // Blok field untuk satu kontak (Tipe Kontak, Nama, Nomor Kontak).
  const contactFields = (i: number, primary: boolean) => (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <Field label={primary ? t("Tipe Kontak Utama") : t("Tipe Kontak")} required>
        <SearchableSelect
          options={contactTypes.map((o) => ({ value: o.code, label: t(o.name) }))}
          selected={contacts[i]?.type ?? ""}
          onSelect={(v) => setContact(i, { type: v })}
          placeholder={t("Pilih tipe kontak")}
        />
      </Field>
      <Field label={t("Departemen")}>
        <SearchableSelect
          options={departments.map((o) => ({ value: o.code, label: t(o.name) }))}
          selected={selectedOptionCode(contacts[i]?.department ?? "", departments)}
          onSelect={(v) => setContact(i, { department: selectedOptionValue(v, contacts[i]?.department ?? "", departments) })}
          placeholder={t("Pilih departemen")}
        />
        {isOtherOptionSelected(contacts[i]?.department ?? "", departments) && (
          <input
            className={`${inputCls} mt-2`}
            maxLength={CONTACT_OTHER_MAX_LENGTH}
            value={manualOtherValue(contacts[i]?.department ?? "", departments)}
            onChange={(e) => setContact(i, { department: e.target.value })}
            placeholder={t("Ketik departemen")}
          />
        )}
      </Field>
      <Field label={t("Jabatan")}>
        <SearchableSelect
          options={jobTitles.map((o) => ({ value: o.code, label: t(o.name) }))}
          selected={selectedOptionCode(contacts[i]?.jobTitle ?? "", jobTitles)}
          onSelect={(v) => setContact(i, { jobTitle: selectedOptionValue(v, contacts[i]?.jobTitle ?? "", jobTitles) })}
          placeholder={t("Pilih jabatan")}
        />
        {isOtherOptionSelected(contacts[i]?.jobTitle ?? "", jobTitles) && (
          <input
            className={`${inputCls} mt-2`}
            maxLength={CONTACT_OTHER_MAX_LENGTH}
            value={manualOtherValue(contacts[i]?.jobTitle ?? "", jobTitles)}
            onChange={(e) => setContact(i, { jobTitle: e.target.value })}
            placeholder={t("Ketik jabatan")}
          />
        )}
      </Field>
      <Field label={t("Nama Depan")} required>
        <input className={inputCls} value={contacts[i]?.firstName ?? ""} onChange={(e) => setContact(i, { firstName: e.target.value })} placeholder={t("Budi")} />
        <p className="mt-1 text-xs text-zinc-500">{t("Nama orang atau contact person")}</p>
      </Field>
      <Field label={t("Nama Belakang")}>
        <input className={inputCls} value={contacts[i]?.lastName ?? ""} onChange={(e) => setContact(i, { lastName: e.target.value })} placeholder={t("Santoso")} />
        <p className="mt-1 text-xs text-zinc-500">{t("Kosongkan bila hanya punya satu nama")}</p>
      </Field>
      <Field label={t("Nomor Kontak 1")} required>
        <input className={inputCls} inputMode="numeric" value={contacts[i]?.phone ?? ""} onChange={(e) => setContact(i, { phone: digitsOnly(e.target.value, 15) })} placeholder={t("mis. 081234567890")} />
      </Field>
      <Field label={t("Nomor Kontak 2")}>
        <input className={inputCls} inputMode="numeric" value={contacts[i]?.phone2 ?? ""} onChange={(e) => setContact(i, { phone2: digitsOnly(e.target.value, 15) })} placeholder={t("Opsional")} />
      </Field>
      <div className="sm:col-span-2">
        <Field label={t("Email CP")} required>
          {(() => {
            const sameEmail = Boolean(contacts[i]?.sameAsCompanyEmail);
            return (
              <>
                <input
                  type="email"
                  className={
                    sameEmail
                      ? `${inputCls} cursor-not-allowed bg-jne-bg text-zinc-500`
                      : inputCls
                  }
                  value={contacts[i]?.email ?? ""}
                  readOnly={sameEmail}
                  onChange={(e) => {
                    if (sameEmail) return;
                    setContact(i, { email: e.target.value });
                  }}
                  placeholder={t("mis. budi.santoso@supplier.co.id")}
                />
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    aria-pressed={sameEmail}
                    disabled={!form.email.trim() && !sameEmail}
                    onClick={() => {
                      if (sameEmail) {
                        setContact(i, { sameAsCompanyEmail: undefined });
                        return;
                      }
                      setContact(i, { sameAsCompanyEmail: true, email: form.email });
                    }}
                    className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-50 ${
                      sameEmail
                        ? "border-jne-navy bg-jne-navy/5 text-jne-navy"
                        : "border-jne-border bg-white text-jne-navy hover:border-jne-navy/40 hover:bg-jne-navy/5"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`flex h-4 w-4 items-center justify-center rounded border transition-colors ${
                        sameEmail
                          ? "border-jne-navy bg-jne-navy text-white"
                          : "border-zinc-300 bg-white"
                      }`}
                    >
                      {sameEmail && (
                        <svg className="h-3 w-3" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={3}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 10.5l3.5 3.5L15 7" />
                        </svg>
                      )}
                    </span>
                    {t("Sama dengan Email Perusahaan")}
                  </button>
                  {sameEmail && (
                    <span className="text-xs text-zinc-500">
                      {t("Otomatis mengikuti Email Perusahaan. Klik lagi tombol ini jika ingin mengubah manual.")}
                    </span>
                  )}
                </div>
              </>
            );
          })()}
        </Field>
      </div>
    </div>
  );

  // Pertanyaan Iya/Tidak untuk memunculkan kontak berikutnya.
  const yesNo = (label: string, yes: boolean, onYes: () => void, onNo: () => void) => (
    <div>
      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-jne-navy/70">{label}</p>
      <div className="flex gap-5 text-sm text-zinc-700">
        <label className="flex cursor-pointer items-center gap-2">
          <input type="radio" checked={!!yes} onChange={onYes} className="h-4 w-4 accent-jne-red" /> {t("Iya")}
        </label>
        <label className="flex cursor-pointer items-center gap-2">
          <input type="radio" checked={!yes} onChange={onNo} className="h-4 w-4 accent-jne-red" /> {t("Tidak")}
        </label>
      </div>
    </div>
  );

  const [banks, setBanks] = useState<BankAccount[]>([emptyBankAccount()]);
  const setBank = (i: number, patch: Partial<BankAccount>) =>
    setBanks((bs) => bs.map((b, j) => (j === i ? { ...b, ...patch } : b)));
  const addBank = () => setBanks((bs) => [...bs, emptyBankAccount()]);
  const removeBank = (i: number) => setBanks((bs) => bs.filter((_, j) => j !== i));

  const [rows, setRows] = useState<MappingRow[]>([emptyRow("Badan")]);
  const [docs, setDocs] = useState<Record<string, DocEntry>>({});

  const getDoc = (t: string): DocEntry => docs[t] ?? emptyDoc;
  const [otherDocs, setOtherDocs] = useState<OtherDoc[]>([]);
  const setOtherDoc = (i: number, patch: Partial<OtherDoc>) =>
    setOtherDocs((ds) => ds.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  const setDoc = (t: string, patch: Partial<DocEntry>) =>
    setDocs((d) => ({ ...d, [t]: { ...(d[t] ?? emptyDoc), ...patch } }));

  // Nomor yang sudah diisi user di langkah sebelumnya (NPWP di langkah 3)
  // dipakai otomatis sebagai Nomor Dokumen di langkah 5.
  const autofillDocNumber = (t: string): string => {
    if (t === "NPWP") return form.npwp_16;
    return "";
  };
  // NPWP menyalin nilai resmi dari langkah 3 dan dikunci (read-only) di langkah 5
  // supaya tidak bisa diubah menjadi tidak sinkron dengan data yang sudah diverifikasi.
  const isLockedDocNumber = (t: string): boolean => t === "NPWP";
  // Nilai efektif Nomor Dokumen: field terkunci selalu ambil dari form; selain itu, input
  // manual user (bila ada) menang atas autofill.
  const resolvedDocNumber = (t: string): string =>
    isLockedDocNumber(t) ? autofillDocNumber(t) : getDoc(t).documentNumber || autofillDocNumber(t);

  useEffect(() => {
    apiFetch("/api/reference/pph")
      .then((r) => r.json())
      .then((data: PphReference[]) => setRefs(data))
      .catch(() => setMessage({ ok: false, text: "Gagal memuat referensi PPh. Pastikan backend berjalan." }))
      .finally(() => setLoading(false));

    // Sertifikat Khusus dimuat terpisah. Kegagalannya tidak menghentikan
    // formulir: tanpa daftar ini supplier tetap bisa mendaftar dengan tarif
    // normal, dan itu jauh lebih baik daripada halaman yang tidak bisa dipakai.
    apiFetch("/api/reference/special-provisions")
      .then((r) => r.json())
      .then((data: SpecialProvision[]) => setProvisions(Array.isArray(data) ? data : []))
      .catch(() => setProvisions([]));
  }, []);

  const set = (key: string, value: string) => setForm((f) => ({ ...f, [key]: value }));

  /** true = supplier di luar Indonesia; wilayahnya diketik, bukan dipilih. */
  const isForeign = !isIndonesia(form.country);

  /**
   * Ganti negara.
   *
   * Seluruh isian wilayah dikosongkan. Provinsi "Jawa Barat" yang tertinggal
   * saat negaranya diubah ke Singapura bukan sekadar aneh di layar — ia ikut
   * terkirim dan tersimpan sebagai data supplier itu.
   */
  const onCountry = (code: string) => {
    // Jawaban DGT/SKD ikut dikosongkan: ia hanya ditanyakan kepada vendor luar
    // negeri, dan jawaban lama dari negara sebelumnya tidak mewakili apa pun.
    setForm((f) => ({
      ...f,
      country: code,
      province: "",
      city: "",
      district: "",
      village: "",
      postal_code: "",
      has_dgt: "",
      has_skd: "",
    }));
    setProvinceCode("");
    setRegencyCode("");
    setDistrictCode("");
    setDistricts([]);
    setVillages([]);
    setVillageManual(false);
  };

  // Ganti provinsi → simpan kode + nama provinsi, reset kota terpilih (daftar kota otomatis).
  const onProvince = (code: string) => {
    const prov = provinces.find((p) => p.code === code);
    setProvinceCode(code);
    setRegencyCode("");
    setDistrictCode("");
    setDistricts([]);
    setVillages([]);
    setVillageManual(false);
    setForm((f) => ({ ...f, province: prov ? prov.name : "", city: "", district: "", village: "" }));
  };

  // Ganti kota/kabupaten → set kota, muat kecamatan, reset kecamatan/kelurahan.
  const onCity = async (code: string) => {
    setRegencyCode(code);
    setDistrictCode("");
    setDistricts([]);
    setVillages([]);
    setVillageManual(false);
    if (code === OTHER || !code) {
      setForm((f) => ({ ...f, city: "", district: "", village: "" }));
      return;
    }
    const city = cities.find((c) => c.code === code);
    setForm((f) => ({ ...f, city: city ? city.name : "", district: "", village: "" }));
    setLoadingKec(true);
    try {
      setDistricts(await fetchDistricts(code));
    } catch {
      setMessage({ ok: false, text: t("Gagal memuat data Kecamatan.") });
    } finally {
      setLoadingKec(false);
    }
  };

  // Ganti kecamatan → set kecamatan, muat kelurahan, reset kelurahan.
  const onDistrict = async (code: string) => {
    setDistrictCode(code);
    setVillages([]);
    setVillageManual(false);
    if (code === OTHER || !code) {
      setForm((f) => ({ ...f, district: "", village: "" }));
      return;
    }
    const dist = districts.find((d) => d.code === code);
    setForm((f) => ({ ...f, district: dist ? dist.name : "", village: "" }));
    setLoadingKel(true);
    try {
      setVillages(await fetchVillages(code));
    } catch {
      setMessage({ ok: false, text: t("Gagal memuat data Kelurahan/Desa.") });
    } finally {
      setLoadingKel(false);
    }
  };

  // Kelurahan (level daun) & Jenis Usaha: pilih dari daftar atau "Lainnya" (ketik manual).
  const onVillage = (val: string) => {
    if (val === OTHER) {
      setVillageManual(true);
      setForm((f) => ({ ...f, village: "" }));
      return;
    }
    setVillageManual(false);
    setForm((f) => ({ ...f, village: val }));
  };
  const onBusinessType = (val: string) => {
    if (val === OTHER) {
      setBtManual(true);
      setForm((f) => ({ ...f, business_type: "" }));
      return;
    }
    setBtManual(false);
    setForm((f) => ({ ...f, business_type: val }));
  };

  // Kedudukan perpajakan yang mengikuti Tipe Supplier. Inilah yang menjadi
  // bawaan baris objek pajak baru, dan satu dari dua pilihan yang ditawarkan.
  const defaultTaxCategory = form.record_type === "Individual" ? "Orang Pribadi" : "Badan";
  const resetRows = (tc: string) => setRows([emptyRow(tc)]);
  const onRecordType = (rt: string) => {
    setForm((f) => ({ ...f, record_type: rt }));
    // Supplier Khusus tetap sah untuk kedua tipe, jadi pilihan yang sudah
    // dibuat tidak dibuang percuma. Yang dibuang hanya Badan/Orang Pribadi,
    // yang memang berhenti berlaku begitu tipenya berganti.
    if (rows[0]?.taxCategory === SPECIAL_TAX_CATEGORY) return;
    resetRows(rt === "Individual" ? "Orang Pribadi" : "Badan");
  };

  /**
   * Subjek Pajak yang boleh dipilih supplier ini.
   *
   * Ditentukan Tipe Supplier, bukan ditawarkan semuanya:
   *
   *   Corporate  → Badan, Supplier Khusus
   *   Individual → Orang Pribadi, Supplier Khusus
   *
   * Badan dan Orang Pribadi adalah dua kedudukan perpajakan yang saling
   * meniadakan — sebuah PT tidak bisa dipotong sebagai orang pribadi. Selama
   * ketiganya ditawarkan, salah pilih di sini menghasilkan seluruh tarif PPh
   * yang salah, dan tidak ada satu pun kolom di bawahnya yang akan
   * menunjukkannya.
   *
   * Supplier Khusus masuk ke keduanya karena ia bukan kedudukan pajak melainkan
   * jenis transaksinya — tarif SMU, pelayaran, dan charter berlaku bagi badan
   * usaha maupun perorangan.
   *
   * Tidak bergantung negara supplier: vendor luar negeri memakai daftar objek
   * pajak yang sama, karena yang menentukan objeknya adalah jenis
   * penghasilannya, bukan domisilinya.
   */
  const taxCategories = useMemo(() => {
    const ada = uniq(refs.map((r) => r.tax_category));
    return ada.filter((c) => c === SPECIAL_TAX_CATEGORY || c === defaultTaxCategory);
  }, [refs, defaultTaxCategory]);

  const setRow = (i: number, patch: Partial<MappingRow>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const provisionOf = (row: MappingRow): SpecialProvision | undefined =>
    row.provisionId ? provisions.find((p) => p.id === row.provisionId) : undefined;

  // Sertifikat Khusus yang boleh dipilih supplier ini. UMKM orang pribadi hanya
  // untuk perorangan — namanya sendiri sudah menyebut siapa yang berhak.
  const availableProvisions = provisions.filter(
    (p) => !p.applies_to || p.applies_to === form.record_type
  );

  const resolveRef = (row: MappingRow): PphReference | undefined => {
    const candidates = refs.filter(
      (r) =>
        r.tax_category === row.taxCategory &&
        r.object_category === row.objectCategory &&
        r.object_type === row.objectType
    );
    if (candidates.length === 0) return undefined;
    if (candidates.length === 1 && !candidates[0].qualification) return candidates[0];
    return candidates.find((r) => r.qualification === row.qualification);
  };


  /**
   * Kategori pajak vendor: ditentukan objek pajak PERTAMA, diikuti sisanya.
   *
   * Satu supplier hanya punya satu kedudukan perpajakan — ia badan usaha ATAU
   * orang pribadi, tidak keduanya. Membiarkan tiap baris memilih sendiri
   * membuat satu registrasi bisa menyatakan dua kedudukan sekaligus, dan
   * itu bukan sekadar tampilan yang aneh: Vendor Tax Category yang dikirim ke
   * ERP diturunkan dari sini, dan dua kedudukan berarti dua tarif potong.
   */
  const lockedTaxCategory = rows[0]?.taxCategory ?? defaultTaxCategory;

  // Baris baru langsung mengikuti kategori yang sudah berlaku.
  const addRow = () => setRows((rs) => [...rs, emptyRow(rs[0]?.taxCategory ?? defaultTaxCategory)]);
  const removeRow = (i: number) => setRows((rs) => rs.filter((_, j) => j !== i));

  /**
   * Mengganti kategori pajak mengganti seluruh baris sekaligus.
   *
   * Objek pajak yang sudah dipilih tidak dibawa serta: daftar objek berbeda per
   * kategori, jadi "Jasa Konstruksi" milik Badan tidak punya padanan yang bisa
   * ditebak di Orang Pribadi. Yang dipertahankan hanya Kode BOQ dan suratnya —
   * itu milik transaksinya, bukan milik kategorinya.
   */
  const setTaxCategory = (v: string) =>
    setRows((rs) =>
      rs.map((r) => ({ ...r, taxCategory: v, objectCategory: "", objectType: "", qualification: "", provisionId: 0 }))
    );

  // ===== Logika dokumen wajib =====
  // Kondisi "Any of": kategori pajak vendor ATAU tipe suppliernya.
  //
  // Kategorinya kini tunggal — seluruh objek pajak memakai yang sama — jadi
  // cukup dibaca sekali, bukan disapu baris demi baris.
  const anyOrangPribadi = form.record_type === "Individual" || lockedTaxCategory === "Orang Pribadi";
  const anyBadan = form.record_type === "Corporate" || lockedTaxCategory === "Badan";

  // Pembayaran selalu lewat transfer bank — opsi Tunai dicabut. Setiap
  // supplier wajib punya minimal satu rekening beserta buku rekeningnya. Surat
  // pernyataan rekening dari bank boleh dilampirkan, tetapi tidak wajib.

  // Dokumen wajib bergantung pada negara supplier.
  //
  // NPWP, NIB, Akta Pendirian, dan Surat Keterangan Non PKP semuanya dokumen
  // Indonesia. Supplier luar negeri tidak punya satu pun dari itu, dan
  // mewajibkannya berarti mereka tidak akan pernah bisa mendaftar.
  // Jenis dokumen tambahan superadmin — yang tidak ada di daftar bawaan.
  const customDocs = docTypeList.map((o) => o.code).filter((d) => !DOC_TYPES.includes(d));
  // Nama yang tidak boleh dipakai Dokumen Lainnya: semua jenis yang dikenal sistem.
  const namaDokumenResmi = new Set(
    [...DOC_TYPES, ...BOQ_DOC_TYPES, ...customDocs, ...BANK_DOC_NAMES].map((d) => d.toLowerCase()),
  );
  const requiredDocs = new Set<string>();
  const optionalDocs = new Set<string>();

  if (isForeign) {
    // Vendor luar negeri menjawab ya/tidak di langkah 3. Jawaban "ya" membuat
    // berkasnya wajib; jawaban "tidak" meniadakan slotnya sama sekali, bukan
    // menyisakannya sebagai kotak opsional yang tidak akan pernah diisi.
    if (form.has_dgt === "ya") requiredDocs.add("Form DGT");
    if (form.has_skd === "ya") {
      requiredDocs.add("Surat Keterangan Domisili (SKD) / Certificate of Residence (COR)");
    }
  } else {
    // Yang opsional datang dari aturan yang dipakai bersama halaman registrasi
    // supplier — supaya dokumen yang dilewati di sini masih bisa ditawarkan lagi
    // di sana, dan keduanya tidak pernah berbeda pendapat.
    optionalDocsFor({
      country: form.country,
      recordType: form.record_type,
      pkpStatus: form.pkp_status,
      anyBadan,
    }).forEach((d) => optionalDocs.add(d));
  }

  if (!isForeign) {
    requiredDocs.add("NPWP");
    // KTP wajib untuk perorangan (identitas suppliernya sendiri) DAN untuk
    // badan usaha (KTP PIC / Direksi yang menandatangani). Jadi praktis selalu
    // wajib — hanya alasannya yang berbeda, dan itu tercermin di labelnya.
    if (anyOrangPribadi || form.record_type === "Corporate") requiredDocs.add("KTP");
    if (anyBadan) requiredDocs.add("NIB");
    // Non-PKP wajib hanya untuk badan; yang perorangan sudah masuk daftar
    // opsional di atas.
    if (form.pkp_status !== "PKP" && form.record_type === "Corporate") {
      requiredDocs.add("Surat Keterangan Non PKP");
    }
    // Cerminan aturan di atas. Berbeda dari Non-PKP, ini wajib untuk SIAPA PUN
    // yang berstatus PKP — perorangan maupun badan. Alasannya bukan kebijakan
    // JNE: surat pengukuhan itu justru yang MENJADIKAN seseorang PKP, jadi
    // supplier yang mengaku PKP pasti memilikinya. Yang tidak punya berarti
    // salah memilih statusnya, dan lebih baik ketahuan sekarang.
    if (form.pkp_status === "PKP") requiredDocs.add("Surat Pengukuhan PKP (SPPKP)");
  }

  // Dari mapping pajak terpilih (SKET Legalisir KPP, SBU, Bukti Setor, SKB, dll.)
  const validityRequiredDocs = new Set<string>();
  rows.forEach((row) => {
    const ref = resolveRef(row);
    if (ref?.required_doc) {
      const docTypes = docTypesFromRequiredDoc(ref.required_doc, customDocs);
      docTypes.forEach((d) => requiredDocs.add(d));
      if (ref.requires_validity) docTypes.forEach((d) => validityRequiredDocs.add(d));
    }
    // Sertifikat Khusus membawa dokumennya sendiri, dan itu wajib: tanpa
    // lampirannya, tarif khususnya tidak berlaku dan yang dipotong tarif umum.
    const prov = provisionOf(row);
    if (prov?.required_doc) {
      const docTypes = docTypesFromRequiredDoc(prov.required_doc, customDocs);
      docTypes.forEach((d) => requiredDocs.add(d));
      if (prov.requires_validity) docTypes.forEach((d) => validityRequiredDocs.add(d));
    }
  });

  // Setiap objek pajak melampirkan Surat PKS / Penawaran Harga. Kode BOQ-nya
  // diketik supplier, kecuali Pembelian Barang / Material (kodeBoqApplies)
  // yang tidak dipotong PPh sehingga tidak punya kode bukti potong.
  const boqRows = isForeign ? [] : rows.map((r, i) => ({ row: r, index: i }));

  /** "Objek Pajak #1 (BOQ 24-100-01)", atau tanpa BOQ bila objeknya tidak punya kode. */
  const objekLabel = (row: MappingRow, index: number) =>
    kodeBoqApplies(row.objectCategory) && row.kodeBoq.trim()
      ? tf("Objek Pajak #{n} (BOQ {boq})", { n: index + 1, boq: row.kodeBoq })
      : tf("Objek Pajak #{n}", { n: index + 1 });

  // Dokumen level vendor yang tampil — wajib maupun opsional.
  const visibleDocs = docTypeList.map((o) => o.code).filter((t) => requiredDocs.has(t) || optionalDocs.has(t));
  // Pilihan "Tambah Dokumen": semua jenis yang dikenal sistem, kecuali yang
  // sudah punya kartu sendiri di atas (wajib/opsional) dan berkas rekening.
  // Surat PKS & Penawaran Harga tetap ditawarkan — boleh lebih dari satu.
  const otherDocChoices = [...docTypeList.map((o) => o.code), ...DOC_TYPES, ...BOQ_DOC_TYPES].filter(
    (d, i, all) =>
      all.findIndex((x) => x.toLowerCase() === d.toLowerCase()) === i &&
      !visibleDocs.some((v) => v.toLowerCase() === d.toLowerCase()) &&
      !BANK_DOC_NAMES.includes(d),
  );

  const isIssuedDateOnlyDoc = (t: string) => DOCS_ISSUED_DATE_ONLY.has(t);
  const isExpiryDoc = (t: string) => DOCS_NEED_EXPIRY.has(t) || validityRequiredDocs.has(t);

  // Satu baris dokumen upload level vendor — semuanya wajib sesuai logika di atas.
  /**
   * Keterangan singkat "berkas siapa" untuk dokumen yang bisa disalahpahami.
   *
   * KTP paling sering salah: badan usaha mengira diminta KTP perusahaan (yang
   * tidak ada), lalu mengunggah apa saja. Yang diminta adalah KTP orang yang
   * menandatangani — dan siapa orang itu berbeda menurut tipe suppliernya.
   */
  const docOwnerHint = (docType: string): string => {
    if (docType !== "KTP") return "";
    return form.record_type === "Corporate"
      ? t("KTP PIC atau Direksi yang menandatangani atas nama perusahaan — bukan KTP perusahaan.")
      : t("KTP pemilik usaha, yaitu orang yang namanya terdaftar sebagai supplier.");
  };

  const renderDocRow = (docType: string) => {
    const entry = getDoc(docType);
    const numInfo = docNumberInfo(docType);
    const ownerHint = docOwnerHint(docType);
    const wajib = requiredDocs.has(docType);

    // Nomor dokumen ikut tampil sejak awal; tanggalnya menunggu berkas.
    //
    // Dulu SEMUA kolom lanjutan disembunyikan sampai berkasnya dipilih. Itu
    // menyelesaikan satu masalah (dokumen opsional memamerkan tiga bintang
    // wajib) tetapi membuat masalah lain: nomor resmi dokumen — NIK di KTP,
    // nomor akta, nomor surat — ikut lenyap, padahal justru itu yang diketik
    // supplier di langkah ini. Sekarang nomornya selalu ada; bintang wajibnya
    // yang menyesuaikan diri, muncul hanya bila dokumennya wajib atau
    // berkasnya sudah dilampirkan. Tanggal tetap menunggu berkas karena ia
    // memang membaca berkas itu.
    const adaBerkas = Boolean(entry.file);
    const perluTanggalTerbit = isIssuedDateOnlyDoc(docType);
    const perluMasaBerlaku = isExpiryDoc(docType);

    return (
      <div
        key={docType}
        className={`rounded-xl border p-3.5 transition-all duration-200 ${
          wajib ? "border-jne-red/20 bg-danger-50/30" : "border-jne-border bg-white"
        }`}
      >
        <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-jne-navy">
          {t(docType)}
          {wajib ? (
            <span className="rounded-full bg-jne-red px-2 py-0.5 text-[10px] font-bold uppercase text-white">{t("Wajib")}</span>
          ) : (
            <span className="rounded-full bg-jne-bg px-2 py-0.5 text-[10px] font-bold uppercase text-zinc-500">{t("Opsional")}</span>
          )}
          {adaBerkas && (
            <span className="rounded-full bg-success-100 px-2 py-0.5 text-[10px] font-bold uppercase text-success-800">
              {t("Terpilih")}
            </span>
          )}
        </div>
        {ownerHint && <p className="mt-1.5 text-xs leading-relaxed text-zinc-600">{ownerHint}</p>}

        {/* Nama dokumennya sudah jadi judul kartu; mengulanginya di label hanya
            membuat label sepanjang tiga baris. */}
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={t("Berkas")} required={wajib}>
            <FilePicker
              accept={FILE_ACCEPT}
              className="w-full rounded-lg border border-dashed border-jne-border bg-white px-3 py-2 text-xs text-zinc-600 file:mr-3 file:rounded file:border-0 file:bg-jne-navy file:px-3 file:py-1 file:text-xs file:font-semibold file:text-white"
              onPick={(f) => setDoc(docType, { file: f })}
            />
            <FilePreview file={entry.file} />
            {!wajib && !adaBerkas && (
              <p className="mt-1 text-[11px] text-zinc-400">{t("Boleh dilewati bila Anda tidak memilikinya.")}</p>
            )}
          </Field>

          {/* Bintang wajibnya menempel pada keadaan, bukan pada jenis dokumen:
              nomor baru dituntut kalau dokumennya memang wajib, atau kalau
              berkasnya sudah dilampirkan. Dokumen opsional yang dilewati tidak
              pernah ditagih nomor. */}
          <Field label={t(numInfo.label)} required={numInfo.required && (wajib || adaBerkas)}>
            {isLockedDocNumber(docType) ? (
              <>
                <input
                  type="text"
                  className={`${inputCls} cursor-not-allowed bg-jne-bg text-zinc-500`}
                  value={resolvedDocNumber(docType)}
                  readOnly
                />
                <p className="mt-1 text-[11px] text-zinc-400">
                  {t("Otomatis dari data yang sudah diisi sebelumnya & tidak bisa diubah di sini.")}
                </p>
              </>
            ) : (
              // Nomor yang punya panjang baku diperlakukan seperti NPWP &
              // NITKU: hurufnya ditolak saat diketik, panjangnya dipatok, dan
              // sisa digitnya dihitung. Menunggu sampai tombol Kirim untuk
              // memberi tahu "harus 16 angka" berarti membiarkan orang
              // mengetik 20 angka lebih dulu.
              <>
                <input
                  type="text"
                  className={inputCls}
                  inputMode={numInfo.digits ? "numeric" : undefined}
                  maxLength={numInfo.digits}
                  placeholder={t(numInfo.placeholder)}
                  value={resolvedDocNumber(docType)}
                  onChange={(e) =>
                    setDoc(docType, {
                      documentNumber: numInfo.digits
                        ? digitsMax(e.target.value, numInfo.digits)
                        : e.target.value,
                    })
                  }
                />
                {numInfo.digits && (
                  <p className="mt-1 text-xs text-zinc-500">
                    {resolvedDocNumber(docType)
                      ? tf("{n} dari {total} digit.", {
                          n: resolvedDocNumber(docType).length,
                          total: numInfo.digits,
                        })
                      : tf("{total} digit, angka saja.", { total: numInfo.digits })}
                  </p>
                )}
              </>
            )}
          </Field>

          {/* Tanggal membaca berkasnya, jadi ia yang tetap menunggu. */}
          {adaBerkas && perluTanggalTerbit && (
            <Field label={t("Tanggal Terbit")} required={issuedDateRequired(docType)}>
              <input type="date" className={inputCls} value={entry.validFrom} onChange={(e) => setDoc(docType, { validFrom: e.target.value })} />
            </Field>
          )}

          {adaBerkas && perluMasaBerlaku && (
            <>
              {/* SKB: tanggal mulainya ikut wajib — pembebasannya hanya berlaku
                  untuk pembayaran di dalam masa itu. */}
              <Field label={t("Berlaku Dari")} required={validFromRequired(docType)}>
                <input type="date" className={inputCls} value={entry.validFrom} onChange={(e) => setDoc(docType, { validFrom: e.target.value })} />
              </Field>
              {/* Wajib karena berkasnya sudah dilampirkan: dokumen bermasa
                  berlaku tanpa tanggal berakhir tidak bisa diperiksa masih
                  berlaku atau tidak. */}
              <Field label={t("Berlaku Sampai")} required>
                <input type="date" className={inputCls} value={entry.validTo} onChange={(e) => setDoc(docType, { validTo: e.target.value })} />
              </Field>
            </>
          )}
        </div>
      </div>
    );
  };

  /**
   * Kartu buku rekening — satu kartu per rekening bank.
   *
   * Bentuknya sengaja sama persis dengan kartu dokumen biasa di atas: nama
   * dokumen sebagai judul, lencana Wajib/Terpilih di sebelahnya, satu baris
   * keterangan, lalu kolom "Berkas". Sebelumnya bagian ini punya judul kapital
   * sendiri, paragraf pengantar, dan susunan kartu yang berbeda — sehingga satu
   * langkah menampilkan dua gaya kartu untuk pekerjaan yang sama persis:
   * mengunggah satu berkas. Rekeningnya cukup disebut di keterangan.
   */
  const renderBankDocRow = (b: BankAccount, i: number) => {
    const rekening = [
      i === 0 ? t("Rekening Utama") : tf("Rekening #{n}", { n: i + 1 }),
      b.bankGroup,
      b.accountNumber,
    ]
      .filter(Boolean)
      .join(" · ");

    const kartu = (
      key: string,
      judul: string,
      keterangan: string,
      file: File | null,
      onPick: (f: File | null) => void,
      wajib: boolean,
    ) => (
      <div
        key={key}
        className={`rounded-xl border p-3.5 transition-all duration-200 ${
          wajib ? "border-jne-red/20 bg-danger-50/30" : "border-jne-border bg-white"
        }`}
      >
        <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-jne-navy">
          {judul}
          {wajib ? (
            <span className="rounded-full bg-jne-red px-2 py-0.5 text-[10px] font-bold uppercase text-white">{t("Wajib")}</span>
          ) : (
            <span className="rounded-full bg-jne-bg px-2 py-0.5 text-[10px] font-bold uppercase text-zinc-500">{t("Opsional")}</span>
          )}
          {file && (
            <span className="rounded-full bg-success-100 px-2 py-0.5 text-[10px] font-bold uppercase text-success-800">
              {t("Terpilih")}
            </span>
          )}
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-zinc-600">{keterangan}</p>

        <div className="mt-3">
          <Field label={t("Berkas")} required={wajib}>
            <FilePicker
              accept={FILE_ACCEPT}
              className="w-full rounded-lg border border-dashed border-jne-border bg-white px-3 py-2 text-xs text-zinc-600 file:mr-3 file:rounded file:border-0 file:bg-jne-navy file:px-3 file:py-1 file:text-xs file:font-semibold file:text-white"
              onPick={onPick}
            />
            <FilePreview file={file} />
            {!wajib && !file && (
              <p className="mt-1 text-[11px] text-zinc-400">{t("Boleh dilewati bila Anda tidak memilikinya.")}</p>
            )}
          </Field>
        </div>
      </div>
    );

    return [
      kartu(
        `bank-doc-${i}`,
        t("Buku Rekening / Rekening Koran"),
        tf("Bukti kepemilikan {rekening}.", { rekening }),
        b.passbook,
        (f) => setBank(i, { passbook: f }),
        true,
      ),
      kartu(
        `bank-statement-${i}`,
        t("Surat Pernyataan Rekening dari Bank (Bermaterai)"),
        tf("Surat pernyataan/keterangan rekening yang diterbitkan bank untuk {rekening}, atas nama pemilik rekening, dan bermaterai.", { rekening }),
        b.statement,
        (f) => setBank(i, { statement: f }),
        false,
      ),
    ];
  };

  /**
   * Kartu surat PKS / penawaran harga — satu kartu per objek pajak.
   *
   * Sama seperti kartu buku rekening di atas: shell, lencana, dan label
   * kolomnya mengikuti kartu dokumen biasa. Yang membedakan hanya isinya —
   * jenis suratnya dipilih supplier, dan satu objek pajak boleh melampirkan
   * dua surat sekaligus.
   */
  // Dokumen pendukung lainnya — yang tidak ada di daftar sistem. Satu kartu
  // per dokumen, ditambah sendiri oleh supplier; semuanya opsional.
  const renderOtherDocs = () => (
    <div key="other-docs" className="rounded-xl border border-jne-border bg-white p-3.5">
      <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-jne-navy">
        {t("Dokumen Pendukung Lainnya")}
        <span className="rounded-full bg-jne-bg px-2 py-0.5 text-[10px] font-bold uppercase text-zinc-500">{t("Opsional")}</span>
      </div>
      <p className="mt-1.5 text-xs leading-relaxed text-zinc-600">
        {t("Pilih jenis dokumennya dari daftar. Bila tidak ada, pilih \"Lainnya\" lalu tulis nama dokumennya sendiri, mis. sertifikat ISO atau company profile.")}
      </p>

      {otherDocs.map((od, i) => {
        // Jenis yang sudah dipilih kartu lain tidak ditawarkan lagi, kecuali
        // Surat PKS & Penawaran Harga yang memang bisa lebih dari satu.
        const pilihan = otherDocChoices.filter(
          (d) => d === od.kind || BOQ_DOC_TYPES.includes(d) || !otherDocs.some((x, j) => j !== i && x.kind === d),
        );
        const terbitWajib = od.kind !== OTHER && issuedDateRequired(od.kind);
        const masaWajib = od.kind !== OTHER && validFromRequired(od.kind);
        return (
        <div key={`other-doc-${i}`} className="mt-3 rounded-lg border border-jne-border/70 bg-jne-bg/30 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-jne-navy">{tf("Dokumen Tambahan #{n}", { n: i + 1 })}</span>
            <button
              type="button"
              onClick={() => setOtherDocs((ds) => ds.filter((_, j) => j !== i))}
              className="text-[11px] font-semibold text-jne-red hover:underline"
            >
              {t("Hapus")}
            </button>
          </div>
          <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label={t("Jenis Dokumen")} required>
              <SearchableSelect
                options={pilihan.map((d) => ({ value: d, label: t(d) }))}
                selected={od.kind}
                displayLabel={od.kind === OTHER ? t("Lainnya") : undefined}
                onSelect={(v) => setOtherDoc(i, { kind: v, name: v === OTHER ? od.name : "" })}
                placeholder={t("Pilih jenis dokumen…")}
                allowOther
              />
              {od.kind === OTHER && (
                <input
                  type="text"
                  className={`${inputCls} mt-2`}
                  maxLength={OTHER_DOC_NAME_MAX}
                  placeholder={t("Nama dokumen, mis. Sertifikat ISO 9001")}
                  value={od.name}
                  onChange={(e) => setOtherDoc(i, { name: e.target.value })}
                />
              )}
            </Field>
            <Field label={t("Berkas")} required>
              <FilePicker
                accept={FILE_ACCEPT}
                className="w-full rounded-lg border border-dashed border-jne-border bg-white px-3 py-2 text-xs text-zinc-600 file:mr-3 file:rounded file:border-0 file:bg-jne-navy file:px-3 file:py-1 file:text-xs file:font-semibold file:text-white"
                onPick={(f) => setOtherDoc(i, { file: f })}
              />
              <FilePreview file={od.file} />
            </Field>
            <Field label={t("No. Dokumen")} required={docNumberRequired(otherDocType(od))}>
              <input
                type="text"
                className={inputCls}
                value={od.number}
                onChange={(e) => setOtherDoc(i, { number: e.target.value })}
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("Tanggal Terbit")} required={terbitWajib || masaWajib}>
                <input type="date" className={inputCls} value={od.issued} onChange={(e) => setOtherDoc(i, { issued: e.target.value })} />
              </Field>
              <Field label={t("Tanggal Berakhir")} required={masaWajib}>
                <input type="date" className={inputCls} value={od.expires} onChange={(e) => setOtherDoc(i, { expires: e.target.value })} />
              </Field>
            </div>
          </div>
          <p className="mt-1 text-[11px] text-zinc-400">{t("Kosongkan Tanggal Berakhir bila dokumennya tidak punya masa berlaku.")}</p>
        </div>
        );
      })}

      <button
        type="button"
        onClick={() => setOtherDocs((ds) => [...ds, emptyOtherDoc()])}
        className="mt-3 rounded-lg border border-dashed border-jne-navy/40 px-3 py-2 text-xs font-semibold text-jne-navy transition-all hover:bg-jne-bg"
      >
        + {t("Tambah Dokumen")}
      </button>
    </div>
  );

  const renderBoqDocRow = ({ row, index }: { row: MappingRow; index: number }) => {
    const adaBerkas = Boolean(row.docFile);
    const objek = [
      kodeBoqApplies(row.objectCategory) && row.kodeBoq.trim()
        ? tf("Objek Pajak #{n} · BOQ {boq}", { n: index + 1, boq: row.kodeBoq })
        : tf("Objek Pajak #{n}", { n: index + 1 }),
      [row.objectCategory, row.objectType].filter(Boolean).join(" › ") || row.taxCategory,
    ]
      .filter(Boolean)
      .join(" · ");

    return (
      <div key={`boq-doc-${index}`} className="rounded-xl border border-jne-red/20 bg-danger-50/30 p-3.5 transition-all duration-200">
        <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-jne-navy">
          {t("Surat PKS / Surat Penawaran Harga")}
          <span className="rounded-full bg-jne-red px-2 py-0.5 text-[10px] font-bold uppercase text-white">{t("Wajib")}</span>
          {adaBerkas && (
            <span className="rounded-full bg-success-100 px-2 py-0.5 text-[10px] font-bold uppercase text-success-800">
              {t("Terpilih")}
            </span>
          )}
        </div>
        {/* Keterangannya menampung dua hal sekaligus, seperti kartu dokumen
            biasa: objek pajak mana yang dibuktikan, dan aturan yang berlaku —
            PKS atau Penawaran Harga, salah satu sudah cukup. */}
        <p className="mt-1.5 text-xs leading-relaxed text-zinc-600">
          {tf("Surat untuk {objek}.", { objek })}{" "}
          {t("Setiap objek pajak wajib melampirkan Surat PKS atau Surat Penawaran Harga — salah satu atau keduanya.")}
        </p>

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={t("Jenis Surat")} required>
            <SearchableSelect
              options={BOQ_DOC_TYPES.map((v) => ({ value: v, label: t(v) }))}
              selected={row.docType}
              onSelect={(v) => setRow(index, { docType: v, doc2Type: otherBoqDoc(v) })}
              placeholder={t("Pilih jenis surat")}
            />
          </Field>
          <Field label={t("Berkas")} required>
            <FilePicker
              accept={FILE_ACCEPT}
              className="w-full rounded-lg border border-dashed border-jne-border bg-white px-3 py-2 text-xs text-zinc-600 file:mr-3 file:rounded file:border-0 file:bg-jne-navy file:px-3 file:py-1 file:text-xs file:font-semibold file:text-white"
              onPick={(f) => setRow(index, { docFile: f })}
            />
            <FilePreview file={row.docFile} />
          </Field>
          {/* Nomornya wajib hanya bila suratnya memang dilampirkan: surat tanpa
              nomor tidak bisa ditelusuri, tetapi tidak adanya surat sama sekali
              bukan kesalahan. */}
          <Field label={t("Nomor Surat")} required>
            <input
              type="text"
              className={inputCls}
              placeholder={t("Nomor surat PKS / Penawaran Harga")}
              value={row.docNumber}
              onChange={(e) => setRow(index, { docNumber: e.target.value })}
            />
          </Field>
          {/* Sama seperti NIB: surat tidak kedaluwarsa, cukup tanggal terbitnya
              (disimpan di valid_from). */}
          <Field label={t("Tanggal Terbit")} required>
            <input
              type="date"
              className={inputCls}
              value={row.docDate}
              onChange={(e) => setRow(index, { docDate: e.target.value })}
            />
          </Field>
        </div>

        {/* Surat kedua (jenis lawannya): PKS + Penawaran Harga bisa dilampirkan dua-duanya */}
        <div className="mt-3 border-t border-jne-border/50 pt-3">
          {yesNo(
            tf("Apakah ada surat kedua ({doc})?", { doc: t(row.doc2Type || otherBoqDoc(row.docType)) }),
            !!row.hasDoc2,
            () => setRow(index, { hasDoc2: true }),
            () => setRow(index, { hasDoc2: false, doc2File: null })
          )}
          {row.hasDoc2 && (
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label={tf("Berkas ({doc})", { doc: t(row.doc2Type) })} required>
                <FilePicker
                  accept={FILE_ACCEPT}
                  className="w-full rounded-lg border border-dashed border-jne-border bg-white px-3 py-2 text-xs text-zinc-600 file:mr-3 file:rounded file:border-0 file:bg-jne-navy file:px-3 file:py-1 file:text-xs file:font-semibold file:text-white"
                  onPick={(f) => setRow(index, { doc2File: f })}
                />
                <FilePreview file={row.doc2File} />
              </Field>
              <Field label={tf("Nomor Surat ({doc})", { doc: t(row.doc2Type) })} required>
                <input
                  type="text"
                  className={inputCls}
                  placeholder={t("Nomor surat PKS / Penawaran Harga")}
                  value={row.doc2Number}
                  onChange={(e) => setRow(index, { doc2Number: e.target.value })}
                />
              </Field>
              <Field label={tf("Tanggal Terbit ({doc})", { doc: t(row.doc2Type) })} required>
                <input
                  type="date"
                  className={inputCls}
                  value={row.doc2Date}
                  onChange={(e) => setRow(index, { doc2Date: e.target.value })}
                />
              </Field>
            </div>
          )}
        </div>
      </div>
    );
  };

  // Nama supplier lengkap (jenis usaha + nama) — digunakan saat submit & ringkasan.
  const fullVendorName = `${form.business_type} ${form.vendor_name}`.trim();

  /**
   * Keluhan pertama tentang kelengkapan dokumen, atau null bila sudah beres.
   *
   * Satu fungsi untuk dua tombol. Sebelumnya pemeriksaan ini hanya berjalan di
   * tombol Kirim, jadi supplier bisa menekan Lanjut dari langkah Dokumen dengan
   * berkas yang belum lengkap, sampai ke halaman ringkasan, lalu dipentalkan
   * kembali. Yang salah bukan pesannya melainkan waktunya — kesalahan sebaiknya
   * ditemukan di layar tempat ia dibuat.
   */
  const documentIssue = (): string | null => {
    // Tiap rekening wajib buku rekening. Surat pernyataan rekening dari bank
    // opsional — bank tidak selalu menerbitkannya, dan buku rekening sudah
    // membuktikan kepemilikan.
    {
      for (let i = 0; i < banks.length; i++) {
        const lbl = banks.length === 1 ? "" : " " + tf("(rekening #{n})", { n: i + 1 });
        if (!banks[i].passbook) {
          return tf('Dokumen "{doc}" wajib diupload.', { doc: t("Buku Rekening / Rekening Koran") + lbl });
        }
      }
    }

    for (const docType of requiredDocs) {
      if (!getDoc(docType).file) {
        return tf('Dokumen "{doc}" wajib diupload.', { doc: t(docType) });
      }
    }

    // Tiap objek pajak wajib punya MINIMAL SATU surat: PKS atau Penawaran Harga.
    // Yang wajib adalah "salah satu", bukan jenis tertentu; surat kedua boleh
    // ditambahkan tapi tidak dituntut.
    for (const { row, index } of boqRows) {
      if (!row.docFile && !(row.hasDoc2 && row.doc2File)) {
        return tf("{objek} wajib melampirkan Surat PKS atau Surat Penawaran Harga.", {
          objek: objekLabel(row, index),
        });
      }
      if (row.docFile && !row.docNumber.trim()) {
        return tf("Nomor Surat ({doc}) untuk {objek} wajib diisi.", { doc: t(row.docType), objek: objekLabel(row, index) });
      }
      if (row.docFile && !row.docDate) {
        return tf("Tanggal Terbit ({doc}) untuk {objek} wajib diisi.", { doc: t(row.docType), objek: objekLabel(row, index) });
      }
      if (row.hasDoc2 && !row.doc2File) {
        return tf("Surat kedua ({doc}) untuk {objek} belum diupload.", { doc: t(row.doc2Type), objek: objekLabel(row, index) });
      }
      if (row.hasDoc2 && row.doc2File && !row.doc2Number.trim()) {
        return tf("Nomor Surat ({doc}) untuk {objek} wajib diisi.", { doc: t(row.doc2Type), objek: objekLabel(row, index) });
      }
      if (row.hasDoc2 && row.doc2File && !row.doc2Date) {
        return tf("Tanggal Terbit ({doc}) untuk {objek} wajib diisi.", { doc: t(row.doc2Type), objek: objekLabel(row, index) });
      }
    }

    // Dokumen bermasa berlaku wajib mengisi tanggal berakhirnya.
    for (const docType of visibleDocs) {
      const d = getDoc(docType);
      if (d.file && isExpiryDoc(docType) && !d.validTo) {
        return tf('Dokumen "{doc}" wajib mengisi Tanggal Berakhir/Berlaku Sampai.', { doc: t(docType) });
      }
      if (d.file && issuedDateRequired(docType) && !d.validFrom) {
        return tf('Dokumen "{doc}" wajib mengisi Tanggal Terbit.', { doc: t(docType) });
      }
      if (d.file && validFromRequired(docType) && !d.validFrom) {
        return tf('Dokumen "{doc}" wajib mengisi Berlaku Dari.', { doc: t(docType) });
      }
      if (d.file && d.validFrom && d.validTo && d.validTo < d.validFrom) {
        return tf('Dokumen "{doc}": Berlaku Sampai tidak boleh sebelum Berlaku Dari.', { doc: t(docType) });
      }
    }

    // Nomor dokumen hanya dituntut untuk berkas yang benar-benar dilampirkan —
    // dokumen opsional yang dilewati tidak punya nomor untuk diisi.
    for (const docType of visibleDocs) {
      const numInfo = docNumberInfo(docType);
      if (!getDoc(docType).file) continue;
      const nomor = resolvedDocNumber(docType).trim();
      if (numInfo.required && !nomor) {
        return tf('{label} untuk dokumen "{doc}" wajib diisi.', { label: t(numInfo.label), doc: t(docType) });
      }
      // NIK dan NIB punya panjang baku. Nomor yang kurang satu angka lolos ke
      // tim internal sebagai data yang terlihat wajar tetapi tidak bisa
      // dicocokkan ke mana pun — dan baru ketahuan jauh belakangan.
      // Kotak isiannya sudah menolak huruf dan memotong kelebihannya, jadi
      // yang tersisa di sini hanya "kurang panjang" — dan itu memang baru
      // bisa dinilai setelah orangnya selesai mengetik.
      if (nomor && numInfo.digits && nomor.length !== numInfo.digits) {
        return tf('{label} harus {n} angka, tanpa spasi atau tanda baca.', {
          label: t(numInfo.label),
          n: numInfo.digits,
        });
      }
    }

    // Dokumen pendukung lainnya: nama dan berkas wajib. Nama yang sama dengan
    // dokumen yang sudah dikenal sistem ditolak — dokumen itu punya kartunya
    // sendiri, lengkap dengan aturan nomor dan tanggalnya.
    for (const [i, od] of otherDocs.entries()) {
      if (!od.kind) return tf("Jenis dokumen untuk Dokumen Tambahan #{n} wajib dipilih.", { n: i + 1 });
      const nama = otherDocType(od);
      if (!nama) return tf("Nama dokumen untuk Dokumen Tambahan #{n} wajib diisi.", { n: i + 1 });
      // "Lainnya" hanya untuk yang tidak ada di daftar: nama yang dikenal
      // sistem dipilih dari daftarnya (atau diunggah lewat kartunya sendiri),
      // supaya aturan nomor dan tanggalnya ikut berlaku.
      if (od.kind === OTHER && namaDokumenResmi.has(nama.toLowerCase())) {
        return tf('"{doc}" ada di daftar dokumen sistem — pilih dari daftar atau unggah lewat kartunya sendiri, bukan lewat "Lainnya".', { doc: nama });
      }
      if (!od.file) return tf('Berkas untuk "{doc}" belum dipilih.', { doc: nama });
      if (docNumberRequired(nama) && !od.number.trim()) {
        return tf('Nomor dokumen untuk "{doc}" wajib diisi.', { doc: nama });
      }
      if (od.kind !== OTHER && (issuedDateRequired(od.kind) || validFromRequired(od.kind)) && !od.issued) {
        return tf('Dokumen "{doc}": Tanggal Terbit wajib diisi.', { doc: nama });
      }
      if (od.kind !== OTHER && validFromRequired(od.kind) && !od.expires) {
        return tf('Dokumen "{doc}": Tanggal Berakhir wajib diisi.', { doc: nama });
      }
      if (od.issued && od.expires && od.expires < od.issued) {
        return tf('Dokumen "{doc}": Tanggal Berakhir tidak boleh sebelum Tanggal Terbit.', { doc: nama });
      }
    }

    return null;
  };

  // ===== Validasi per langkah (ringan) sebelum lanjut =====
  const validateStep = (s: number): string | null => {
    if (s === 1) {
      if (!form.business_type) return t("Jenis Usaha Supplier wajib dipilih.");
      if (!form.vendor_name.trim()) return tf("{label} wajib diisi.", { label: t("Nama Supplier") });
      if (!form.record_type) return tf("{label} wajib dipilih.", { label: t("Tipe Supplier") });
      if (!form.business_category) return tf("{label} wajib dipilih.", { label: t("Kategori Bisnis") });
      if (!form.email.trim()) return tf("{label} wajib diisi.", { label: t("Email Perusahaan") });
      if (!EMAIL_RE.test(form.email.trim())) return tf("Format {label} tidak valid.", { label: t("Email Perusahaan") });
      if (form.web_url.trim() && !WEB_RE.test(form.web_url.trim())) return tf("Format {label} tidak valid.", { label: t("Web") });
      if (!form.address_type) return tf("{label} wajib dipilih.", { label: t("Jenis Alamat") });
      if (!form.country) return tf("{label} wajib dipilih.", { label: t("Negara") });
      if (isForeign) {
        // Di luar Indonesia hanya dua tingkat wilayah yang bisa diandalkan ada.
        if (!form.province.trim()) return tf("{label} wajib diisi.", { label: t("State / Province") });
        if (!form.city.trim()) return tf("{label} wajib diisi.", { label: t("City") });
      } else {
        if (!form.province) return tf("{label} wajib dipilih.", { label: t("Provinsi") });
        if (!form.city) return tf("{label} wajib dipilih.", { label: t("Kota/Kabupaten") });
        if (!form.district) return tf("{label} wajib diisi.", { label: t("Kecamatan") });
        if (!form.village) return tf("{label} wajib diisi.", { label: t("Kelurahan/Desa") });
      }
      if (!form.postal_code.trim()) return tf("{label} wajib diisi.", { label: t("Kode Pos") });
      if (!form.address.trim()) return tf("{label} wajib diisi.", { label: t("Alamat Lengkap") });
      for (let i = 0; i < extraAddresses.length; i++) {
        const err = extraAddressError(extraAddresses[i], i + 2, (s, v) =>
          tf(s, { ...v, label: typeof v.label === "string" ? t(v.label) : (v.label ?? "") })
        );
        if (err) return err;
      }
    }
    if (s === 2) {
      for (let i = 0; i < contacts.length; i++) {
        const c = contacts[i];
        const lbl = i === 0 ? " " + t("kontak utama") : " " + tf("kontak #{n}", { n: i + 1 });
        if (!c.type) return tf("Tipe{suffix} wajib dipilih.", { suffix: lbl });
        if (!c.firstName.trim()) return tf("Nama depan{suffix} wajib diisi.", { suffix: lbl });
        if (!c.phone.trim()) return tf("Nomor Kontak 1{suffix} wajib diisi.", { suffix: lbl });
        if (!c.email.trim()) return tf("Email CP{suffix} wajib diisi.", { suffix: lbl });
        if (!EMAIL_RE.test(c.email.trim())) return tf("Format Email CP{suffix} tidak valid.", { suffix: lbl });
      }
    }
    if (s === 3) {
      if (!form.npwp_name.trim()) {
        return tf("{label} wajib diisi.", { label: isForeign ? t("Nama sesuai TIN") : t("Nama sesuai NPWP") });
      }
      // Kolom nomor pajaknya satu, tetapi namanya berbeda menurut asal supplier
      // — pesan salahnya harus menyebut yang benar-benar dilihat supplier.
      if (!form.npwp_16.trim()) {
        return tf("{label} wajib diisi.", {
          label: isForeign ? t("Tax Identification Number (TIN)") : t("NPWP 16 Digit"),
        });
      }
      // Panjangnya baku hanya untuk nomor Indonesia. TIN luar negeri berbeda
      // bentuknya di tiap negara, jadi tidak ada panjang yang bisa dituntut.
      if (!isForeign && form.npwp_16.length !== NPWP_LEN) {
        return tf("{label} harus tepat {n} digit.", { label: t("NPWP 16 Digit"), n: NPWP_LEN });
      }
      // NITKU wajib untuk supplier Indonesia; vendor luar negeri tidak punya.
      if (!isForeign) {
        if (!form.npwp_nitku.trim()) return tf("{label} wajib diisi.", { label: t("NITKU") });
        if (form.npwp_nitku.length !== NITKU_LEN) {
          return tf("{label} harus tepat {n} digit.", { label: t("NITKU"), n: NITKU_LEN });
        }
      }
      if (!form.npwp_address.trim()) {
        return tf("{label} wajib diisi.", { label: isForeign ? t("Alamat Terdaftar") : t("Alamat NPWP") });
      }
      // Status PKP hanya ada di Indonesia; vendor luar negeri melewatinya.
      if (!isForeign && !form.pkp_status) return tf("{label} wajib dipilih.", { label: t("Status PKP") });
      // Vendor luar negeri tidak memilih objek pajak; yang ditanyakan hanya
      // ada tidaknya Form DGT dan SKD/COR.
      if (isForeign) {
        if (!form.has_dgt) return t("Jawab dulu: apakah supplier memiliki Form DGT?");
        if (!form.has_skd) return t("Jawab dulu: apakah supplier memiliki SKD / Certificate of Residence (COR)?");
        return null;
      }
      for (let i = 0; i < rows.length; i++) {
        if (!resolveRef(rows[i])) return tf("Objek Pajak #{n} belum lengkap (pilih kategori & objek pajak).", { n: i + 1 });
        // Kode BOQ wajib untuk seluruh supplier, kecuali Pembelian Barang /
        // Material yang tidak punya kode bukti potong.
        if (kodeBoqApplies(rows[i].objectCategory) && !rows[i].kodeBoq.trim()) {
          return tf("{label} untuk Objek Pajak #{n} wajib diisi.", { label: t("Kode Bukti Potong Pajak / Kode Pajak BOQ"), n: i + 1 });
        }
        if (needsNote(rows[i].objectCategory, rows[i].objectType, rows[i].qualification) && !rows[i].note.trim()) {
          return tf("{label} untuk Objek Pajak #{n} wajib diisi.", {
            label: t("Keterangan Objek Pajak"),
            n: i + 1,
          });
        }
      }
    }
    if (s === 4) {
      if (!form.payment_method) return tf("{label} wajib dipilih.", { label: t("Metode Pembayaran") });
      for (let i = 0; i < banks.length; i++) {
        const b = banks[i];
        // Nomor rekening ikut ke dalam pesan: dengan beberapa rekening, "Bank
        // Grup wajib dipilih" saja tidak memberi tahu rekening yang mana.
        const lbl = banks.length === 1 ? "" : " " + tf("(rekening #{n})", { n: i + 1 });
        if (!b.country) return tf("{label} wajib dipilih.", { label: t("Negara Bank") + lbl });
        if (!b.bankGroup.trim()) return tf("{label} wajib dipilih.", { label: t("Bank Grup") + lbl });
        if (!b.currency) return tf("{label} wajib dipilih.", { label: t("Mata Uang") + lbl });
        if (!b.accountName.trim()) return tf("{label} wajib diisi.", { label: t("Nama Pemilik Rekening") + lbl });
        if (!b.accountNumber.trim()) return tf("{label} wajib diisi.", { label: t("Nomor Rekening") + lbl });
        if (!b.swiftCode.trim()) return tf("{label} wajib diisi.", { label: t("Swift Code") + lbl });
        // Sama dengan aturan bank.bank_swift_code di server.
        const swiftSalah = swiftCodeProblem(b.swiftCode.trim());
        if (swiftSalah === "length") {
          return tf("{label} harus 8 atau 11 karakter, sekarang {n} karakter (mis. CENAIDJA atau CENAIDJAXXX).", {
            label: t("Swift Code") + lbl,
            n: b.swiftCode.trim().length,
          });
        }
        if (swiftSalah === "letters") {
          return tf("{label}: 6 karakter pertama harus huruf — 4 huruf kode bank + 2 huruf kode negara (mis. CENA + ID). Angka hanya boleh mulai karakter ke-7.", {
            label: t("Swift Code") + lbl,
          });
        }
        // Buku rekeningnya diperiksa saat kirim, bersama dokumen lain di langkah 5.
      }
      // Rekening yang sama diisi dua kali biasanya salah tempel, bukan niat.
      const seen = new Set<string>();
      for (const b of banks) {
        const key = `${b.bankGroup}|${b.accountNumber}`.toLowerCase();
        if (seen.has(key)) return tf("Rekening {no} diisi lebih dari sekali.", { no: b.accountNumber });
        seen.add(key);
      }
    }
    if (s === 5) return documentIssue();
    return null;
  };

  /**
   * Sidik jari satu langkah: isian yang DIPENGARUHI langkah-langkah sesudahnya.
   *
   * Bukan seluruh isian. Mengganti nama supplier di langkah 1 tidak mengubah
   * apa pun di langkah 5, jadi tidak ada alasan mengunci lompatannya. Yang
   * dicatat hanya yang benar-benar merambat:
   *
   *   negara       → daftar dokumen, NPWP vs TIN, bentuk alamat
   *   tipe supplier → KTP/NIB/Akta, kategori pajak bawaan
   *   status PKP   → Surat Keterangan Non PKP
   *   objek pajak  → dokumen dari referensi PPh & Sertifikat Khusus, surat BOQ
   *   metode bayar → buku rekening
   *   jumlah rekening → jumlah buku rekening
   *
   * Langkah 2 dan 5 tidak menyetir apa pun sesudahnya, jadi sidik jarinya
   * kosong — dan itu memang jawaban yang benar, bukan kelalaian.
   */
  const signatureOf = (
    n: number,
    f: Pick<FormState, "country" | "record_type" | "pkp_status" | "payment_method" | "has_dgt" | "has_skd">,
    rs: Pick<MappingRow, "taxCategory" | "objectCategory" | "objectType" | "qualification" | "provisionId" | "kodeBoq">[],
    jumlahRekening: number
  ): string => {
    switch (n) {
      case 1:
        return JSON.stringify([f.country, f.record_type]);
      case 3:
        // Objek pajaknya dicatat lewat pilihan yang diketik supplier, bukan
        // lewat id referensi hasil pencarian: daftar referensi dimuat dari
        // server, dan sebelum ia tiba id-nya masih 0 — sidik jari yang berubah
        // sendiri saat data selesai dimuat akan mengunci langkah tanpa sebab.
        return JSON.stringify([
          f.pkp_status,
          // Jawaban vendor luar negeri menyetir daftar dokumen sama kuatnya
          // dengan objek pajak menyetirnya untuk supplier Indonesia.
          f.has_dgt,
          f.has_skd,
          rs.map((r) => [r.taxCategory, r.objectCategory, r.objectType, r.qualification, r.provisionId, r.kodeBoq.trim() !== ""]),
        ]);
      case 4:
        return JSON.stringify([f.payment_method, jumlahRekening]);
      default:
        return "";
    }
  };

  const stepSignature = (n: number): string => signatureOf(n, form, rows, banks.length);

  /**
   * Langkah yang sudah diselesaikan, beserta sidik jarinya saat itu.
   *
   * Dipakai untuk memutuskan boleh-tidaknya melompat. Menyimpan sidik jarinya
   * — bukan sekadar "sudah pernah" — adalah inti dari permintaannya: kembali ke
   * langkah 1 lalu langsung melompat ke 5 boleh, kecuali yang diubah di sana
   * memang menyetir langkah 5.
   */
  const [completedSig, setCompletedSig] = useState<Record<number, string>>({});

  /**
   * Langkah ini boleh diwarnai hijau?
   *
   * Dua syarat, dan keduanya perlu:
   *
   *   1. pernah diselesaikan (ada sidik jarinya di completedSig), dan
   *   2. isinya masih lengkap SEKARANG.
   *
   * Dulu hijaunya ditentukan posisi — "n < step" — sehingga berdiri di langkah
   * 4 membuat langkah 2 dan 3 hijau apa pun isinya, termasuk saat keduanya
   * kosong. Centang yang berbohong lebih buruk daripada tidak ada centang:
   * yang membacanya berhenti memeriksa.
   *
   * Syarat kedua saja tidak cukup. Langkah yang kebetulan sah tanpa diisi
   * apa pun akan hijau sebelum supplier menyentuhnya, dan itu mengaku telah
   * dikerjakan padahal belum.
   */
  const stepSelesai = (n: number): boolean =>
    completedSig[n] !== undefined && validateStep(n) === null;

  /** Boleh melompat ke langkah ini? Mundur selalu boleh. */
  const canJumpTo = (target: number): boolean => {
    if (target <= step) return true;
    for (let n = 1; n < target; n++) {
      const dulu = completedSig[n];
      if (dulu === undefined) return false;
      if (dulu !== stepSignature(n)) return false;
    }
    return true;
  };

  const goNext = () => {
    const err = validateStep(step);
    if (err) {
      setMessage({ ok: false, text: err });
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    // Menandai langkah ini selesai. Bila sidik jarinya berubah sejak terakhir
    // dilewati, penyelesaian langkah SESUDAHNYA dibuang: isinya disusun dari
    // keadaan yang sudah tidak berlaku, dan melompatinya berarti mengirim data
    // yang tidak pernah ditinjau ulang.
    const sekarang = stepSignature(step);
    setCompletedSig((prev) => {
      const berubah = prev[step] !== undefined && prev[step] !== sekarang;
      const next: Record<number, string> = {};
      Object.entries(prev).forEach(([k, v]) => {
        if (!berubah || Number(k) <= step) next[Number(k)] = v;
      });
      next[step] = sekarang;
      return next;
    });

    setMessage(null);
    setStep((s) => Math.min(6, s + 1));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const goBack = () => {
    setMessage(null);
    setStep((s) => Math.max(1, s - 1));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  /**
   * Kirim pendaftaran.
   *
   * Dipanggil dua kali: pertama dari tombol (confirmed=false) — seluruh isian
   * diperiksa, dan bila lolos, dialog konfirmasi dibuka; kedua dari tombol
   * dialog (confirmed=true) — barulah data dikirim. Pemeriksaan dijalankan
   * SEBELUM dialog supaya kesalahan isian muncul langsung, bukan setelah
   * pengguna menyatakan yakin.
   */
  const submit = async (confirmed = false) => {
    setMessage(null);

    // Validasi ulang seluruh langkah wajib (semua kecuali Dokumen)
    for (const s of [1, 2, 3, 4]) {
      const err = validateStep(s);
      if (err) {
        setMessage({ ok: false, text: err });
        return;
      }
    }

    // Vendor luar negeri dikirim tanpa objek pajak sama sekali. Server
    // menerimanya: kewajiban "minimal satu objek pajak" hanya berlaku untuk
    // supplier Indonesia.
    const mappings = [];
    for (let i = 0; isForeign ? false : i < rows.length; i++) {
      const ref = resolveRef(rows[i]);
      if (!ref) {
        setMessage({ ok: false, text: tf("Kategori Pajak baris {n} belum lengkap.", { n: i + 1 }) });
        return;
      }
      mappings.push({
        pph_reference_id: ref.id,
        kode_boq: kodeBoqApplies(rows[i].objectCategory) ? rows[i].kodeBoq : "",
        note: rows[i].note,
        // 0 = tidak ada Sertifikat Khusus; server menyimpannya sebagai NULL.
        special_provision_id: rows[i].provisionId,
        // Objek pajak pertama otomatis jadi default (tanpa perlu dipilih manual).
        is_default: i === 0,
      });
    }

    const masalahDokumen = documentIssue();
    if (masalahDokumen) {
      setMessage({ ok: false, text: masalahDokumen });
      return;
    }

    if (!confirmed) {
      setConfirmOpen(true);
      return;
    }
    setConfirmOpen(false);

    setSubmitting(true);
    try {
      const payload = {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          vendor_name: fullVendorName,
          web_url: form.web_url.trim(),
          // Rekening dikirim sebagai daftar.
          bank_accounts: banks.map((b) => ({
                bank_group: b.bankGroup,
                bank_code3: b.code3,
                bank_account_name: b.accountName,
                bank_account_number: b.accountNumber,
                bank_currency: b.currency,
                bank_country: b.country,
                bank_swift_code: b.swiftCode.trim(),
                bank_branch: b.bankBranch,
              })),
          // Alamat tambahan; Alamat Utama ikut di ...form (address_*).
          addresses: extraAddresses.map((a) => ({
            ...a,
            postal_code: a.postal_code.trim(),
            address: a.address.trim(),
          })),
          // Email & fax adalah data supplier (satu untuk semua), dikirim dari form.
          // Kontak: mapping kontak (tipe, nama, no HP) + isi kolom legacy dari kontak utama.
          contacts: contacts.map((ct) => ({
            first_name: ct.firstName,
            last_name: ct.lastName,
            contact_type: ct.type,
            department: ct.department,
            job_title: ct.jobTitle,
            email: ct.email.trim(),
            phone: ct.phone,
            phone2: ct.phone2,
          })),
          contact_name: [contacts[0]?.firstName, contacts[0]?.lastName].filter(Boolean).join(" "),
          contact_type: contacts[0]?.type ?? "",
          phone: contacts[0]?.phone ?? "",
          mobile: contacts[0]?.phone2 ?? "",
          primary_contact: contacts[0]?.phone ?? "",
          mappings,
        }),
      };
      const res = internal
        ? await req("/api/internal/vendors", payload)
        : await req("/api/vendors", payload);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal menyimpan");

      let uploaded = 0;
      let failed = 0;
      // Dokumen level vendor
      for (const docType of visibleDocs) {
        const d = getDoc(docType);
        if (!d.file) continue;
        const fd = new FormData();
        fd.append("doc_type", docType);
        fd.append("doc_number", resolvedDocNumber(docType));
        fd.append("valid_from", d.validFrom);
        fd.append("valid_to", d.validTo);
        fd.append("file", d.file);
        try {
          const up = await uploadDoc(data.id, fd);
          if (up.ok) uploaded++;
          else failed++;
        } catch {
          failed++;
        }
      }
      // Buku rekening — ter-link ke rekeningnya via bank_account_id. Urutan id
      // yang dikembalikan server sama dengan urutan yang dikirim, sama seperti
      // mapping_ids.
      const bankIds: number[] = data.bank_account_ids ?? [];
      for (let i = 0; i < banks.length; i++) {
        const b = banks[i];
        // Buku rekening (wajib) & surat pernyataan bank (opsional, bila dilampirkan).
        const berkasBank: [string, File | null][] = [
          ["Buku Rekening / Rekening Koran", b.passbook],
          ["Surat Pernyataan Rekening dari Bank (Bermaterai)", b.statement],
        ];
        for (const [docType, file] of berkasBank) {
          if (!file) continue;
          const fd = new FormData();
          fd.append("doc_type", docType);
          fd.append("doc_number", b.accountNumber);
          fd.append("valid_from", "");
          fd.append("valid_to", "");
          fd.append("file", file);
          if (bankIds[i]) fd.append("bank_account_id", String(bankIds[i]));
          try {
            const up = await uploadDoc(data.id, fd);
            if (up.ok) uploaded++;
            else failed++;
          } catch {
            failed++;
          }
        }
      }

      // Dokumen per objek pajak/BOQ — ter-link ke mapping via mapping_id. Tanpa
      // masa berlaku; tanggal terbitnya (opsional) disimpan di valid_from.
      // Nomor Surat (docNumber/doc2Number) wajib ikut terkirim, tanpa kecuali.
      const mappingIds: number[] = data.mapping_ids ?? [];
      for (const { row, index } of boqRows) {
        const rowDocs: { type: string; file: File | null; number: string; date: string }[] = [
          { type: row.docType, file: row.docFile, number: row.docNumber, date: row.docDate },
          { type: row.doc2Type, file: row.hasDoc2 ? row.doc2File : null, number: row.doc2Number, date: row.doc2Date },
        ];
        for (const rd of rowDocs) {
          if (!rd.file) continue;
          const fd = new FormData();
          fd.append("doc_type", rd.type);
          fd.append("doc_number", rd.number);
          fd.append("valid_from", rd.date);
          fd.append("valid_to", "");
          fd.append("file", rd.file);
          if (mappingIds[index]) fd.append("mapping_id", String(mappingIds[index]));
          try {
            const up = await uploadDoc(data.id, fd);
            if (up.ok) uploaded++;
            else failed++;
          } catch {
            failed++;
          }
        }
      }

      // Dokumen pendukung lainnya — namanya sendiri menjadi jenis dokumennya.
      for (const od of otherDocs) {
        if (!od.file) continue;
        const fd = new FormData();
        fd.append("doc_type", otherDocType(od));
        fd.append("doc_number", od.number.trim());
        fd.append("valid_from", od.issued);
        fd.append("valid_to", od.expires);
        fd.append("file", od.file);
        try {
          const up = await uploadDoc(data.id, fd);
          if (up.ok) uploaded++;
          else failed++;
        } catch {
          failed++;
        }
      }

      // Registrasi dibuat sebagai draft; setelah semua dokumen terupload barulah
      // dikirim ke antrean verifikasi supaya reviewer tidak menerima data setengah jadi.
      // Mode internal tidak mengirim ke antrean: barisnya sudah tercatat
      // sebagai data master begitu dibuat. Yang tersisa hanya dokumennya.
      let submitted = true;
      if (!internal) {
        try {
          const sub = await req(`/api/vendor/registrations/${data.id}/submit`, { method: "POST" });
          submitted = sub.ok;
        } catch {
          submitted = false;
        }
      }

      // Datanya sudah ada di server; draf di peramban tidak lagi mewakili apa pun.
      retireDraft();
      setDone({ id: data.id, registration_no: data.registration_no, uploaded, failed, submitted });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      if (err instanceof Error && err.message === "SESSION_EXPIRED") {
        if (internal) {
          router.replace(staffUrl("/login?expired=1"));
          return;
        }
        clearVendorSession();
        router.replace("/supplier/login");
        return;
      }
      setMessage({ ok: false, text: err instanceof Error ? err.message : t("Gagal menyimpan") });
    } finally {
      setSubmitting(false);
    }
  };

  // Dulu ada resetAll() di sini — mengosongkan seluruh formulir supaya satu
  // orang bisa langsung mendaftarkan supplier berikutnya. Ikut dihapus bersama
  // tombol "Daftar Supplier Lain": satu akun kini hanya punya satu registrasi,
  // jadi tidak ada lagi keadaan di mana formulir ini perlu dipakai dua kali.

  // ================= Auto-save draf =================
  //
  // Formulir ini panjang dan sering ditinggal di tengah — mencari nomor akta,
  // menunggu nomor rekening dari bagian keuangan. Draf disimpan ke peramban
  // setiap isian berubah (ditunda sesaat supaya tidak menulis tiap ketukan
  // huruf), dan dipaksa tersimpan sekali lagi begitu halaman ditinggalkan.
  //
  // Tidak ada peringatan "yakin mau keluar?". Pertanyaan itu hanya masuk akal
  // kalau keluar memang berarti kehilangan; di sini tidak.

  /** Potret state yang bisa disimpan, plus penanda bahwa berkas tidak ikut. */
  const takeSnapshot = (): { data: DraftData; hadFiles: boolean } => {
    const hadFiles =
      rows.some((r) => r.docFile || (r.hasDoc2 && r.doc2File)) ||
      banks.some((b) => b.passbook || b.statement) ||
      Object.values(docs).some((d) => d.file) ||
      otherDocs.some((d) => d.file);

    return {
      hadFiles,
      data: {
        step,
        form,
        contacts,
        extraAddresses,
        banks: banks.map(stripBank),
        rows: rows.map(stripRow),
        docs: Object.fromEntries(Object.entries(docs).map(([k, v]) => [k, stripDoc(v)])),
        otherDocs: otherDocs.map(stripOtherDoc),
        provinceCode,
        regencyCode,
        districtCode,
        btManual,
        villageManual,
        ...(sameNpwpAddress ? { sameNpwpAddress: true } : {}),
      },
    };
  };

  const [restoring, setRestoring] = useState(true);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [restored, setRestored] = useState<{ at: string; hadFiles: boolean } | null>(null);

  // Potret terakhir, dipakai penyimpanan darurat saat halaman ditinggalkan —
  // di sana tidak ada kesempatan menunggu render berikutnya.
  const snapshotRef = useRef<{ data: DraftData; hadFiles: boolean } | null>(null);
  const keyRef = useRef("");
  const stoppedRef = useRef(false);

  /**
   * "Kosongkan Isian" — dan kali ini isiannya benar-benar kosong.
   *
   * Dulu fungsi ini hanya membuang draf di penyimpanan peramban lalu menutup
   * spanduknya. Di layar tidak ada yang berubah: seluruh isian yang baru saja
   * dipulihkan masih terpampang, dan detik berikutnya autosave menuliskannya
   * kembali sebagai draf baru. Jadi tombolnya menjanjikan satu hal dan
   * mengerjakan kebalikannya — draf hilang, isian tetap.
   *
   * Sekarang state formulir ikut dikembalikan ke keadaan awal, sama seperti
   * halaman ini baru dibuka. Termasuk daftar wilayah yang sudah terlanjur
   * dimuat: kecamatan Bandung yang tertinggal setelah provinsinya dikosongkan
   * akan menawarkan pilihan yang tidak lagi punya induk.
   */
  const discardDraft = () => {
    snapshotRef.current = null;
    stoppedRef.current = false;
    setRestored(null);
    setSavedAt(null);
    if (keyRef.current) clearDraft(keyRef.current);

    setStep(1);
    setForm(INITIAL_FORM);
    setContacts([emptyContact()]);
    setBanks([emptyBankAccount()]);
    setRows([emptyRow("Badan")]);
    setDocs({});
    setProvinceCode("");
    setRegencyCode("");
    setDistrictCode("");
    setDistricts([]);
    setVillages([]);
    setBtManual(false);
    setVillageManual(false);
    setSameNpwpAddress(false);
    setCompletedSig({});
    setMessage(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  /**
   * Draf sudah tidak berguna lagi karena datanya sudah terkirim ke server.
   *
   * Berbeda dari discardDraft: di sini penyimpanan ikut dihentikan, supaya
   * layar "Terima Kasih" tidak menuliskan kembali formulir yang baru saja
   * dikosongkan.
   */
  const retireDraft = () => {
    stoppedRef.current = true;
    snapshotRef.current = null;
    setRestored(null);
    setSavedAt(null);
    if (keyRef.current) clearDraft(keyRef.current);
  };

  // --- Pulihkan draf begitu identitas akun diketahui ---
  useEffect(() => {
    if (!account) return;
    const key = draftKey((internal ? "internal:" : "") + account);
    keyRef.current = key;

    const restore = async () => {
      const saved = loadDraft<DraftData>(key);
      if (!saved) {
        setRestoring(false);
        return;
      }

      const d = saved.data;
      setStep(d.step);
      // Draf lama bisa masih memilih Tunai, yang sudah tidak tersedia.
      // Draf sebelum Kategori Bisnis & Web ada tidak memuat kolomnya;
      // INITIAL_FORM mengisinya dengan "" supaya .trim() tidak gagal.
      setForm({ ...INITIAL_FORM, ...d.form, payment_method: "Bank Transfer" });
      // Draf sebelum Email CP ada tidak memuat kolomnya.
      const restoredContacts = d.contacts.map((c) => ({ ...emptyContact(), ...c }));
      setContacts(
        restoredContacts.map((c) => {
          const same =
            Boolean(c.sameAsCompanyEmail) &&
            Boolean(d.form.email.trim()) &&
            c.email === d.form.email;
          return same ? c : { ...c, sameAsCompanyEmail: undefined };
        })
      );
      setExtraAddresses((d.extraAddresses ?? []).map((a) => ({ ...emptyExtraAddress(), ...a })));
      // Draf lama (sebelum rekening boleh lebih dari satu) tidak punya kolom
      // ini. Dibaca sebagai satu rekening kosong, bukan dibiarkan undefined.
      setBanks((d.banks ?? [stripBank(emptyBankAccount())]).map((b) => ({ ...emptyBankAccount(), ...b, passbook: null, statement: null })));
      // Draft lama belum punya tanggal terbit surat; emptyRow mengisinya.
      setRows(d.rows.map((r) => ({ ...emptyRow(r.taxCategory), ...r, docFile: null, doc2File: null })));
      setDocs(Object.fromEntries(Object.entries(d.docs).map(([k, v]) => [k, { ...v, file: null }])));
      // Draf sebelum ada daftar pilihan hanya punya nama ketikan → "Lainnya".
      setOtherDocs(
        (d.otherDocs ?? []).map((o) => ({ ...emptyOtherDoc(), ...o, kind: o.kind ?? (o.name ? OTHER : ""), file: null })),
      );
      setProvinceCode(d.provinceCode);
      setRegencyCode(d.regencyCode);
      setDistrictCode(d.districtCode);
      setBtManual(d.btManual);
      setVillageManual(d.villageManual);
      setSameNpwpAddress(
        Boolean(d.sameNpwpAddress) &&
          Boolean(d.form.address.trim()) &&
          d.form.npwp_address === d.form.address
      );

      // Daftar kecamatan & kelurahan dimuat on-demand, jadi ia tidak ikut
      // tersimpan — dipanggil ulang di sini supaya pilihan yang dulu dibuat
      // benar-benar terlihat terpilih, bukan sekadar tersimpan diam-diam.
      try {
        if (d.regencyCode && d.regencyCode !== OTHER) setDistricts(await fetchDistricts(d.regencyCode));
        if (d.districtCode && d.districtCode !== OTHER) setVillages(await fetchVillages(d.districtCode));
      } catch {
        // Wilayah gagal dimuat bukan alasan membatalkan pemulihan draf.
      }

      // Langkah yang sudah dilewati sebelum draf disimpan ikut dipulihkan,
      // supaya supplier yang kembali tidak perlu menekan Lanjut lima kali
      // hanya untuk sampai ke tempat ia berhenti.
      const pulih: Record<number, string> = {};
      for (let n = 1; n < d.step; n++) {
        pulih[n] = signatureOf(n, d.form, d.rows, (d.banks ?? []).length);
      }
      setCompletedSig(pulih);

      setRestored({ at: saved.savedAt, hadFiles: saved.hadFiles });
      setSavedAt(new Date(saved.savedAt));
      setRestoring(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    };

    void restore();
  }, [account, internal]);

  // --- Simpan setiap perubahan, ditunda sesaat ---
  useEffect(() => {
    if (restoring || done || stoppedRef.current || !keyRef.current) return;

    const snapshot = takeSnapshot();
    // Formulir yang belum disentuh tidak perlu meninggalkan jejak apa pun.
    if (JSON.stringify(snapshot.data) === PRISTINE_DRAFT) return;
    snapshotRef.current = snapshot;

    const timer = setTimeout(() => {
      setSavedAt(saveDraft(keyRef.current, snapshot.data, snapshot.hadFiles));
    }, 600);
    return () => clearTimeout(timer);
    // takeSnapshot menutup seluruh state di bawah ini; menambahkannya sebagai
    // dependency justru membuat efek ini berjalan tiap render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restoring, done, step, form, contacts, extraAddresses, rows, docs, otherDocs, provinceCode, regencyCode, districtCode, btManual, villageManual, sameNpwpAddress]);

  // --- Paksa simpan saat halaman ditinggalkan ---
  //
  // pagehide menangkap tab yang ditutup dan navigasi keluar; visibilitychange
  // menangkap ponsel yang dikunci atau aplikasi yang berpindah — pada perangkat
  // seluler kejadian itu kerap menjadi satu-satunya sinyal sebelum halaman
  // dibekukan. Cleanup menangkap perpindahan halaman di dalam aplikasi.
  useEffect(() => {
    const flush = () => {
      const snap = snapshotRef.current;
      if (!snap || stoppedRef.current || !keyRef.current) return;
      saveDraft(keyRef.current, snap.data, snap.hadFiles);
    };
    const onHidden = () => {
      if (document.visibilityState === "hidden") flush();
    };

    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onHidden);
      flush();
    };
  }, []);

  const section = "rounded-2xl border border-jne-border bg-white p-4 shadow-sm animate-fade-in sm:p-6";
  const sectionTitle = "mb-5 flex flex-wrap items-center gap-2 border-b border-jne-border/50 pb-3 text-sm font-bold uppercase tracking-wider text-jne-navy";

  return (
    <div className="min-h-screen bg-jne-bg pb-16">
      {/* ===== JNE-style Navbar ===== */}
      <header className="sticky top-0 z-50 bg-white shadow-sm">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            {/* JNE Logo */}
            <Image
              src="/jne-logo.svg"
              alt="JNE Express"
              width={120}
              height={44}
              priority
              className="h-9 w-auto shrink-0 sm:h-11"
            />
            <div className="hidden sm:block h-8 w-px bg-jne-border"></div>
            <div className="hidden sm:block">
              <h1 className="text-sm font-bold text-jne-navy">{internal ? t("Input Supplier oleh Tim Internal") : t("Pendaftaran Supplier")}</h1>
              <p className="text-[11px] text-zinc-400">{account || t("Formulir registrasi")}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {/* Area staf dikunci ke Bahasa Indonesia (app/internal/layout.tsx),
                jadi di sana tombol ini tidak berbuat apa-apa. */}
            {!internal && <LanguageToggle />}
            {/* Penanda tersimpan. Ada supaya keluar dari halaman ini terasa
                aman — bukan sekadar aman. */}
            {!done && savedAt && (
              <span className="hidden items-center gap-1.5 text-[11px] font-medium text-success-700 sm:flex">
                <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5" aria-hidden>
                  <path
                    fillRule="evenodd"
                    d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                    clipRule="evenodd"
                  />
                </svg>
                {tf("Draf tersimpan {time}", { time: formatSavedAt(savedAt) })}
              </span>
            )}
            <Link
              href={internal ? staffUrl() : "/supplier"}
              className="rounded-lg border border-jne-border px-4 py-2 text-sm font-semibold text-jne-navy transition-all duration-200 hover:bg-jne-bg"
            >
              {internal ? t("← Dashboard") : t("← Portal Supplier")}
            </Link>
          </div>
        </div>
        <div className="jne-accent-line"></div>
      </header>

      {/* ===== Halaman Terima Kasih ===== */}
      {done ? (
        <div className="mx-auto mt-10 max-w-2xl px-4 animate-fade-in">
          <div className="rounded-2xl border border-success-200 bg-white p-6 text-center shadow-md sm:p-8">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-success-100">
              <svg className="h-9 w-9 text-success-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <h2 className="text-2xl font-bold text-jne-navy">{internal ? t("Supplier Tercatat") : t("Terima Kasih!")}</h2>
            <p className="mt-2 text-sm text-zinc-600">
              {internal
                ? t("Data supplier tercatat sebagai data master dan ditandai sebagai input tim internal. Dokumen yang belum lengkap bisa ditambahkan dari halaman detailnya.")
                : done.submitted
                ? t("Pendaftaran Anda sudah masuk antrean verifikasi. Hasilnya akan dikirim ke email Anda.")
                : t("Data Anda tersimpan, tetapi belum berhasil dikirim untuk verifikasi. Buka Portal Supplier untuk mengirimnya.")}
            </p>
            <div className="mx-auto mt-6 max-w-sm rounded-xl bg-jne-bg p-4 text-left text-sm">
              <div className="flex justify-between border-b border-jne-border/50 py-2">
                <span className="text-zinc-500">{t("Nomor Registrasi")}</span>
                <span className="font-bold text-jne-navy">{done.registration_no}</span>
              </div>
              <div className="flex justify-between border-b border-jne-border/50 py-2">
                <span className="text-zinc-500">{t("Dokumen Terupload")}</span>
                <span className="font-semibold text-jne-navy">{done.uploaded}</span>
              </div>
              {done.failed > 0 && (
                <div className="flex justify-between py-2">
                  <span className="text-zinc-500">{t("Gagal Upload")}</span>
                  <span className="font-semibold text-jne-red">{done.failed} — hubungi admin</span>
                </div>
              )}
            </div>
            {/* Satu tombol, satu langkah berikutnya.
                Dulu ada "Daftar Supplier Lain" di sebelahnya, dari masa ketika
                satu akun boleh mengajukan banyak registrasi. Sejak satu akun =
                satu registrasi, tombol itu menawarkan sesuatu yang akan ditolak
                backend — dan menawarkan lalu menolak lebih buruk daripada tidak
                menawarkan sama sekali. */}
            <div className="mt-6 flex justify-center">
              <Link
                href={internal ? staffUrl(`/registrations/${done.id}`) : `/supplier/registrations/${done.id}`}
                className="rounded-lg bg-jne-red px-5 py-2.5 text-sm font-bold text-white shadow-sm transition-all duration-200 hover:bg-jne-red-dark hover:shadow"
              >
                {internal ? t("Buka Detail Supplier") : t("Lihat Status Registrasi")}
              </Link>
            </div>
          </div>
        </div>
      ) : (
        <div className="mx-auto mt-6 flex max-w-5xl flex-col gap-6 px-4">
          {/* ===== JNE Stepper ===== */}
          <ol className="flex flex-wrap items-center gap-2 rounded-2xl border border-jne-border bg-white p-3 text-xs shadow-sm">
            {STEPS.map((label, i) => {
              const n = i + 1;
              const state = n === step ? "current" : stepSelesai(n) ? "done" : "todo";
              const bisa = canJumpTo(n);
              return (
                <li key={label} className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (!bisa) return;
                      setMessage(null);
                      setStep(n);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    disabled={!bisa}
                    title={
                      bisa
                        ? undefined
                        : t("Selesaikan langkah sebelumnya dulu — ada isian yang berubah dan memengaruhi langkah ini.")
                    }
                    className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold transition-all duration-200 ${
                      state === "current"
                        ? "bg-jne-navy text-white shadow-md shadow-jne-navy/25"
                        : !bisa
                          ? "cursor-not-allowed bg-zinc-100 text-zinc-400"
                          : state === "done"
                            ? "bg-success-50 text-success-700 hover:bg-success-100"
                            : "bg-zinc-100 text-zinc-400"
                    }`}
                  >
                    <span
                      className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${
                        state === "current"
                          ? "bg-white/20"
                          : state === "done" && bisa
                            ? "bg-success-600 text-white"
                            : "bg-zinc-300 text-white"
                      }`}
                    >
                      {state === "done" && bisa ? "✓" : n}
                    </span>
                    <span className="hidden sm:inline">{t(label)}</span>
                  </button>
                  {n < STEPS.length && <span className="text-zinc-300">›</span>}
                </li>
              );
            })}
          </ol>

          {/* ===== Draf yang dipulihkan ===== */}
          {restored && (
            <div className="animate-fade-in rounded-xl border border-info-200 bg-info-50 px-4 py-3">
              <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                <p className="min-w-0 flex-1 text-sm text-info-900">
                  <span className="font-bold">{t("Isian Anda dipulihkan")}</span> —{" "}
                  {tf("tersimpan otomatis {when}.", { when: describeSavedAt(restored.at) })}
                </p>
                <button
                  type="button"
                  onClick={discardDraft}
                  className="shrink-0 rounded-lg border border-info-300 bg-white px-3 py-1.5 text-xs font-semibold text-info-900 transition-all hover:bg-info-100"
                >
                  {t("Kosongkan Isian")}
                </button>
              </div>

              {/* Tanpa menyebut nama berkas apa pun. Nama file di layar yang
                  sedang menjelaskan bahwa berkasnya hilang justru terbaca
                  sebagai tanda terima — persis kebalikan dari maksudnya. */}
              {restored.hadFiles && (
                <div className="mt-2 border-t border-info-200 pt-2">
                  <p className="text-xs font-semibold leading-relaxed text-info-900">
                    {t(
                      "Berkas tidak ikut tersimpan. Buka kembali langkah Dokumen dan unggah ulang seluruh berkas sebelum mengirim — belum ada berkas yang tersimpan di sistem."
                    )}
                  </p>
                </div>
              )}
            </div>
          )}

          {message && (
            <div
              className={`rounded-xl px-4 py-3 text-sm font-medium border animate-fade-in ${message.ok ? "bg-success-50 text-success-800 border-success-200" : "bg-danger-50 text-jne-red border-danger-200"
                }`}
            >
              {message.text}
            </div>
          )}

          {/* ===== Langkah 1: Data Supplier ===== */}
          {step === 1 && (
            <section className={section}>
              <h2 className={sectionTitle}>{t("1. Data Supplier")}</h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {/* Jenis Usaha Supplier + Nama Supplier digabung dalam satu baris/kolom */}
                <div className="sm:col-span-2">
                  <Field label={t("Jenis Usaha & Nama Supplier")} required>
                    <div className="flex gap-2">
                      {btManual ? (
                        <input
                          className={`${inputBase} w-36 shrink-0 grow-0`}
                          value={form.business_type}
                          onChange={(e) => set("business_type", e.target.value)}
                          placeholder={t("Jenis usaha")}
                        />
                      ) : (
                        <div className="w-40 shrink-0">
                          <SearchableSelect
                            options={businessTypes.map((b) => ({ value: b.code, label: t(b.name) }))}
                            selected={form.business_type}
                            onSelect={onBusinessType}
                            placeholder={t("Jenis Usaha")}
                            allowOther
                          />
                        </div>
                      )}
                      <input
                        className={`${inputBase} min-w-0 flex-1`}
                        value={form.vendor_name}
                        onChange={(e) => set("vendor_name", e.target.value)}
                        placeholder={t("Nama Supplier — mis. Maju Jaya Logistik")}
                      />
                    </div>
                    {btManual && (
                      <button
                        type="button"
                        onClick={() => { setBtManual(false); set("business_type", ""); }}
                        className="mt-1 text-xs font-medium text-jne-red hover:underline"
                      >
                        {t("← pilih dari daftar")}
                      </button>
                    )}
                    {fullVendorName && (
                      <p className="mt-1 text-xs text-zinc-500">
                        {t("Nama tersimpan:")} <span className="font-semibold text-zinc-700">{fullVendorName}</span>
                      </p>
                    )}
                  </Field>
                </div>

                <Field label={t("Tipe Supplier")} required>
                  <SearchableSelect
                    options={[
                      { value: "Corporate", label: t("Corporate") },
                      { value: "Individual", label: t("Individual") },
                    ]}
                    selected={form.record_type}
                    onSelect={onRecordType}
                    placeholder={t("Pilih Tipe Supplier")}
                  />
                </Field>
                {/* Kategori bidang usaha utama (Data Model 2026-12), sejajar Tipe
                    Supplier. Web ada tepat setelah Email Perusahaan. */}
                <Field label={t("Kategori Bisnis")} required>
                  <SearchableSelect
                    options={businessCategories.map((o) => ({ value: o.code, label: t(o.name) }))}
                    selected={form.business_category}
                    onSelect={(v) => set("business_category", v)}
                    placeholder={t("Pilih Kategori Bisnis")}
                  />
                </Field>
                {/* Email resmi perusahaan — satu untuk seluruh supplier. Email
                    tiap PIC diisi di kartu kontaknya (langkah 2). */}
                <Field label={t("Email Perusahaan")} required>
                  <input
                    type="email"
                    className={inputCls}
                    value={form.email}
                    onChange={(e) => {
                      const next = e.target.value;
                      set("email", next);
                      setContacts((cs) =>
                        cs.some((c) => c.sameAsCompanyEmail)
                          ? cs.map((c) => (c.sameAsCompanyEmail ? { ...c, email: next } : c))
                          : cs
                      );
                    }}
                    placeholder={t("mis. info@supplier.co.id")}
                  />
                </Field>
                <Field label={t("Web")}>
                  <input type="text" inputMode="url" className={inputCls} value={form.web_url} onChange={(e) => set("web_url", e.target.value)} placeholder={t("mis. www.supplier.co.id")} />
                </Field>
                {/* Fax (satu untuk seluruh supplier), bersama Email Perusahaan & Web. */}
                <Field label={t("Fax")}>
                  <input className={inputCls} value={form.fax} onChange={(e) => set("fax", e.target.value)} placeholder={t("Opsional")} />
                </Field>
              </div>

              {/* Alamat: kartu berulang, sama seperti Objek Pajak (langkah 3)
                  dan Rekening Bank (langkah 4). Kartu #1 = Alamat Utama. */}
              <div className="mt-6 flex flex-col gap-4">
                <div className="rounded-xl border border-jne-border bg-white shadow-sm">
                  <div className="flex items-center gap-2 rounded-t-xl border-b border-jne-border/50 bg-jne-bg px-4 py-2.5">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-jne-navy text-xs font-bold text-white">1</span>
                    <span className="text-sm font-semibold text-jne-navy">{t("Alamat Utama")}</span>
                  </div>
              <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2">
                <Field label={t("Jenis Alamat")} required>
                  <SearchableSelect
                    options={addressTypes.map((x) => ({ value: x.code, label: t(x.name) }))}
                    selected={form.address_type}
                    onSelect={(v) => set("address_type", v)}
                    placeholder={t("Pilih Jenis Alamat")}
                  />
                </Field>
                <Field label={t("Peruntukan Alamat")}>
                  <SearchableSelect
                    options={addressPurposes.map((x) => ({ value: x.code, label: t(x.name) }))}
                    selected={form.address_purpose}
                    onSelect={(v) => set("address_purpose", v)}
                    placeholder={t("Opsional")}
                  />
                </Field>
                {/* Negara menentukan cara empat kolom di bawahnya diisi.
                    Untuk Indonesia dipilih dari daftar wilayah; untuk negara
                    lain diketik bebas — kolom databasenya sama persis, jadi
                    export dan halaman verifikasi tidak perlu tahu bedanya. */}
                <Field label={t("Negara")} required>
                  <SearchableSelect
                    options={countries.map((c) => ({ value: c.code, label: c.name }))}
                    selected={form.country}
                    onSelect={onCountry}
                    placeholder={t("Pilih Negara")}
                  />
                </Field>

                {isForeign ? (
                  <>
                    <Field label={t("State / Province")} required>
                      <input className={inputCls} value={form.province} onChange={(e) => set("province", e.target.value)} placeholder={t("mis. Central Region")} />
                    </Field>
                    <Field label={t("City")} required>
                      <input className={inputCls} value={form.city} onChange={(e) => set("city", e.target.value)} placeholder={t("mis. Singapore")} />
                    </Field>
                    <Field label={t("District / Area")}>
                      <input className={inputCls} value={form.district} onChange={(e) => set("district", e.target.value)} placeholder={t("mis. Downtown Core")} />
                    </Field>
                    <Field label={t("Sub-district / Locality")}>
                      <input className={inputCls} value={form.village} onChange={(e) => set("village", e.target.value)} placeholder={t("Opsional")} />
                    </Field>
                  </>
                ) : (
                  <>
                <Field label={t("Provinsi")} required>
                  <SearchableSelect
                    options={provinces.map((p) => ({ value: p.code, label: p.name }))}
                    selected={provinceCode}
                    displayLabel={form.province}
                    onSelect={onProvince}
                    placeholder={t("Pilih Provinsi")}
                  />
                </Field>
                <Field label={t("Kota/Kabupaten")} required>
                  {cityManual ? (
                    <>
                      <input className={inputCls} value={form.city} onChange={(e) => set("city", e.target.value)} placeholder={t("Ketik kota/kabupaten")} />
                      <button type="button" onClick={() => onCity("")} className="mt-1 text-xs font-medium text-jne-red hover:underline">{t("← pilih dari daftar")}</button>
                    </>
                  ) : (
                    <SearchableSelect
                      options={cities.map((c) => ({ value: c.code, label: c.name }))}
                      selected={regencyCode}
                      displayLabel={form.city}
                      onSelect={onCity}
                      placeholder={!provinceCode ? t("Pilih provinsi dulu") : t("Pilih Kota/Kabupaten")}
                      disabled={!provinceCode}
                    />
                  )}
                </Field>
                <Field label={t("Kecamatan")} required>
                  {distManual ? (
                    <>
                      <input className={inputCls} value={form.district} onChange={(e) => set("district", e.target.value)} placeholder={t("Ketik kecamatan")} />
                      {!cityManual && (
                        <button type="button" onClick={() => onDistrict("")} className="mt-1 text-xs font-medium text-jne-red hover:underline">{t("← pilih dari daftar")}</button>
                      )}
                    </>
                  ) : (
                    <SearchableSelect
                      options={districts.map((d) => ({ value: d.code, label: d.name }))}
                      selected={districtCode}
                      displayLabel={form.district}
                      onSelect={onDistrict}
                      placeholder={!regencyCode ? t("Pilih kota/kabupaten dulu") : t("Pilih Kecamatan")}
                      disabled={!regencyCode || loadingKec}
                      loading={loadingKec}
                      allowOther={!!regencyCode && !loadingKec}
                    />
                  )}
                </Field>
                <Field label={t("Kelurahan/Desa")} required>
                  {distManual || villageManual ? (
                    <>
                      <input className={inputCls} value={form.village} onChange={(e) => set("village", e.target.value)} placeholder={t("Ketik kelurahan/desa")} />
                      {!distManual && (
                        <button type="button" onClick={() => onVillage("")} className="mt-1 text-xs font-medium text-jne-red hover:underline">{t("← pilih dari daftar")}</button>
                      )}
                    </>
                  ) : (
                    <SearchableSelect
                      options={villages.map((v) => ({ value: v.name, label: v.name }))}
                      selected={form.village}
                      displayLabel={form.village}
                      onSelect={onVillage}
                      placeholder={!districtCode ? t("Pilih kecamatan dulu") : t("Pilih Kelurahan/Desa")}
                      disabled={!districtCode || loadingKel}
                      loading={loadingKel}
                      allowOther={!!districtCode && !loadingKel}
                    />
                  )}
                </Field>
                  </>
                )}

                {/* Kode pos Indonesia selalu 5 angka; di negara lain bisa
                    memuat huruf dan spasi (mis. "SW1A 1AA"), jadi penyaring
                    angkanya hanya berlaku untuk Indonesia. */}
                <Field label={t("Kode Pos")} required>
                  {isForeign ? (
                    <input className={inputCls} value={form.postal_code} maxLength={12} onChange={(e) => set("postal_code", e.target.value)} placeholder={t("mis. 048623")} />
                  ) : (
                    <input className={inputCls} inputMode="numeric" value={form.postal_code} onChange={(e) => set("postal_code", digitsOnly(e.target.value, 5))} placeholder={t("mis. 12930")} />
                  )}
                </Field>
                <div className="sm:col-span-2">
                  <Field label={t("Alamat Lengkap")} required>
                    <textarea
                      className={`${inputCls} min-h-20`}
                      value={form.address}
                      onChange={(e) => {
                        const next = e.target.value;
                        setForm((f) => ({
                          ...f,
                          address: next,
                          ...(sameNpwpAddress ? { npwp_address: next } : {}),
                        }));
                      }}
                      placeholder={t("Jl. Gatot Subroto No. 88, RT/RW, Kelurahan, Kecamatan")}
                    />
                  </Field>
                </div>
              </div>
                </div>

                {extraAddresses.map((a, i) => (
                  <ExtraAddressCard
                    key={i}
                    nomor={i + 2}
                    value={a}
                    onChange={(patch) => setExtraAddress(i, patch)}
                    onRemove={() => setExtraAddresses((as) => as.filter((_, j) => j !== i))}
                    addressTypes={addressTypes}
                    addressPurposes={addressPurposes}
                    countries={countries}
                    inputCls={inputCls}
                    labelCls={labelCls}
                  />
                ))}

                <button
                  type="button"
                  onClick={() => setExtraAddresses((as) => [...as, emptyExtraAddress()])}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-jne-navy/20 py-3 text-sm font-semibold text-jne-navy transition-all duration-200 hover:border-jne-navy/40 hover:bg-jne-navy/5"
                >
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14" />
                  </svg>
                  {t("Tambah Alamat")}
                </button>
                <p className="-mt-2 text-xs text-zinc-500">
                  {t("Tambahkan bila ada kantor lain atas nama perusahaan yang sama, mis. alamat penagihan yang berbeda dari alamat pengiriman PO.")}
                </p>
              </div>
            </section>
          )}

          {/* ===== Langkah 2: Contact Person ===== */}
          {step === 2 && (
            <section className={section}>
              <h2 className={sectionTitle}>{t("2. Contact Person")}</h2>
              <p className="mb-4 text-xs text-zinc-500">
                Isi kontak utama. Bila ada, tambahkan kontak kedua &amp; ketiga (maks. {MAX_CONTACTS} kontak).
              </p>
              <div className="flex flex-col gap-4">
                {/* Kontak Utama */}
                <div className="rounded-xl border border-jne-border bg-white p-4 shadow-sm">
                  <div className="mb-3 flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-jne-red text-xs font-bold text-white">1</span>
                    <span className="text-sm font-semibold text-jne-navy">{t("Kontak Utama")}</span>
                  </div>
                  {contactFields(0, true)}
                </div>

                {/* Kontak kedua */}
                {yesNo(t("Apakah ada kontak kedua?"), contacts.length >= 2, () => ensureContacts(2), () => truncateContacts(1))}
                {contacts.length >= 2 && (
                  <div className="rounded-xl border border-jne-border bg-white p-4 shadow-sm">
                    <div className="mb-3 flex items-center gap-2">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-jne-navy text-xs font-bold text-white">2</span>
                      <span className="text-sm font-semibold text-jne-navy">{t("Kontak Kedua")}</span>
                    </div>
                    {contactFields(1, false)}
                  </div>
                )}

                {/* Kontak ketiga (hanya bila kontak kedua ada) */}
                {contacts.length >= 2 &&
                  yesNo(t("Apakah ada kontak ketiga?"), contacts.length >= 3, () => ensureContacts(3), () => truncateContacts(2))}
                {contacts.length >= 3 && (
                  <div className="rounded-xl border border-jne-border bg-white p-4 shadow-sm">
                    <div className="mb-3 flex items-center gap-2">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-jne-navy text-xs font-bold text-white">3</span>
                      <span className="text-sm font-semibold text-jne-navy">{t("Kontak Ketiga")}</span>
                    </div>
                    {contactFields(2, false)}
                  </div>
                )}

              </div>
            </section>
          )}

          {/* ===== Langkah 3: Nama & Identitas Pajak ===== */}
          {step === 3 && (
            <>
              <section className={`${section} relative z-20`}>
                <h2 className={sectionTitle}>{t("3. Nama & Identitas Pajak")}</h2>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label={isForeign ? t("Nama sesuai TIN") : t("Nama sesuai NPWP")} required>
                    <input className={inputCls} value={form.npwp_name} onChange={(e) => set("npwp_name", e.target.value)} />
                  </Field>
                  {/* Satu kolom, dua arti. Supplier Indonesia mengisi NPWP 16
                      digit; vendor luar negeri mengisi TIN negaranya, yang di
                      banyak negara memuat huruf — jadi penyaring angka hanya
                      berlaku untuk yang di dalam negeri. */}
                  <Field label={isForeign ? t("Tax Identification Number (TIN)") : t("NPWP 16 Digit")} required>
                    {isForeign ? (
                      <input
                        className={inputCls}
                        value={form.npwp_16}
                        maxLength={40}
                        onChange={(e) => set("npwp_16", e.target.value)}
                        placeholder={t("Nomor pajak dari negara supplier")}
                      />
                    ) : (
                      <input
                        className={inputCls}
                        inputMode="numeric"
                        value={form.npwp_16}
                        maxLength={NPWP_LEN}
                        onChange={(e) => set("npwp_16", digitsMax(e.target.value, NPWP_LEN))}
                        placeholder="0000000000000000"
                      />
                    )}
                    {!isForeign && (
                      <p className="mt-1 text-xs text-zinc-500">
                        {tf("{n} dari {total} digit.", { n: form.npwp_16.length, total: NPWP_LEN })}
                      </p>
                    )}
                  </Field>
                  {/* NITKU hanya ada di Indonesia, dan hanya bagi supplier yang
                      punya tempat kegiatan usaha terdaftar. */}
                  {!isForeign && (
                    <Field label={t("NITKU")} required>
                      <input
                        className={inputCls}
                        inputMode="numeric"
                        value={form.npwp_nitku}
                        maxLength={NITKU_LEN}
                        onChange={(e) => set("npwp_nitku", digitsMax(e.target.value, NITKU_LEN))}
                        placeholder="0000000000000000000000"
                      />
                      <p className="mt-1 text-xs text-zinc-500">
                        {form.npwp_nitku
                          ? tf("{n} dari {total} digit.", { n: form.npwp_nitku.length, total: NITKU_LEN })
                          : t("22 digit, nomor identitas tempat kegiatan usaha.")}
                      </p>
                    </Field>
                  )}
                  <div className="sm:col-span-2">
                    <Field label={isForeign ? t("Alamat Terdaftar") : t("Alamat NPWP")} required>
                      <input
                        className={
                          sameNpwpAddress
                            ? `${inputCls} cursor-not-allowed bg-jne-bg text-zinc-500`
                            : inputCls
                        }
                        value={form.npwp_address}
                        readOnly={sameNpwpAddress}
                        onChange={(e) => {
                          if (sameNpwpAddress) return;
                          set("npwp_address", e.target.value);
                        }}
                      />
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          aria-pressed={sameNpwpAddress}
                          disabled={!form.address.trim() && !sameNpwpAddress}
                          onClick={() => {
                            if (sameNpwpAddress) {
                              setSameNpwpAddress(false);
                              return;
                            }
                            setSameNpwpAddress(true);
                            set("npwp_address", form.address);
                          }}
                          className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-50 ${
                            sameNpwpAddress
                              ? "border-jne-navy bg-jne-navy/5 text-jne-navy"
                              : "border-jne-border bg-white text-jne-navy hover:border-jne-navy/40 hover:bg-jne-navy/5"
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`flex h-4 w-4 items-center justify-center rounded border transition-colors ${
                              sameNpwpAddress
                                ? "border-jne-navy bg-jne-navy text-white"
                                : "border-zinc-300 bg-white"
                            }`}
                          >
                            {sameNpwpAddress && (
                              <svg className="h-3 w-3" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={3}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M5 10.5l3.5 3.5L15 7" />
                              </svg>
                            )}
                          </span>
                          {t("Sama dengan Alamat Lengkap")}
                        </button>
                        {sameNpwpAddress && (
                          <span className="text-xs text-zinc-500">
                            {t("Otomatis mengikuti Alamat Lengkap. Klik lagi tombol ini jika ingin mengubah manual.")}
                          </span>
                        )}
                      </div>
                    </Field>
                  </div>
                  {/* PKP adalah status dalam sistem PPN Indonesia. Vendor luar
                      negeri tidak punya status itu sama sekali, jadi kolomnya
                      ditiadakan — bukan dibiarkan kosong dan membingungkan. */}
                  {!isForeign && (
                    <Field label={t("Status PKP")} required>
                      <SearchableSelect
                        options={[
                          { value: "PKP", label: "PKP" },
                          { value: "Non-PKP", label: "Non-PKP" },
                        ]}
                        selected={form.pkp_status}
                        onSelect={(v) => set("pkp_status", v)}
                        placeholder={t("Pilih Status PKP")}
                      />
                    </Field>
                  )}
                </div>
              </section>

              {/* Vendor luar negeri tidak memilih objek pajak.
                  Tabel referensi PPh hanya memuat objek pajak dalam negeri, dan
                  yang menentukan pemotongan bagi mereka bukan objek yang dipilih
                  sendiri melainkan ada tidaknya Form DGT dan SKD/COR. Menyodorkan
                  daftar objek dalam negeri kepada mereka hanya mengundang pilihan
                  yang pasti salah. */}
              {isForeign ? (
                <section className={`${section} relative z-10`}>
                  <h2 className={sectionTitle}>{t("Dokumen Perpajakan Luar Negeri")}</h2>
                  <p className="mb-4 text-xs leading-relaxed text-zinc-500">
                    {t("Tanpa Form DGT dan SKD/COR yang sah, pemotongan mengikuti tarif umum PPh Pasal 26 sebesar 20%. Keduanya adalah jalan menurunkan tarif itu mengikuti tax treaty negara Anda — bukan syarat pendaftaran.")}
                  </p>

                  <div className="flex flex-col gap-4">
                    {yesNo(
                      t("Apakah supplier memiliki Form DGT?"),
                      form.has_dgt === "ya",
                      () => set("has_dgt", "ya"),
                      () => set("has_dgt", "tidak")
                    )}
                    {form.has_dgt === "ya" && (
                      <p className="-mt-2 text-xs text-zinc-500">
                        {t("Berkasnya wajib diunggah di langkah Dokumen.")}
                      </p>
                    )}

                    <div className="border-t border-jne-border/50 pt-4">
                      {yesNo(
                        t("Apakah supplier memiliki SKD / Certificate of Residence (COR)?"),
                        form.has_skd === "ya",
                        () => set("has_skd", "ya"),
                        () => set("has_skd", "tidak")
                      )}
                      {form.has_skd === "ya" && (
                        <p className="mt-2 text-xs text-zinc-500">
                          {t("Berkasnya wajib diunggah di langkah Dokumen.")}
                        </p>
                      )}
                    </div>
                  </div>
                </section>
              ) : (
              <section className={`${section} relative z-10`}>
                <h2 className={sectionTitle}>{t("Kategori & Jenis Transaksi Pajak")}</h2>
                <p className="mb-4 text-xs text-zinc-500">
                  {t("Pilih Subjek Pajak Supplier dan Jenis Transaksi Pajak yang sesuai — Tarif & kategori PPh akan terisi otomatis. Klik")}{" "}
                  <span className="font-semibold text-zinc-600">&ldquo;{t("Tambah Jenis Transaksi")}&rdquo;</span>{" "}
                  {t("bila supplier memiliki lebih dari satu objek pajak.")}
                </p>

                {loading ? (
                  <p className="text-sm text-zinc-500">{t("Memuat referensi PPh…")}</p>
                ) : (
                  <div className="flex flex-col gap-4">
                    {rows.map((row, i) => {
                      const rowRefs = refs.filter((r) => r.tax_category === row.taxCategory);
                      const cats = uniq(rowRefs.map((r) => r.object_category));
                      const types = uniq(
                        rowRefs.filter((r) => r.object_category === row.objectCategory).map((r) => r.object_type)
                      ).filter(Boolean);
                      const quals = uniq(
                        rowRefs
                          .filter((r) => r.object_category === row.objectCategory && r.object_type === row.objectType)
                          .map((r) => r.qualification)
                      ).filter(Boolean);
                      const ref = resolveRef(row);

                      return (
                        <div
                          key={i}
                          className="rounded-xl border border-jne-border bg-white shadow-sm transition-all duration-200 hover:shadow"
                        >
                          {/* Header kartu */}
                          <div className="flex items-center justify-between gap-3 rounded-t-xl border-b border-jne-border/50 bg-jne-bg px-4 py-2.5">
                            <div className="flex items-center gap-2">
                              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-jne-navy text-xs font-bold text-white">
                                {i + 1}
                              </span>
                              <span className="text-sm font-semibold text-jne-navy">{t("Objek Pajak")}</span>
                            </div>
                            {rows.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeRow(i)}
                                title={t("Hapus objek pajak")}
                                className="rounded-full p-1.5 text-zinc-400 transition hover:bg-danger-50 hover:text-jne-red"
                              >
                                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 7h12M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2m1 0v12a1 1 0 01-1 1H8a1 1 0 01-1-1V7h10z" />
                                </svg>
                              </button>
                            )}
                          </div>

                          {/* Isi kartu */}
                          <div className="p-4">
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                              {/* Hanya baris pertama yang memilih; sisanya
                                  menampilkan pilihan itu dalam keadaan terkunci
                                  — terlihat supaya jelas kategorinya apa, tidak
                                  bisa diubah supaya tidak bisa berbeda. */}
                              <Field label={t("Subjek Pajak Supplier")} required>
                                <SearchableSelect
                                  options={taxCategories.map((v) => ({ value: v, label: t(v) }))}
                                  selected={row.taxCategory}
                                  onSelect={(v) => setTaxCategory(v)}
                                  placeholder={t("Pilih kategori")}
                                  disabled={i > 0}
                                />
                                {i > 0 ? (
                                  <p className="mt-1 text-xs text-zinc-500">
                                    {t("Mengikuti Objek Pajak #1 — satu supplier hanya punya satu kategori pajak.")}
                                  </p>
                                ) : rows.length > 1 ? (
                                  <p className="mt-1 text-xs text-zinc-500">
                                    {tf("Berlaku untuk seluruh {n} objek pajak. Menggantinya mengosongkan pilihan objek di bawahnya.", { n: rows.length })}
                                  </p>
                                ) : null}
                              </Field>
                              <Field label={t("Jenis Transaksi Pajak")} required>
                                <SearchableSelect
                                  options={cats.map((c) => ({ value: c, label: c }))}
                                  selected={row.objectCategory}
                                  onSelect={(v) => setRow(i, { objectCategory: v, objectType: "", qualification: "" })}
                                  placeholder={t("— pilih —")}
                                />
                                {/* Penjelasan muncul setelah dipilih, bukan
                                    sebelumnya. Nama resmi kategori berbahasa
                                    peraturan dan panjang; tanpa satu kalimat
                                    ini, memilih objek pajak jadi menebak — dan
                                    salah objek berarti salah tarif potong. */}
                                {taxObjectHint(row.objectCategory) && (
                                  <p className="mt-1.5 flex items-start gap-1.5 rounded-md border border-info-200 bg-info-50/70 px-2.5 py-1.5 text-xs leading-relaxed text-info-900">
                                    <svg className="mt-0.5 h-3.5 w-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                      <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                                    </svg>
                                    <span>{t(taxObjectHint(row.objectCategory))}</span>
                                  </p>
                                )}
                                {/* Petunjuk muncul tepat saat pilihannya diambil,
                                    bukan di dokumentasi yang tidak dibuka siapa
                                    pun: jasa perorangan sering salah dimasukkan
                                    ke kategori jasa badan, dan salah kategori
                                    berarti salah tarif potong. */}
                                {row.taxCategory === "Orang Pribadi" && (
                                  <p className="mt-1 text-xs text-zinc-500">
                                    {t("Untuk transaksi jasa, pilih \"Honorarium, Komisi, atau Pembayaran Lain Sebagai Imbalan Sehubungan dengan Jasa Orang Pribadi Bukan Pegawai\".")}
                                  </p>
                                )}
                              </Field>
                              {types.length > 0 && (
                                <Field label={t("Objek Pajak Supplier")} required>
                                  <SearchableSelect
                                    options={types.map((v) => ({ value: v, label: t(v) }))}
                                    selected={row.objectType}
                                    onSelect={(v) => setRow(i, { objectType: v, qualification: "" })}
                                    placeholder={t("— pilih —")}
                                    disabled={!row.objectCategory}
                                  />
                                </Field>
                              )}
                              {quals.length > 0 && (
                                <Field label={t("Kualifikasi / Kondisi")} required>
                                  <SearchableSelect
                                    options={quals.map((q) => ({ value: q, label: q }))}
                                    selected={row.qualification}
                                    onSelect={(v) => setRow(i, { qualification: v })}
                                    placeholder={t("— pilih —")}
                                  />
                                </Field>
                              )}
                              {/* Sertifikat Khusus — lapisan terakhir pemilihan.
                                  Berlaku untuk kategori pajak apa pun, bukan hanya
                                  Orang Pribadi: SKB, SKET, dan surat pernyataan
                                  royalti bisa dimiliki badan usaha juga. Yang
                                  berubah bukan objek pajaknya, melainkan tarifnya.

                                  Diletakkan sebelum Kode BOQ karena ia bagian dari
                                  MENENTUKAN objek pajaknya; Kode BOQ adalah nomor
                                  administrasi yang menyusul setelah objeknya jelas. */}
                              {availableProvisions.length > 0 && (
                                <div className="sm:col-span-2">
                                  <Field label={t("Sertifikat Khusus")}>
                                    <SearchableSelect
                                      options={[
                                        { value: "0", label: t("Tidak ada — tarif normal") },
                                        ...availableProvisions.map((p) => ({ value: String(p.id), label: t(p.label) })),
                                      ]}
                                      selected={String(row.provisionId)}
                                      onSelect={(v) => setRow(i, { provisionId: Number(v) })}
                                      placeholder={t("Tidak ada — tarif normal")}
                                    />
                                    <p className="mt-1 text-xs text-zinc-500">
                                      {t("Pilih bila supplier punya salah satu surat berikut. Dokumennya wajib dilampirkan — tanpa itu tarif yang berlaku tetap tarif umum.")}
                                    </p>
                                    <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-zinc-500">
                                      <li>{t("SKB — Surat Keterangan Bebas, membebaskan supplier dari pemotongan PPh untuk transaksi tertentu.")}</li>
                                      <li>{t("SKET — Surat Keterangan dari KPP untuk supplier UMKM, menurunkan tarif menjadi PPh final 0,5%.")}</li>
                                      <li>{t("Bukti setor PPh 0,5% atau surat pernyataan royalti, sesuai keadaan supplier.")}</li>
                                    </ul>
                                  </Field>
                                </div>
                              )}
                              {/* Hanya muncul untuk objek pajak yang namanya
                                  tidak menjelaskan apa pun. */}
                              {needsNote(row.objectCategory, row.objectType, row.qualification) && (
                                <div className="sm:col-span-2">
                                  <Field label={t("Keterangan Objek Pajak")} required>
                                    <input
                                      className={inputCls}
                                      value={row.note}
                                      maxLength={200}
                                      onChange={(e) => setRow(i, { note: e.target.value })}
                                      placeholder={t("mis. Biaya cargo handling di gudang transit")}
                                    />
                                    <p className="mt-1 text-xs text-zinc-500">
                                      {t("Tuliskan biaya apa yang dimaksud — \"Lain-lain\" saja tidak bisa diverifikasi.")}
                                    </p>
                                  </Field>
                                </div>
                              )}
                              {/* Pembelian barang tidak dipotong PPh, jadi tidak
                                  punya kode bukti potong — kolomnya disembunyikan
                                  dan disimpan kosong. Kode dari Masterfile PPh
                                  hanya CONTOH: tampil sebagai petunjuk, tidak
                                  diisikan. */}
                              {kodeBoqApplies(row.objectCategory) && (
                                <div className="sm:col-span-2">
                                  <Field label={t("Kode Bukti Potong Pajak / Kode Pajak BOQ")} required>
                                    <input
                                      className={inputCls}
                                      value={row.kodeBoq}
                                      onChange={(e) => setRow(i, { kodeBoq: e.target.value })}
                                      placeholder={tf("mis. {kode}", { kode: ref?.kode_boq || "24-100-01" })}
                                    />
                                    <p className="mt-1 text-xs text-zinc-500">
                                      {ref?.kode_boq
                                        ? tf("Sesuai kode bukti potong yang dimiliki supplier. Contoh untuk objek pajak ini: {kode}.", { kode: ref.kode_boq })
                                        : t("Sesuai kode bukti potong yang dimiliki supplier.")}
                                    </p>
                                  </Field>
                                </div>
                              )}

                            </div>

                            {ref ? (
                              <div className="mt-4 rounded-lg border border-jne-red/15 bg-danger-50/30 p-3">
                                <div className="flex flex-wrap items-center gap-x-8 gap-y-2">
                                  {/* Tarif yang ditampilkan adalah tarif yang
                                      benar-benar berlaku. Sertifikat Khusus ada
                                      justru untuk menggantikannya, jadi tarif
                                      objek pajaknya tidak boleh ditampilkan
                                      begitu saja saat Sertifikat Khusus dipilih. */}
                                  <div>
                                    <div className="text-[11px] font-medium uppercase tracking-wide text-zinc-400">{t("Tarif PPh")}</div>
                                    <div className="text-lg font-bold leading-tight text-jne-red">
                                      {formatRate(provisionOf(row)?.rate ?? ref.rate, ref.rate_note)}
                                    </div>
                                    {provisionOf(row) && (
                                      <div className="text-[11px] leading-tight text-zinc-500">
                                        {tf("dari Sertifikat Khusus (tarif umum {rate})", { rate: formatRate(ref.rate, "") })}
                                      </div>
                                    )}
                                  </div>
                                  {ref.pph_category && (
                                    <div>
                                      <div className="text-[11px] font-medium uppercase tracking-wide text-zinc-400">{t("Kategori")}</div>
                                      <div className="text-sm font-semibold leading-tight text-jne-navy">{ref.pph_category}</div>
                                    </div>
                                  )}
                                </div>
                                {provisionOf(row)?.required_doc && (
                                  <div className="mt-3 flex items-start gap-2 rounded-md bg-warning-50 px-2.5 py-2 text-xs text-warning-800">
                                    <svg className="mt-0.5 h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                                    </svg>
                                    <span>
                                      <span className="font-semibold">{t("Dokumen Sertifikat Khusus:")}</span>{" "}
                                      {t(provisionOf(row)?.required_doc ?? "")}
                                    </span>
                                  </div>
                                )}
                                {ref.required_doc && (
                                  <div className="mt-3 flex items-start gap-2 rounded-md bg-warning-50 px-2.5 py-2 text-xs text-warning-800">
                                    <svg className="mt-0.5 h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                                    </svg>
                                    <span>
                                      <span className="font-semibold">{t("Dokumen wajib:")}</span> {t(ref.required_doc)}
                                      {ref.requires_validity && " (isi Berlaku Dari/Sampai saat upload di langkah Dokumen)"}
                                    </span>
                                  </div>
                                )}
                              </div>
                            ) : (
                              <p className="mt-4 rounded-lg border border-dashed border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-400">
                                Tarif & kategori PPh akan muncul otomatis setelah pilihan di atas lengkap.
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    <button
                      type="button"
                      onClick={addRow}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-jne-navy/20 py-3 text-sm font-semibold text-jne-navy transition-all duration-200 hover:border-jne-navy/40 hover:bg-jne-navy/5"
                    >
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14" />
                      </svg>
                      {t("Tambah Jenis Transaksi")}
                    </button>
                  </div>
                )}
              </section>
              )}
            </>
          )}

          {/* ===== Langkah 4: Data Bank ===== */}
          {step === 4 && (
            <section className={section}>
              <h2 className={sectionTitle}>{t("4. Data Bank")}</h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label={t("Metode Pembayaran")} required>
                  <SearchableSelect
                    options={[
                      { value: "Bank Transfer", label: t("Transfer Bank") },
                    ]}
                    selected={form.payment_method}
                    onSelect={(v) => set("payment_method", v)}
                    placeholder={t("Pilih Metode Pembayaran")}
                  />
                </Field>

                  <div className="space-y-3 sm:col-span-2">
                    <p className="text-xs leading-relaxed text-zinc-500">
                      {t("Rekening boleh lebih dari satu. Rekening pertama menjadi rekening utama.")}
                    </p>

                    {banks.map((bank, i) => {
                      const foreign = !isIndonesia(bank.country);
                      const namaBank = makeNamaBank(bank.bankGroup, bank.accountNumber);
                      return (
                        <div
                          key={i}
                          className="rounded-xl border border-jne-border bg-white shadow-sm transition-all duration-200 hover:shadow"
                        >
                          {/* Header kartu */}
                          <div className="flex items-center justify-between gap-3 rounded-t-xl border-b border-jne-border/50 bg-jne-bg px-4 py-2.5">
                            <div className="flex items-center gap-2">
                              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-jne-navy text-xs font-bold text-white">
                                {i + 1}
                              </span>
                              <span className="text-sm font-semibold text-jne-navy">
                                {i === 0 ? t("Rekening Utama") : t("Rekening")}
                              </span>
                            </div>
                            {banks.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeBank(i)}
                                title={t("Hapus rekening")}
                                className="rounded-full p-1.5 text-zinc-400 transition hover:bg-danger-50 hover:text-jne-red"
                              >
                                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 7h12M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2m1 0v12a1 1 0 01-1 1H8a1 1 0 01-1-1V7h10z" />
                                </svg>
                              </button>
                            )}
                          </div>

                          {/* Isi kartu */}
                          <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2">
                            {/* Negara bank tidak selalu sama dengan negara supplier:
                                perusahaan Singapura bisa saja punya rekening di
                                Indonesia, dan sebaliknya. */}
                            <Field label={t("Negara Bank")} required>
                              <SearchableSelect
                                options={countries.map((c) => ({ value: c.code, label: c.name }))}
                                selected={bank.country}
                                onSelect={(v) => setBank(i, { country: v, bankGroup: "", code3: "" })}
                                placeholder={t("Pilih Negara Bank")}
                              />
                            </Field>
                            <Field label={t("Bank Grup")} required>
                              {foreign ? (
                                // Daftar BANKS hanya memuat bank Indonesia. Untuk bank
                                // di negara lain, memaksa memilih dari daftar itu
                                // berarti memilih bank yang salah.
                                <input
                                  className={inputCls}
                                  value={bank.bankGroup}
                                  maxLength={120}
                                  onChange={(e) => setBank(i, { bankGroup: e.target.value, code3: e.target.value })}
                                  placeholder={t("mis. DBS Bank Ltd")}
                                />
                              ) : (
                                <SearchableSelect
                                  options={banksList.map((b) => ({ value: b.name, label: b.name }))}
                                  selected={bank.bankGroup}
                                  onSelect={(v) => setBank(i, { bankGroup: v, code3: bankAbbr(v) })}
                                  placeholder={t("Pilih Bank")}
                                />
                              )}
                            </Field>
                            <Field label={t("Mata Uang")} required>
                              <SearchableSelect
                                options={currencies.map((c) => ({ value: c.code, label: `${c.code} — ${c.name}` }))}
                                selected={bank.currency}
                                onSelect={(v) => setBank(i, { currency: v })}
                                placeholder={t("Pilih Mata Uang")}
                              />
                            </Field>
                            <Field label={t("Nama Pemilik Rekening")} required>
                              <input
                                className={inputCls}
                                value={bank.accountName}
                                onChange={(e) => setBank(i, { accountName: e.target.value })}
                                placeholder={t("Sesuai buku tabungan")}
                              />
                            </Field>
                            {/* Rekening di luar Indonesia kerap memuat huruf (IBAN),
                                jadi penyaring "hanya angka" hanya untuk bank Indonesia. */}
                            <Field label={t("Nomor Rekening Bank")} required>
                              {foreign ? (
                                <input
                                  className={inputCls}
                                  value={bank.accountNumber}
                                  maxLength={34}
                                  onChange={(e) => setBank(i, { accountNumber: e.target.value.toUpperCase() })}
                                  placeholder={t("mis. SG12DBSS1234567890")}
                                />
                              ) : (
                                <input
                                  className={inputCls}
                                  inputMode="numeric"
                                  value={bank.accountNumber}
                                  onChange={(e) => setBank(i, { accountNumber: digitsOnly(e.target.value, 20) })}
                                  placeholder="1234567890"
                                />
                              )}
                            </Field>
                            <Field label={t("Swift Code")} required>
                              <input
                                className={`${inputCls} font-mono`}
                                value={bank.swiftCode}
                                maxLength={11}
                                onChange={(e) => setBank(i, { swiftCode: e.target.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase() })}
                                placeholder={t("mis. CENAIDJA")}
                              />
                              <p className="mt-1 text-xs text-zinc-500">
                                {t("Kode SWIFT/BIC bank, 8 atau 11 karakter: 4 huruf kode bank + 2 huruf kode negara + 2 karakter lokasi (+ 3 karakter cabang, opsional). Tertera di buku rekening atau situs bank.")}
                              </p>
                            </Field>
                            <Field label={t("Cabang Bank")}>
                              <input
                                className={inputCls}
                                value={bank.bankBranch}
                                onChange={(e) => setBank(i, { bankBranch: e.target.value })}
                              />
                            </Field>
                            <Field label={t("Nama Bank (otomatis)")}>
                              <input
                                className={`${inputCls} bg-jne-bg font-medium text-jne-navy`}
                                value={namaBank}
                                readOnly
                                placeholder="@@@_#####"
                              />
                              <p className="mt-1 text-xs text-zinc-500">
                                {t("Terisi otomatis dari")} <span className="font-medium">{t("Bank Grup")}</span> +{" "}
                                <span className="font-medium">{t("Nomor Rekening")}</span>{t(": 3 huruf pertama bank")}
                                {" + "}&ldquo;_&rdquo;{" + "}5 digit terakhir nomor rekening. Contoh:{" "}
                                <span className="font-semibold text-zinc-600">BCA_54321</span>.
                              </p>
                            </Field>
                          </div>
                        </div>
                      );
                    })}

                    <button
                      type="button"
                      onClick={addBank}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-jne-navy/20 py-3 text-sm font-semibold text-jne-navy transition-all duration-200 hover:border-jne-navy/40 hover:bg-jne-navy/5"
                    >
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14" />
                      </svg>
                      {t("Tambah Rekening")}
                    </button>
                  </div>
              </div>
            </section>
          )}

          {/* ===== Langkah 5: Dokumen ===== */}
          {step === 5 && (
            <section className={section}>
              <h2 className={sectionTitle}>{t("5. Upload Document")}</h2>
              <p className="mb-4 text-xs text-zinc-500">
                {t("Dokumen bertanda")} <span className="font-bold text-danger-600">{t("Wajib")}</span>{" "}
                {t("harus diunggah; yang bertanda Opsional boleh dilewati. Daftarnya menyesuaikan otomatis dengan Tipe Supplier, Kategori Pajak, Status PKP, negara supplier, dan Sertifikat Khusus yang Anda pilih. Format file: PDF, DOC, DOCX, JPG, JPEG, PNG (maks. 10 MB).")}
              </p>

              {/* Satu daftar kartu untuk seluruh berkas langkah ini.
                  Buku rekening dan surat objek pajak dulu berdiri di blok
                  sendiri, lengkap dengan judul kapital dan paragraf pengantar,
                  padahal pekerjaannya sama: mengunggah satu berkas. Sekarang
                  ketiganya memakai kartu yang sama dan urutannya tetap —
                  dokumen umum, lalu per rekening, lalu per objek pajak. */}
              <div className="flex flex-col gap-2">
                {visibleDocs.map(renderDocRow)}
                {banks.map(renderBankDocRow)}
                {boqRows.map(renderBoqDocRow)}
                {renderOtherDocs()}
              </div>
            </section>
          )}

          {/* ===== Langkah 6: Ringkasan & Kirim ===== */}
          {step === 6 && (
            <section className={section}>
              <h2 className={sectionTitle}>{t("6. Ringkasan & Kirim")}</h2>
              <p className="mb-5 text-xs text-zinc-500">{t("Periksa kembali data berikut sebelum mengirim.")}</p>

              <div className="flex flex-col gap-6">
                {/* 1. Data Supplier */}
                <SummaryGroup title={t("1. Data Supplier")}>
                  <SummaryItem label={t("Nama Supplier")} value={fullVendorName} />
                  <SummaryItem label={t("Tipe Supplier")} value={form.record_type} />
                  <SummaryItem label={t("Kategori Bisnis")} value={form.business_category ? t(form.business_category) : ""} />
                  <SummaryItem label={t("Email Perusahaan")} value={form.email} />
                  <SummaryItem label={t("Web")} value={form.web_url} />
                  <SummaryItem label={t("Fax")} value={form.fax} />
                  <SummaryItem label={t("Jenis Alamat")} value={form.address_type ? t(addressTypeLabel(form.address_type)) : ""} />
                  <SummaryItem
                    label={t("Peruntukan Alamat")}
                    value={form.address_purpose ? t(addressPurposes.find((p) => p.code === form.address_purpose)?.name ?? form.address_purpose) : ""}
                  />
                  <SummaryItem label={t("Negara")} value={countryName(form.country)} />
                  <SummaryItem label={t("Provinsi")} value={form.province} />
                  <SummaryItem label={t("Kota/Kabupaten")} value={form.city} />
                  <SummaryItem label={t("Kecamatan")} value={form.district} />
                  <SummaryItem label={t("Kelurahan/Desa")} value={form.village} />
                  <SummaryItem label={t("Kode Pos")} value={form.postal_code} />
                  <div className="sm:col-span-2">
                    <SummaryItem label={t("Alamat Lengkap")} value={form.address} />
                  </div>
                  {extraAddresses.map((a, i) => (
                    <div key={i} className="sm:col-span-2">
                      <p className="mb-1 mt-2 text-xs font-semibold uppercase tracking-wide text-jne-navy/70">
                        {tf("Alamat #{n}", { n: i + 2 })}
                      </p>
                      <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
                        <SummaryItem label={t("Jenis Alamat")} value={a.address_type ? t(addressTypeLabel(a.address_type)) : ""} />
                        <SummaryItem
                          label={t("Peruntukan Alamat")}
                          value={a.address_purpose ? t(addressPurposes.find((p) => p.code === a.address_purpose)?.name ?? a.address_purpose) : ""}
                        />
                        <SummaryItem label={t("Negara")} value={countryName(a.country)} />
                        <SummaryItem label={t("Kota/Kabupaten")} value={[a.city, a.province].filter(Boolean).join(", ")} />
                        <SummaryItem label={t("Kode Pos")} value={a.postal_code} />
                        <div className="sm:col-span-2">
                          <SummaryItem label={t("Alamat Lengkap")} value={[a.address, a.village, a.district].filter(Boolean).join(", ")} />
                        </div>
                      </div>
                    </div>
                  ))}
                </SummaryGroup>

                {/* 2. Contact Person */}
                <div>
                  <div className="mb-2 border-b border-jne-border/50 pb-1.5 text-xs font-bold uppercase tracking-wide text-jne-navy">
                    {t("2. Contact Person")} ({contacts.length})
                  </div>
                  <div className="flex flex-col gap-2">
                    {contacts.map((ct, i) => (
                      <div key={i} className="rounded-lg border border-jne-border/60 bg-jne-bg-warm px-3 py-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-jne-navy">
                            #{i + 1}{" "}
                            {[ct.firstName, ct.lastName].filter(Boolean).join(" ") || (
                              <span className="text-zinc-300">—</span>
                            )}
                            {i === 0 && <span className="ml-2 rounded-full bg-jne-navy/10 px-2 py-0.5 text-[10px] font-bold uppercase text-jne-navy">{t("Utama")}</span>}
                          </span>
                          {ct.type && <span className="text-xs font-medium text-zinc-500">{ct.type}</span>}
                        </div>
                         {(ct.department || ct.jobTitle) && (
                          <div className="mt-0.5 text-xs text-zinc-500">
                            {[ct.department, ct.jobTitle].filter(Boolean).join(" · ")}
                          </div>
                        )}
                        <div className="mt-0.5 text-xs text-zinc-500">
                          {ct.phone ? (ct.phone2 ? `${ct.phone} / ${ct.phone2}` : ct.phone) : <span className="text-zinc-300">{t("Belum diisi")}</span>}
                        </div>
                        <div className="mt-0.5 break-all text-xs text-zinc-500">
                          {ct.email || <span className="text-zinc-300">{t("Email CP belum diisi")}</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 3. Nama & Identitas Pajak */}
                <SummaryGroup title={t("3. Nama & Identitas Pajak")}>
                  <SummaryItem label={isForeign ? t("Nama sesuai TIN") : t("Nama sesuai NPWP")} value={form.npwp_name} />
                  <SummaryItem
                    label={isForeign ? t("Tax Identification Number (TIN)") : t("NPWP 16 Digit")}
                    value={form.npwp_16}
                  />
                  {!isForeign && <SummaryItem label={t("NITKU")} value={form.npwp_nitku} />}
                  {!isForeign && <SummaryItem label={t("Status PKP")} value={form.pkp_status} />}
                  {isForeign && (
                    <>
                      <SummaryItem label={t("Form DGT")} value={form.has_dgt === "ya" ? t("Ada") : t("Tidak ada")} />
                      <SummaryItem
                        label={t("SKD / Certificate of Residence (COR)")}
                        value={form.has_skd === "ya" ? t("Ada") : t("Tidak ada")}
                      />
                    </>
                  )}
                  <div className="sm:col-span-2">
                    <SummaryItem label={isForeign ? t("Alamat Terdaftar") : t("Alamat NPWP")} value={form.npwp_address} />
                  </div>
                  {!isForeign && (
                  <div className="sm:col-span-2">
                    <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Objek Pajak ({rows.length})</div>
                    <div className="flex flex-col gap-2">
                      {rows.map((row, i) => {
                        const ref = resolveRef(row);
                        const path = [row.taxCategory, row.objectCategory, row.objectType, row.qualification].filter(Boolean).join(" › ");
                        return (
                          <div key={i} className="rounded-lg border border-zinc-100 bg-zinc-50 px-3 py-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-semibold text-jne-navy">#{i + 1}</span>
                              {ref && <span className="text-sm font-bold text-jne-red">{formatRate(ref.rate, ref.rate_note)}</span>}
                            </div>
                            <div className="mt-0.5 text-xs text-zinc-500">{path || <span className="text-zinc-300">{t("Belum lengkap")}</span>}</div>
                            {kodeBoqApplies(row.objectCategory) && row.kodeBoq && (
                              <div className="mt-0.5 text-xs text-zinc-400">Kode BOQ: {row.kodeBoq}</div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  )}
                </SummaryGroup>

                {/* 4. Data Bank */}
                <SummaryGroup title={t("4. Data Bank")}>
                  <SummaryItem label={t("Metode Pembayaran")} value={form.payment_method === "Bank Transfer" ? t("Transfer Bank") : form.payment_method} />
                  {banks.map((b, i) => (
                      <div key={i} className="sm:col-span-2">
                        <p className="mb-1 mt-2 text-xs font-semibold uppercase tracking-wide text-jne-navy/70">
                          {i === 0 ? t("Rekening Utama") : tf("Rekening #{n}", { n: i + 1 })}
                        </p>
                        <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
                          <SummaryItem label={t("Negara Bank")} value={countryName(b.country)} />
                          <SummaryItem label={t("Bank Grup")} value={b.bankGroup} />
                          <SummaryItem label={t("Mata Uang")} value={b.currency} />
                          <SummaryItem label={t("Nama Pemilik Rekening")} value={b.accountName} />
                          <SummaryItem label={t("Nomor Rekening Bank")} value={b.accountNumber} />
                          <SummaryItem label={t("Swift Code")} value={b.swiftCode} />
                          <SummaryItem label={t("Cabang Bank")} value={b.bankBranch} />
                          <SummaryItem label={t("Nama Bank (otomatis)")} value={makeNamaBank(b.bankGroup, b.accountNumber)} />
                          {/* Berkasnya tampil utuh di bagian Dokumen di bawah;
                              di sini cukup penanda sudah terlampir atau belum. */}
                          <SummaryItem
                            label={t("Buku Rekening / Rekening Koran")}
                            value={b.passbook ? t("Terlampir") : ""}
                          />
                          <SummaryItem
                            label={t("Surat Pernyataan Rekening dari Bank (Bermaterai)")}
                            value={b.statement ? t("Terlampir") : ""}
                          />
                        </div>
                      </div>
                    ))}
                </SummaryGroup>

                {/* 5. Dokumen */}
                <div>
                  <div className="mb-2 border-b border-jne-border/50 pb-1.5 text-xs font-bold uppercase tracking-wide text-jne-navy">{t("5. Dokumen")}</div>
                  {(() => {
                    // Ringkasan menampilkan berkasnya, bukan hanya namanya.
                    //
                    // Nama berkas dari kamera ponsel berbunyi IMG_20260115.jpg —
                    // membacanya tidak memberi tahu apa pun. Ringkasan adalah
                    // kesempatan TERAKHIR menyadari bahwa yang terunggah foto
                    // KTP orang lain atau halaman buku tabungan yang keliru,
                    // jadi di sinilah gambarnya paling perlu terlihat.
                    const attached = visibleDocs.filter((t) => getDoc(t).file);
                    const boqAttached = boqRows.filter(({ row }) => row.docFile);
                    const passbooks = banks.filter((b) => b.passbook);
                    const statements = banks.filter((b) => b.statement);
                    const othersAttached = otherDocs.filter((d) => d.file);

                    if (
                      attached.length === 0 &&
                      boqAttached.length === 0 &&
                      passbooks.length === 0 &&
                      statements.length === 0 &&
                      othersAttached.length === 0
                    )
                      return <p className="text-sm text-zinc-400">{t("Belum ada dokumen dilampirkan.")}</p>;

                    return (
                      <ul className="flex flex-col gap-2">
                        {passbooks.map((b, i) => (
                          <li key={`bank-${i}`} className="rounded-lg border border-zinc-100 bg-zinc-50 px-3 py-2">
                            <div className="flex flex-wrap items-center gap-2 text-sm">
                              <span className="font-medium text-jne-navy">{t("Buku Rekening / Rekening Koran")}</span>
                              <span className="rounded bg-jne-navy/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-jne-navy">
                                {b.bankGroup || t("Rekening")} · {b.accountNumber}
                              </span>
                            </div>
                            <FilePreview file={b.passbook} />
                          </li>
                        ))}
                        {statements.map((b, i) => (
                          <li key={`bank-statement-${i}`} className="rounded-lg border border-zinc-100 bg-zinc-50 px-3 py-2">
                            <div className="flex flex-wrap items-center gap-2 text-sm">
                              <span className="font-medium text-jne-navy">{t("Surat Pernyataan Rekening dari Bank (Bermaterai)")}</span>
                              <span className="rounded bg-jne-navy/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-jne-navy">
                                {b.bankGroup || t("Rekening")} · {b.accountNumber}
                              </span>
                            </div>
                            <FilePreview file={b.statement} />
                          </li>
                        ))}

                        {attached.map((docType) => (
                          <li key={docType} className="rounded-lg border border-zinc-100 bg-zinc-50 px-3 py-2">
                            <div className="flex flex-wrap items-center gap-2 text-sm">
                              <span className="font-medium text-jne-navy">{t(docType)}</span>
                              {resolvedDocNumber(docType) && (
                                <span className="rounded bg-jne-navy/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-jne-navy">
                                  {resolvedDocNumber(docType)}
                                </span>
                              )}
                              {getDoc(docType).validTo && (
                                <span className="rounded bg-warning-100 px-1.5 py-0.5 text-[10px] font-semibold text-warning-800">
                                  {tf("berlaku s.d. {tgl}", { tgl: getDoc(docType).validTo })}
                                </span>
                              )}
                            </div>
                            <FilePreview file={getDoc(docType).file} />
                          </li>
                        ))}

                        {boqAttached.flatMap(({ row, index }) => {
                          const docsOfRow = [
                            { type: row.docType, file: row.docFile, number: row.docNumber, date: row.docDate },
                            ...(row.hasDoc2 && row.doc2File
                              ? [{ type: row.doc2Type, file: row.doc2File, number: row.doc2Number, date: row.doc2Date }]
                              : []),
                          ];
                          return docsOfRow.map((rd, di) => (
                            <li key={`boq-${index}-${di}`} className="rounded-lg border border-danger-100 bg-danger-50/40 px-3 py-2">
                              <div className="flex flex-wrap items-center gap-2 text-sm">
                                <span className="font-medium text-jne-navy">{t(rd.type)}</span>
                                {kodeBoqApplies(row.objectCategory) && row.kodeBoq.trim() && (
                                  <span className="rounded bg-jne-navy/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-jne-navy">
                                    BOQ {row.kodeBoq}
                                  </span>
                                )}
                                {rd.number && (
                                  <span className="rounded bg-jne-navy/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-jne-navy">
                                    No. {rd.number}
                                  </span>
                                )}
                                {rd.date && (
                                  <span className="text-xs text-zinc-500">
                                    {t("Tanggal Terbit")}: {rd.date}
                                  </span>
                                )}
                              </div>
                              <FilePreview file={rd.file} />
                            </li>
                          ));
                        })}
                        {othersAttached.map((od, i) => (
                          <li key={`other-${i}`} className="rounded-lg border border-zinc-100 bg-zinc-50 px-3 py-2">
                            <div className="flex flex-wrap items-center gap-2 text-sm">
                              <span className="font-medium text-jne-navy">{od.kind === OTHER ? od.name : t(od.kind)}</span>
                              <span className="rounded bg-jne-bg px-1.5 py-0.5 text-[10px] font-semibold text-zinc-500">
                                {t("Dokumen Lainnya")}
                              </span>
                              {od.number && (
                                <span className="rounded bg-jne-navy/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-jne-navy">
                                  No. {od.number}
                                </span>
                              )}
                              {od.issued && (
                                <span className="text-xs text-zinc-500">
                                  {t("Tanggal Terbit")}: {od.issued}
                                </span>
                              )}
                              {od.expires && (
                                <span className="text-xs text-zinc-500">
                                  {t("Tanggal Berakhir")}: {od.expires}
                                </span>
                              )}
                            </div>
                            <FilePreview file={od.file} />
                          </li>
                        ))}
                      </ul>
                    );
                  })()}
                </div>
              </div>
            </section>
          )}

          <ConfirmDialog
            open={confirmOpen}
            title={internal ? t("Kirim data supplier ini?") : t("Kirim pendaftaran?")}
            description={
              internal
                ? t("Data akan masuk antrean verifikasi tim JNE, dan akun supplier dibuatkan bila emailnya belum terdaftar. Pastikan seluruh isian dan dokumen sudah benar.")
                : t("Setelah dikirim, data tidak bisa diubah sampai selesai diverifikasi tim JNE. Pastikan seluruh isian dan dokumen sudah benar.")
            }
            highlight={
              <>
                <span className="font-semibold text-jne-navy">{fullVendorName || "—"}</span>
                {form.email ? <span className="block text-[11px] text-zinc-500">{form.email}</span> : null}
              </>
            }
            confirmLabel={t("Ya, Kirim")}
            cancelLabel={t("Periksa Lagi")}
            busy={submitting}
            onConfirm={() => void submit(true)}
            onCancel={() => setConfirmOpen(false)}
          />

          {/* ===== Navigasi ===== */}
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={goBack}
              disabled={step === 1}
              className="shrink-0 rounded-lg border border-jne-border px-4 py-2.5 text-sm font-semibold text-jne-navy transition-all duration-200 hover:bg-zinc-50 disabled:opacity-40 sm:px-5"
            >
              {t("← Kembali")}
            </button>
            {step < 6 ? (
              <button
                type="button"
                onClick={goNext}
                className="shrink-0 rounded-lg bg-jne-navy px-5 py-2.5 text-sm font-bold text-white shadow-sm transition-all duration-200 hover:bg-jne-navy-light hover:shadow sm:px-6"
              >
                {t("Lanjut →")}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => submit()}
                disabled={submitting || loading}
                className="shrink-0 rounded-lg bg-jne-red px-5 py-2.5 text-sm font-bold text-white shadow-sm transition-all duration-200 hover:bg-jne-red-dark hover:shadow disabled:opacity-50 sm:px-6"
              >
                {submitting ? t("Mengirim…") : t("Kirim Pendaftaran")}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function SummaryGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-2 border-b border-jne-border/50 pb-1.5 text-xs font-bold uppercase tracking-wide text-jne-navy">{title}</div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{children}</div>
    </div>
  );
}

function SummaryItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-jne-border/70 bg-jne-bg px-3 py-2">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">{label}</div>
      <div className="mt-0.5 text-sm text-jne-navy">{value || <span className="text-zinc-300">—</span>}</div>
    </div>
  );
}
