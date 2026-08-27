"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PphReference, formatRate } from "@/lib/types";
import { PROVINCES, getRegencies, fetchDistricts, fetchVillages, Wilayah } from "@/lib/wilayah";
import { BANKS, makeNamaBank } from "@/lib/banks";
import { clearVendorSession, getVendorProfile, vendorFetch, VendorProfile } from "@/lib/vendorAuth";
import { useVendorGuard } from "@/lib/useAuthGuard";
import { clearDraft, describeSavedAt, draftKey, formatSavedAt, loadDraft, saveDraft } from "@/lib/formDraft";
import SearchableSelect, { OTHER } from "@/components/SearchableSelect";
import LanguageToggle from "@/components/LanguageToggle";
import { useI18n } from "@/lib/i18n";

// Jenis surat yang menyertai Kode BOQ (pilih salah satu per objek pajak).
const BOQ_DOC_TYPES = ["Surat PKS", "Surat Penawaran Harga"];

// Surat lawannya (untuk surat kedua): PKS <-> Penawaran Harga.
const otherBoqDoc = (t: string) => (t === "Surat PKS" ? "Surat Penawaran Harga" : "Surat PKS");

interface MappingRow {
  taxCategory: string;
  objectCategory: string;
  objectType: string;
  qualification: string;
  kodeBoq: string;
  // Dokumen per-BOQ (tanpa tanggal berlaku): bila kodeBoq diisi, wajib upload
  // Surat PKS ATAU Surat Penawaran Harga. Bisa ditambah surat kedua (jenis lawannya).
  // Ter-link ke mapping via mapping_id saat submit.
  docType: string;
  docFile: File | null;
  // Nomor Surat wajib diisi (tanpa kecuali) untuk keabsahan & kerapian administrasi
  // pengadaan barang/jasa — baik Surat PKS maupun Surat Penawaran Harga.
  docNumber: string;
  hasDoc2: boolean;
  doc2Type: string;
  doc2File: File | null;
  doc2Number: string;
}

const emptyRow = (taxCategory: string): MappingRow => ({
  taxCategory,
  objectCategory: "",
  objectType: "",
  qualification: "",
  kodeBoq: "",
  docType: "Surat PKS",
  docFile: null,
  docNumber: "",
  hasDoc2: false,
  doc2Type: "Surat Penawaran Harga",
  doc2File: null,
  doc2Number: "",
});

const uniq = (arr: string[]) => Array.from(new Set(arr));

// ===== Sanitasi input =====
const digitsOnly = (v: string, max: number) => v.replace(/[^0-9]/g, "").slice(0, max);
const npwpSan = (v: string) => v.replace(/[^0-9/. -]/g, "").slice(0, 45);

// ===== Jenis Usaha Supplier =====
// Digabung dengan Nama Supplier menjadi satu nilai saat submit (mis. "PT Maju Jaya").
const BUSINESS_TYPES = ["PT", "CV", "UD", "Firma", "Koperasi", "Yayasan", "PT Perorangan", "PO"];

// ===== Contact Person =====
const CONTACT_TYPES = ["Finance", "Sales", "Legal", "Operational", "Director"];
const MAX_CONTACTS = 3;

interface Contact {
  type: string;
  firstName: string;
  lastName: string;
  phone: string; // No. HP 1 (wajib, numerik)
  phone2: string; // No. HP 2 (opsional, numerik)
}
const emptyContact = (): Contact => ({ type: "", firstName: "", lastName: "", phone: "", phone2: "" });

// Nilai sentinel untuk opsi "Lainnya (ketik manual)" pada dropdown.

// ===== Dokumen pendukung =====
// Semua dokumen yang tampil bersifat WAJIB — daftarnya ditentukan oleh logika:
// - NPWP & Buku Rekening / Rekening Koran: selalu wajib
// - KTP: Kategori Pajak "Orang Pribadi" ATAU Tipe Supplier "Individual"
// - NIB (tanpa tanggal terbit) & Akta Pendirian (+tanggal terbit): Kategori "Badan" ATAU Tipe "Corporate"
// - Surat Keterangan Non PKP: Status PKP = Non-PKP (SPPKP tidak dipakai)
// - Surat PKS / Surat Penawaran Harga: per objek pajak yang Kode BOQ-nya diisi (di kartu terpisah)
// - SUKET PP 23 / PP 55 (+tanggal berlaku & berakhir), SBU, Bukti Setor, SKB, dll: dari mapping pajak terpilih
const DOC_TYPES = [
  "NPWP",
  "KTP",
  "NIB",
  "Akta Pendirian",
  "Buku Rekening / Rekening Koran",
  "Surat Keterangan Non PKP",
  "Sertifikat Badan Usaha / Kompetensi Kerja (SBU)",
  "SUKET PP 23 / PP 55 (Legalisir KPP)",
  "Bukti Setor PPh 0,5%",
  "SKB PPh 23 (Legalisir KPP)",
  "Surat Pernyataan Software License",
];

// Klasifikasi kebutuhan tanggal per jenis dokumen:
// 1) Statis, tidak kedaluwarsa — cukup satu "Tanggal Terbit" (disimpan di field validFrom).
//    NIB sengaja TIDAK di sini (tanpa tanggal terbit).
const DOCS_ISSUED_DATE_ONLY = new Set([
  "Akta Pendirian",
  "Surat Keterangan Non PKP",
]);
// 2) Punya masa berlaku — Valid To (Tanggal Berakhir) esensial & wajib, Valid From (Tanggal Berlaku) opsional.
const DOCS_NEED_EXPIRY = new Set(["SUKET PP 23 / PP 55 (Legalisir KPP)"]);

// Terjemahkan required_doc dari Masterfile ke jenis dokumen upload
function docTypesFromRequiredDoc(rd: string): string[] {
  const out: string[] = [];
  if (rd.includes("Sertifikat")) out.push("Sertifikat Badan Usaha / Kompetensi Kerja (SBU)");
  if (rd.includes("SKET")) out.push("SUKET PP 23 / PP 55 (Legalisir KPP)");
  if (rd.includes("Bukti Setor")) out.push("Bukti Setor PPh 0,5%");
  if (rd.includes("SKB")) out.push("SKB PPh 23 (Legalisir KPP)");
  if (rd.includes("Surat Pernyataan")) out.push("Surat Pernyataan Software License");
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

// Label, placeholder & kewajiban field "Nomor Dokumen" per jenis dokumen — mengikuti
// identitas/nomor resmi yang melekat pada tiap dokumen (NPWP, NIK, NIB, Nomor Akta, dst.).
// Surat Pernyataan Software License sering dibuat vendor kecil tanpa nomor surat resmi,
// jadi field-nya dibuat opsional; semua jenis dokumen lain wajib diisi.
const DOC_NUMBER_INFO: Record<string, { label: string; placeholder: string; required: boolean }> = {
  "NPWP": { label: "Nomor NPWP", placeholder: "15 atau 16 digit", required: true },
  "KTP": { label: "NIK (Nomor Induk Kependudukan)", placeholder: "16 digit", required: true },
  "NIB": { label: "Nomor Induk Berusaha (NIB)", placeholder: "13 digit", required: true },
  "Akta Pendirian": { label: "Nomor Akta / SK Kemenkumham", placeholder: "mis. No. Akta ... / AHU-XXXXX...", required: true },
  "Buku Rekening / Rekening Koran": { label: "Nomor Rekening", placeholder: "Nomor rekening bank", required: true },
  "Surat Keterangan Non PKP": { label: "Nomor Surat", placeholder: "Nomor surat keterangan Non PKP", required: true },
  "Sertifikat Badan Usaha / Kompetensi Kerja (SBU)": { label: "Nomor Sertifikat / Nomor Registrasi", placeholder: "Nomor sertifikat SBU", required: true },
  "SUKET PP 23 / PP 55 (Legalisir KPP)": { label: "Nomor Surat Keterangan", placeholder: "KET-xxx/KPP...", required: true },
  "Bukti Setor PPh 0,5%": { label: "NTPN / NTPB", placeholder: "16 digit alfanumerik", required: true },
  "SKB PPh 23 (Legalisir KPP)": { label: "Nomor SKB", placeholder: "SKB-xxx/...", required: true },
  "Surat Pernyataan Software License": { label: "Nomor Surat (bila ada)", placeholder: "Opsional bila vendor tidak memberi nomor surat", required: false },
};
const docNumberInfo = (t: string) => DOC_NUMBER_INFO[t] ?? { label: "Nomor Dokumen", placeholder: "", required: true };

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
  "Kontak Supplier",
  "Nama & Kategori Pajak",
  "Metode Pembayaran",
  "Dokumen",
  "Kirim",
];

// ===== Isian formulir =====

const INITIAL_FORM = {
  business_type: "", // Jenis Usaha Supplier (PT, CV, dst.)
  vendor_name: "", // Nama Supplier (tanpa prefix jenis usaha)
  record_type: "Corporate",
  address_type: "Head Office",
  address: "",
  province: "",
  city: "",
  district: "",
  village: "",
  postal_code: "",
  email: "", // satu email untuk supplier
  fax: "",
  npwp_name: "",
  npwp_address: "",
  npwp_nitku: "",
  pkp_status: "Non-PKP",
  payment_method: "Bank Transfer",
  bank_group: "", // Bank Grup (bank terpilih)
  bank_name: "", // "Nama Bank" auto: 3 huruf bank + "_" + 5 digit terakhir rekening
  bank_account_name: "",
  bank_account_number: "",
  bank_currency: "IDR",
};

type FormState = typeof INITIAL_FORM;

// ===== Bentuk draf =====
//
// Berkas tidak ikut. Yang tersimpan hanya apa yang bisa diketik ulang tanpa
// membuka lemari arsip; berkasnya sendiri dicatat namanya saja, lalu diminta
// ulang saat supplier kembali.

type DraftRow = Omit<MappingRow, "docFile" | "doc2File">;
type DraftDoc = Omit<DocEntry, "file">;

interface DraftData {
  step: number;
  form: FormState;
  contacts: Contact[];
  rows: DraftRow[];
  docs: Record<string, DraftDoc>;
  provinceCode: string;
  regencyCode: string;
  districtCode: string;
  btManual: boolean;
  villageManual: boolean;
}

// Ditulis kolom per kolom, bukan destructuring sisa: kalau suatu hari ada field
// baru yang memuat berkas, ia tidak ikut tersimpan diam-diam.
const stripRow = (r: MappingRow): DraftRow => ({
  taxCategory: r.taxCategory,
  objectCategory: r.objectCategory,
  objectType: r.objectType,
  qualification: r.qualification,
  kodeBoq: r.kodeBoq,
  docType: r.docType,
  docNumber: r.docNumber,
  hasDoc2: r.hasDoc2,
  doc2Type: r.doc2Type,
  doc2Number: r.doc2Number,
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
  rows: [stripRow(emptyRow("Badan"))],
  docs: {},
  provinceCode: "",
  regencyCode: "",
  districtCode: "",
  btManual: false,
  villageManual: false,
} satisfies DraftData);

export default function NewRegistrationPage() {
  const router = useRouter();
  // Form ini hanya untuk supplier yang sudah masuk, supaya setiap registrasi
  // punya pemilik dan statusnya bisa dipantau.
  const guard = useVendorGuard();
  const { t, tf } = useI18n();
  const [profile, setProfile] = useState<VendorProfile | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setProfile(getVendorProfile());
  }, []);

  const [refs, setRefs] = useState<PphReference[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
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

  // Dropdown wilayah. Provinsi & Kota/Kabupaten offline; Kecamatan & Kelurahan dimuat on-demand.
  const [provinceCode, setProvinceCode] = useState("");
  const [regencyCode, setRegencyCode] = useState("");
  const [districtCode, setDistrictCode] = useState("");
  const cities = useMemo(() => (provinceCode ? getRegencies(provinceCode) : []), [provinceCode]);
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

  // Blok field untuk satu kontak (Tipe Kontak, Nama, Nomor Handphone).
  const contactFields = (i: number, primary: boolean) => (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <Field label={primary ? t("Tipe Kontak Utama") : t("Tipe Kontak")} required>
        <SearchableSelect
          options={CONTACT_TYPES.map((v) => ({ value: v, label: t(v) }))}
          selected={contacts[i]?.type ?? ""}
          onSelect={(v) => setContact(i, { type: v })}
          placeholder={t("Pilih tipe kontak")}
        />
      </Field>
      <Field label={t("Nama Depan")} required>
        <input className={inputCls} value={contacts[i]?.firstName ?? ""} onChange={(e) => setContact(i, { firstName: e.target.value })} placeholder={t("Budi")} />
        <p className="mt-1 text-xs text-zinc-500">{t("Nama orang atau contact person")}</p>
      </Field>
      <Field label={t("Nama Belakang")}>
        <input className={inputCls} value={contacts[i]?.lastName ?? ""} onChange={(e) => setContact(i, { lastName: e.target.value })} placeholder={t("Santoso")} />
        <p className="mt-1 text-xs text-zinc-500">{t("Kosongkan bila hanya punya satu nama")}</p>
      </Field>
      <Field label={t("Nomor Handphone 1")} required>
        <input className={inputCls} inputMode="numeric" value={contacts[i]?.phone ?? ""} onChange={(e) => setContact(i, { phone: digitsOnly(e.target.value, 15) })} placeholder={t("mis. 081234567890")} />
      </Field>
      <Field label={t("Nomor Handphone 2")}>
        <input className={inputCls} inputMode="numeric" value={contacts[i]?.phone2 ?? ""} onChange={(e) => setContact(i, { phone2: digitsOnly(e.target.value, 15) })} placeholder={t("Opsional")} />
      </Field>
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

  const [rows, setRows] = useState<MappingRow[]>([emptyRow("Badan")]);
  const [docs, setDocs] = useState<Record<string, DocEntry>>({});

  const getDoc = (t: string): DocEntry => docs[t] ?? emptyDoc;
  const setDoc = (t: string, patch: Partial<DocEntry>) =>
    setDocs((d) => ({ ...d, [t]: { ...(d[t] ?? emptyDoc), ...patch } }));

  // Nomor yang sudah diisi user di langkah sebelumnya (NPWP di langkah 3, Nomor Rekening
  // di langkah 4) dipakai otomatis sebagai Nomor Dokumen di langkah 5.
  const autofillDocNumber = (t: string): string => {
    if (t === "NPWP") return form.npwp_nitku;
    if (t === "Buku Rekening / Rekening Koran") return form.bank_account_number;
    return "";
  };
  // NPWP & Nomor Rekening menyalin nilai resmi dari langkah 3/4 dan dikunci (read-only) di
  // langkah 5 supaya tidak bisa diubah menjadi tidak sinkron dengan data yang sudah diverifikasi.
  const isLockedDocNumber = (t: string): boolean => t === "NPWP" || t === "Buku Rekening / Rekening Koran";
  // Nilai efektif Nomor Dokumen: field terkunci selalu ambil dari form; selain itu, input
  // manual user (bila ada) menang atas autofill.
  const resolvedDocNumber = (t: string): string =>
    isLockedDocNumber(t) ? autofillDocNumber(t) : getDoc(t).documentNumber || autofillDocNumber(t);

  useEffect(() => {
    fetch("/api/reference/pph")
      .then((r) => r.json())
      .then((data: PphReference[]) => setRefs(data))
      .catch(() => setMessage({ ok: false, text: "Gagal memuat referensi PPh. Pastikan backend berjalan." }))
      .finally(() => setLoading(false));
  }, []);

  const set = (key: string, value: string) => setForm((f) => ({ ...f, [key]: value }));

  // Ganti provinsi → simpan kode + nama provinsi, reset kota terpilih (daftar kota otomatis).
  const onProvince = (code: string) => {
    const prov = PROVINCES.find((p) => p.code === code);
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

  // Record Type menentukan default tax category untuk baris mapping BARU.
  const defaultTaxCategory = form.record_type === "Individual" ? "Orang Pribadi" : "Badan";
  const resetRows = (tc: string) => setRows([emptyRow(tc)]);
  const onRecordType = (rt: string) => {
    setForm((f) => ({ ...f, record_type: rt }));
    resetRows(rt === "Individual" ? "Orang Pribadi" : "Badan");
  };

  const taxCategories = useMemo(() => uniq(refs.map((r) => r.tax_category)), [refs]);

  const setRow = (i: number, patch: Partial<MappingRow>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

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

  const addRow = () => setRows((rs) => [...rs, emptyRow(defaultTaxCategory)]);
  const removeRow = (i: number) => setRows((rs) => rs.filter((_, j) => j !== i));

  // ===== Logika dokumen wajib =====
  // Kondisi "Any of": kategori pajak dari mapping ATAU tipe supplier.
  const anyOrangPribadi = form.record_type === "Individual" || rows.some((r) => r.taxCategory === "Orang Pribadi");
  const anyBadan = form.record_type === "Corporate" || rows.some((r) => r.taxCategory === "Badan");

  // Tunai berarti tidak ada rekening yang dituju: tidak ada Bank Grup, tidak
  // ada nomor rekening, dan tidak ada buku rekening untuk dibuktikan. Satu
  // penanda ini yang menyalakan atau memadamkan seluruh bagian bank.
  const isCash = form.payment_method === "Cash";

  const requiredDocs = new Set<string>(["NPWP"]);
  if (!isCash) requiredDocs.add("Buku Rekening / Rekening Koran");
  if (anyOrangPribadi) requiredDocs.add("KTP");
  if (anyBadan) {
    requiredDocs.add("NIB");
    requiredDocs.add("Akta Pendirian");
  }
  if (form.pkp_status !== "PKP") requiredDocs.add("Surat Keterangan Non PKP");

  // Dari mapping pajak terpilih (SUKET PP 23 / PP 55, SBU, Bukti Setor, SKB, dll.)
  const validityRequiredDocs = new Set<string>();
  rows.forEach((row) => {
    const ref = resolveRef(row);
    if (ref?.required_doc) {
      const docTypes = docTypesFromRequiredDoc(ref.required_doc);
      docTypes.forEach((d) => requiredDocs.add(d));
      if (ref.requires_validity) docTypes.forEach((d) => validityRequiredDocs.add(d));
    }
  });

  // Baris objek pajak yang Kode BOQ-nya terisi → masing-masing wajib upload
  // Surat PKS ATAU Surat Penawaran Harga (per baris, ter-link ke mapping-nya).
  const boqRows = rows.map((r, i) => ({ row: r, index: i })).filter(({ row }) => row.kodeBoq.trim() !== "");

  // Dokumen level vendor yang tampil (semua wajib)
  const visibleDocs = DOC_TYPES.filter((t) => requiredDocs.has(t));

  const isIssuedDateOnlyDoc = (t: string) => DOCS_ISSUED_DATE_ONLY.has(t);
  const isExpiryDoc = (t: string) => DOCS_NEED_EXPIRY.has(t) || validityRequiredDocs.has(t);
  const isSuket = (t: string) => t === "SUKET PP 23 / PP 55 (Legalisir KPP)";

  // Satu baris dokumen upload level vendor — semuanya wajib sesuai logika di atas.
  const renderDocRow = (docType: string) => {
    const entry = getDoc(docType);
    const numInfo = docNumberInfo(docType);
    return (
      <div key={docType} className="rounded-xl border border-jne-red/20 bg-red-50/30 p-3.5 transition-all duration-200">
        <div className="flex items-center gap-2 text-sm font-medium text-jne-navy">
          {t(docType)}
          <span className="rounded-full bg-jne-red px-2 py-0.5 text-[10px] font-bold uppercase text-white">{t("Wajib")}</span>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={tf("Upload {doc}", { doc: t(docType) })} required>
            <input
              type="file"
              accept={FILE_ACCEPT}
              className="w-full rounded-lg border border-dashed border-jne-border bg-white px-3 py-2 text-xs text-zinc-600 file:mr-3 file:rounded file:border-0 file:bg-jne-navy file:px-3 file:py-1 file:text-xs file:font-semibold file:text-white"
              onChange={(e) => setDoc(docType, { file: e.target.files?.[0] ?? null })}
            />
          </Field>
          <Field label={t(numInfo.label)} required={numInfo.required}>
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
              <input
                type="text"
                className={inputCls}
                placeholder={t(numInfo.placeholder)}
                value={resolvedDocNumber(docType)}
                onChange={(e) => setDoc(docType, { documentNumber: e.target.value })}
              />
            )}
          </Field>
          {isIssuedDateOnlyDoc(docType) && (
            <Field label={tf("Tanggal Terbit {doc}", { doc: t(docType) })}>
              <input type="date" className={inputCls} value={entry.validFrom} onChange={(e) => setDoc(docType, { validFrom: e.target.value })} />
            </Field>
          )}
          {isExpiryDoc(docType) && (
            <>
              <Field label={isSuket(docType) ? t("Tanggal Berlaku SUKET") : t("Berlaku Dari")}>
                <input type="date" className={inputCls} value={entry.validFrom} onChange={(e) => setDoc(docType, { validFrom: e.target.value })} />
              </Field>
              <Field label={isSuket(docType) ? t("Tanggal Berakhir SUKET") : t("Berlaku Sampai")} required>
                <input type="date" className={inputCls} required value={entry.validTo} onChange={(e) => setDoc(docType, { validTo: e.target.value })} />
              </Field>
            </>
          )}
        </div>
      </div>
    );
  };

  // Nama supplier lengkap (jenis usaha + nama) — digunakan saat submit & ringkasan.
  const fullVendorName = `${form.business_type} ${form.vendor_name}`.trim();

  // "Nama Bank" otomatis dari Bank Grup + nomor rekening (mis. BCA_54321).
  const namaBankAuto = isCash ? "" : makeNamaBank(form.bank_group, form.bank_account_number);

  // ===== Validasi per langkah (ringan) sebelum lanjut =====
  const validateStep = (s: number): string | null => {
    if (s === 1) {
      if (!form.business_type) return t("Jenis Usaha Supplier wajib dipilih.");
      if (!form.vendor_name.trim()) return tf("{label} wajib diisi.", { label: t("Nama Supplier") });
      if (!form.record_type) return tf("{label} wajib dipilih.", { label: t("Tipe Supplier") });
      if (!form.address_type) return tf("{label} wajib dipilih.", { label: t("Jenis Alamat") });
      if (!form.province) return tf("{label} wajib dipilih.", { label: t("Provinsi") });
      if (!form.city) return tf("{label} wajib dipilih.", { label: t("Kota/Kabupaten") });
      if (!form.district) return tf("{label} wajib diisi.", { label: t("Kecamatan") });
      if (!form.village) return tf("{label} wajib diisi.", { label: t("Kelurahan/Desa") });
      if (!form.postal_code.trim()) return tf("{label} wajib diisi.", { label: t("Kode Pos") });
      if (!form.address.trim()) return tf("{label} wajib diisi.", { label: t("Alamat Lengkap") });
    }
    if (s === 2) {
      for (let i = 0; i < contacts.length; i++) {
        const c = contacts[i];
        const lbl = i === 0 ? " " + t("kontak utama") : " " + tf("kontak #{n}", { n: i + 1 });
        if (!c.type) return tf("Tipe{suffix} wajib dipilih.", { suffix: lbl });
        if (!c.firstName.trim()) return tf("Nama depan{suffix} wajib diisi.", { suffix: lbl });
        if (!c.phone.trim()) return tf("Nomor Handphone 1{suffix} wajib diisi.", { suffix: lbl });
      }
      if (!form.email.trim()) return tf("{label} wajib diisi.", { label: t("Email") });
    }
    if (s === 3) {
      if (!form.npwp_name.trim()) return tf("{label} wajib diisi.", { label: t("Nama sesuai NPWP") });
      if (!form.npwp_nitku.trim()) return tf("{label} wajib diisi.", { label: t("NPWP 16 / NITKU") });
      if (!form.npwp_address.trim()) return tf("{label} wajib diisi.", { label: t("Alamat NPWP") });
      if (!form.pkp_status) return tf("{label} wajib dipilih.", { label: t("Status PKP") });
      for (let i = 0; i < rows.length; i++) {
        if (!resolveRef(rows[i])) return tf("Objek Pajak #{n} belum lengkap (pilih kategori & objek pajak).", { n: i + 1 });
      }
      // Bila Kode BOQ diisi, Surat PKS / Surat Penawaran Harga wajib diupload (dicek saat submit).
    }
    if (s === 4) {
      if (!form.payment_method) return tf("{label} wajib dipilih.", { label: t("Metode Pembayaran") });
      // Pembayaran tunai berhenti di sini — sisanya soal rekening.
      if (form.payment_method === "Cash") return "";
      if (!form.bank_group) return tf("{label} wajib dipilih.", { label: t("Bank Grup") });
      if (!form.bank_account_name.trim()) return tf("{label} wajib diisi.", { label: t("Nama Pemilik Rekening") });
      if (!form.bank_account_number.trim()) return tf("{label} wajib diisi.", { label: t("Nomor Rekening") });
    }
    return null;
  };

  const goNext = () => {
    const err = validateStep(step);
    if (err) {
      setMessage({ ok: false, text: err });
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    setMessage(null);
    setStep((s) => Math.min(6, s + 1));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const goBack = () => {
    setMessage(null);
    setStep((s) => Math.max(1, s - 1));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const submit = async () => {
    setMessage(null);

    // Validasi ulang seluruh langkah wajib (semua kecuali Dokumen)
    for (const s of [1, 2, 3, 4]) {
      const err = validateStep(s);
      if (err) {
        setMessage({ ok: false, text: err });
        return;
      }
    }

    const mappings = [];
    for (let i = 0; i < rows.length; i++) {
      const ref = resolveRef(rows[i]);
      if (!ref) {
        setMessage({ ok: false, text: tf("Kategori Pajak baris {n} belum lengkap.", { n: i + 1 }) });
        return;
      }
      mappings.push({
        pph_reference_id: ref.id,
        kode_boq: rows[i].kodeBoq,
        // Objek pajak pertama otomatis jadi default (tanpa perlu dipilih manual).
        is_default: i === 0,
      });
    }

    // Semua dokumen wajib (sesuai logika) harus terupload.
    for (const docType of requiredDocs) {
      if (!getDoc(docType).file) {
        setMessage({ ok: false, text: tf('Dokumen "{doc}" wajib diupload.', { doc: t(docType) }) });
        return;
      }
    }
    // Tiap objek pajak yang Kode BOQ-nya diisi wajib punya Surat PKS / Penawaran Harga sendiri,
    // LENGKAP dengan Nomor Surat — wajib tanpa kecuali demi keabsahan & kerapian administrasi
    // pengadaan barang/jasa.
    for (const { row, index } of boqRows) {
      if (!row.docFile) {
        setMessage({ ok: false, text: tf("Objek Pajak #{n} (BOQ {boq}) wajib mengupload {doc}.", { n: index + 1, boq: row.kodeBoq, doc: t(row.docType || "Surat PKS / Surat Penawaran Harga") }) });
        return;
      }
      if (!row.docNumber.trim()) {
        setMessage({ ok: false, text: tf("Nomor Surat ({doc}) untuk Objek Pajak #{n} (BOQ {boq}) wajib diisi.", { doc: t(row.docType), n: index + 1, boq: row.kodeBoq }) });
        return;
      }
      if (row.hasDoc2 && !row.doc2File) {
        setMessage({ ok: false, text: tf("Surat kedua ({doc}) untuk Objek Pajak #{n} (BOQ {boq}) belum diupload.", { doc: t(row.doc2Type), n: index + 1, boq: row.kodeBoq }) });
        return;
      }
      if (row.hasDoc2 && row.doc2File && !row.doc2Number.trim()) {
        setMessage({ ok: false, text: tf("Nomor Surat ({doc}) untuk Objek Pajak #{n} (BOQ {boq}) wajib diisi.", { doc: t(row.doc2Type), n: index + 1, boq: row.kodeBoq }) });
        return;
      }
    }
    // Dokumen bermasa berlaku wajib mengisi tanggal berakhirnya.
    for (const docType of visibleDocs) {
      const d = getDoc(docType);
      if (d.file && isExpiryDoc(docType) && !d.validTo) {
        setMessage({ ok: false, text: tf('Dokumen "{doc}" wajib mengisi Tanggal Berakhir/Berlaku Sampai.', { doc: t(docType) }) });
        return;
      }
    }
    // Nomor dokumen wajib diisi untuk semua jenis dokumen kecuali yang ditandai opsional
    // (mis. Surat Pernyataan Software License tanpa nomor surat resmi dari vendor kecil).
    // NPWP & Nomor Rekening otomatis terisi dari langkah 3/4 bila belum ditimpa manual.
    for (const docType of visibleDocs) {
      const numInfo = docNumberInfo(docType);
      if (numInfo.required && !resolvedDocNumber(docType).trim()) {
        setMessage({ ok: false, text: tf('{label} untuk dokumen "{doc}" wajib diisi.', { label: t(numInfo.label), doc: t(docType) }) });
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await vendorFetch("/api/vendors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          vendor_name: fullVendorName,
          bank_name: namaBankAuto,
          // Kalau supplier sempat mengisi bank lalu berpindah ke Tunai, isian
          // itu masih tertinggal di state. Yang dikirim harus mewakili pilihan
          // terakhirnya — bukan jejak percobaan sebelumnya.
          ...(isCash
            ? { bank_group: "", bank_account_name: "", bank_account_number: "", bank_currency: "" }
            : {}),
          // Email & fax adalah data supplier (satu untuk semua), dikirim dari form.
          // Kontak: mapping kontak (tipe, nama, no HP) + isi kolom legacy dari kontak utama.
          contacts: contacts.map((ct) => ({
            first_name: ct.firstName,
            last_name: ct.lastName,
            contact_type: ct.type,
            email: "",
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
      });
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
          const up = await vendorFetch(`/api/vendors/${data.id}/documents`, { method: "POST", body: fd });
          if (up.ok) uploaded++;
          else failed++;
        } catch {
          failed++;
        }
      }
      // Dokumen per objek pajak/BOQ — ter-link ke mapping via mapping_id, tanpa tanggal berlaku.
      // Nomor Surat (docNumber/doc2Number) wajib ikut terkirim, tanpa kecuali.
      const mappingIds: number[] = data.mapping_ids ?? [];
      for (const { row, index } of boqRows) {
        const rowDocs: { type: string; file: File | null; number: string }[] = [
          { type: row.docType, file: row.docFile, number: row.docNumber },
          { type: row.doc2Type, file: row.hasDoc2 ? row.doc2File : null, number: row.doc2Number },
        ];
        for (const rd of rowDocs) {
          if (!rd.file) continue;
          const fd = new FormData();
          fd.append("doc_type", rd.type);
          fd.append("doc_number", rd.number);
          fd.append("valid_from", "");
          fd.append("valid_to", "");
          fd.append("file", rd.file);
          if (mappingIds[index]) fd.append("mapping_id", String(mappingIds[index]));
          try {
            const up = await vendorFetch(`/api/vendors/${data.id}/documents`, { method: "POST", body: fd });
            if (up.ok) uploaded++;
            else failed++;
          } catch {
            failed++;
          }
        }
      }

      // Registrasi dibuat sebagai draft; setelah semua dokumen terupload barulah
      // dikirim ke antrean verifikasi supaya reviewer tidak menerima data setengah jadi.
      let submitted = true;
      try {
        const sub = await vendorFetch(`/api/vendor/registrations/${data.id}/submit`, { method: "POST" });
        submitted = sub.ok;
      } catch {
        submitted = false;
      }

      // Datanya sudah ada di server; draf di peramban tidak lagi mewakili apa pun.
      retireDraft();
      setDone({ id: data.id, registration_no: data.registration_no, uploaded, failed, submitted });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      if (err instanceof Error && err.message === "SESSION_EXPIRED") {
        clearVendorSession();
        router.replace("/supplier/login");
        return;
      }
      setMessage({ ok: false, text: err instanceof Error ? err.message : t("Gagal menyimpan") });
    } finally {
      setSubmitting(false);
    }
  };

  const resetAll = () => {
    setDone(null);
    setStep(1);
    setMessage(null);
    setDocs({});
    setProvinceCode("");
    setRegencyCode("");
    setDistrictCode("");
    setDistricts([]);
    setVillages([]);
    setBtManual(false);
    setVillageManual(false);
    setContacts([emptyContact()]);
    setForm(INITIAL_FORM);
    resetRows("Badan");
    // Mulai dari kosong berarti draf lama tidak boleh muncul lagi.
    discardDraft();
  };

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
      Object.values(docs).some((d) => d.file);

    return {
      hadFiles,
      data: {
        step,
        form,
        contacts,
        rows: rows.map(stripRow),
        docs: Object.fromEntries(Object.entries(docs).map(([k, v]) => [k, stripDoc(v)])),
        provinceCode,
        regencyCode,
        districtCode,
        btManual,
        villageManual,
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

  /** Membuang draf tersimpan; pengisian berikutnya tetap ikut tersimpan lagi. */
  const discardDraft = () => {
    snapshotRef.current = null;
    stoppedRef.current = false;
    setRestored(null);
    setSavedAt(null);
    if (keyRef.current) clearDraft(keyRef.current);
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
    if (!profile) return;
    const key = draftKey(profile.email);
    keyRef.current = key;

    const restore = async () => {
      const saved = loadDraft<DraftData>(key);
      if (!saved) {
        setRestoring(false);
        return;
      }

      const d = saved.data;
      setStep(d.step);
      setForm(d.form);
      setContacts(d.contacts);
      setRows(d.rows.map((r) => ({ ...r, docFile: null, doc2File: null })));
      setDocs(Object.fromEntries(Object.entries(d.docs).map(([k, v]) => [k, { ...v, file: null }])));
      setProvinceCode(d.provinceCode);
      setRegencyCode(d.regencyCode);
      setDistrictCode(d.districtCode);
      setBtManual(d.btManual);
      setVillageManual(d.villageManual);

      // Daftar kecamatan & kelurahan dimuat on-demand, jadi ia tidak ikut
      // tersimpan — dipanggil ulang di sini supaya pilihan yang dulu dibuat
      // benar-benar terlihat terpilih, bukan sekadar tersimpan diam-diam.
      try {
        if (d.regencyCode && d.regencyCode !== OTHER) setDistricts(await fetchDistricts(d.regencyCode));
        if (d.districtCode && d.districtCode !== OTHER) setVillages(await fetchVillages(d.districtCode));
      } catch {
        // Wilayah gagal dimuat bukan alasan membatalkan pemulihan draf.
      }

      setRestored({ at: saved.savedAt, hadFiles: saved.hadFiles });
      setSavedAt(new Date(saved.savedAt));
      setRestoring(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    };

    void restore();
  }, [profile]);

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
  }, [restoring, done, step, form, contacts, rows, docs, provinceCode, regencyCode, districtCode, btManual, villageManual]);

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

  // Tunggu pengecekan sesi selesai supaya form tidak sempat tampil untuk user yang belum masuk.
  if (guard === "checking") return null;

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
              <h1 className="text-sm font-bold text-jne-navy">{t("Pendaftaran Supplier")}</h1>
              <p className="text-[11px] text-zinc-400">{profile?.email || t("Formulir registrasi")}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <LanguageToggle />
            {/* Penanda tersimpan. Ada supaya keluar dari halaman ini terasa
                aman — bukan sekadar aman. */}
            {!done && savedAt && (
              <span className="hidden items-center gap-1.5 text-[11px] font-medium text-emerald-700 sm:flex">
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
              href="/supplier"
              className="rounded-lg border border-jne-border px-4 py-2 text-sm font-semibold text-jne-navy transition-all duration-200 hover:bg-jne-bg"
            >
              {t("← Portal Supplier")}
            </Link>
          </div>
        </div>
        <div className="jne-accent-line"></div>
      </header>

      {/* ===== Halaman Terima Kasih ===== */}
      {done ? (
        <div className="mx-auto mt-10 max-w-2xl px-4 animate-fade-in">
          <div className="rounded-2xl border border-green-200 bg-white p-6 text-center shadow-md sm:p-8">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-green-100">
              <svg className="h-9 w-9 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <h2 className="text-2xl font-bold text-jne-navy">{t("Terima Kasih!")}</h2>
            <p className="mt-2 text-sm text-zinc-600">
              {done.submitted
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
            <p className="mt-4 text-xs text-zinc-400">{t("Vendor ID final akan di-generate oleh ERP.")}</p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link
                href={`/supplier/registrations/${done.id}`}
                className="rounded-lg bg-jne-red px-5 py-2.5 text-sm font-bold text-white shadow-sm transition-all duration-200 hover:bg-jne-red-dark hover:shadow"
              >
                {t("Lihat Status Registrasi")}
              </Link>
              <button onClick={resetAll} className="rounded-lg border border-jne-border px-5 py-2.5 text-sm font-semibold text-jne-navy transition-all duration-200 hover:bg-jne-bg">
                {t("Daftar Supplier Lain")}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="mx-auto mt-6 flex max-w-5xl flex-col gap-6 px-4">
          {/* ===== JNE Stepper ===== */}
          <ol className="flex flex-wrap items-center gap-2 rounded-2xl border border-jne-border bg-white p-3 text-xs shadow-sm">
            {STEPS.map((label, i) => {
              const n = i + 1;
              const state = n === step ? "current" : n < step ? "done" : "todo";
              return (
                <li key={label} className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => n < step && setStep(n)}
                    disabled={n > step}
                    className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold transition-all duration-200 ${state === "current"
                      ? "bg-jne-navy text-white shadow-md shadow-jne-navy/25"
                      : state === "done"
                        ? "bg-green-50 text-green-700 hover:bg-green-100"
                        : "bg-zinc-100 text-zinc-400"
                      }`}
                  >
                    <span
                      className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${state === "current" ? "bg-white/20" : state === "done" ? "bg-green-600 text-white" : "bg-zinc-300 text-white"
                        }`}
                    >
                      {state === "done" ? "✓" : n}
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
            <div className="animate-fade-in rounded-xl border border-sky-200 bg-sky-50 px-4 py-3">
              <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                <p className="min-w-0 flex-1 text-sm text-sky-900">
                  <span className="font-bold">{t("Isian Anda dipulihkan")}</span> —{" "}
                  {tf("tersimpan otomatis {when}.", { when: describeSavedAt(restored.at) })}
                </p>
                <button
                  type="button"
                  onClick={discardDraft}
                  className="shrink-0 rounded-lg border border-sky-300 bg-white px-3 py-1.5 text-xs font-semibold text-sky-900 transition-all hover:bg-sky-100"
                >
                  {t("Mulai dari kosong")}
                </button>
              </div>

              {/* Tanpa menyebut nama berkas apa pun. Nama file di layar yang
                  sedang menjelaskan bahwa berkasnya hilang justru terbaca
                  sebagai tanda terima — persis kebalikan dari maksudnya. */}
              {restored.hadFiles && (
                <div className="mt-2 border-t border-sky-200 pt-2">
                  <p className="text-xs font-semibold leading-relaxed text-sky-900">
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
              className={`rounded-xl px-4 py-3 text-sm font-medium border animate-fade-in ${message.ok ? "bg-green-50 text-green-800 border-green-200" : "bg-red-50 text-jne-red border-red-200"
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
                            options={BUSINESS_TYPES.map((b) => ({ value: b, label: t(b) }))}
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
                <Field label={t("Jenis Alamat")} required>
                  <SearchableSelect
                    options={[
                      { value: "Head Office", label: t("Kantor Pusat") },
                      { value: "Personal", label: t("Personal") },
                    ]}
                    selected={form.address_type}
                    onSelect={(v) => set("address_type", v)}
                    placeholder={t("Pilih Jenis Alamat")}
                  />
                </Field>
                <Field label={t("Provinsi")} required>
                  <SearchableSelect
                    options={PROVINCES.map((p) => ({ value: p.code, label: p.name }))}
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
                <Field label={t("Kode Pos")} required>
                  <input className={inputCls} inputMode="numeric" value={form.postal_code} onChange={(e) => set("postal_code", digitsOnly(e.target.value, 5))} placeholder={t("mis. 12930")} />
                </Field>
                <div className="sm:col-span-2">
                  <Field label={t("Alamat Lengkap")} required>
                    <textarea className={`${inputCls} min-h-20`} value={form.address} onChange={(e) => set("address", e.target.value)} placeholder={t("Jl. Gatot Subroto No. 88, RT/RW, Kelurahan, Kecamatan")} />
                  </Field>
                </div>
              </div>
            </section>
          )}

          {/* ===== Langkah 2: Kontak Supplier ===== */}
          {step === 2 && (
            <section className={section}>
              <h2 className={sectionTitle}>{t("2. Kontak Supplier")}</h2>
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

                {/* Fax & Email (satu untuk seluruh supplier) */}
                <div className="grid grid-cols-1 gap-4 border-t border-jne-border/50 pt-4 sm:grid-cols-2">
                  <Field label={t("Fax")}>
                    <input className={inputCls} value={form.fax} onChange={(e) => set("fax", e.target.value)} placeholder={t("Opsional")} />
                  </Field>
                  <Field label={t("Email")} required>
                    <input type="email" className={inputCls} value={form.email} onChange={(e) => set("email", e.target.value)} placeholder={t("nama@supplier.co.id")} />
                  </Field>
                </div>
              </div>
            </section>
          )}

          {/* ===== Langkah 3: Nama & Kategori Pajak ===== */}
          {step === 3 && (
            <>
              <section className={`${section} relative z-20`}>
                <h2 className={sectionTitle}>{t("3. Nama & Kategori Pajak")}</h2>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label={t("Nama sesuai NPWP")} required>
                    <input className={inputCls} value={form.npwp_name} onChange={(e) => set("npwp_name", e.target.value)} />
                  </Field>
                  <Field label={t("NPWP 16 / NITKU Supplier")} required>
                    <input className={inputCls} inputMode="numeric" value={form.npwp_nitku} onChange={(e) => set("npwp_nitku", npwpSan(e.target.value))} placeholder="0000000000000000 / 0000000000000000-000000" />
                  </Field>
                  <div className="sm:col-span-2">
                    <Field label={t("Alamat NPWP")} required>
                      <input className={inputCls} value={form.npwp_address} onChange={(e) => set("npwp_address", e.target.value)} />
                    </Field>
                  </div>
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
                </div>
              </section>

              <section className={`${section} relative z-10`}>
                <h2 className={sectionTitle}>{t("Kategori & Tarif Pajak")}</h2>
                <p className="mb-4 text-xs text-zinc-500">
                  {t("Pilih Kategori Pajak Supplier dan Kategori Objek Pajak yang sesuai — Tarif & kategori PPh akan terisi otomatis. Klik")}{" "}
                  <span className="font-semibold text-zinc-600">&ldquo;{t("Tambah Objek Pajak")}&rdquo;</span>{" "}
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
                                className="rounded-full p-1.5 text-zinc-400 transition hover:bg-red-50 hover:text-jne-red"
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
                              <Field label={t("Kategori Pajak Supplier")} required>
                                <SearchableSelect
                                  options={taxCategories.map((v) => ({ value: v, label: t(v) }))}
                                  selected={row.taxCategory}
                                  onSelect={(v) => setRow(i, { taxCategory: v, objectCategory: "", objectType: "", qualification: "" })}
                                  placeholder={t("Pilih kategori")}
                                />
                              </Field>
                              <Field label={t("Kategori Objek Pajak")} required>
                                <SearchableSelect
                                  options={cats.map((c) => ({ value: c, label: c }))}
                                  selected={row.objectCategory}
                                  onSelect={(v) => setRow(i, { objectCategory: v, objectType: "", qualification: "" })}
                                  placeholder={t("— pilih —")}
                                />
                              </Field>
                              {types.length > 0 && (
                                <Field label={t("Jenis PPh")} required>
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
                              <div className="sm:col-span-2">
                                <Field label={t("Kode Pajak dalam BOQ")}>
                                  <input className={inputCls} value={row.kodeBoq} onChange={(e) => setRow(i, { kodeBoq: e.target.value })} placeholder={t("mis. 24-100-01")} />
                                  <p className="mt-1 text-xs text-zinc-500">
                                    {t("Kode objek pajak untuk penerbitan bukti potong. Bila diisi, wajib melampirkan Surat PKS atau Surat Penawaran Harga di langkah Dokumen.")}
                                  </p>
                                </Field>
                              </div>
                            </div>

                            {ref ? (
                              <div className="mt-4 rounded-lg border border-jne-red/15 bg-red-50/30 p-3">
                                <div className="flex flex-wrap items-center gap-x-8 gap-y-2">
                                  <div>
                                    <div className="text-[11px] font-medium uppercase tracking-wide text-zinc-400">{t("Tarif PPh")}</div>
                                    <div className="text-lg font-bold leading-tight text-jne-red">{formatRate(ref.rate, ref.rate_note)}</div>
                                  </div>
                                  {ref.pph_category && (
                                    <div>
                                      <div className="text-[11px] font-medium uppercase tracking-wide text-zinc-400">{t("Kategori")}</div>
                                      <div className="text-sm font-semibold leading-tight text-jne-navy">{ref.pph_category}</div>
                                    </div>
                                  )}
                                </div>
                                {ref.required_doc && (
                                  <div className="mt-3 flex items-start gap-2 rounded-md bg-amber-50 px-2.5 py-2 text-xs text-amber-800">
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
                      {t("Tambah Objek Pajak")}
                    </button>
                  </div>
                )}
              </section>
            </>
          )}

          {/* ===== Langkah 4: Metode Pembayaran ===== */}
          {step === 4 && (
            <section className={section}>
              <h2 className={sectionTitle}>{t("4. Metode Pembayaran")}</h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label={t("Metode Pembayaran")} required>
                  <SearchableSelect
                    options={[
                      { value: "Bank Transfer", label: t("Transfer Bank") },
                      { value: "Cash", label: t("Tunai") },
                    ]}
                    selected={form.payment_method}
                    onSelect={(v) => set("payment_method", v)}
                    placeholder={t("Pilih Metode Pembayaran")}
                  />
                </Field>

                {/* Tunai: tidak ada rekening yang dituju, jadi seluruh kolom
                    bank ditiadakan — bukan sekadar dinonaktifkan. Kolom mati
                    yang tetap terlihat hanya mengundang pertanyaan "ini harus
                    diisi tidak?". */}
                {isCash ? (
                  <div className="sm:col-span-2">
                    <p className="rounded-xl border border-jne-border bg-jne-bg/60 px-4 py-3 text-xs leading-relaxed text-zinc-600">
                      {t("Pembayaran tunai tidak memerlukan rekening bank. Kolom Bank Grup, nama pemilik, dan nomor rekening ditiadakan, dan Buku Rekening tidak perlu diunggah di langkah Dokumen.")}
                    </p>
                  </div>
                ) : (
                  <>
                <Field label={t("Bank Grup")} required>
                  <SearchableSelect
                    options={BANKS.map((b) => ({ value: b.name, label: b.name }))}
                    selected={form.bank_group}
                    onSelect={(v) => set("bank_group", v)}
                    placeholder={t("Pilih Bank")}
                  />
                </Field>
                <Field label={t("Nama Pemilik Rekening")} required>
                  <input className={inputCls} value={form.bank_account_name} onChange={(e) => set("bank_account_name", e.target.value)} placeholder={t("Sesuai buku tabungan")} />
                </Field>
                <Field label={t("Nomor Rekening Bank")} required>
                  <input className={inputCls} inputMode="numeric" value={form.bank_account_number} onChange={(e) => set("bank_account_number", digitsOnly(e.target.value, 20))} placeholder="1234567890" />
                </Field>
                <div className="sm:col-span-2">
                  <Field label={t("Nama Bank (otomatis)")}>
                    <input
                      className={`${inputCls} bg-jne-bg font-medium text-jne-navy`}
                      value={namaBankAuto}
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
                  </>
                )}
              </div>
            </section>
          )}

          {/* ===== Langkah 5: Dokumen ===== */}
          {step === 5 && (
            <section className={section}>
              <h2 className={sectionTitle}>{t("5. Dokumen yang Akan Diupload")}</h2>
              <p className="mb-4 text-xs text-zinc-500">
                {t("Semua dokumen di bawah")} <span className="font-bold text-red-600">{t("wajib diupload")}</span>{t(". Daftarnya menyesuaikan otomatis dengan Tipe Supplier, Kategori Pajak, Status PKP, dan Kode Pajak dalam BOQ yang Anda isi. Format file: PDF, DOC, DOCX, JPG, JPEG, PNG (maks. 10 MB).")}
                Tipe Supplier, Kategori Pajak, Status PKP, dan Kode Pajak dalam BOQ yang Anda isi.
                Format file: PDF, DOC, DOCX, JPG, JPEG, PNG (maks. 10 MB).
              </p>

              <div className="flex flex-col gap-2">{visibleDocs.map(renderDocRow)}</div>

              {/* Dokumen per objek pajak/BOQ: Surat PKS / Surat Penawaran Harga per baris */}
              {boqRows.length > 0 && (
                <div className="mt-5">
                  <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-jne-navy">
                    {t("Surat PKS / Surat Penawaran Harga — per Objek Pajak (BOQ)")}
                  </div>
                  <p className="mb-2 text-xs text-zinc-500">
                    {t("Setiap objek pajak yang Kode BOQ-nya diisi wajib dilampiri Surat PKS")} <span className="font-semibold">{t("atau")}</span>{" "}
                    {t("Surat Penawaran Harga miliknya sendiri. Dokumen akan ter-link ke objek pajak tersebut.")}
                  </p>
                  <div className="flex flex-col gap-2">
                    {boqRows.map(({ row, index }) => (
                      <div key={index} className="rounded-xl border border-jne-red/20 bg-red-50/30 p-3.5">
                        <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-jne-navy">
                          Objek Pajak #{index + 1}
                          <span className="rounded bg-jne-navy/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-jne-navy">BOQ {row.kodeBoq}</span>
                          <span className="rounded-full bg-jne-red px-2 py-0.5 text-[10px] font-bold uppercase text-white">Wajib</span>
                          <span className="text-xs font-normal text-zinc-500">— {[row.objectCategory, row.objectType].filter(Boolean).join(" › ") || row.taxCategory}</span>
                        </div>
                        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <Field label={t("Jenis Surat")} required>
                            <SearchableSelect
                              options={BOQ_DOC_TYPES.map((v) => ({ value: v, label: t(v) }))}
                              selected={row.docType}
                              onSelect={(v) => setRow(index, { docType: v, doc2Type: otherBoqDoc(v) })}
                              placeholder={t("Pilih jenis surat")}
                            />
                          </Field>
                          <Field label={tf("Upload {doc}", { doc: t(row.docType) })} required>
                            <input
                              type="file"
                              accept={FILE_ACCEPT}
                              className="w-full rounded-lg border border-dashed border-jne-border bg-white px-3 py-2 text-xs text-zinc-600 file:mr-3 file:rounded file:border-0 file:bg-jne-navy file:px-3 file:py-1 file:text-xs file:font-semibold file:text-white"
                              onChange={(e) => setRow(index, { docFile: e.target.files?.[0] ?? null })}
                            />
                          </Field>
                          <Field label={tf("Nomor Surat ({doc})", { doc: t(row.docType) })} required>
                            <input
                              type="text"
                              className={inputCls}
                              placeholder={t("Nomor surat PKS / Penawaran Harga")}
                              value={row.docNumber}
                              onChange={(e) => setRow(index, { docNumber: e.target.value })}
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
                              <Field label={tf("Upload {doc}", { doc: t(row.doc2Type) })} required>
                                <input
                                  type="file"
                                  accept={FILE_ACCEPT}
                                  className="w-full rounded-lg border border-dashed border-jne-border bg-white px-3 py-2 text-xs text-zinc-600 file:mr-3 file:rounded file:border-0 file:bg-jne-navy file:px-3 file:py-1 file:text-xs file:font-semibold file:text-white"
                                  onChange={(e) => setRow(index, { doc2File: e.target.files?.[0] ?? null })}
                                />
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
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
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
                  <SummaryItem label={t("Jenis Alamat")} value={form.address_type === "Head Office" ? t("Kantor Pusat") : form.address_type ? t("Personal") : form.address_type} />
                  <SummaryItem label={t("Provinsi")} value={form.province} />
                  <SummaryItem label={t("Kota/Kabupaten")} value={form.city} />
                  <SummaryItem label={t("Kecamatan")} value={form.district} />
                  <SummaryItem label={t("Kelurahan/Desa")} value={form.village} />
                  <SummaryItem label={t("Kode Pos")} value={form.postal_code} />
                  <div className="sm:col-span-2">
                    <SummaryItem label={t("Alamat Lengkap")} value={form.address} />
                  </div>
                </SummaryGroup>

                {/* 2. Kontak Supplier */}
                <div>
                  <div className="mb-2 border-b border-jne-border/50 pb-1.5 text-xs font-bold uppercase tracking-wide text-jne-navy">
                    2. Kontak Supplier ({contacts.length})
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
                        <div className="mt-0.5 text-xs text-zinc-500">
                          {ct.phone ? (ct.phone2 ? `${ct.phone} / ${ct.phone2}` : ct.phone) : <span className="text-zinc-300">{t("Belum diisi")}</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <SummaryItem label={t("Email")} value={form.email} />
                    <SummaryItem label={t("Fax")} value={form.fax} />
                  </div>
                </div>

                {/* 3. Nama & Kategori Pajak */}
                <SummaryGroup title={t("3. Nama & Kategori Pajak")}>
                  <SummaryItem label={t("Nama sesuai NPWP")} value={form.npwp_name} />
                  <SummaryItem label={t("NPWP 16 / NITKU")} value={form.npwp_nitku} />
                  <SummaryItem label={t("Status PKP")} value={form.pkp_status} />
                  <div className="sm:col-span-2">
                    <SummaryItem label={t("Alamat NPWP")} value={form.npwp_address} />
                  </div>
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
                            {row.kodeBoq && <div className="mt-0.5 text-xs text-zinc-400">Kode BOQ: {row.kodeBoq}</div>}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </SummaryGroup>

                {/* 4. Metode Pembayaran */}
                <SummaryGroup title={t("4. Metode Pembayaran")}>
                  <SummaryItem label={t("Metode Pembayaran")} value={form.payment_method === "Bank Transfer" ? t("Transfer Bank") : form.payment_method === "Cash" ? t("Tunai") : form.payment_method} />
                  {!isCash && (
                    <>
                      <SummaryItem label={t("Bank Grup")} value={form.bank_group} />
                      <SummaryItem label={t("Nama Pemilik Rekening")} value={form.bank_account_name} />
                      <SummaryItem label={t("Nomor Rekening Bank")} value={form.bank_account_number} />
                      <SummaryItem label={t("Nama Bank (otomatis)")} value={namaBankAuto} />
                    </>
                  )}
                </SummaryGroup>

                {/* 5. Dokumen */}
                <div>
                  <div className="mb-2 border-b border-jne-border/50 pb-1.5 text-xs font-bold uppercase tracking-wide text-jne-navy">{t("5. Dokumen")}</div>
                  {(() => {
                    const attached = visibleDocs.filter((t) => getDoc(t).file);
                    const boqAttached = boqRows.filter(({ row }) => row.docFile);
                    if (attached.length === 0 && boqAttached.length === 0)
                      return <p className="text-sm text-zinc-400">{t("Belum ada dokumen dilampirkan.")}</p>;
                    return (
                      <ul className="flex flex-col gap-1.5">
                        {attached.map((t) => (
                          <li key={t} className="flex items-center gap-2 rounded-lg border border-zinc-100 bg-zinc-50 px-3 py-2 text-sm">
                            <svg className="h-4 w-4 shrink-0 text-jne-red" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                            </svg>
                            <span className="font-medium text-jne-navy">{t}</span>
                            {resolvedDocNumber(t) && (
                              <span className="rounded bg-jne-navy/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-jne-navy">{resolvedDocNumber(t)}</span>
                            )}
                            <span className="ml-auto max-w-[45%] truncate text-xs text-zinc-400">{getDoc(t).file?.name}</span>
                          </li>
                        ))}
                        {boqAttached.flatMap(({ row, index }) => {
                          const docsOfRow = [
                            { type: row.docType, file: row.docFile, number: row.docNumber },
                            ...(row.hasDoc2 && row.doc2File ? [{ type: row.doc2Type, file: row.doc2File, number: row.doc2Number }] : []),
                          ];
                          return docsOfRow.map((rd, di) => (
                            <li key={`boq-${index}-${di}`} className="flex items-center gap-2 rounded-lg border border-red-100 bg-red-50/40 px-3 py-2 text-sm">
                              <svg className="h-4 w-4 shrink-0 text-jne-red" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                              </svg>
                              <span className="font-medium text-jne-navy">{rd.type}</span>
                              <span className="rounded bg-jne-navy/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-jne-navy">BOQ {row.kodeBoq}</span>
                              {rd.number && (
                                <span className="rounded bg-jne-navy/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-jne-navy">No. {rd.number}</span>
                              )}
                              <span className="ml-auto max-w-[40%] truncate text-xs text-zinc-400">{rd.file?.name}</span>
                            </li>
                          ));
                        })}
                      </ul>
                    );
                  })()}
                </div>
              </div>
            </section>
          )}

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
                onClick={submit}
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
