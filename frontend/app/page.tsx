"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PphReference, formatRate } from "../lib/types";
import { PROVINCES, getRegencies, fetchDistricts, fetchVillages, Wilayah } from "../lib/wilayah";
import { BANKS, makeNamaBank } from "../lib/banks";
import { clearVendorSession, getVendorProfile, getVendorToken, vendorFetch, VendorProfile } from "../lib/vendorAuth";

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
  name: string;
  phone: string; // No. HP 1 (wajib, numerik)
  phone2: string; // No. HP 2 (opsional, numerik)
}
const emptyContact = (): Contact => ({ type: "", name: "", phone: "", phone2: "" });

// Nilai sentinel untuk opsi "Lainnya (ketik manual)" pada dropdown.
const OTHER = "__other__";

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

export default function RegistrationPage() {
  const router = useRouter();
  // Form registrasi kini hanya untuk supplier yang sudah masuk lewat Google,
  // supaya setiap registrasi punya pemilik dan status yang bisa dipantau.
  const [authChecked, setAuthChecked] = useState(false);
  const [profile, setProfile] = useState<VendorProfile | null>(null);

  useEffect(() => {
    if (!getVendorToken()) {
      router.replace("/vendor");
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setProfile(getVendorProfile());
    setAuthChecked(true);
  }, [router]);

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

  const [form, setForm] = useState({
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
  });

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
      <Field label={primary ? "Tipe Kontak Utama" : "Tipe Kontak"} required>
        <SearchableSelect
          options={CONTACT_TYPES.map((t) => ({ value: t, label: t }))}
          selected={contacts[i]?.type ?? ""}
          onSelect={(v) => setContact(i, { type: v })}
          placeholder="Pilih tipe kontak"
        />
      </Field>
      <Field label={primary ? "Nama Kontak Utama" : "Nama Kontak"} required>
        <input className={inputCls} value={contacts[i]?.name ?? ""} onChange={(e) => setContact(i, { name: e.target.value })} placeholder="Budi Santoso" />
        <p className="mt-1 text-xs text-zinc-500">Nama orang atau contact person</p>
      </Field>
      <Field label="Nomor Handphone 1" required>
        <input className={inputCls} inputMode="numeric" value={contacts[i]?.phone ?? ""} onChange={(e) => setContact(i, { phone: digitsOnly(e.target.value, 15) })} placeholder="mis. 081234567890" />
      </Field>
      <Field label="Nomor Handphone 2">
        <input className={inputCls} inputMode="numeric" value={contacts[i]?.phone2 ?? ""} onChange={(e) => setContact(i, { phone2: digitsOnly(e.target.value, 15) })} placeholder="Opsional" />
      </Field>
    </div>
  );

  // Pertanyaan Iya/Tidak untuk memunculkan kontak berikutnya.
  const yesNo = (label: string, yes: boolean, onYes: () => void, onNo: () => void) => (
    <div>
      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-jne-navy/70">{label}</p>
      <div className="flex gap-5 text-sm text-zinc-700">
        <label className="flex cursor-pointer items-center gap-2">
          <input type="radio" checked={!!yes} onChange={onYes} className="h-4 w-4 accent-jne-red" /> Iya
        </label>
        <label className="flex cursor-pointer items-center gap-2">
          <input type="radio" checked={!yes} onChange={onNo} className="h-4 w-4 accent-jne-red" /> Tidak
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
      setMessage({ ok: false, text: "Gagal memuat data Kecamatan." });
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
      setMessage({ ok: false, text: "Gagal memuat data Kelurahan/Desa." });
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

  const requiredDocs = new Set<string>(["NPWP", "Buku Rekening / Rekening Koran"]);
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
  const renderDocRow = (t: string) => {
    const entry = getDoc(t);
    const numInfo = docNumberInfo(t);
    return (
      <div key={t} className="rounded-xl border border-jne-red/20 bg-red-50/30 p-3.5 transition-all duration-200">
        <div className="flex items-center gap-2 text-sm font-medium text-jne-navy">
          {t}
          <span className="rounded-full bg-jne-red px-2 py-0.5 text-[10px] font-bold uppercase text-white">Wajib</span>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={`Upload ${t}`} required>
            <input
              type="file"
              accept={FILE_ACCEPT}
              className="w-full rounded-lg border border-dashed border-jne-border bg-white px-3 py-2 text-xs text-zinc-600 file:mr-3 file:rounded file:border-0 file:bg-jne-navy file:px-3 file:py-1 file:text-xs file:font-semibold file:text-white"
              onChange={(e) => setDoc(t, { file: e.target.files?.[0] ?? null })}
            />
          </Field>
          <Field label={numInfo.label} required={numInfo.required}>
            {isLockedDocNumber(t) ? (
              <>
                <input
                  type="text"
                  className={`${inputCls} cursor-not-allowed bg-jne-bg text-zinc-500`}
                  value={resolvedDocNumber(t)}
                  readOnly
                />
                <p className="mt-1 text-[11px] text-zinc-400">
                  Otomatis dari data yang sudah diisi sebelumnya & tidak bisa diubah di sini.
                </p>
              </>
            ) : (
              <input
                type="text"
                className={inputCls}
                placeholder={numInfo.placeholder}
                value={resolvedDocNumber(t)}
                onChange={(e) => setDoc(t, { documentNumber: e.target.value })}
              />
            )}
          </Field>
          {isIssuedDateOnlyDoc(t) && (
            <Field label={`Tanggal Terbit ${t}`}>
              <input type="date" className={inputCls} value={entry.validFrom} onChange={(e) => setDoc(t, { validFrom: e.target.value })} />
            </Field>
          )}
          {isExpiryDoc(t) && (
            <>
              <Field label={isSuket(t) ? "Tanggal Berlaku SUKET" : "Berlaku Dari"}>
                <input type="date" className={inputCls} value={entry.validFrom} onChange={(e) => setDoc(t, { validFrom: e.target.value })} />
              </Field>
              <Field label={isSuket(t) ? "Tanggal Berakhir SUKET" : "Berlaku Sampai"} required>
                <input type="date" className={inputCls} required value={entry.validTo} onChange={(e) => setDoc(t, { validTo: e.target.value })} />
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
  const namaBankAuto = makeNamaBank(form.bank_group, form.bank_account_number);

  // ===== Validasi per langkah (ringan) sebelum lanjut =====
  const validateStep = (s: number): string | null => {
    if (s === 1) {
      if (!form.business_type) return "Jenis Usaha Supplier wajib dipilih.";
      if (!form.vendor_name.trim()) return "Nama Supplier wajib diisi.";
      if (!form.record_type) return "Tipe Supplier wajib dipilih.";
      if (!form.address_type) return "Jenis Alamat wajib dipilih.";
      if (!form.province) return "Provinsi wajib dipilih.";
      if (!form.city) return "Kota/Kabupaten wajib dipilih.";
      if (!form.district) return "Kecamatan wajib diisi.";
      if (!form.village) return "Kelurahan/Desa wajib diisi.";
      if (!form.postal_code.trim()) return "Kode Pos wajib diisi.";
      if (!form.address.trim()) return "Alamat Lengkap wajib diisi.";
    }
    if (s === 2) {
      for (let i = 0; i < contacts.length; i++) {
        const c = contacts[i];
        const lbl = i === 0 ? " kontak utama" : ` kontak #${i + 1}`;
        if (!c.type) return `Tipe${lbl} wajib dipilih.`;
        if (!c.name.trim()) return `Nama${lbl} wajib diisi.`;
        if (!c.phone.trim()) return `Nomor Handphone 1${lbl} wajib diisi.`;
      }
      if (!form.email.trim()) return "Email wajib diisi.";
    }
    if (s === 3) {
      if (!form.npwp_name.trim()) return "Nama sesuai NPWP wajib diisi.";
      if (!form.npwp_nitku.trim()) return "NPWP 16 / NITKU wajib diisi.";
      if (!form.npwp_address.trim()) return "Alamat NPWP wajib diisi.";
      if (!form.pkp_status) return "Status PKP wajib dipilih.";
      for (let i = 0; i < rows.length; i++) {
        if (!resolveRef(rows[i])) return `Objek Pajak #${i + 1} belum lengkap (pilih kategori & objek pajak).`;
      }
      // Bila Kode BOQ diisi, Surat PKS / Surat Penawaran Harga wajib diupload (dicek saat submit).
    }
    if (s === 4) {
      if (!form.payment_method) return "Metode Pembayaran wajib dipilih.";
      if (!form.bank_group) return "Bank Grup wajib dipilih.";
      if (!form.bank_account_name.trim()) return "Nama Pemilik Rekening wajib diisi.";
      if (!form.bank_account_number.trim()) return "Nomor Rekening wajib diisi.";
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
        setMessage({ ok: false, text: `Kategori Pajak baris ${i + 1} belum lengkap.` });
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
    for (const t of requiredDocs) {
      if (!getDoc(t).file) {
        setMessage({ ok: false, text: `Dokumen "${t}" wajib diupload.` });
        return;
      }
    }
    // Tiap objek pajak yang Kode BOQ-nya diisi wajib punya Surat PKS / Penawaran Harga sendiri,
    // LENGKAP dengan Nomor Surat — wajib tanpa kecuali demi keabsahan & kerapian administrasi
    // pengadaan barang/jasa.
    for (const { row, index } of boqRows) {
      if (!row.docFile) {
        setMessage({ ok: false, text: `Objek Pajak #${index + 1} (BOQ ${row.kodeBoq}) wajib mengupload ${row.docType || "Surat PKS / Surat Penawaran Harga"}.` });
        return;
      }
      if (!row.docNumber.trim()) {
        setMessage({ ok: false, text: `Nomor Surat (${row.docType}) untuk Objek Pajak #${index + 1} (BOQ ${row.kodeBoq}) wajib diisi.` });
        return;
      }
      if (row.hasDoc2 && !row.doc2File) {
        setMessage({ ok: false, text: `Surat kedua (${row.doc2Type}) untuk Objek Pajak #${index + 1} (BOQ ${row.kodeBoq}) belum diupload.` });
        return;
      }
      if (row.hasDoc2 && row.doc2File && !row.doc2Number.trim()) {
        setMessage({ ok: false, text: `Nomor Surat (${row.doc2Type}) untuk Objek Pajak #${index + 1} (BOQ ${row.kodeBoq}) wajib diisi.` });
        return;
      }
    }
    // Dokumen bermasa berlaku wajib mengisi tanggal berakhirnya.
    for (const t of visibleDocs) {
      const d = getDoc(t);
      if (d.file && isExpiryDoc(t) && !d.validTo) {
        setMessage({ ok: false, text: `Dokumen "${t}" wajib mengisi Tanggal Berakhir/Berlaku Sampai.` });
        return;
      }
    }
    // Nomor dokumen wajib diisi untuk semua jenis dokumen kecuali yang ditandai opsional
    // (mis. Surat Pernyataan Software License tanpa nomor surat resmi dari vendor kecil).
    // NPWP & Nomor Rekening otomatis terisi dari langkah 3/4 bila belum ditimpa manual.
    for (const t of visibleDocs) {
      const numInfo = docNumberInfo(t);
      if (numInfo.required && !resolvedDocNumber(t).trim()) {
        setMessage({ ok: false, text: `${numInfo.label} untuk dokumen "${t}" wajib diisi.` });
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
          // Email & fax adalah data supplier (satu untuk semua), dikirim dari form.
          // Kontak: mapping kontak (tipe, nama, no HP) + isi kolom legacy dari kontak utama.
          contacts: contacts.map((ct) => ({
            name: ct.name,
            contact_type: ct.type,
            email: "",
            phone: ct.phone,
            phone2: ct.phone2,
          })),
          contact_name: contacts[0]?.name ?? "",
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
      for (const t of visibleDocs) {
        const d = getDoc(t);
        if (!d.file) continue;
        const fd = new FormData();
        fd.append("doc_type", t);
        fd.append("doc_number", resolvedDocNumber(t));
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

      setDone({ id: data.id, registration_no: data.registration_no, uploaded, failed, submitted });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      if (err instanceof Error && err.message === "SESSION_EXPIRED") {
        clearVendorSession();
        router.replace("/vendor");
        return;
      }
      setMessage({ ok: false, text: err instanceof Error ? err.message : "Gagal menyimpan" });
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
    setForm({
      business_type: "",
      vendor_name: "",
      record_type: "Corporate",
      address_type: "Head Office",
      address: "",
      province: "",
      city: "",
      district: "",
      village: "",
      postal_code: "",
      email: "",
      fax: "",
      npwp_name: "",
      npwp_address: "",
      npwp_nitku: "",
      pkp_status: "Non-PKP",
      payment_method: "Bank Transfer",
      bank_group: "",
      bank_name: "",
      bank_account_name: "",
      bank_account_number: "",
      bank_currency: "IDR",
    });
    resetRows("Badan");
  };

  const section = "rounded-2xl border border-jne-border bg-white p-6 shadow-sm animate-fade-in";
  const sectionTitle = "mb-5 border-b border-jne-border/50 pb-3 text-sm font-bold uppercase tracking-wider text-jne-navy flex items-center gap-2";

  // Tunggu pengecekan sesi selesai supaya form tidak sempat tampil untuk user yang belum masuk.
  if (!authChecked) return null;

  return (
    <div className="min-h-screen bg-jne-bg pb-16">
      {/* ===== JNE-style Navbar ===== */}
      <header className="sticky top-0 z-50 bg-white shadow-sm">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-3">
          <div className="flex items-center gap-3">
            {/* JNE Logo */}
            <Image
              src="/jne-logo.svg"
              alt="JNE Express"
              width={120}
              height={44}
              priority
              className="h-11 w-auto"
            />
            <div className="hidden sm:block h-8 w-px bg-jne-border"></div>
            <div className="hidden sm:block">
              <h1 className="text-sm font-bold text-jne-navy">Pendaftaran Supplier</h1>
              <p className="text-[11px] text-zinc-400">{profile?.email || "Formulir registrasi"}</p>
            </div>
          </div>
          <Link
            href="/vendor"
            className="rounded-lg border border-jne-border px-4 py-2 text-sm font-semibold text-jne-navy transition-all duration-200 hover:bg-jne-bg"
          >
            ← Portal Supplier
          </Link>
        </div>
        <div className="jne-accent-line"></div>
      </header>

      {/* ===== Halaman Terima Kasih ===== */}
      {done ? (
        <div className="mx-auto mt-10 max-w-2xl px-4 animate-fade-in">
          <div className="rounded-2xl border border-green-200 bg-white p-8 text-center shadow-md">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-green-100">
              <svg className="h-9 w-9 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <h2 className="text-2xl font-bold text-jne-navy">Terima Kasih!</h2>
            <p className="mt-2 text-sm text-zinc-600">
              {done.submitted
                ? "Pendaftaran Anda sudah masuk antrean verifikasi. Hasilnya akan dikirim ke email Anda."
                : "Data Anda tersimpan, tetapi belum berhasil dikirim untuk verifikasi. Buka Portal Supplier untuk mengirimnya."}
            </p>
            <div className="mx-auto mt-6 max-w-sm rounded-xl bg-jne-bg p-4 text-left text-sm">
              <div className="flex justify-between border-b border-jne-border/50 py-2">
                <span className="text-zinc-500">Nomor Registrasi</span>
                <span className="font-bold text-jne-navy">{done.registration_no}</span>
              </div>
              <div className="flex justify-between border-b border-jne-border/50 py-2">
                <span className="text-zinc-500">Dokumen Terupload</span>
                <span className="font-semibold text-jne-navy">{done.uploaded}</span>
              </div>
              {done.failed > 0 && (
                <div className="flex justify-between py-2">
                  <span className="text-zinc-500">Gagal Upload</span>
                  <span className="font-semibold text-jne-red">{done.failed} — hubungi admin</span>
                </div>
              )}
            </div>
            <p className="mt-4 text-xs text-zinc-400">Vendor ID final akan di-generate oleh ERP.</p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link
                href={`/vendor/${done.id}`}
                className="rounded-lg bg-jne-red px-5 py-2.5 text-sm font-bold text-white shadow-sm transition-all duration-200 hover:bg-jne-red-dark hover:shadow"
              >
                Lihat Status Registrasi
              </Link>
              <button onClick={resetAll} className="rounded-lg border border-jne-border px-5 py-2.5 text-sm font-semibold text-jne-navy transition-all duration-200 hover:bg-jne-bg">
                Daftar Supplier Lain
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
                    <span className="hidden sm:inline">{label}</span>
                  </button>
                  {n < STEPS.length && <span className="text-zinc-300">›</span>}
                </li>
              );
            })}
          </ol>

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
              <h2 className={sectionTitle}>1. Data Supplier</h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {/* Jenis Usaha Supplier + Nama Supplier digabung dalam satu baris/kolom */}
                <div className="sm:col-span-2">
                  <Field label="Jenis Usaha & Nama Supplier" required>
                    <div className="flex gap-2">
                      {btManual ? (
                        <input
                          className={`${inputBase} w-36 shrink-0 grow-0`}
                          value={form.business_type}
                          onChange={(e) => set("business_type", e.target.value)}
                          placeholder="Jenis usaha"
                        />
                      ) : (
                        <div className="w-40 shrink-0">
                          <SearchableSelect
                            options={BUSINESS_TYPES.map((b) => ({ value: b, label: b }))}
                            selected={form.business_type}
                            onSelect={onBusinessType}
                            placeholder="Jenis Usaha"
                            allowOther
                          />
                        </div>
                      )}
                      <input
                        className={`${inputBase} min-w-0 flex-1`}
                        value={form.vendor_name}
                        onChange={(e) => set("vendor_name", e.target.value)}
                        placeholder="Nama Supplier — mis. Maju Jaya Logistik"
                      />
                    </div>
                    {btManual && (
                      <button
                        type="button"
                        onClick={() => { setBtManual(false); set("business_type", ""); }}
                        className="mt-1 text-xs font-medium text-jne-red hover:underline"
                      >
                        ← pilih dari daftar
                      </button>
                    )}
                    {fullVendorName && (
                      <p className="mt-1 text-xs text-zinc-500">
                        Nama tersimpan: <span className="font-semibold text-zinc-700">{fullVendorName}</span>
                      </p>
                    )}
                  </Field>
                </div>

                <Field label="Tipe Supplier" required>
                  <SearchableSelect
                    options={[
                      { value: "Corporate", label: "Corporate" },
                      { value: "Individual", label: "Individual" },
                    ]}
                    selected={form.record_type}
                    onSelect={onRecordType}
                    placeholder="Pilih Tipe Supplier"
                  />
                </Field>
                <Field label="Jenis Alamat" required>
                  <SearchableSelect
                    options={[
                      { value: "Head Office", label: "Kantor Pusat" },
                      { value: "Personal", label: "Personal" },
                      { value: "Warehouse", label: "Gudang" },
                    ]}
                    selected={form.address_type}
                    onSelect={(v) => set("address_type", v)}
                    placeholder="Pilih Jenis Alamat"
                  />
                </Field>
                <Field label="Provinsi" required>
                  <SearchableSelect
                    options={PROVINCES.map((p) => ({ value: p.code, label: p.name }))}
                    selected={provinceCode}
                    displayLabel={form.province}
                    onSelect={onProvince}
                    placeholder="Pilih Provinsi"
                  />
                </Field>
                <Field label="Kota/Kabupaten" required>
                  {cityManual ? (
                    <>
                      <input className={inputCls} value={form.city} onChange={(e) => set("city", e.target.value)} placeholder="Ketik kota/kabupaten" />
                      <button type="button" onClick={() => onCity("")} className="mt-1 text-xs font-medium text-jne-red hover:underline">← pilih dari daftar</button>
                    </>
                  ) : (
                    <SearchableSelect
                      options={cities.map((c) => ({ value: c.code, label: c.name }))}
                      selected={regencyCode}
                      displayLabel={form.city}
                      onSelect={onCity}
                      placeholder={!provinceCode ? "Pilih provinsi dulu" : "Pilih Kota/Kabupaten"}
                      disabled={!provinceCode}
                    />
                  )}
                </Field>
                <Field label="Kecamatan" required>
                  {distManual ? (
                    <>
                      <input className={inputCls} value={form.district} onChange={(e) => set("district", e.target.value)} placeholder="Ketik kecamatan" />
                      {!cityManual && (
                        <button type="button" onClick={() => onDistrict("")} className="mt-1 text-xs font-medium text-jne-red hover:underline">← pilih dari daftar</button>
                      )}
                    </>
                  ) : (
                    <SearchableSelect
                      options={districts.map((d) => ({ value: d.code, label: d.name }))}
                      selected={districtCode}
                      displayLabel={form.district}
                      onSelect={onDistrict}
                      placeholder={!regencyCode ? "Pilih kota/kabupaten dulu" : "Pilih Kecamatan"}
                      disabled={!regencyCode || loadingKec}
                      loading={loadingKec}
                      allowOther={!!regencyCode && !loadingKec}
                    />
                  )}
                </Field>
                <Field label="Kelurahan/Desa" required>
                  {distManual || villageManual ? (
                    <>
                      <input className={inputCls} value={form.village} onChange={(e) => set("village", e.target.value)} placeholder="Ketik kelurahan/desa" />
                      {!distManual && (
                        <button type="button" onClick={() => onVillage("")} className="mt-1 text-xs font-medium text-jne-red hover:underline">← pilih dari daftar</button>
                      )}
                    </>
                  ) : (
                    <SearchableSelect
                      options={villages.map((v) => ({ value: v.name, label: v.name }))}
                      selected={form.village}
                      displayLabel={form.village}
                      onSelect={onVillage}
                      placeholder={!districtCode ? "Pilih kecamatan dulu" : "Pilih Kelurahan/Desa"}
                      disabled={!districtCode || loadingKel}
                      loading={loadingKel}
                      allowOther={!!districtCode && !loadingKel}
                    />
                  )}
                </Field>
                <Field label="Kode Pos" required>
                  <input className={inputCls} inputMode="numeric" value={form.postal_code} onChange={(e) => set("postal_code", digitsOnly(e.target.value, 5))} placeholder="mis. 12930" />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Alamat Lengkap" required>
                    <textarea className={`${inputCls} min-h-20`} value={form.address} onChange={(e) => set("address", e.target.value)} placeholder="Jl. Gatot Subroto No. 88, RT/RW, Kelurahan, Kecamatan" />
                  </Field>
                </div>
              </div>
            </section>
          )}

          {/* ===== Langkah 2: Kontak Supplier ===== */}
          {step === 2 && (
            <section className={section}>
              <h2 className={sectionTitle}>2. Kontak Supplier</h2>
              <p className="mb-4 text-xs text-zinc-500">
                Isi kontak utama. Bila ada, tambahkan kontak kedua &amp; ketiga (maks. {MAX_CONTACTS} kontak).
              </p>
              <div className="flex flex-col gap-4">
                {/* Kontak Utama */}
                <div className="rounded-xl border border-jne-border bg-white p-4 shadow-sm">
                  <div className="mb-3 flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-jne-red text-xs font-bold text-white">1</span>
                    <span className="text-sm font-semibold text-jne-navy">Kontak Utama</span>
                  </div>
                  {contactFields(0, true)}
                </div>

                {/* Kontak kedua */}
                {yesNo("Apakah ada kontak kedua?", contacts.length >= 2, () => ensureContacts(2), () => truncateContacts(1))}
                {contacts.length >= 2 && (
                  <div className="rounded-xl border border-jne-border bg-white p-4 shadow-sm">
                    <div className="mb-3 flex items-center gap-2">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-jne-navy text-xs font-bold text-white">2</span>
                      <span className="text-sm font-semibold text-jne-navy">Kontak Kedua</span>
                    </div>
                    {contactFields(1, false)}
                  </div>
                )}

                {/* Kontak ketiga (hanya bila kontak kedua ada) */}
                {contacts.length >= 2 &&
                  yesNo("Apakah ada kontak ketiga?", contacts.length >= 3, () => ensureContacts(3), () => truncateContacts(2))}
                {contacts.length >= 3 && (
                  <div className="rounded-xl border border-jne-border bg-white p-4 shadow-sm">
                    <div className="mb-3 flex items-center gap-2">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-jne-navy text-xs font-bold text-white">3</span>
                      <span className="text-sm font-semibold text-jne-navy">Kontak Ketiga</span>
                    </div>
                    {contactFields(2, false)}
                  </div>
                )}

                {/* Fax & Email (satu untuk seluruh supplier) */}
                <div className="grid grid-cols-1 gap-4 border-t border-jne-border/50 pt-4 sm:grid-cols-2">
                  <Field label="Fax">
                    <input className={inputCls} value={form.fax} onChange={(e) => set("fax", e.target.value)} placeholder="Opsional" />
                  </Field>
                  <Field label="Email" required>
                    <input type="email" className={inputCls} value={form.email} onChange={(e) => set("email", e.target.value)} placeholder="nama@supplier.co.id" />
                  </Field>
                </div>
              </div>
            </section>
          )}

          {/* ===== Langkah 3: Nama & Kategori Pajak ===== */}
          {step === 3 && (
            <>
              <section className={`${section} relative z-20`}>
                <h2 className={sectionTitle}>3. Nama & Kategori Pajak</h2>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Nama sesuai NPWP" required>
                    <input className={inputCls} value={form.npwp_name} onChange={(e) => set("npwp_name", e.target.value)} />
                  </Field>
                  <Field label="NPWP 16 / NITKU Supplier" required>
                    <input className={inputCls} inputMode="numeric" value={form.npwp_nitku} onChange={(e) => set("npwp_nitku", npwpSan(e.target.value))} placeholder="0000000000000000 / 0000000000000000-000000" />
                  </Field>
                  <div className="sm:col-span-2">
                    <Field label="Alamat NPWP" required>
                      <input className={inputCls} value={form.npwp_address} onChange={(e) => set("npwp_address", e.target.value)} />
                    </Field>
                  </div>
                  <Field label="Status PKP" required>
                    <SearchableSelect
                      options={[
                        { value: "PKP", label: "PKP" },
                        { value: "Non-PKP", label: "Non-PKP" },
                      ]}
                      selected={form.pkp_status}
                      onSelect={(v) => set("pkp_status", v)}
                      placeholder="Pilih Status PKP"
                    />
                  </Field>
                </div>
              </section>

              <section className={`${section} relative z-10`}>
                <h2 className={sectionTitle}>Kategori & Tarif Pajak</h2>
                <p className="mb-4 text-xs text-zinc-500">
                  Pilih Kategori Pajak Supplier dan Kategori Objek Pajak yang sesuai — Tarif & kategori PPh akan terisi otomatis. Klik <span className="font-semibold text-zinc-600">&ldquo;Tambah Objek Pajak&rdquo;</span> bila supplier memiliki lebih dari satu objek pajak.
                </p>

                {loading ? (
                  <p className="text-sm text-zinc-500">Memuat referensi PPh…</p>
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
                              <span className="text-sm font-semibold text-jne-navy">Objek Pajak</span>
                            </div>
                            {rows.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeRow(i)}
                                title="Hapus objek pajak"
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
                              <Field label="Kategori Pajak Supplier" required>
                                <SearchableSelect
                                  options={taxCategories.map((t) => ({ value: t, label: t }))}
                                  selected={row.taxCategory}
                                  onSelect={(v) => setRow(i, { taxCategory: v, objectCategory: "", objectType: "", qualification: "" })}
                                  placeholder="Pilih kategori"
                                />
                              </Field>
                              <Field label="Kategori Objek Pajak" required>
                                <SearchableSelect
                                  options={cats.map((c) => ({ value: c, label: c }))}
                                  selected={row.objectCategory}
                                  onSelect={(v) => setRow(i, { objectCategory: v, objectType: "", qualification: "" })}
                                  placeholder="— pilih —"
                                />
                              </Field>
                              {types.length > 0 && (
                                <Field label="Jenis PPh" required>
                                  <SearchableSelect
                                    options={types.map((t) => ({ value: t, label: t }))}
                                    selected={row.objectType}
                                    onSelect={(v) => setRow(i, { objectType: v, qualification: "" })}
                                    placeholder="— pilih —"
                                    disabled={!row.objectCategory}
                                  />
                                </Field>
                              )}
                              {quals.length > 0 && (
                                <Field label="Kualifikasi / Kondisi" required>
                                  <SearchableSelect
                                    options={quals.map((q) => ({ value: q, label: q }))}
                                    selected={row.qualification}
                                    onSelect={(v) => setRow(i, { qualification: v })}
                                    placeholder="— pilih —"
                                  />
                                </Field>
                              )}
                              <div className="sm:col-span-2">
                                <Field label="Kode Pajak dalam BOQ">
                                  <input className={inputCls} value={row.kodeBoq} onChange={(e) => setRow(i, { kodeBoq: e.target.value })} placeholder="mis. 24-100-01" />
                                  <p className="mt-1 text-xs text-zinc-500">
                                    Kode objek pajak untuk penerbitan bukti potong. Bila diisi, wajib melampirkan Surat PKS atau Surat Penawaran Harga di langkah Dokumen.
                                  </p>
                                </Field>
                              </div>
                            </div>

                            {ref ? (
                              <div className="mt-4 rounded-lg border border-jne-red/15 bg-red-50/30 p-3">
                                <div className="flex flex-wrap items-center gap-x-8 gap-y-2">
                                  <div>
                                    <div className="text-[11px] font-medium uppercase tracking-wide text-zinc-400">Tarif PPh</div>
                                    <div className="text-lg font-bold leading-tight text-jne-red">{formatRate(ref.rate, ref.rate_note)}</div>
                                  </div>
                                  {ref.pph_category && (
                                    <div>
                                      <div className="text-[11px] font-medium uppercase tracking-wide text-zinc-400">Kategori</div>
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
                                      <span className="font-semibold">Dokumen wajib:</span> {ref.required_doc}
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
                      Tambah Objek Pajak
                    </button>
                  </div>
                )}
              </section>
            </>
          )}

          {/* ===== Langkah 4: Metode Pembayaran ===== */}
          {step === 4 && (
            <section className={section}>
              <h2 className={sectionTitle}>4. Metode Pembayaran</h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Metode Pembayaran" required>
                  <SearchableSelect
                    options={[
                      { value: "Bank Transfer", label: "Transfer Bank" },
                      { value: "Cash", label: "Tunai" },
                    ]}
                    selected={form.payment_method}
                    onSelect={(v) => set("payment_method", v)}
                    placeholder="Pilih Metode Pembayaran"
                  />
                </Field>
                <Field label="Bank Grup" required>
                  <SearchableSelect
                    options={BANKS.map((b) => ({ value: b.name, label: b.name }))}
                    selected={form.bank_group}
                    onSelect={(v) => set("bank_group", v)}
                    placeholder="Pilih Bank"
                  />
                </Field>
                <Field label="Nama Pemilik Rekening" required>
                  <input className={inputCls} value={form.bank_account_name} onChange={(e) => set("bank_account_name", e.target.value)} placeholder="Sesuai buku tabungan" />
                </Field>
                <Field label="Nomor Rekening Bank" required>
                  <input className={inputCls} inputMode="numeric" value={form.bank_account_number} onChange={(e) => set("bank_account_number", digitsOnly(e.target.value, 20))} placeholder="1234567890" />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Nama Bank (otomatis)">
                    <input
                      className={`${inputCls} bg-jne-bg font-medium text-jne-navy`}
                      value={namaBankAuto}
                      readOnly
                      placeholder="@@@_#####"
                    />
                    <p className="mt-1 text-xs text-zinc-500">
                      Terisi otomatis dari <span className="font-medium">Bank Grup</span> + <span className="font-medium">Nomor Rekening</span>: 3 huruf pertama bank
                      {" + "}&ldquo;_&rdquo;{" + "}5 digit terakhir nomor rekening. Contoh:{" "}
                      <span className="font-semibold text-zinc-600">BCA_54321</span>.
                    </p>
                  </Field>
                </div>
              </div>
            </section>
          )}

          {/* ===== Langkah 5: Dokumen ===== */}
          {step === 5 && (
            <section className={section}>
              <h2 className={sectionTitle}>5. Dokumen yang Akan Diupload</h2>
              <p className="mb-4 text-xs text-zinc-500">
                Semua dokumen di bawah <span className="font-bold text-red-600">wajib diupload</span>. Daftarnya menyesuaikan otomatis dengan
                Tipe Supplier, Kategori Pajak, Status PKP, dan Kode Pajak dalam BOQ yang Anda isi.
                Format file: PDF, DOC, DOCX, JPG, JPEG, PNG (maks. 10 MB).
              </p>

              <div className="flex flex-col gap-2">{visibleDocs.map(renderDocRow)}</div>

              {/* Dokumen per objek pajak/BOQ: Surat PKS / Surat Penawaran Harga per baris */}
              {boqRows.length > 0 && (
                <div className="mt-5">
                  <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-jne-navy">
                    Surat PKS / Surat Penawaran Harga — per Objek Pajak (BOQ)
                  </div>
                  <p className="mb-2 text-xs text-zinc-500">
                    Setiap objek pajak yang Kode BOQ-nya diisi wajib dilampiri Surat PKS <span className="font-semibold">atau</span> Surat
                    Penawaran Harga miliknya sendiri. Dokumen akan ter-link ke objek pajak tersebut.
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
                          <Field label="Jenis Surat" required>
                            <SearchableSelect
                              options={BOQ_DOC_TYPES.map((t) => ({ value: t, label: t }))}
                              selected={row.docType}
                              onSelect={(v) => setRow(index, { docType: v, doc2Type: otherBoqDoc(v) })}
                              placeholder="Pilih jenis surat"
                            />
                          </Field>
                          <Field label={`Upload ${row.docType}`} required>
                            <input
                              type="file"
                              accept={FILE_ACCEPT}
                              className="w-full rounded-lg border border-dashed border-jne-border bg-white px-3 py-2 text-xs text-zinc-600 file:mr-3 file:rounded file:border-0 file:bg-jne-navy file:px-3 file:py-1 file:text-xs file:font-semibold file:text-white"
                              onChange={(e) => setRow(index, { docFile: e.target.files?.[0] ?? null })}
                            />
                          </Field>
                          <Field label={`Nomor Surat (${row.docType})`} required>
                            <input
                              type="text"
                              className={inputCls}
                              placeholder="Nomor surat PKS / Penawaran Harga"
                              value={row.docNumber}
                              onChange={(e) => setRow(index, { docNumber: e.target.value })}
                            />
                          </Field>
                        </div>

                        {/* Surat kedua (jenis lawannya): PKS + Penawaran Harga bisa dilampirkan dua-duanya */}
                        <div className="mt-3 border-t border-jne-border/50 pt-3">
                          {yesNo(
                            `Apakah ada surat kedua (${row.doc2Type || otherBoqDoc(row.docType)})?`,
                            !!row.hasDoc2,
                            () => setRow(index, { hasDoc2: true }),
                            () => setRow(index, { hasDoc2: false, doc2File: null })
                          )}
                          {row.hasDoc2 && (
                            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <Field label={`Upload ${row.doc2Type}`} required>
                                <input
                                  type="file"
                                  accept={FILE_ACCEPT}
                                  className="w-full rounded-lg border border-dashed border-jne-border bg-white px-3 py-2 text-xs text-zinc-600 file:mr-3 file:rounded file:border-0 file:bg-jne-navy file:px-3 file:py-1 file:text-xs file:font-semibold file:text-white"
                                  onChange={(e) => setRow(index, { doc2File: e.target.files?.[0] ?? null })}
                                />
                              </Field>
                              <Field label={`Nomor Surat (${row.doc2Type})`} required>
                                <input
                                  type="text"
                                  className={inputCls}
                                  placeholder="Nomor surat PKS / Penawaran Harga"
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
              <h2 className={sectionTitle}>6. Ringkasan & Kirim</h2>
              <p className="mb-5 text-xs text-zinc-500">Periksa kembali data berikut sebelum mengirim.</p>

              <div className="flex flex-col gap-6">
                {/* 1. Data Supplier */}
                <SummaryGroup title="1. Data Supplier">
                  <SummaryItem label="Nama Supplier" value={fullVendorName} />
                  <SummaryItem label="Tipe Supplier" value={form.record_type} />
                  <SummaryItem label="Jenis Alamat" value={form.address_type === "Warehouse" ? "Gudang" : form.address_type === "Head Office" ? "Kantor Pusat" : form.address_type} />
                  <SummaryItem label="Provinsi" value={form.province} />
                  <SummaryItem label="Kota/Kabupaten" value={form.city} />
                  <SummaryItem label="Kecamatan" value={form.district} />
                  <SummaryItem label="Kelurahan/Desa" value={form.village} />
                  <SummaryItem label="Kode Pos" value={form.postal_code} />
                  <div className="sm:col-span-2">
                    <SummaryItem label="Alamat Lengkap" value={form.address} />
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
                            #{i + 1} {ct.name || <span className="text-zinc-300">—</span>}
                            {i === 0 && <span className="ml-2 rounded-full bg-jne-navy/10 px-2 py-0.5 text-[10px] font-bold uppercase text-jne-navy">Utama</span>}
                          </span>
                          {ct.type && <span className="text-xs font-medium text-zinc-500">{ct.type}</span>}
                        </div>
                        <div className="mt-0.5 text-xs text-zinc-500">
                          {ct.phone ? (ct.phone2 ? `${ct.phone} / ${ct.phone2}` : ct.phone) : <span className="text-zinc-300">Belum diisi</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <SummaryItem label="Email" value={form.email} />
                    <SummaryItem label="Fax" value={form.fax} />
                  </div>
                </div>

                {/* 3. Nama & Kategori Pajak */}
                <SummaryGroup title="3. Nama & Kategori Pajak">
                  <SummaryItem label="Nama sesuai NPWP" value={form.npwp_name} />
                  <SummaryItem label="NPWP 16 / NITKU" value={form.npwp_nitku} />
                  <SummaryItem label="Status PKP" value={form.pkp_status} />
                  <div className="sm:col-span-2">
                    <SummaryItem label="Alamat NPWP" value={form.npwp_address} />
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
                            <div className="mt-0.5 text-xs text-zinc-500">{path || <span className="text-zinc-300">Belum lengkap</span>}</div>
                            {row.kodeBoq && <div className="mt-0.5 text-xs text-zinc-400">Kode BOQ: {row.kodeBoq}</div>}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </SummaryGroup>

                {/* 4. Metode Pembayaran */}
                <SummaryGroup title="4. Metode Pembayaran">
                  <SummaryItem label="Metode Pembayaran" value={form.payment_method === "Bank Transfer" ? "Transfer Bank" : form.payment_method === "Cash" ? "Tunai" : form.payment_method} />
                  <SummaryItem label="Bank Grup" value={form.bank_group} />
                  <SummaryItem label="Nama Pemilik Rekening" value={form.bank_account_name} />
                  <SummaryItem label="Nomor Rekening Bank" value={form.bank_account_number} />
                  <SummaryItem label="Nama Bank (otomatis)" value={namaBankAuto} />
                </SummaryGroup>

                {/* 5. Dokumen */}
                <div>
                  <div className="mb-2 border-b border-jne-border/50 pb-1.5 text-xs font-bold uppercase tracking-wide text-jne-navy">5. Dokumen</div>
                  {(() => {
                    const attached = visibleDocs.filter((t) => getDoc(t).file);
                    const boqAttached = boqRows.filter(({ row }) => row.docFile);
                    if (attached.length === 0 && boqAttached.length === 0)
                      return <p className="text-sm text-zinc-400">Belum ada dokumen dilampirkan.</p>;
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
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={goBack}
              disabled={step === 1}
              className="rounded-lg border border-jne-border px-5 py-2.5 text-sm font-semibold text-jne-navy transition-all duration-200 hover:bg-zinc-50 disabled:opacity-40"
            >
              ← Kembali
            </button>
            {step < 6 ? (
              <button
                type="button"
                onClick={goNext}
                className="rounded-lg bg-jne-navy px-6 py-2.5 text-sm font-bold text-white shadow-sm transition-all duration-200 hover:bg-jne-navy-light hover:shadow"
              >
                Lanjut →
              </button>
            ) : (
              <button
                type="button"
                onClick={submit}
                disabled={submitting || loading}
                className="rounded-lg bg-jne-red px-6 py-2.5 text-sm font-bold text-white shadow-sm transition-all duration-200 hover:bg-jne-red-dark hover:shadow disabled:opacity-50"
              >
                {submitting ? "Mengirim…" : "Kirim Pendaftaran"}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// Dropdown dengan kotak pencarian (combobox) tanpa dependensi eksternal.
function SearchableSelect({
  options,
  selected,
  displayLabel,
  onSelect,
  placeholder,
  disabled,
  loading,
  allowOther,
}: {
  options: { value: string; label: string }[];
  selected: string;
  displayLabel?: string;
  onSelect: (value: string) => void;
  placeholder: string;
  disabled?: boolean;
  loading?: boolean;
  allowOther?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  // Label yang ditampilkan: pakai displayLabel bila ada, atau ambil dari opsi terpilih.
  const shown = displayLabel || options.find((o) => o.value === selected)?.label || "";
  // Kotak pencarian hanya muncul untuk daftar yang cukup panjang.
  const showSearch = options.length > 6;

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;
    return base.slice(0, 200);
  }, [options, query]);

  const pick = (v: string) => {
    onSelect(v);
    setOpen(false);
    setQuery("");
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((o) => !o)}
        className={`${inputCls} flex items-center justify-between text-left disabled:cursor-not-allowed disabled:bg-jne-bg disabled:text-zinc-400`}
      >
        <span className={`truncate ${shown ? "text-zinc-900" : "text-zinc-400"}`}>
          {loading ? "Memuat…" : shown || placeholder}
        </span>
        <svg className="ml-2 h-4 w-4 shrink-0 text-zinc-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {open && !disabled && (
        <div className="absolute z-20 mt-1 w-full rounded-xl border border-jne-border bg-white shadow-lg overflow-hidden">
          {showSearch && (
            <div className="p-2">
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari…"
                className="w-full rounded-md border border-jne-border px-2 py-1.5 text-sm text-zinc-900 focus:border-jne-red focus:outline-none focus:ring-1 focus:ring-jne-red/30"
              />
            </div>
          )}
          <ul className="max-h-56 overflow-auto py-1 text-sm">
            {filtered.length === 0 && <li className="px-3 py-2 text-zinc-400">Tidak ditemukan</li>}
            {filtered.map((o) => (
              <li key={o.value}>
                <button
                  type="button"
                  onClick={() => pick(o.value)}
                  className={`block w-full px-3 py-1.5 text-left transition-colors hover:bg-jne-navy/5 ${o.value === selected ? "bg-jne-red/5 font-semibold text-jne-red" : "text-zinc-700"
                    }`}
                >
                  {o.label}
                </button>
              </li>
            ))}
            {allowOther && (
              <li className="border-t border-zinc-100">
                <button type="button" onClick={() => pick(OTHER)} className="block w-full px-3 py-1.5 text-left font-medium text-jne-red hover:bg-red-50">
                  Lainnya… (ketik manual)
                </button>
              </li>
            )}
          </ul>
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
