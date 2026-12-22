"use client";

// Detail satu registrasi milik supplier.
//
// Datanya ditampilkan HANYA SEKALI. Satu baris field bisa berperan tiga macam,
// tergantung keadaan:
//
//	biasa     — hanya menampilkan nilainya
//	terbuka   — kolom isian muncul langsung di baris itu (ditolak reviewer,
//	            atau permintaan ubahnya sudah disetujui Procurement)
//	mode ubah — muncul kotak centang untuk memilih data yang ingin diajukan
//
// Sebelumnya panel perbaikan dan formulir pengajuan punya daftar fieldnya
// sendiri-sendiri, jadi supplier membaca data yang sama sampai tiga kali dan
// harus mencocokkan mana yang mana. Sekarang semuanya menempel pada barisnya.
//
// Yang menentukan sebuah kolom boleh diisi adalah daftar `unlocked` dari server,
// bukan status keputusan reviewer — menyimpan perbaikan tidak lagi membuat
// kolomnya menghilang.

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import {
  EditRequest,
  FieldBlock,
  FieldRef,
  FieldReview,
  FieldRule,
  RegistrationStatus,
  UNLOCK_LABEL,
  type FixDocNeed,
  PphReference,
  SpecialProvision,
  UnlockReason,
  Vendor,
  VendorDocument,
} from "@/lib/types";
import { clearVendorSession, hasVendorSession, vendorFetch, vendorJson } from "@/lib/vendorAuth";
import { vendorFileUrl } from "@/lib/documents";
import DocumentPreview from "@/components/DocumentPreview";
import FilePicker from "@/components/FilePicker";
import { FieldValue, FieldWarning } from "@/components/FieldValue";
import ConfirmDialog from "@/components/ConfirmDialog";
import { useLeaveGuard } from "@/components/useLeaveGuard";
import { serverLabel, useI18n } from "@/lib/i18n";
import { optionalDocsFor } from "@/lib/optionalDocs";
import LanguageToggle from "@/components/LanguageToggle";
import DocMetaFields, { DocMeta, docMetaError, docMetaForSend, docMetaOf } from "@/components/DocMetaFields";
import RegistrationTimeline from "../../RegistrationTimeline";
import EditRequestTracker, { EditTrack } from "../../EditRequestTracker";
import { AddressEditor, FieldEditor, fixInputCls, useFieldRules, validateValue } from "@/components/FieldEditor";
import { ADDRESS_REGION_COLUMNS, addressRegionRole, rowKeyOf } from "@/lib/fieldColumns";
import { ProvisionEditor, TaxObjectEditor, useTaxReference } from "@/components/TaxObjectEditor";
import { kodeBoqApplies } from "@/lib/taxObjects";
import { countryName } from "@/lib/countries";
import {
  ADDRESS_KEYS,
  columnsOf,
  changedProposals,
  withPairedBankCode,
  currentValue,
  fixKeysOf,
  groupKeyOf,
  isNewDocKey,
  isNewRowKey,
  newRowComplete,
  NEW_ROW_MARKER,
  NEW_ROW_GROUP,
  NEW_ROW_LABEL,
  NewRowKind,
  groupTitle,
  reviewKeyOfFix,
} from "./fieldKeys";

/** Dokumen yang diwajibkan usulan (vendor.DocNeed). */
interface DocNeed {
  doc_type: string;
  /** "" = dokumen vendor; "bank.<id>" / "bank.baru<N>" = milik satu rekening. */
  owner: string;
  /** Baris dokumen lama yang harus diganti berkasnya; 0 = dokumen baru. */
  replace_document_id: number;
  bank_label: string;
  /** Key perbaikan dalam usulan yang melahirkan kebutuhan ini. */
  because?: string[];
  /** Aturan tanggal menurut data SESUDAH perubahan (objek pajak baru). */
  valid_from_required?: boolean;
  valid_to_required?: boolean;
}

const needId = (n: DocNeed) => `${n.doc_type}|${n.owner}`;

interface DetailResponse {
  vendor: Vendor;
  fields: FieldRef[];
  reviews: FieldReview[];
  unlocked: Record<string, UnlockReason>;
  /** Kolom yang ikut dibuka → nama kolom ditolak yang menyebabkannya. */
  dependent_of?: Record<string, string>;
  /** Berkas yang wajib diunggah karena perbaikan yang sudah disimpan. */
  fix_doc_needs?: FixDocNeed[];
  all_open: boolean;
  touched: Record<string, boolean>;
  editable: boolean;
  blocks: FieldBlock[];
  open_request: EditRequest | null;
  can_request: boolean;
  // Permintaan ubah data terakhir yang sudah diputuskan — langkah kelima
  // linimasa. Nama tim penentu dan angka kemajuan per tim sengaja TIDAK ada di
  // sini: keduanya cara JNE bekerja di dalam, bukan janji kepada suppliernya.
  last_change_status?: EditRequest["status"];
  last_change_at?: string;
  /** Permintaan ubah data terakhir, untuk EditRequestTracker. */
  edit_track?: EditTrack | null;
}

export default function VendorRegistrationDetailPage() {
  const { t, tf } = useI18n();
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params?.id;

  const [data, setData] = useState<DetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [token, setToken] = useState("");

  // Perbaikan data
  const [edits, setEdits] = useState<Record<string, string>>({});
  /**
   * Berkas pengganti yang sudah DIPILIH tetapi belum terkirim, dikunci
   * "document.<id>" (atau stagedKeyOfNeed untuk berkas baru).
   *
   * Dulu memilih berkas belum mengirim apa-apa: supplier harus menekan tombol
   * "Ganti Dokumen" lagi, dan tombol itu langsung mengganti berkas di server,
   * terpisah dari Simpan / Kirim Ulang (uji 2026-12: "rancu"). Sekarang berkas
   * yang dipilih ikut terkirim bersama perbaikan lain saat Simpan atau Kirim.
   */
  const [staged, setStaged] = useState<Record<string, StagedDoc>>({});
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);

  // Pengajuan perubahan
  const [selecting, setSelecting] = useState(false);
  /**
   * Data yang akan DITAMBAHKAN, belum ada di server.
   *
   * Disimpan terpisah dari `picked` karena ia bukan menunjuk baris yang sudah
   * ada melainkan membuat barunya. Isinya tetap masuk `proposals` seperti data
   * lain, jadi sisa halaman tidak perlu tahu bedanya.
   */
  const [draftRows, setDraftRows] = useState<{ key: string; kind: NewRowKind }[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  /**
   * Data yang supplier BENAR-BENAR klik, bukan yang ikut karena cluster-nya.
   *
   * Mencentang Nama sesuai NPWP ikut menarik empat kolom Identitas Pajak
   * lainnya, dan alamat menarik enam. Sebelumnya kesebelasnya langsung
   * tergambar sebagai kotak isian, dan layar yang muncul setelah satu klik
   * adalah sebelas kotak kosong — supplier kehilangan jejak mana yang tadi ia
   * maksud. Sekarang anggota cluster tetap ikut dan tetap terlihat isinya,
   * tetapi menunggu dibuka satu per satu.
   */
  const [openedFields, setOpenedFields] = useState<string[]>([]);
  // Nilai usulan, dikunci pada key perbaikan (vendor.city, contact.7.phone, …).
  const [proposals, setProposals] = useState<Record<string, string>>({});
  // Berkas pengganti untuk field dokumen, dikunci pada key dokumennya.
  const [files, setFiles] = useState<Record<string, File>>({});
  // Nomor & masa berlaku tiap berkas yang dilampirkan, dikunci sama dengan files.
  const [docMetas, setDocMetas] = useState<Record<string, DocMeta>>({});
  // Alasan per cluster: kunci = id blok, atau key data bila berdiri sendiri.
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [requesting, setRequesting] = useState(false);
  const [confirmRequest, setConfirmRequest] = useState(false);

  // Negaranya ikut: tiga kolom pajak berganti nama untuk supplier luar negeri
  // (TIN, bukan NPWP), dan pesan kesalahan di form perbaikan harus menyebutnya
  // sama seperti formulir registrasi.
  const { ruleFor } = useFieldRules(data?.vendor?.country);
  // Daftar objek pajak & Sertifikat Khusus dimuat sekali di sini, lalu dibagi
  // ke setiap kartu objek pajak — satu registrasi bisa punya belasan.
  const { refs: taxRefs, provisions: taxProvisions } = useTaxReference();

  useEffect(() => {
    // Hanya penanda "sudah masuk"; tautan dokumen membawa sesinya lewat cookie.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setToken(hasVendorSession() ? "session" : "");
  }, []);

  /**
   * Memuat ulang detail registrasi.
   *
   * keepEdits = isian perbaikan yang BELUM disimpan dibiarkan. Dulu setiap muat
   * ulang mengosongkannya — termasuk muat ulang sesudah supplier mengganti
   * berkas dokumen. Akibatnya (catatan UAT 2026-11-11): supplier memperbaiki
   * beberapa kolom, lalu mengganti dokumen yang ditolak, dan seluruh
   * perbaikannya kembali ke nilai lama yang salah "seperti ter-refresh".
   */
  const load = useCallback((keepEdits?: boolean) => {
    if (!id) return;
    setLoading(true);
    vendorJson<DetailResponse>(`/api/vendor/registrations/${id}`)
      .then((d) => {
        setData(d);
        // Muat ulang di latar (keepEdits) TIDAK menghapus pesan kesalahan:
        // ia dipanggil justru setelah simpan / kirim gagal, dan pesan itulah
        // satu-satunya penjelasan bagi supplier (uji 2026-12-22).
        if (keepEdits !== true) {
          setEdits({});
          setStaged({});
          setError("");
        }
      })
      .catch((e: Error) => {
        if (e.message === "SESSION_EXPIRED") {
          clearVendorSession();
          router.replace("/supplier/login");
          return;
        }
        setError(e.message);
      })
      .finally(() => setLoading(false));
  }, [id, router]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => load(), [load]);

  // ?ubah=1 datang dari tombol "Ajukan Perubahan" di portal supplier.
  // Dibaca dari window, bukan useSearchParams, supaya halaman ini tidak perlu
  // dibungkus Suspense hanya untuk satu query string.
  const canRequest = data?.can_request ?? false;
  useEffect(() => {
    const openSelection = () => {
      if (!canRequest) return;
      if (new URLSearchParams(window.location.search).get("ubah") === "1") {
        setSelecting(true);
      }
    };
    openSelection();
  }, [canRequest]);

  const reviewByKey = useMemo(() => {
    const m: Record<string, FieldReview> = {};
    (data?.reviews ?? []).forEach((r) => (m[r.field_key] = r));
    return m;
  }, [data]);

  /**
   * Kunci field yang sedang diajukan perubahannya dan belum diputuskan.
   *
   * Diturunkan dari permintaan terbuka yang sudah ikut di respons, bukan
   * diminta terpisah: dua sumber untuk hal yang sama akan berbeda tepat ketika
   * keputusan baru saja masuk.
   */
  const pendingEditKeys = useMemo(() => {
    if (data?.open_request?.status !== "pending") return new Set<string>();
    return new Set((data.open_request.fields ?? []).map((f) => f.field_key));
  }, [data]);

  /**
   * Dokumen yang menjadi wajib karena usulan yang sedang disusun.
   *
   * Dihitung server (vendor.DocNeedsForChange) — Non-PKP → PKP, objek pajak
   * atau Sertifikat Khusus yang mewajibkan dokumen, rekening baru, nomor
   * rekening yang diganti — supaya slot unggahnya muncul saat usulan diketik,
   * dengan aturan yang sama persis dengan yang memeriksanya saat dikirim.
   *
   * `seen` menjaga key slot tetap: nomornya diberikan sekali per kebutuhan dan
   * tidak bergeser ketika kebutuhan lain datang atau pergi, sehingga berkas
   * yang sudah dilampirkan tetap menempel pada slotnya.
   */
  const [needs, setNeeds] = useState<{ list: DocNeed[]; seen: string[] }>({ list: [], seen: [] });
  const usulanKey = useMemo(() => {
    if (!data?.vendor || !selecting) return "";
    const fields: Record<string, string> = {};
    changedProposals(data.vendor, proposals, {}, data.blocks ?? []).forEach((p) => {
      if (!p.key.startsWith("document.")) fields[p.key] = p.new_value;
    });
    return Object.keys(fields).length ? JSON.stringify(fields) : "";
  }, [data, proposals, selecting]);
  useEffect(() => {
    if (!id || !usulanKey) return;
    let alive = true;
    const timer = setTimeout(() => {
      vendorJson<DocNeed[]>(`/api/vendor/registrations/${id}/edit-requests/doc-needs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fields: JSON.parse(usulanKey) }),
      })
        .then((list) => {
          if (!alive || !Array.isArray(list)) return;
          setNeeds((s) => ({
            list,
            seen: [...s.seen, ...list.map(needId).filter((x) => !s.seen.includes(x))],
          }));
        })
        .catch(() => {
          /* server tetap memeriksa saat permintaan dikirim */
        });
    }, 400);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [id, usulanKey]);
  // Tanpa usulan tidak ada yang diwajibkan — jawaban lama tidak dipakai lagi.
  const activeNeeds = useMemo(() => (usulanKey ? needs.list : []), [usulanKey, needs.list]);

  /**
   * Slot dokumen yang belum pernah diunggah.
   *
   *   opsional — ditawarkan; supplier mencentangnya bila mau
   *   wajib    — muncul karena usulan perubahan menjadikannya wajib (lihat
   *              activeNeeds). Ikut tercentang dengan sendirinya dan tidak bisa
   *              dilepas; tanpa berkasnya permintaan tidak bisa dikirim.
   *
   * Slot opsional dinomori lebih dulu dan hanya bergantung pada data
   * tersimpan; slot wajib memakai nomor dari 100 ke atas (lihat `seen`).
   */
  const docSlots = useMemo(() => {
    if (!data?.vendor) return [];
    const v = data.vendor;
    const sudahAda = new Set((v.documents ?? []).map((d) => d.doc_type.toLowerCase()));
    const opsional = optionalDocsFor({
      country: v.country,
      recordType: v.record_type,
      pkpStatus: v.pkp_status,
      anyBadan: (v.mappings ?? []).some((m) => m.tax_category === "Badan"),
    }).filter((t) => !sudahAda.has(t.toLowerCase()));

    const wajib = activeNeeds.filter((n) => !n.replace_document_id);
    return [
      ...opsional
        .filter((t) => !wajib.some((n) => !n.owner && n.doc_type === t))
        .map((t, i) => ({ key: `document.${NEW_ROW_MARKER}${i + 1}`, jenis: t, owner: "", label: t, wajib: false })),
      ...wajib.map((n) => ({
        key: `document.${NEW_ROW_MARKER}${100 + needs.seen.indexOf(needId(n))}`,
        jenis: n.doc_type,
        owner: n.owner,
        label: n.owner ? `${n.doc_type} — ${n.bank_label || t("Rekening baru")}` : n.doc_type,
        wajib: true,
      })),
    ];
  }, [data, activeNeeds, needs.seen, t]);

  const mandatoryDocKeys = useMemo(
    () => [
      ...docSlots.filter((d) => d.wajib).map((d) => d.key),
      // Dokumen lama yang harus diganti berkasnya (buku rekening milik
      // rekening yang nomornya diganti).
      ...activeNeeds
        .filter((n) => n.replace_document_id)
        .map((n) => `document.${n.replace_document_id}`)
        .filter((k) => data?.fields.some((f) => f.key === k)),
    ],
    [docSlots, activeNeeds, data]
  );

  // Yang dianggap dipilih: centang supplier ditambah slot dokumen wajib.
  const pickedAll = useMemo(
    () => [...picked, ...mandatoryDocKeys.filter((k) => !picked.includes(k))],
    [picked, mandatoryDocKeys]
  );

  // Isian dan berkas yang belum terkirim hilang bila halaman ditinggalkan atau
  // dimuat ulang. Dulu tanpa peringatan apa pun — terutama berkas yang sudah
  // dipilih, karena sekarang berkas baru terkirim saat Simpan / Kirim
  // (uji 2026-12-22).
  const belumTerkirim =
    Object.keys(edits).length > 0 ||
    Object.keys(staged).length > 0 ||
    (selecting && (Object.keys(proposals).length > 0 || Object.keys(files).length > 0));
  const leaveGuard = useLeaveGuard(belumTerkirim);

  const groups = useMemo(() => {
    const g: { name: string; fields: FieldRef[] }[] = [];
    placeDocsUnderData(data?.fields ?? [], data?.vendor.documents ?? []).forEach((f) => {
      const last = g[g.length - 1];
      if (last && last.name === f.group) last.fields.push(f);
      else g.push({ name: f.group, fields: [f] });
    });

    // Dokumen opsional yang belum pernah diunggah.
    //
    // Tidak ada barisnya di database — memang tidak pernah dibuat — jadi ia
    // tidak akan muncul dari daftar field mana pun. Tanpa slot ini, dokumen
    // yang dilewati saat mendaftar tidak punya jalan untuk dilampirkan
    // belakangan sama sekali.
    docSlots.forEach((slot) => {
      const ref: FieldRef = {
        key: slot.key,
        group: "Dokumen",
        scope: "identity",
        label: slot.label,
        value: "",
        empty: true,
      };
      const target = g.find((x) => x.name.startsWith("Dokumen"));
      if (target) target.fields.push(ref);
      else g.push({ name: ref.group, fields: [ref] });
    });

    // Data yang sedang disusun supplier ikut masuk kelompoknya, sebagai field
    // biasa. Dengan begitu ia memakai perender, editor, dan kotak alasan yang
    // sama persis — tidak ada layar kedua yang harus dijaga tetap seiring.
    draftRows.forEach((d) => {
      const ref: FieldRef = {
        key: d.key,
        group: NEW_ROW_GROUP[d.kind],
        // Scope-nya mengikuti tim pemilik datanya: kontak diperiksa
        // Procurement (identity), rekening diperiksa Treasury (bank).
        scope: d.kind === "bank" ? "bank" : "identity",
        label: NEW_ROW_LABEL[d.kind],
        value: "",
        empty: true,
      };
      const target = g.find((x) => x.name === ref.group);
      if (target) target.fields.push(ref);
      else g.push({ name: ref.group, fields: [ref] });
    });
    return g;
  }, [data, draftRows, docSlots]);

  /**
   * Menambahkan satu data baru, sekaligus mencentangnya.
   *
   * Langsung tercentang karena tidak ada gunanya menambah baris lalu meminta
   * supplier mencentangnya sendiri — ia baru saja menyatakan niatnya lewat
   * tombol Tambah.
   */
  const addDraftRow = (kind: NewRowKind) => {
    // Nomornya diturunkan dari yang sudah ada, bukan dari jam.
    //
    // Selain karena React melarang nilai tak murni saat render, nomor urut
    // membuat key bisa dibaca manusia — "contact.baru2" jauh lebih berguna di
    // pesan kesalahan dan riwayat daripada cap waktu base-36.
    const nomor =
      draftRows.reduce((maks, d) => {
        const n = Number(d.key.split(".")[1]?.slice(NEW_ROW_MARKER.length));
        return Number.isFinite(n) && n > maks ? n : maks;
      }, 0) + 1;

    const key = `${kind}.${NEW_ROW_MARKER}${nomor}`;
    setDraftRows((s) => [...s, { key, kind }]);
    setPicked((s) => [...s, key]);
    // Alamat baru dimulai di Indonesia, sama seperti kartu alamat di formulir:
    // pemilih wilayah bertingkatnya langsung bisa dipakai.
    if (kind === "address") setProposals((s) => ({ ...s, [`${key}.country`]: "ID" }));
  };

  /** Jenis data yang bisa ditambahkan pada sebuah kelompok, bila ada. */
  const addableKind = (group: string): NewRowKind | undefined =>
    group === NEW_ROW_GROUP.contact
      ? "contact"
      : group === NEW_ROW_GROUP.bank
        ? "bank"
        : group === NEW_ROW_GROUP.address
          ? "address"
          : undefined;

  /** Membuang data baru beserta seluruh isian dan alasannya. */
  const removeDraftRow = (key: string) => {
    setDraftRows((s) => s.filter((d) => d.key !== key));
    setPicked((s) => s.filter((k) => k !== key));
    setProposals((s) => {
      const next = { ...s };
      Object.keys(next).forEach((k) => {
        if (k.startsWith(key + ".")) delete next[k];
      });
      return next;
    });
    setReasons((s) => {
      const next = { ...s };
      delete next[key];
      return next;
    });
  };

  const blockOf = useCallback(
    (key: string) => data?.blocks?.find((b) => b.fields.includes(key)),
    [data]
  );

  const setEdit = (fixKey: string, value: string) =>
    setEdits((s) => (canWrite(fixKey) ? { ...s, [fixKey]: value } : s));

  // "Sudah sesuai" = kirim nilai yang sekarang apa adanya. Server menghitungnya
  // sebagai peninjauan, bukan sebagai perubahan.
  const confirmField = (reviewKey: string) => {
    if (!data) return;
    const terbuka = data.unlocked ?? {};
    const next: Record<string, string> = {};
    // Hanya kolom yang benar-benar terbuka. Verifikator boleh menolak satu
    // kolom saja (bank.4.bank_account_number); menyalin seluruh kolom baris
    // membuat server menolak penyimpanan dengan "Data ini tidak sedang
    // terbuka untuk diubah" — dan Kirim Ulang ikut gagal (uji 2026-12-22).
    fixKeysOf(reviewKey)
      .filter((fk) => Boolean(terbuka[fk]) || Boolean(terbuka[rowKeyOf(fk)]))
      .forEach((fk) => {
      next[fk] = edits[fk] ?? currentValue(data.vendor, fk);
    });
    setEdits((s) => ({ ...s, ...next }));
  };

  /**
   * Mengunggah berkas yang sudah dipilih (staged), satu per satu.
   *
   * Dipanggil SESUDAH isian disimpan: berkas yang dituntut karena data diubah
   * baru sah bila diunggah setelah perubahannya tercatat (fixdocs.go). Isian
   * nomor & tanggal seluruh berkas diperiksa lebih dulu, supaya satu isian yang
   * kurang tidak membuat separuh berkas terkirim dan separuh tertinggal.
   */
  const stagedError = () => {
    for (const s of Object.values(staged)) {
      const salah = docMetaError(s.meta, s.docType, t, s.dari, s.sampai);
      if (salah) return `${t(s.docType)}: ${salah}`;
      // Sama dengan NpwpCardMismatch di server, supaya ketahuan sebelum
      // apa pun terkirim.
      const npwpNow = edits["vendor.npwp_16"] ?? data?.vendor?.npwp_16;
      if (s.docType === "NPWP" && !npwpCocok(s.meta.doc_number, npwpNow, data?.vendor?.country)) {
        return tf("NPWP: nomor kartu ({a}) tidak sama dengan NPWP 16 Digit ({b}).", {
          a: s.meta.doc_number.trim(),
          b: (npwpNow ?? "").trim(),
        });
      }
    }
    return "";
  };
  const uploadStaged = async (): Promise<number> => {
    const daftar = Object.entries(staged);
    for (const [key, s] of daftar) {
      const kirim = docMetaForSend(s.meta, s.docType, s.dari, s.sampai);
      const fd = new FormData();
      fd.append("doc_type", s.docType);
      fd.append("doc_number", kirim.doc_number.trim());
      fd.append("valid_from", kirim.valid_from);
      fd.append("valid_to", kirim.valid_to);
      if (s.documentId) fd.append("replace_document_id", String(s.documentId));
      else if (s.bankAccountId) fd.append("bank_account_id", String(s.bankAccountId));
      fd.append("file", s.file);
      const res = await vendorFetch(`/api/vendors/${id}/documents`, { method: "POST", body: fd });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`${t(s.docType)}: ${d.error || t("Gagal mengunggah dokumen")}`);
      setStaged((cur) => {
        if (cur[key] !== s) return cur;
        const next = { ...cur };
        delete next[key];
        return next;
      });
    }
    return daftar.length;
  };

  const saveFixes = async () => {
    if (Object.keys(edits).length === 0 && Object.keys(staged).length === 0) return;
    // Isian berkas diperiksa SEBELUM apa pun terkirim, supaya tidak ada
    // perbaikan yang tersimpan separuh.
    const salahBerkas = stagedError();
    if (salahBerkas) {
      setError(salahBerkas);
      return;
    }
    setSaving(true);
    setError("");
    // Pesan simpanan sebelumnya tidak boleh tertinggal di samping hasil
    // simpanan ini (uji 2026-12-22).
    setNotice("");
    // Yang dikirim dicatat: isian yang diketik SELAMA penyimpanan berjalan
    // bukan bagian dari kiriman ini dan tidak boleh ikut terhapus.
    const terkirim = { ...edits };
    let pesan = "";
    try {
      if (Object.keys(terkirim).length > 0) {
        const res = await vendorJson<{ message?: string }>(`/api/vendor/registrations/${id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fields: withPairedBankCode(terkirim) }),
        });
        pesan = res.message ?? t("Perubahan tersimpan dan masih bisa Anda ubah lagi.");
        setEdits((cur) => {
          const sisa: Record<string, string> = {};
          Object.entries(cur).forEach(([k, val]) => {
            if (terkirim[k] !== val) sisa[k] = val;
          });
          return sisa;
        });
      }
      const berkas = await uploadStaged();
      if (berkas > 0) {
        pesan = [pesan, tf("{n} berkas terunggah.", { n: berkas })].filter(Boolean).join(" ");
      }
      setNotice(pesan);
      load(true);
    } catch (e) {
      // Isian yang sudah tersimpan sebelum berkasnya gagal tetap disebut.
      setNotice(pesan);
      setError(e instanceof Error ? e.message : t("Gagal menyimpan perubahan"));
      load(true);
    } finally {
      setSaving(false);
    }
  };

  // "Berkas lama sudah sesuai": tidak mengunggah ulang, tetapi dicatat dan
  // terlihat verifikator (fixdocs_rejected.go). Hanya untuk berkas yang
  // dituntut karena penolakan, bukan karena datanya diubah.
  const confirmDoc = async (documentId: number) => {
    setError("");
    try {
      const res = await vendorJson<{ message?: string }>(
        `/api/vendor/registrations/${id}/documents/${documentId}/confirm`,
        { method: "POST" }
      );
      setNotice(res.message ?? t("Dicatat: berkas lama dinyatakan sudah sesuai."));
      setStaged((cur) => {
        const next = { ...cur };
        delete next[`document.${documentId}`];
        return next;
      });
      load(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Gagal menyimpan"));
    }
  };

  const submitAgain = async () => {
    const pending = Object.keys(edits).length + Object.keys(staged).length;
    setConfirmSubmit(false);
    const salahBerkas = stagedError();
    if (salahBerkas) {
      setError(salahBerkas);
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      if (Object.keys(edits).length > 0) {
        await vendorJson(`/api/vendor/registrations/${id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fields: withPairedBankCode(edits) }),
        });
        // Sudah tersimpan: bila pengirimannya ditolak, isian ini tidak boleh
        // tampil lagi sebagai "belum disimpan".
        setEdits({});
      }
      // Berkas yang dipilih ikut terkirim di sini — tidak ada lagi tombol
      // unggah tersendiri yang harus ditekan lebih dulu.
      await uploadStaged();
      const result = await vendorJson<{ message?: string }>(
        `/api/vendor/registrations/${id}/submit`,
        { method: "POST" }
      );
      setNotice(
        result.message ??
          t("Registrasi berhasil dikirim. Anda akan menerima email setelah verifikasi selesai.")
      );
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Gagal mengirim registrasi"));
      // Perubahan yang sempat disimpan bisa melahirkan berkas wajib baru —
      // muat ulang supaya panelnya muncul.
      if (pending > 0) load(true);
    } finally {
      setSubmitting(false);
    }
  };

  // Isi permintaan yang benar-benar dikirim.
  //
  // Slot dokumen baru membawa jenisnya sebagai nilai — itu yang menentukan
  // baris apa yang dibuat server. Berkas pada slot yang tidak lagi dipilih
  // (mis. usulan PKP dibatalkan sehingga SPPKP tidak wajib lagi) tidak ikut.
  const requestParts = () => {
    const props = { ...proposals };
    const fs: Record<string, File> = {};
    const owners: Record<string, string> = {};
    Object.entries(files).forEach(([k, f]) => {
      if (!isNewDocKey(k) || pickedAll.includes(k)) fs[k] = f;
    });
    docSlots.forEach((d) => {
      if (!pickedAll.includes(d.key)) return;
      props[d.key] = d.jenis;
      // Buku rekening rekening baru menunjuk rekeningnya (bank.baru1).
      if (d.owner) owners[d.key] = d.owner;
    });
    return { props, fs, owners };
  };

  // Jenis dan aturan tanggal berkas berkey key: dokumen lama, atau slot
  // dokumen baru. Aturan tanggal dari kebutuhan yang dihitung server — objek
  // pajak baru bisa mewajibkan masa berlaku yang belum dituntut data sekarang.
  const docInfo = (key: string) => {
    const lama = data?.vendor.documents?.find((d) => `document.${d.id}` === key);
    const slot = docSlots.find((d) => d.key === key);
    const need = activeNeeds.find((n) =>
      n.replace_document_id
        ? `document.${n.replace_document_id}` === key
        : Boolean(slot?.wajib) && slot?.jenis === n.doc_type && slot?.owner === n.owner
    );
    return {
      jenis: lama?.doc_type ?? slot?.jenis ?? "",
      lama,
      dari: Boolean(need?.valid_from_required || lama?.valid_from_required),
      sampai: Boolean(need?.valid_to_required || lama?.valid_to_required),
    };
  };
  // Dokumen lama: isian tersimpannya diisikan lebih dulu.
  const metaFor = (key: string) => docMetas[key] ?? docMetaOf(docInfo(key).lama);
  const metaErrorFor = (key: string) => {
    const i = docInfo(key);
    return docMetaError(metaFor(key), i.jenis, t, i.dari, i.sampai);
  };
  const setDocMeta = (key: string, m: DocMeta) => setDocMetas((s) => ({ ...s, [key]: m }));

  // Permintaan dikirim sebagai multipart: usulan teks dan berkas pengganti
  // berangkat bersama, jadi Procurement melihat isi perubahannya sejak awal.
  const submitRequest = async () => {
    if (!data) return;
    setConfirmRequest(false);
    setRequesting(true);
    setError("");
    try {
      const { props, fs, owners } = requestParts();
      const fd = new FormData();
      fd.append(
        "payload",
        JSON.stringify({
          fields: changedProposals(data.vendor, props, fs, data.blocks ?? [], reasons, owners),
        })
      );
      Object.entries(fs).forEach(([key, file]) => {
        fd.append(`file.${key}`, file);
        const i = docInfo(key);
        fd.append(`meta.${key}`, JSON.stringify(docMetaForSend(metaFor(key), i.jenis, i.dari, i.sampai)));
      });

      const res = await vendorFetch(`/api/vendor/registrations/${id}/edit-requests`, {
        method: "POST",
        body: fd,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || t("Gagal mengirim permintaan"));

      setNotice(body.message ?? t("Permintaan terkirim."));
      setSelecting(false);
      setPicked([]);
      setProposals({});
      setFiles({});
      setDocMetas({});
      setReasons({});
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Gagal mengirim permintaan"));
    } finally {
      setRequesting(false);
    }
  };

  if (loading && !data) return <CenterMessage text={t("Memuat…")} />;
  if (!data) return <CenterMessage text={error || t("Registrasi tidak ditemukan")} showBack />;

  const v = data.vendor;
  const status = (v.status ?? "submitted") as RegistrationStatus;
  const unlocked = data.unlocked ?? {};
  const touched = data.touched ?? {};
  const openCount = Object.keys(unlocked).length;

  const isReady = (key: string) =>
    touched[key] === true || fixKeysOf(key).some((fk) => fk in edits) || Boolean(staged[key]);
  // Per data juga: kolom-kolom yang ditolak pada satu rekening = satu data.
  const pendingReview = new Set(
    Object.keys(unlocked)
      .filter((k) => !isReady(k))
      .map((k) => reviewKeyOfFix(k) || k),
  ).size;
  // Berkas yang masih ditunggu: perbaikan yang mengubah isi sebuah berkas
  // (Status PKP, nomor NPWP, rekening) tidak bisa dikirim tanpa berkas barunya.
  const fixDocs = data.fix_doc_needs ?? [];
  // Berkas yang sudah dipilih dihitung terpenuhi: ia ikut terkirim saat Kirim.
  const pendingDocs = fixDocs.filter((n) => !n.done && !staged[stagedKeyOfNeed(n)]).length;
  // Dihitung per DATA, bukan per kolom: "Tandai sudah sesuai" pada satu
  // rekening menyalin semua kolomnya, tetapi bagi supplier itu satu perubahan
  // (uji 2026-12-22). Berkas yang dipilih dihitung satu-satu.
  const unsaved =
    new Set(Object.keys(edits).map((k) => reviewKeyOfFix(k) || k)).size + Object.keys(staged).length;
  const needOfDoc = (key: string) => fixDocs.find((n) => n.document_id && `document.${n.document_id}` === key);
  const stage = (key: string, s: StagedDoc | null) =>
    setStaged((cur) => {
      const next = { ...cur };
      if (s) next[key] = s;
      else delete next[key];
      return next;
    });
  const dependentOf = data.dependent_of ?? {};
  const canSend = data.editable && pendingReview === 0 && pendingDocs === 0;

  /**
   * Alasan sebuah baris terbuka — entah barisnya sendiri, entah satu kolom
   * di dalamnya.
   *
   * Sejak verifikator boleh menolak satu rekening sambil menyebut bahwa yang
   * salah hanya nomornya, isi `unlocked` bisa berbentuk bank.4 MAUPUN
   * bank.4.bank_account_number. Kartu rekening tetap satu baris di layar, jadi
   * ia harus mengenali keduanya — tanpa ini kartunya terkunci rapat dan
   * supplier tidak punya satu kolom pun untuk diperbaiki.
   */
  //
  // Bila kolomnya terbuka karena alasan berbeda — kota DITOLAK, kecamatannya
  // IKUT DIISI ULANG — yang mewakili kartunya adalah yang paling mendesak.
  const reasonFor = (rowKey: string): UnlockReason | undefined => {
    if (unlocked[rowKey]) return unlocked[rowKey];
    const prefix = rowKey + ".";
    const found = Object.keys(unlocked)
      .filter((k) => k.startsWith(prefix))
      .map((k) => unlocked[k]);
    return (["rejected", "requested", "dependent", "block"] as UnlockReason[]).find((r) => found.includes(r));
  };

  // Field yang akan ikut terbuka karena satu blok dengan yang dipilih.
  const extraByBlock = (data.blocks ?? []).flatMap((b) =>
    b.fields.some((f) => pickedAll.includes(f))
      ? b.fields.filter((f) => !pickedAll.includes(f) && data.fields.some((x) => x.key === f))
      : []
  );
  // Berkas yang WAJIB ikut usulan ini, dengan baris dokumen tujuannya.
  const wajibDocs = activeNeeds.map((n) => ({
    nama: n.bank_label ? `${n.doc_type} — ${n.bank_label}` : n.doc_type,
    baris: n.replace_document_id
      ? `document.${n.replace_document_id}`
      : docSlots.find((d) => d.wajib && d.jenis === n.doc_type && d.owner === n.owner)?.key ?? "",
    sebab: (n.because ?? []).map((k) => reviewKeyOfFix(k) || k),
  }));
  // Berkas yang wajib karena data ini diubah — peringatannya dipasang di
  // data itu sendiri, bukan hanya di baris dokumen jauh di bawah.
  const wajibKarena = (fieldKey: string) => wajibDocs.filter((d) => d.sebab.includes(fieldKey));
  const keBaris = (key: string) =>
    document.getElementById(`baris-${key}`)?.scrollIntoView({ behavior: "smooth", block: "start" });

  // Field alamat diedit lewat satu pemilih bertingkat. Pemimpinnya adalah field
  // alamat pertama yang benar-benar ada di daftar DAN sedang terbuka — data lama
  // bisa saja belum punya kecamatan/kelurahan, jadi tidak boleh diasumsikan
  // Provinsi selalu hadir.
  // Berlaku untuk kedua mode: perbaikan (field terbuka) maupun pengajuan
  // (baris tercentang). Tanpa ini, provinsi dan kota jatuh ke kotak teks polos
  // saat mengajukan perubahan — persis kekeliruan yang mau dihindari.
  /**
   * Boleh ditulis atau tidak — satu jawaban untuk seluruh halaman.
   *
   * Ini menutup lubang yang membuat "tolak satu kolom" berujung menolak
   * penyimpanan: editor alamat bertingkat menulis provinsi, kota, kecamatan,
   * dan kelurahan sekaligus, sehingga kiriman memuat tiga kolom yang tidak
   * pernah dibuka dan server menolaknya. Sekarang setiap penulisan disaring
   * lebih dulu, apa pun editor yang memanggilnya.
   *
   * Pencocokannya memakai key review (contact.7), bukan key perbaikan
   * (contact.7.phone) — persis seperti CanEditField di server.
   */
  const canWrite = (fixKey: string) => {
    const review = reviewKeyOfFix(fixKey) || fixKey;
    if (selecting) return pickedAll.includes(review);
    // Kolomnya sendiri diperiksa LEBIH DULU, barisnya belakangan.
    //
    // Verifikator boleh menolak satu rekening sambil menyebut bahwa yang salah
    // hanya nomornya; yang dibuka lalu berbentuk bank.4.bank_account_number,
    // bukan bank.4. Tanpa pemeriksaan pertama ini, key sekolom tidak pernah
    // cocok dengan apa pun dan supplier tidak diberi satu kolom pun untuk
    // diperbaiki — persis kebalikan dari yang dimaksud.
    //
    // Pemeriksaan kedua tetap ada karena penolakan tanpa menyebut kolom masih
    // sah, dan artinya memang seluruh baris.
    return Boolean(unlocked[fixKey]) || Boolean(unlocked[review]);
  };

  const addressActive = (k: string) => Boolean(unlocked[k]) || (selecting && pickedAll.includes(k));

  const addressLead = ADDRESS_KEYS.find(
    (k) => addressActive(k) && data.fields.some((f) => f.key === k)
  );

  // Mencentang satu data ikut membuka anggota bloknya: mengubah kota tanpa
  // meninjau kecamatan dan kode posnya akan membuat alamatnya tidak konsisten,
  // dan kali ini tidak ada kesempatan memperbaikinya setelah disetujui.
  const togglePick = (key: string) => {
    const block = blockOf(key);

    // Satu blok menarik dua hal: kolom-kolom yang saling bergantung, DAN
    // dokumen pendukungnya — supaya berkasnya mudah ikut diganti bila memang
    // berubah. Ikut tercentang bukan berarti wajib diunggah.
    //
    // Dokumen yang PUNYA pemilik hanya ikut bila pemiliknya memang data ini.
    // Tanpa syarat itu, mengubah rekening #1 akan menyeret buku rekening #2
    // dan #3 — ketiganya berjenis sama dan namanya cuma dibedakan keterangan
    // rekeningnya.
    const supporting = (f: FieldRef) => {
      if (!f.key.startsWith("document.") || !block?.required_doc) return false;
      if (!f.label.startsWith(block.required_doc)) return false;
      return f.owner_key ? f.owner_key === key : true;
    };

    // Data yang diklik SELALU ikut, dan disebut lebih dulu.
    //
    // Sebelumnya keluarga disusun hanya dari anggota blok, jadi blok yang tidak
    // punya daftar field — rekening, yang mengklaim key lewat awalan "bank." —
    // menghasilkan keluarga tanpa data yang barusan diklik. Mencentang sebuah
    // rekening malah hanya memilih buku rekeningnya.
    const family = Array.from(
      new Set([
        key,
        ...(block?.fields ?? []).filter((f) => data.fields.some((x) => x.key === f)),
        ...data.fields.filter(supporting).map((f) => f.key),
      ])
    );

    // Slot dokumen membawa jenisnya sebagai nilai usulan: itulah satu-satunya
    // penentu baris apa yang dibuat server nanti.
    if (isNewDocKey(key)) {
      const jenis = docSlots.find((d) => d.key === key)?.jenis ?? "";
      setProposals((s) => (picked.includes(key) ? s : { ...s, [key]: jenis }));
    }

    setPicked((s) => {
      const on = s.includes(key);
      return on ? s.filter((k) => !family.includes(k)) : [...s, ...family.filter((f) => !s.includes(f))];
    });
    // Yang terbuka sejak awal hanya data yang diklik. Slot dokumen ikut:
    // mencentangnya memang berarti "saya mau melampirkan berkas sekarang",
    // jadi kotak unggahnya tidak perlu diklik dua kali.
    setOpenedFields((s) =>
      picked.includes(key)
        ? s.filter((k) => !family.includes(k))
        : [...s, ...(s.includes(key) ? [] : [key])]
    );
    if (block) {
      // Melepas centang membuang usulan yang sempat diketik untuk blok itu.
      setProposals((s) => {
        if (!picked.includes(key)) return s;
        const next = { ...s };
        family.forEach((f) => delete next[f]);
        return next;
      });
    }
  };

  /**
   * Membuka satu anggota cluster untuk diisi.
   *
   * Keempat kolom wilayah dibuka bersama: ketiganya digambar satu pemilih
   * bertingkat, jadi membuka "Kota/Kabupaten" sendirian tidak menghasilkan
   * kontrol apa pun — pemiliknya ada di baris pemimpin.
   */
  const openField = (key: string) =>
    setOpenedFields((s) => {
      const tambah = ADDRESS_KEYS.includes(key) ? ADDRESS_KEYS : [key];
      return [...s, ...tambah.filter((k) => !s.includes(k))];
    });

  /**
   * Anggota TERAKHIR sebuah cluster menurut urutan tampil — di bawahnyalah
   * kotak alasan dipasang.
   *
   * Dihitung dari urutan daftar, bukan dari urutan mencentang: kalau memakai
   * urutan centang, kotak alasan akan melompat-lompat setiap kali supplier
   * mencentang satu data lagi.
   */
  const isClusterTail = (fields: FieldRef[], f: FieldRef) => {
    if (!pickedAll.includes(f.key)) return false;
    const gk = groupKeyOf(f.key, data.blocks ?? []);
    const anggota = fields.filter(
      (x) => pickedAll.includes(x.key) && groupKeyOf(x.key, data.blocks ?? []) === gk
    );
    return anggota[anggota.length - 1]?.key === f.key;
  };

  const setProposal = (fixKey: string, value: string) =>
    setProposals((s) => (canWrite(fixKey) ? { ...s, [fixKey]: value } : s));

  const setFile = (key: string, file: File | null) =>
    setFiles((s) => {
      const next = { ...s };
      if (file) next[key] = file;
      else delete next[key];
      return next;
    });

  // Usulan yang benar-benar berbeda dari isi sekarang.
  const request = requestParts();
  const pendingChanges = changedProposals(v, request.props, request.fs, data.blocks ?? [], reasons);
  // Cluster yang benar-benar berubah — hanya itu yang perlu dijelaskan.
  const activeGroups = Array.from(
    new Set(pendingChanges.map((p) => groupKeyOf(p.key, data.blocks ?? [])))
  );
  const missingReasons = activeGroups.filter((g) => !(reasons[g] ?? "").trim());

  // Data baru yang kolom wajibnya belum lengkap.
  //
  // Diperiksa di sini, bukan dibiarkan ditolak server: supplier yang menekan
  // Ajukan lalu menerima pesan "Nomor Handphone 1 wajib diisi" harus mencari
  // sendiri baris mana yang dimaksud, di antara beberapa data baru sekaligus.
  const incompleteDrafts = draftRows.filter((d) => !newRowComplete(d.key, proposals));

  // Slot dokumen yang dicentang tetapi berkasnya belum dilampirkan. Tanpa
  // berkas, dokumen baru tidak ada isinya sama sekali; dokumen lama yang
  // diwajibkan perubahan (buku rekening rekening yang diganti) harus berganti.
  const docsWithoutFile = pickedAll.filter(
    (k) => (isNewDocKey(k) || mandatoryDocKeys.includes(k)) && !files[k]
  );
  // Berkas terlampir yang nomor/masa berlakunya belum lengkap.
  const metaErrors = Object.keys(request.fs).map(metaErrorFor).filter(Boolean);

  const setReason = (group: string, value: string) =>
    setReasons((s) => ({ ...s, [group]: value }));

  /** Anggota satu cluster yang isinya benar-benar berubah. */
  const changedInGroup = (group: string) =>
    pendingChanges.filter((p) => groupKeyOf(p.key, data.blocks ?? []) === group);

  return (
    <div className="min-h-screen bg-jne-bg pb-32">
      <header className="sticky top-0 z-50 bg-white shadow-sm">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Image src="/jne-logo.svg" alt="JNE Express" width={120} height={44} priority className="h-9 w-auto shrink-0 sm:h-11" />
            <div className="hidden h-8 w-px bg-jne-border sm:block" />
            <div className="hidden sm:block">
              <h1 className="text-sm font-bold text-jne-navy">{v.vendor_name}</h1>
              <p className="font-mono text-[11px] text-zinc-400">{v.registration_no}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <LanguageToggle />
            <Link
              href="/supplier"
              className="rounded-lg border border-jne-border px-4 py-2 text-sm font-semibold text-jne-navy hover:bg-jne-bg"
            >
              {t("← Portal Supplier")}
            </Link>
          </div>
        </div>
        <div className="jne-accent-line" />
      </header>

      <main className="mx-auto mt-6 max-w-4xl px-4">
        {/* Ringkasan status */}
        <div className="mb-5 rounded-2xl border border-jne-border bg-white p-5 shadow-sm">
          {/* Linimasa, bukan lencana status. Halaman ini dibuka justru saat
              supplier ingin tahu "sudah sampai mana", dan satu kata tidak
              menjawab itu. */}
          {/* Perjalanan permintaan ubah data punya kartunya sendiri
              (EditRequestTracker di bawah), jadi linimasa ini hanya
              registrasinya. */}
          <RegistrationTimeline vendor={{ ...v, rejected_count: openCount }} />

          <p className="mt-4 border-t border-jne-border/60 pt-3 text-sm leading-relaxed text-zinc-600">
            {selecting &&
              t("Mode ajukan perubahan. Data yang bisa diubah punya kotak centang di sebelah kirinya; ikuti tiga langkah di bilah bawah.")}
            {!selecting && status === "approved" && openCount === 0 && !data.open_request &&
              t("Semua data Anda sudah diverifikasi dan disetujui. Bila ada yang perlu diperbarui, ajukan permintaan perubahan.")}
            {!selecting && status === "submitted" &&
              t("Registrasi Anda sedang diverifikasi. Anda akan menerima email begitu proses selesai.")}
            {!selecting && status === "rejected" &&
              tf("Ada {n} data yang perlu Anda periksa. Kolom isiannya ada langsung di baris datanya.", { n: openCount })}
            {!selecting && status === "draft" &&
              t("Registrasi ini belum dikirim. Lengkapi data lalu kirim untuk diverifikasi.")}
          </p>

        </div>

        {data.edit_track && !selecting && (
          <EditRequestTracker track={data.edit_track} vendorStatus={status} approvedAt={v.reviewed_at} />
        )}

        {notice && (
          <div className="mb-4 rounded-xl border border-success-200 bg-success-50 px-4 py-3 text-sm font-medium text-success-800">
            {notice}
          </div>
        )}
        {error && (
          <div
            ref={(el) => {
              // Tombol Simpan / Kirim ada di bar bawah, sedangkan pesan ini di
              // atas halaman — tanpa digulir, supplier hanya melihat tombolnya
              // "tidak bereaksi".
              if (el && el.dataset.pesan !== error) {
                el.dataset.pesan = error;
                el.scrollIntoView({ behavior: "smooth", block: "center" });
              }
            }}
            role="alert"
            className="mb-4 rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm font-medium text-jne-red"
          >
            {error}
          </div>
        )}

        {/* Berkas yang wajib diunggah ulang karena perbaikan: data yang
            tercetak di berkasnya DIUBAH supplier atau DITOLAK verifikator.
            Dihitung server (fixdocs.go, fixdocs_rejected.go): Status PKP →
            SPPKP / Surat Keterangan Non PKP, nama/nomor/alamat NPWP → kartu
            NPWP, rekening → buku rekening, objek pajak → dokumen objek
            pajaknya.

            Panel ini hanya RINGKASAN. Berkas yang sudah ada diunggah ulang di
            barisnya sendiri, tepat di bawah data yang memuatnya — supplier
            tidak perlu bolak-balik menggulir. Hanya berkas yang belum pernah
            ada (mis. SPPKP saat menjadi PKP) diunggah di sini. */}
        {!selecting && fixDocs.length > 0 && (
          <section id="berkas-wajib" className="mb-4 overflow-hidden rounded-2xl border border-warning-300 bg-white shadow-sm">
            <h2 className="border-b border-warning-200 bg-warning-50 px-5 py-2.5 text-[11px] font-bold uppercase tracking-wide text-warning-900">
              {t("Berkas yang wajib diunggah ulang")}
            </h2>
            <p className="px-5 pt-3 text-xs leading-relaxed text-zinc-600">
              {t("Data di bawah ini tercetak di berkasnya, jadi berkasnya wajib diunggah ulang — juga bila isinya sama. Tanpa itu registrasi tidak bisa dikirim ulang.")}
            </p>
            <ul className="divide-y divide-jne-border/50">
              {fixDocs.map((n) => (
                <li key={`${n.doc_type}|${n.document_id}|${n.bank_account_id ?? ""}`} className="px-5 py-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-jne-navy">
                      {t(n.doc_type)}
                      {n.bank_label ? ` — ${n.bank_label}` : ""}
                    </p>
                    <NeedBadge need={n} staged={Boolean(staged[stagedKeyOfNeed(n)])} />
                  </div>
                  <p className="mt-0.5 text-[11px] text-zinc-500">
                    <NeedReason need={n} />
                  </p>
                  {!n.done && n.document_id > 0 && (
                    <button
                      type="button"
                      onClick={() => keBaris(`document.${n.document_id}`)}
                      className="mt-1.5 text-[11px] font-semibold text-jne-navy underline-offset-2 hover:underline"
                    >
                      {t("Unggah di baris dokumennya ↓")}
                    </button>
                  )}
                  {!n.done && !n.document_id && (
                    <div className="mt-2">
                      <StagedDocPicker
                        docType={n.doc_type}
                        bankAccountId={n.bank_account_id}
                        fromRequired={n.valid_from_required}
                        toRequired={n.valid_to_required}
                        value={staged[stagedKeyOfNeed(n)]}
                        onChange={(s) => stage(stagedKeyOfNeed(n), s)}
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Satu-satunya daftar data */}
        {groups.map((g) => (
          <section key={g.name} className="mb-4 overflow-hidden rounded-2xl border border-jne-border bg-white shadow-sm">
            <h2 className="border-b border-jne-border bg-jne-bg/60 px-5 py-2.5 text-[11px] font-bold uppercase tracking-wide text-jne-navy/70">
              {t(g.name)}
            </h2>
            <ul className="divide-y divide-jne-border/50">
              {g.fields.map((f) => (
                <Fragment key={f.key}>
                <FieldRow
                  vendor={v}
                  field={f}
                  review={reviewByKey[f.key]}
                  pendingEdit={pendingEditKeys.has(f.key)}
                  reason={reasonFor(f.key)}
                  dependentOf={dependentOf}
                  block={blockOf(f.key)}
                  ready={isReady(f.key)}
                  selecting={selecting}
                  picked={pickedAll.includes(f.key)}
                  mandatoryDoc={mandatoryDocKeys.includes(f.key)}
                  willOpen={extraByBlock.includes(f.key)}
                  addressRole={
                    ADDRESS_KEYS.includes(f.key) && addressLead
                      ? f.key === addressLead
                        ? "lead"
                        : "follower"
                      : undefined
                  }
                  token={token}
                  edits={edits}
                  proposals={proposals}
                  files={files}
                  ruleFor={ruleFor}
                  onEdit={setEdit}
                  onProposal={setProposal}
                  canWrite={canWrite}
                  onFile={setFile}
                  docMeta={metaFor}
                  docMetaRule={docInfo}
                  docMetaError={metaErrorFor}
                  onDocMeta={setDocMeta}
                  onConfirm={confirmField}
                  onTogglePick={togglePick}
                  onRemoveDraft={removeDraftRow}
                  need={selecting ? undefined : needOfDoc(f.key)}
                  stagedDoc={staged[f.key]}
                  onStage={(s) => stage(f.key, s)}
                  onConfirmDoc={confirmDoc}
                  opened={openedFields.includes(f.key)}
                  onOpenField={openField}
                  taxRefs={taxRefs}
                  taxProvisions={taxProvisions}
                />
                {selecting && wajibKarena(f.key).length > 0 && (
                  <li className="bg-info-50/60 px-5 pb-3.5">
                    <div className="rounded-lg border border-warning-300 bg-warning-50 px-3 py-2.5 text-[12px] leading-relaxed text-warning-900">
                      <p className="font-bold">
                        {tf("Perubahan ini wajib disertai unggah ulang {docs}.", {
                          docs: wajibKarena(f.key).map((d) => t(d.nama)).join(", "),
                        })}
                      </p>
                      <p className="mt-0.5">
                        {t("Unggah berkas terbarunya di baris dokumen yang ditandai Wajib — juga bila berkasnya sama. Tanpa itu permintaan tidak bisa diajukan.")}
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {wajibKarena(f.key)
                          .filter((d) => d.baris)
                          .map((d) => (
                            <button
                              key={d.baris}
                              type="button"
                              onClick={() => keBaris(d.baris)}
                              className="rounded-md border border-warning-400 bg-white px-2 py-1 text-[11px] font-semibold text-warning-900 transition hover:bg-warning-100"
                            >
                              {tf("Ke baris {doc}", { doc: t(d.nama) })} ↓
                            </button>
                          ))}
                      </div>
                    </div>
                  </li>
                )}
                {/* Alasan cluster berdiri sendiri SETELAH anggota terakhirnya,
                    bukan menempel di kartu data pertama.
                    Menempel membuatnya terbaca sebagai "alasan untuk data ini"
                    padahal ia menjelaskan seluruh cluster — dan letaknya ikut
                    berpindah setiap kali supplier mencentang data lain lebih
                    dulu. */}
                {selecting && isClusterTail(g.fields, f) && (
                  <li className="bg-jne-bg/40 px-5 py-3.5">
                    <ClusterReason
                      title={groupTitle(f.key, data.blocks ?? [], f.label)}
                      groupKey={groupKeyOf(f.key, data.blocks ?? [])}
                      value={reasons[groupKeyOf(f.key, data.blocks ?? [])] ?? ""}
                      changed={changedInGroup(groupKeyOf(f.key, data.blocks ?? [])).length}
                      size={
                        pickedAll.filter(
                          (k) => groupKeyOf(k, data.blocks ?? []) === groupKeyOf(f.key, data.blocks ?? [])
                        ).length
                      }
                      onChange={setReason}
                    />
                  </li>
                )}
                </Fragment>
              ))}
            </ul>

            {/* Tombol tambah hanya muncul saat mengajukan perubahan, di kaki
                kelompok yang memang bisa bertambah. Kontak dan rekening boleh;
                objek pajak tidak, karena ia mewajibkan surat per objek dan
                terikat kategori pajak vendor. */}
            {selecting && addableKind(g.name) && (
              <div className="border-t border-jne-border/50 px-5 py-3">
                <button
                  type="button"
                  onClick={() => addDraftRow(addableKind(g.name) as NewRowKind)}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-jne-navy/20 py-2.5 text-sm font-semibold text-jne-navy transition-all duration-200 hover:border-jne-navy/40 hover:bg-jne-navy/5"
                >
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14" />
                  </svg>
                  {t(
                    addableKind(g.name) === "bank"
                      ? "Tambah Rekening"
                      : addableKind(g.name) === "address"
                        ? "Tambah Alamat"
                        : "Tambah Kontak"
                  )}
                </button>
              </div>
            )}
          </section>
        ))}
      </main>

      {/* ================= Bilah aksi ================= */}
      {selecting ? (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-jne-border bg-white/95 p-4 shadow-lg backdrop-blur">
          <div className="mx-auto max-w-4xl">
            {/* Tiga langkah, bukan satu paragraf.
                Sebelumnya seluruh cara kerja pengajuan dijejalkan ke satu blok
                teks, dan keadaannya diringkas jadi satu kalimat prosa. Yang
                dicari orang di bilah ini bukan penjelasan melainkan jawaban
                atas "apa lagi yang kurang" — jadi itu yang ditampilkan, dengan
                langkah yang belum selesai disorot. */}
            <ol className="mb-2.5 flex flex-wrap items-stretch gap-1.5">
              <StepChip
                n={1}
                label={t("Pilih data")}
                value={tf("{n} dipilih", { n: pickedAll.length })}
                done={pickedAll.length > 0}
                active={pickedAll.length === 0}
                hint={t("Centang kotak di kiri data yang ingin diubah.")}
              />
              <StepChip
                n={2}
                label={t("Isi nilai baru")}
                value={
                  incompleteDrafts.length > 0
                    ? tf("{n} data baru belum lengkap", { n: incompleteDrafts.length })
                    : tf("{n} berubah", { n: pendingChanges.length })
                }
                done={pendingChanges.length > 0 && incompleteDrafts.length === 0}
                active={pickedAll.length > 0 && (pendingChanges.length === 0 || incompleteDrafts.length > 0)}
                hint={t("Kotak isian muncul di baris yang dicentang; anggota cluster lain tekan Ubah data ini.")}
              />
              <StepChip
                n={3}
                label={t("Tulis alasan")}
                value={tf("{done}/{total} data", {
                  done: activeGroups.length - missingReasons.length,
                  total: activeGroups.length,
                })}
                done={activeGroups.length > 0 && missingReasons.length === 0}
                active={pendingChanges.length > 0 && missingReasons.length > 0}
                hint={t("Satu alasan per cluster, di bawah anggota terakhirnya.")}
              />
            </ol>

            {wajibDocs.length > 0 && (
              <p className="mb-2 rounded-lg border border-warning-200 bg-warning-50 px-3 py-2 text-[11px] leading-relaxed text-warning-900">
                {tf("Wajib unggah ulang: {docs}. Unggah berkas terbarunya di baris dokumen yang ditandai Wajib — juga bila berkasnya sama. Tanpa itu permintaan tidak bisa diajukan.", {
                  docs: wajibDocs.map((d) => t(d.nama)).join(", "),
                })}
              </p>
            )}

            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <p className="min-w-0 flex-1 text-[11px] leading-relaxed text-zinc-600">
                {t("Perubahan belum berlaku sampai disetujui — data yang sekarang tetap dipakai selama menunggu.")}
              </p>
              <div className="flex shrink-0 gap-2">
                <button
                  onClick={() => {
                    setSelecting(false);
                    setPicked([]);
                    setDraftRows([]);
                    setProposals({});
                    setFiles({});
                    setDocMetas({});
                    setReasons({});
                  }}
                  className="rounded-lg border border-jne-border px-4 py-2.5 text-sm font-semibold text-jne-navy hover:bg-jne-bg"
                >
                  {t("Batal")}
                </button>
                <button
                  onClick={() => setConfirmRequest(true)}
                  disabled={
                    pendingChanges.length === 0 ||
                    missingReasons.length > 0 ||
                    incompleteDrafts.length > 0 ||
                    docsWithoutFile.length > 0 ||
                    metaErrors.length > 0 ||
                    requesting
                  }
                  title={
                    docsWithoutFile.length > 0
                      ? t("Ada dokumen baru yang berkasnya belum dilampirkan")
                      : metaErrors.length > 0
                      ? metaErrors[0]
                      : incompleteDrafts.length > 0
                      ? t("Masih ada data baru yang kolom wajibnya belum lengkap")
                      : pickedAll.length === 0
                      ? t("Centang dulu data yang ingin diubah")
                      : pendingChanges.length === 0
                        ? t("Belum ada isi yang berbeda dari data sekarang")
                        : missingReasons.length > 0
                          ? t("Masih ada cluster yang belum diberi alasan")
                          : ""
                  }
                  className="rounded-lg bg-jne-red px-5 py-2.5 text-sm font-bold text-white hover:bg-jne-red-dark disabled:opacity-50"
                >
                  {requesting
                    ? t("Mengirim…")
                    : pendingChanges.length === 0
                      ? t("Ajukan Perubahan")
                      : tf("Ajukan {n} Perubahan", { n: pendingChanges.length })}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : data.editable ? (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-jne-border bg-white/95 p-4 shadow-lg backdrop-blur">
          <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-end gap-2">
            <p className="mr-auto min-w-0 flex-1 text-xs text-zinc-500">
              {/* Semua yang masih tersisa disebut sekaligus: dulu "belum
                  diperiksa" menutupi "belum disimpan", jadi berkas yang sudah
                  dipilih tidak terlihat menunggu Simpan (uji 2026-12-22). */}
              {[
                pendingReview > 0 ? tf("{n} data belum diperiksa", { n: pendingReview }) : "",
                pendingDocs > 0 ? tf("{n} berkas wajib belum diunggah", { n: pendingDocs }) : "",
                unsaved > 0 ? tf("{n} perubahan belum disimpan", { n: unsaved }) : "",
              ]
                .filter(Boolean)
                .join(" · ") || t("Semua data sudah diperiksa")}
            </p>
            <button
              onClick={saveFixes}
              disabled={saving || unsaved === 0}
              className="rounded-lg border border-jne-border px-4 py-2.5 text-sm font-semibold text-jne-navy hover:bg-jne-bg disabled:opacity-50"
            >
              {saving ? t("Menyimpan…") : t("Simpan Perubahan")}
            </button>
            <button
              onClick={() => (unsaved > 0 ? setConfirmSubmit(true) : submitAgain())}
              disabled={submitting || !canSend}
              title={
                canSend
                  ? ""
                  : pendingReview === 0 && pendingDocs > 0
                    ? t("Unggah dulu berkas wajib karena perubahan")
                    : t("Periksa dulu seluruh data yang terbuka")
              }
              className="rounded-lg bg-jne-red px-5 py-2.5 text-sm font-bold text-white hover:bg-jne-red-dark disabled:opacity-50"
            >
              {submitting ? t("Mengirim…") : status === "draft" ? t("Kirim untuk Verifikasi") : t("Kirim Ulang Registrasi")}
            </button>
          </div>
        </div>
      ) : data.can_request ? (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-jne-border bg-white/95 p-4 shadow-lg backdrop-blur">
          <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-end gap-3">
            <p className="mr-auto text-xs leading-relaxed text-zinc-500">
              {t("Data yang sudah disetujui tidak bisa diubah langsung — tim JNE yang memutuskan.")}
            </p>
            <button
              onClick={() => setSelecting(true)}
              className="rounded-lg border border-jne-navy/30 px-5 py-2.5 text-sm font-bold text-jne-navy hover:bg-jne-navy/5"
            >
              {t("Pilih Data yang Ingin Diubah")}
            </button>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={leaveGuard.pendingHref !== null}
        tone="danger"
        title={t("Tinggalkan halaman ini?")}
        description={t("Ada isian atau berkas yang belum disimpan. Bila halaman ini ditinggalkan, semuanya hilang dan harus diisi ulang.")}
        confirmLabel={t("Tinggalkan")}
        cancelLabel={t("Tetap di sini")}
        onConfirm={leaveGuard.leave}
        onCancel={leaveGuard.stay}
      />

      <ConfirmDialog
        open={confirmSubmit}
        title={status === "draft" ? t("Kirim untuk verifikasi?") : t("Kirim ulang registrasi?")}
        description={
          tf("Ada {n} perubahan yang belum disimpan. Perubahan itu akan disimpan lebih dulu, lalu registrasi Anda dikirim ke tim JNE untuk diverifikasi.", { n: unsaved })
        }
        highlight={t("Setelah dikirim, data tidak bisa diubah lagi sampai ada hasil verifikasi.")}
        confirmLabel={t("Simpan & Kirim")}
        cancelLabel={t("Periksa Lagi")}
        busy={submitting}
        onConfirm={submitAgain}
        onCancel={() => setConfirmSubmit(false)}
      />

      <ConfirmDialog
        open={confirmRequest}
        title={t("Kirim permintaan perubahan?")}
        description={
          tf("{n} perubahan dalam {groups} cluster akan diajukan ke tim JNE, lengkap dengan isi baru dan alasan masing-masing.", {
            n: pendingChanges.length,
            groups: activeGroups.length,
          })
        }
        highlight={t("Data Anda yang sekarang tetap berlaku sampai permintaannya disetujui. Setelah disetujui, perubahannya langsung diterapkan lalu diverifikasi ulang.")}
        confirmLabel={t("Kirim Permintaan")}
        cancelLabel={t("Periksa Lagi")}
        busy={requesting}
        onConfirm={submitRequest}
        onCancel={() => setConfirmRequest(false)}
      />
    </div>
  );
}

function CenterMessage({ text, showBack }: { text: string; showBack?: boolean }) {
  const { t } = useI18n();
  return (
    <div className="flex min-h-screen items-center justify-center bg-jne-bg px-4">
      <div className="rounded-2xl border border-jne-border bg-white p-6 text-center shadow-sm sm:p-8">
        <p className="text-sm text-zinc-500">{text}</p>
        {showBack && (
          <Link href="/supplier" className="mt-4 inline-block text-sm font-semibold text-jne-red hover:underline">
            {t("← Kembali ke Portal Supplier")}
          </Link>
        )}
      </div>
    </div>
  );
}

// ================= Satu baris data =================

/**
 * Satu langkah pada bilah pengajuan perubahan.
 *
 * Tiga keadaan, tiga tampilan: selesai (hijau, bercentang), sedang dikerjakan
 * (merah, dengan petunjuk apa yang harus dilakukan), dan belum giliran (abu).
 * Petunjuknya hanya muncul pada langkah yang sedang aktif — kalau ketiganya
 * menjelaskan diri sekaligus, kembalilah ia menjadi paragraf yang tadi
 * digantikan.
 */
function StepChip({
  n,
  label,
  value,
  done,
  active,
  hint,
}: {
  n: number;
  label: string;
  value: string;
  done: boolean;
  active: boolean;
  hint: string;
}) {
  const tone = done
    ? "border-success-200 bg-success-50 text-success-900"
    : active
      ? "border-jne-red/30 bg-danger-50 text-jne-navy"
      : "border-jne-border bg-white text-zinc-400";

  return (
    <li className={`flex min-w-0 flex-1 basis-40 items-start gap-2 rounded-lg border px-2.5 py-1.5 ${tone}`}>
      <span
        className={`mt-px flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
          done ? "bg-success-600 text-white" : active ? "bg-jne-red text-white" : "bg-zinc-200 text-zinc-500"
        }`}
        aria-hidden
      >
        {done ? "✓" : n}
      </span>
      <span className="min-w-0">
        <span className="block text-[11px] font-bold leading-tight">{label}</span>
        <span className="block text-[11px] leading-tight opacity-80">{value}</span>
        {active && <span className="mt-0.5 block text-[10px] leading-snug opacity-70">{hint}</span>}
      </span>
    </li>
  );
}

/**
 * Alasan satu cluster: satu kotak untuk seluruh data yang saling bergantung.
 *
 * Berdiri sendiri di bawah anggota terakhirnya, bukan di dalam kartu salah satu
 * data. Ia menjelaskan peristiwanya — "kantor pindah" — bukan menjelaskan satu
 * kolom, dan letaknya tidak boleh ikut berpindah hanya karena supplier
 * mencentang data lain lebih dulu.
 */
function ClusterReason({
  title,
  groupKey,
  value,
  changed,
  size,
  onChange,
}: {
  title: string;
  groupKey: string;
  value: string;
  /** Berapa anggota cluster yang benar-benar berubah, dan berapa yang tercentang. */
  changed: number;
  size: number;
  onChange: (group: string, value: string) => void;
}) {
  const { t, tf } = useI18n();
  const terisi = value.trim().length > 0;
  // Data baru ditanyai "kenapa ditambahkan", bukan "kenapa diubah" — tidak ada
  // isi lama yang diubah, dan pertanyaan yang salah membuat orang bingung
  // harus menjawab apa.
  const tambah = isNewRowKey(groupKey);
  const tanya = !tambah
    ? t("Kenapa data ini perlu diubah?")
    : groupKey.startsWith("document.")
      ? t("Kenapa dokumen ini ditambahkan?")
      : t("Kenapa data ini perlu ditambahkan?");
  const contoh = !tambah
    ? t("mis. Kantor pindah sejak 1 Oktober 2026")
    : groupKey.startsWith("document.")
      ? t("mis. Melengkapi dokumen yang belum pernah diunggah")
      : groupKey.startsWith("bank.")
        ? t("mis. Pembayaran dipindah ke rekening baru")
        : t("mis. Ada PIC penagihan baru");

  return (
    <div
      className={`rounded-lg border p-3 ${
        terisi ? "border-success-200 bg-success-50/50" : "border-jne-red/30 bg-danger-50/50"
      }`}
    >
      <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
        <span className="rounded-full bg-jne-navy px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
          {t("Cluster")}
        </span>
        <span className="text-[11px] font-bold text-jne-navy">{t(title)}</span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
            terisi ? "bg-success-100 text-success-800" : "bg-danger-100 text-jne-red"
          }`}
        >
          {terisi ? t("Alasan terisi") : t("Alasan wajib")}
        </span>
      </div>

      {size > 1 && (
        <p className="mb-2 text-[11px] leading-relaxed text-zinc-600">
          {tf("{changed} dari {size} data di cluster ini berubah.", { changed, size })}{" "}
          {t("Yang isinya Anda biarkan sama tidak ikut diajukan.")}
        </p>
      )}

      <label className="block">
        <span className="mb-1 block text-[11px] font-semibold text-jne-navy">
          {tanya} <span className="text-jne-red">*</span>
        </span>
        <input
          className={fixInputCls}
          value={value}
          maxLength={500}
          onChange={(e) => onChange(groupKey, e.target.value)}
          placeholder={contoh}
        />
      </label>
    </div>
  );
}

function FieldRow({
  vendor,
  field,
  review,
  reason,
  dependentOf,
  block,
  ready,
  selecting,
  picked,
  mandatoryDoc,
  willOpen,
  addressRole,
  token,
  edits,
  proposals,
  files,
  ruleFor,
  onEdit,
  onProposal,
  canWrite,
  onFile,
  docMeta,
  docMetaRule,
  docMetaError: metaErrorOf,
  onDocMeta,
  onConfirm,
  onTogglePick,
  onRemoveDraft,
  need,
  stagedDoc,
  onStage,
  onConfirmDoc,
  pendingEdit,
  opened,
  onOpenField,
  taxRefs,
  taxProvisions,
}: {
  vendor: Vendor;
  field: FieldRef;
  review?: FieldReview;
  /** Terisi bila field ini sedang terbuka untuk diedit. */
  reason?: UnlockReason;
  /** Kolom yang ikut dibuka → nama kolom ditolak yang menyebabkannya. */
  dependentOf: Record<string, string>;
  block?: FieldBlock;
  ready: boolean;
  selecting: boolean;
  picked: boolean;
  /**
   * true = slot dokumen yang menjadi wajib karena usulan perubahan (mis.
   * Non-PKP → PKP mewajibkan SPPKP). Selalu terpilih dan tidak bisa dilepas.
   */
  mandatoryDoc: boolean;
  /** true = akan ikut terbuka karena satu blok dengan yang dipilih. */
  willOpen: boolean;
  /** lead = merender pemilih wilayah; follower = ikut diatur pemilih itu. */
  addressRole?: "lead" | "follower";
  token: string;
  edits: Record<string, string>;
  /** Nilai usulan saat mode pengajuan; terpisah dari edits agar tidak tercampur. */
  proposals: Record<string, string>;
  files: Record<string, File>;
  /** Cluster tempat data ini bernaung: id blok, atau key-nya sendiri. */
  ruleFor: (fixKey: string) => FieldRule | undefined;
  onEdit: (fixKey: string, value: string) => void;
  onProposal: (fixKey: string, value: string) => void;
  /** Tingkat wilayah mana yang boleh diubah — lihat canWrite di halaman. */
  canWrite: (fixKey: string) => boolean;
  onFile: (key: string, file: File | null) => void;
  /** Nomor & masa berlaku berkas yang dilampirkan untuk key ini. */
  docMeta: (key: string) => DocMeta;
  docMetaRule: (key: string) => { jenis: string; dari: boolean; sampai: boolean };
  docMetaError: (key: string) => string;
  onDocMeta: (key: string, m: DocMeta) => void;
  onConfirm: (reviewKey: string) => void;
  onTogglePick: (reviewKey: string) => void;
  /** Membuang data baru yang sedang disusun; tidak berlaku untuk data lama. */
  onRemoveDraft: (key: string) => void;
  /** Dokumen: berkas ini wajib diunggah ulang karena perbaikan (diubah / ditolak). */
  need?: FixDocNeed;
  /** Dokumen: berkas pengganti yang sudah dipilih, terkirim saat Simpan / Kirim. */
  stagedDoc?: StagedDoc;
  onStage: (s: StagedDoc | null) => void;
  onConfirmDoc: (documentId: number) => Promise<void>;
  /** true bila data ini sedang diajukan perubahannya dan belum diputuskan. */
  pendingEdit: boolean;
  /** true = supplier sudah meminta data ini dibuka untuk diisi. */
  opened: boolean;
  onOpenField: (key: string) => void;
  /** Daftar referensi pajak; hanya dipakai kartu objek pajak. */
  taxRefs: PphReference[];
  taxProvisions: SpecialProvision[];
}) {
  const { t, tf } = useI18n();
  const rejected = review?.status === "rejected";
  const approved = review?.status === "approved";
  const isDocument = field.key.startsWith("document.");
  // Dua bentuk data baru, dengan perilaku berbeda:
  //
  //   slot dokumen — selalu tampil sebagai tawaran, dicentang seperti data
  //                  lain, dan hilang sendiri kalau tidak dipilih
  //   data baru    — dibuat lewat tombol Tambah, jadi sudah pasti diinginkan;
  //                  ia tidak butuh centang, tetapi butuh tombol batal
  const isNewDoc = isNewDocKey(field.key);
  const isDraft = isNewRowKey(field.key) && !isNewDoc;
  // Kolom-kolom yang membentuk baris ini: kontak punya enam, rekening lima,
  // sisanya nol (satu nilai tunggal). Lihat columnsOf di fieldKeys.
  const columns = columnsOf(field.key);
  const selectable = selecting && !field.system && !isDraft;

  const isAddressLead = addressRole === "lead";
  const isAddressFollower = addressRole === "follower";

  // Dua mode mengisi berbagi kontrol yang sama, hanya beda tempat menyimpan:
  // perbaikan menulis ke `edits` (langsung tersimpan), pengajuan ke `proposals`
  // (baru diterapkan bila Procurement menyetujui).
  const proposing = selecting && picked;
  /**
   * Anggota cluster yang belum diminta dibuka.
   *
   * Ia tetap ikut tercentang dan tetap terlihat isinya — itulah gunanya
   * cluster: yang saling bergantung diperiksa bersama. Yang ditahan hanya
   * kotak isiannya, sampai supplier menyatakan memang ingin mengubahnya.
   *
   * Hanya berlaku saat MENGAJUKAN perubahan. Pada perbaikan setelah
   * penolakan, yang terbuka sudah dipilih verifikator, dan menyembunyikannya
   * berarti menyembunyikan justru yang wajib dikerjakan.
   */
  const collapsed = proposing && !opened && !isDraft && !mandatoryDoc;
  // Data baru selalu terbuka: ia ada justru untuk diisi.
  const editing = (Boolean(reason) || proposing || isDraft) && !collapsed;
  const store = proposing ? proposals : edits;
  const write = proposing ? onProposal : onEdit;
  const valueOf = (fk: string) => store[fk] ?? currentValue(vendor, fk);

  // Baris objek pajak yang sedang digambar, untuk dua hal: subjek pajaknya
  // (yang mengunci daftar pilihan) dan menerjemahkan id menjadi kalimat.
  const mappingRow = field.key.startsWith("mapping.")
    ? vendor.mappings?.find((m) => String(m.id) === field.key.split(".")[1])
    : undefined;
  // Objek pajak yang sedang dipilih (bisa baru diganti di baris ini). Pembelian
  // barang tidak punya Kode BOQ, jadi kolomnya tidak ditampilkan.
  const kategoriObjek =
    taxRefs.find((r) => String(r.id) === valueOf(`${field.key}.pph_reference_id`))?.object_category ??
    mappingRow?.object_category ??
    "";
  const shownColumns = columns.filter(({ col }) => col !== "kode_boq" || kodeBoqApplies(kategoriObjek));

  /**
   * Nilai yang layak dibaca untuk kolom yang menyimpan id.
   *
   * Kolom terkunci digambar sebagai teks, bukan kotak isian — dan menampilkan
   * "41" pada baris bernama Objek Pajak Supplier tidak memberi tahu siapa pun
   * apa isinya.
   */
  const shownValue = (col: string, fk: string) => {
    const raw = valueOf(fk);
    if (col === "pph_reference_id") {
      const r = taxRefs.find((x) => String(x.id) === raw);
      return r ? [r.object_category, r.object_type, r.qualification].filter(Boolean).join(" · ") : raw;
    }
    if (col === "special_provision_id") {
      if (!raw) return t("Tanpa Sertifikat Khusus");
      return taxProvisions.find((x) => String(x.id) === raw)?.label ?? raw;
    }
    // Negara tersimpan sebagai kode ("ID"); yang dibaca supplier namanya.
    if (col === "country" || col === "bank_country") return raw ? countryName(raw) : raw;
    return raw;
  };

  /** true = ada isian baris ini yang benar-benar berbeda dari isi sekarang. */
  const changedHere =
    Boolean(files[field.key]) ||
    fixKeysOf(field.key).some((fk) => {
      const next = (store[fk] ?? "").trim();
      return next !== "" && next !== currentValue(vendor, fk);
    });

  // Kartu yang hanya SEBAGIAN kolomnya terbuka tidak diwarnai seluruhnya.
  //
  // Mewarnai seluruh kartu menyatakan "semua ini bermasalah", padahal yang
  // ditolak mungkin satu kolom dari enam. Yang menandai letak persoalannya
  // adalah palang merah di tepi kiri dan label merah pada kolomnya sendiri —
  // keduanya menunjuk, sementara latar kuning hanya menyelimuti.
  const partial =
    Boolean(reason) && columns.some(({ col }) => !canWrite(`${field.key}.${col}`));

  // Kolom yang ditolak dan menjadi sebab baris/kolom ini ikut terbuka.
  const depParents = Array.from(
    new Set(
      Object.entries(dependentOf)
        .filter(([k]) => k === field.key || k.startsWith(field.key + "."))
        // Penyebab di baris yang sama cukup disebut nama kolomnya
        // ("Kota/Kabupaten", bukan "Alamat #2 · Kota/Kabupaten").
        .map(([, parent]) => (parent.startsWith(field.label + " · ") ? parent.slice(field.label.length + 3) : parent))
    )
  );

  return (
    <li
      id={`baris-${field.key}`}
      className={`scroll-mt-24 py-3.5 ${
        reason
          ? partial
            ? "border-l-4 border-jne-red bg-warning-50/25 pl-4 pr-5"
            : "bg-warning-50/50 px-5"
          : picked
            ? "bg-info-50/60 px-5"
            : willOpen
              ? "bg-warning-50/30 px-5"
              : "px-5"
      }`}
    >
      <div className="flex items-start gap-3">
        {selectable && !mandatoryDoc && (
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 shrink-0 accent-jne-red"
            checked={picked}
            onChange={() => onTogglePick(field.key)}
            aria-label={tf("Pilih {label}", { label: serverLabel(field.label, { t, tf }) })}
          />
        )}

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-bold text-zinc-500">{serverLabel(field.label, { t, tf })}</p>
            {reason && (
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  reason === "rejected"
                    ? "bg-danger-100 text-jne-red"
                    : reason === "requested"
                      ? "bg-info-100 text-info-800"
                      : "bg-warning-100 text-warning-800"
                }`}
              >
                {t(UNLOCK_LABEL[reason])}
              </span>
            )}
            {/* Status tinjauan SUPPLIER sendiri, bukan verifikator. Dulu
                tertulis "Sudah diperiksa" — di samping "Perlu diperbaiki" itu
                terbaca seolah JNE sudah memeriksanya (keluhan uji 2026-12). */}
            {reason && (
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  ready ? "bg-success-100 text-success-800" : "bg-zinc-100 text-zinc-500"
                }`}
              >
                {ready ? t("Sudah Anda tinjau") : t("Belum Anda tinjau")}
              </span>
            )}

            {/* Tombol penanda "sudah saya periksa, isinya memang benar".
                Berdiri PERSIS di sebelah lencana yang diubahnya. Sebelumnya ia
                ada di dasar kartu sebagai teks bergaris bawah, jauh di bawah
                lima kolom isian — dan di sana ia terbaca sebagai pernyataan
                sistem, bukan pilihan supplier. Seorang penguji membacanya
                sebagai "kenapa nomor rekening ini tidak perlu diubah?" pada
                kartu yang nomor rekeningnya justru baru saja ditolak.
                Kalimatnya ikut diubah menjadi perintah karena alasan yang sama. */}
            {Boolean(reason) && !ready && !isDocument && !isAddressFollower && (
              <button
                type="button"
                onClick={() => onConfirm(field.key)}
                title={t("Isinya sudah benar — tandai sudah Anda tinjau tanpa mengubah apa pun")}
                className="rounded-full border border-jne-border bg-white px-2.5 py-0.5 text-[10px] font-bold text-jne-navy transition-colors hover:bg-jne-bg"
              >
                {t("Tandai sudah sesuai")}
              </button>
            )}
            {willOpen && !reason && (
              <span className="rounded-full bg-warning-100 px-2 py-0.5 text-[10px] font-bold text-warning-800">
                {t("Ikut terbuka")}
              </span>
            )}
            {/* Kolom opsional yang masih kosong. Ditandai supaya supplier tahu
                ia BOLEH dilengkapi, bukan sekadar baris yang tidak terisi. */}
            {field.empty && !picked && !isDraft && (
              <span className="rounded-full bg-jne-bg px-2 py-0.5 text-[10px] font-bold uppercase text-zinc-500">
                {t(isNewDoc ? "Belum diunggah — opsional" : "Bisa ditambahkan")}
              </span>
            )}
            {mandatoryDoc && (
              <span className="rounded-full bg-danger-100 px-2 py-0.5 text-[10px] font-bold uppercase text-jne-red">
                {t("Wajib diunggah")}
              </span>
            )}
            {isDocument && need && <NeedBadge need={need} staged={Boolean(stagedDoc)} />}
            {isDraft && (
              <>
                <span className="rounded-full bg-success-100 px-2 py-0.5 text-[10px] font-bold uppercase text-success-800">
                  {t("Data baru")}
                </span>
                <button
                  type="button"
                  onClick={() => onRemoveDraft(field.key)}
                  title={t("Batalkan penambahan ini")}
                  className="ml-auto rounded-full p-1 text-zinc-400 transition hover:bg-danger-50 hover:text-jne-red"
                >
                  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </>
            )}
            {/* Baris yang dicentang menyatakan sendiri sudah diisi atau belum.
                Tanpa ini, satu-satunya cara mengetahuinya adalah menghitung
                sendiri berapa baris yang sudah diketik. */}
            {/* Baris yang dicentang menyatakan sendiri sudah diisi atau belum.
                Anggota cluster yang masih ringkas tidak ikut mengaku "menunggu
                diisi" — ia memang tidak menunggu apa pun; ia boleh dibiarkan. */}
            {proposing && (changedHere || !collapsed) && (
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  changedHere ? "bg-success-100 text-success-800" : "bg-info-100 text-info-800"
                }`}
              >
                {changedHere ? t("Isi baru terisi") : t("Menunggu diisi")}
              </span>
            )}
          </div>

          {isNewDoc && mandatoryDoc ? (
            <p className="mt-0.5 text-sm text-jne-red">
              {t("Perubahan yang Anda ajukan mewajibkan dokumen ini. Lampirkan berkasnya supaya permintaan bisa dikirim.")}
            </p>
          ) : isNewDoc ? (
            <p className="mt-0.5 text-sm italic text-zinc-400">
              {t("Dokumen ini tidak wajib dan belum pernah diunggah. Centang bila ingin melampirkannya sekarang.")}
            </p>
          ) : isDraft ? (
            <p className="mt-0.5 text-sm italic text-zinc-400">
              {t("Isi kolom di bawah. Data ini baru berlaku setelah permintaannya disetujui.")}
            </p>
          ) : (
            <>
              <FieldValue field={field} />
              <FieldWarning field={field} />
              {mandatoryDoc && (
                <p className="mt-1 text-xs text-jne-red">
                  {t("Perubahan yang Anda ajukan mewajibkan berkas terbaru untuk dokumen ini. Unggah ulang berkasnya — juga bila isinya sama. Tanpa itu permintaan tidak bisa dikirim.")}
                </p>
              )}
            </>
          )}

          {field.system && field.system_note && (
            <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">{field.system_note}</p>
          )}

          {field.file_name && token && (
            <DocumentPreview
              fileName={field.file_name}
              url={vendorFileUrl(field.file_name)}
              label={serverLabel(field.label, { t, tf })}
              compact
            />
          )}

          {/* Alasan penolakan reviewer */}
          {rejected && review?.note && (
            <p className="mt-2 rounded-lg border border-danger-200 bg-white px-3 py-2 text-xs text-jne-red">
              <span className="font-semibold">{t("Catatan verifikator:")} </span>
              {review.note}
            </p>
          )}

          {/* Kolom yang ikut diisi ulang karena kolom lain ditolak: disebut
              penyebabnya, supaya supplier tidak mengira verifikator menolak
              kolom ini juga. */}
          {depParents.length > 0 && (
            <p className="mt-1.5 text-[11px] leading-relaxed text-warning-800">
              {tf("Ikut diisi ulang karena {field} ditolak — isinya bergantung pada data itu, jadi periksa dan pilih ulang bila perlu.", {
                field: depParents.map((l) => serverLabel(l, { t, tf })).join(", "),
              })}
            </p>
          )}

          {/* Penjelasan kenapa ikut terbuka padahal tidak diminta */}
          {reason === "block" && block && (
            <p className="mt-1.5 text-[11px] leading-relaxed text-warning-800">
              {tf("Ikut terbuka bersama {block} karena isinya saling terkait — harus diperiksa bersama supaya datanya tidak bertentangan.", { block: t(block.label) })}
            </p>
          )}
          {/* Kapan berkas pendukungnya WAJIB diunggah ulang tidak ditebak di
              sini: begitu isi yang diketik memicunya (nama/nomor NPWP, nomor
              rekening), peringatan tepatnya muncul di bawah baris ini — lihat
              wajibKarena di halaman. Anjuran "bila ikut berubah" yang dulu ada
              di sini bertentangan dengan kewajiban itu. */}

          {/* Anggota cluster yang belum dibuka: isinya tetap terbaca di atas,
              dan satu tombol kecil inilah yang mengubahnya jadi kotak isian. */}
          {collapsed && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenField(field.key)}
                className="rounded-lg border border-jne-navy/25 bg-white px-3 py-1.5 text-[11px] font-bold text-jne-navy transition hover:border-jne-navy hover:bg-jne-bg"
              >
                {t("Ubah data ini")}
              </button>
              <span className="text-[11px] text-zinc-500">
                {t("Ikut tercentang karena satu cluster. Biarkan saja bila isinya sudah benar.")}
              </span>
            </div>
          )}

          {/* Dokumen yang tidak dibuka verifikator tetapi wajib diunggah ulang
              karena data yang tercetak di dalamnya ditolak / diubah. */}
          {isDocument && !editing && need && (
            <div className="mt-2.5">
              <DocUploadBlock
                field={field}
                vendor={vendor}
                need={need}
                stagedDoc={stagedDoc}
                onStage={onStage}
                onConfirmDoc={onConfirmDoc}
                npwpNow={edits["vendor.npwp_16"] ?? vendor.npwp_16}
              />
            </div>
          )}

          {/* ===== Kolom isian, langsung di baris ini ===== */}
          {editing && (
            <div className="mt-2.5">
              {isDocument && proposing ? (
                <ProposedFileInput
                  label={serverLabel(field.label, { t, tf })}
                  file={files[field.key]}
                  onPick={(f) => onFile(field.key, f)}
                  meta={docMeta(field.key)}
                  rule={docMetaRule(field.key)}
                  metaError={files[field.key] ? metaErrorOf(field.key) : ""}
                  onMeta={(m) => onDocMeta(field.key, m)}
                />
              ) : isDocument ? (
                <DocUploadBlock
                  field={field}
                  vendor={vendor}
                  need={need}
                  stagedDoc={stagedDoc}
                  onStage={onStage}
                  onConfirmDoc={onConfirmDoc}
                  npwpNow={edits["vendor.npwp_16"] ?? vendor.npwp_16}
                />
              ) : isAddressFollower ? (
                <p className="text-[11px] text-zinc-500">
                  {t("Dipilih bersama wilayah di atas.")}
                </p>
              ) : isAddressLead ? (
                <AddressEditor
                  values={Object.fromEntries(ADDRESS_KEYS.map((k) => [k, valueOf(k)]))}
                  onChange={write}
                  editable={canWrite}
                />
              ) : columns.length > 0 ? (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {shownColumns.map(({ col, label }) => {
                    const fk = `${field.key}.${col}`;
                    // Alamat tambahan di Indonesia: empat tingkat wilayah
                    // dipilih lewat satu pemilih bertingkat, seperti Alamat Utama.
                    const region = addressRegionRole(field.key, col, valueOf(`${field.key}.country`));
                    if (region === "follower") return null;
                    if (region === "lead") {
                      return (
                        <div key={col} className="sm:col-span-2">
                          <AddressEditor
                            prefix={field.key}
                            values={Object.fromEntries(
                              ADDRESS_REGION_COLUMNS.map((c) => [`${field.key}.${c}`, valueOf(`${field.key}.${c}`)])
                            )}
                            onChange={write}
                            editable={canWrite}
                          />
                        </div>
                      );
                    }
                    const rule = ruleFor(fk);
                    const err = fk in store ? validateValue(rule, valueOf(fk), { t, tf }) : null;
                    // Kolom yang TIDAK dibuka tampil sebagai nilai mati, bukan
                    // kotak isian. Sebelumnya kelimanya digambar sebagai kotak
                    // yang sama sementara write() diam-diam membuang ketikan
                    // pada kolom yang terkunci — supplier mengetik, hurufnya
                    // tidak muncul, dan tidak ada satu pun keterangan kenapa.
                    const open = canWrite(fk);
                    // Kolom yang DITOLAK ditandai merah, bukan sekadar
                    // dibiarkan menjadi satu-satunya yang bisa diketik.
                    //
                    // "Satu-satunya yang aktif" memang bisa disimpulkan, tapi
                    // menyimpulkan bukan membaca: supplier harus membandingkan
                    // enam kotak dulu untuk tahu mana yang dimaksud. Label
                    // merah menyebutkannya langsung.
                    //
                    // Hanya pada perbaikan setelah penolakan. Saat MENGAJUKAN
                    // perubahan, tidak ada yang ditolak siapa pun — mewarnainya
                    // merah di sana hanya akan menuduh tanpa sebab.
                    //
                    // Kolom yang hanya IKUT diisi ulang (kecamatan, karena
                    // kotanya ditolak) tidak ikut berlabel "Ditolak".
                    const linked = open && Boolean(dependentOf[fk]);
                    const flagged = open && partial && reason === "rejected" && !linked;
                    return (
                      <label key={col} className="block">
                        <span
                          className={`mb-1 flex items-center gap-1.5 text-[11px] font-semibold ${
                            flagged ? "text-jne-red" : "text-zinc-500"
                          }`}
                        >
                          {t(label)}
                          {flagged && (
                            <span className="rounded-full bg-danger-100 px-1.5 py-0.5 text-[9.5px] font-bold text-jne-red">
                              {t("Ditolak")}
                            </span>
                          )}
                          {linked && (
                            <span className="rounded-full bg-warning-100 px-1.5 py-0.5 text-[9.5px] font-bold text-warning-800">
                              {t("Ikut diisi ulang")}
                            </span>
                          )}
                        </span>
                        {open ? (
                          // Dua kolom objek pajak menyimpan id, bukan kalimat,
                          // jadi keduanya perlu daftar bertingkat — bukan kotak
                          // teks yang menunggu supplier mengetik angka.
                          rule?.source === "pph" ? (
                            <TaxObjectEditor
                              refs={taxRefs}
                              value={valueOf(fk)}
                              taxCategory={mappingRow?.tax_category ?? ""}
                              onChange={(val) => write(fk, val)}
                            />
                          ) : rule?.source === "provision" ? (
                            <ProvisionEditor
                              provisions={taxProvisions}
                              value={valueOf(fk)}
                              recordType={vendor.record_type}
                              onChange={(val) => write(fk, val)}
                            />
                          ) : (
                            <FieldEditor rule={rule} value={valueOf(fk)} onChange={(val) => write(fk, val)} />
                          )
                        ) : (
                          <p
                            title={t("Kolom ini tidak termasuk yang perlu diperbaiki")}
                            className="rounded-lg border border-dashed border-jne-border bg-jne-bg/60 px-3 py-2.5 text-sm text-zinc-500"
                          >
                            {shownValue(col, fk) || "—"}
                          </p>
                        )}
                        {open && err && <p className="mt-1 text-[11px] font-medium text-jne-red">{err}</p>}
                      </label>
                    );
                  })}
                </div>
              ) : (
                <SingleEditor
                  fieldKey={field.key}
                  value={valueOf(fixKeysOf(field.key)[0] ?? "")}
                  rule={ruleFor(fixKeysOf(field.key)[0] ?? "")}
                  dirty={fixKeysOf(field.key).some((fk) => fk in store)}
                  onEdit={write}
                />
              )}

            </div>
          )}
        </div>

        {/* Data yang sedang diajukan perubahannya TIDAK tampil "Disetujui".
            Yang disetujui adalah nilai LAMA; yang baru masih menunggu
            keputusan Procurement. Menandainya hijau membuat supplier mengira
            usulannya sudah diterima. */}
        {/* Dokumen yang wajib diunggah ulang tidak memakai lencana keputusan
            lama: "Disetujui" di sebelah "Wajib diunggah ulang" bertentangan. */}
        {!editing && !selectable && !(isDocument && need && !need.done) && (
          <span
            className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
              field.system
                ? "bg-zinc-100 text-zinc-500"
                : pendingEdit
                  ? "bg-warning-100 text-warning-900"
                  : rejected
                    ? "bg-danger-100 text-jne-red"
                    : approved
                      ? "bg-success-100 text-success-800"
                      : "bg-zinc-100 text-zinc-500"
            }`}
          >
            {field.system
              ? t("Otomatis")
              : pendingEdit
                ? t("Menunggu keputusan perubahan")
                : rejected
                  ? t("Perlu diperbaiki")
                  : approved
                    ? t("Disetujui")
                    : t("Belum dicek")}
          </span>
        )}
      </div>
    </li>
  );
}

/**
 * Berkas pengganti yang diusulkan bersama permintaan.
 *
 * Berbeda dari DocumentReplacer yang langsung menimpa berkas lama, berkas di
 * sini baru dikirim saat permintaan diajukan dan baru menggantikan yang lama
 * kalau Procurement menyetujui.
 */
function ProposedFileInput({
  label,
  file,
  onPick,
  meta,
  rule,
  metaError,
  onMeta,
}: {
  label: string;
  file?: File;
  onPick: (file: File | null) => void;
  /** Nomor & masa berlaku berkas pengganti — ditanyakan begitu berkasnya dipilih. */
  meta: DocMeta;
  rule: { jenis: string; dari: boolean; sampai: boolean };
  metaError: string;
  onMeta: (m: DocMeta) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="rounded-lg border border-jne-border bg-white p-3">
      <label className="block">
        <span className="mb-1 block text-[11px] font-semibold text-zinc-500">
          Berkas pengganti untuk {label}
        </span>
        <FilePicker
          accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
          onPick={onPick}
          className="w-full text-xs text-zinc-600 file:mr-2 file:rounded-md file:border-0 file:bg-jne-navy/10 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-jne-navy"
        />
      </label>
      {file ? (
        <>
          <p className="mt-1.5 text-[11px] text-success-700">
            {t("Akan diajukan:")} <span className="font-medium">{file.name}</span>
          </p>
          <DocMetaFields
            docType={rule.jenis}
            value={meta}
            onChange={onMeta}
            fromRequired={rule.dari}
            toRequired={rule.sampai}
          />
          {metaError && <p className="mt-1 text-[11px] font-medium text-jne-red">{metaError}</p>}
        </>
      ) : (
        <p className="mt-1.5 text-[11px] text-zinc-400">
          {t("Berkas lama tetap berlaku sampai permintaan Anda disetujui.")}
        </p>
      )}
    </div>
  );
}

function SingleEditor({
  fieldKey,
  value,
  rule,
  dirty,
  onEdit,
}: {
  fieldKey: string;
  value: string;
  rule?: FieldRule;
  dirty: boolean;
  onEdit: (fixKey: string, value: string) => void;
}) {
  const { t, tf } = useI18n();
  const fixKey = fixKeysOf(fieldKey)[0];
  if (!fixKey) {
    return (
      <p className="text-[11px] text-zinc-500">
        {t("Data ini dihitung otomatis. Perbaiki data sumbernya, nilainya ikut menyesuaikan.")}
      </p>
    );
  }
  const error = dirty ? validateValue(rule, value, { t, tf }) : null;
  return (
    <>
      <FieldEditor rule={rule} value={value} onChange={(val) => onEdit(fixKey, val)} />
      {rule?.hint && <p className="mt-1 text-[11px] text-zinc-400">{rule.hint}</p>}
      {error && <p className="mt-1 text-[11px] font-medium text-jne-red">{error}</p>}
    </>
  );
}

/**
 * Dokumen ditaruh tepat di bawah data yang dibuktikannya: kartu NPWP di bawah
 * data NPWP, SPPKP / Surat Non PKP di bawah Status PKP, dokumen objek pajak di
 * bawah objek pajaknya, buku rekening di bawah rekeningnya (uji 2026-12).
 *
 * Dulu semua dokumen dikumpulkan di bagian paling bawah, jadi supplier yang
 * nomor NPWP-nya ditolak harus menggulir jauh untuk mengunggah ulang kartunya.
 * Pasangannya dihitung server (VendorDocument.anchor_key); dokumen tanpa
 * pasangan (KTP, NIB, Akta, …) tetap di bagian dokumennya. Hanya halaman
 * supplier — panel verifikasi tim internal tetap seperti semula.
 */
function placeDocsUnderData(fields: FieldRef[], docs: VendorDocument[]): FieldRef[] {
  const anchorOf = new Map<string, string>();
  docs.forEach((d) => {
    if (d.anchor_key) anchorOf.set(`document.${d.id}`, d.anchor_key);
  });
  const ada = new Set(fields.map((f) => f.key));
  const under = new Map<string, FieldRef[]>();
  const rest: FieldRef[] = [];
  fields.forEach((f) => {
    const a = anchorOf.get(f.key);
    if (a && ada.has(a)) under.set(a, [...(under.get(a) ?? []), f]);
    else rest.push(f);
  });
  const out: FieldRef[] = [];
  rest.forEach((f) => {
    out.push(f);
    // Ikut kelompok datanya, supaya tidak memecah kelompok itu menjadi dua.
    (under.get(f.key) ?? []).forEach((d) => out.push({ ...d, group: f.group }));
  });
  return out;
}

/** Berkas pengganti yang sudah dipilih, belum terkirim. */
interface StagedDoc {
  file: File;
  meta: DocMeta;
  docType: string;
  /** Dokumen yang berkasnya diganti; 0 = unggahan baru. */
  documentId: number;
  bankAccountId?: number;
  dari: boolean;
  sampai: boolean;
}

/** Kunci staged untuk sebuah kebutuhan berkas: dokumen lama, atau slot baru. */
function stagedKeyOfNeed(n: FixDocNeed): string {
  return n.document_id ? `document.${n.document_id}` : `baru|${n.doc_type}|${n.bank_account_id ?? ""}`;
}

/** Lencana status satu berkas wajib. */
function NeedBadge({ need, staged }: { need: FixDocNeed; staged: boolean }) {
  const { t } = useI18n();
  const [cls, label] = need.done
    ? ["bg-success-100 text-success-800", need.confirmed ? t("Dinyatakan sesuai") : t("Sudah diunggah ulang")]
    : staged
      ? ["bg-info-100 text-info-800", t("Siap diunggah")]
      : ["bg-danger-100 text-jne-red", t("Wajib diunggah ulang")];
  return <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${cls}`}>{label}</span>;
}

/** Kenapa berkas ini wajib: datanya diubah, atau ditolak verifikator. */
function NeedReason({ need }: { need: FixDocNeed }) {
  const { t, tf } = useI18n();
  const fields = need.because_labels.map((l) => serverLabel(l, { t, tf })).join(", ");
  return <>{need.changed ? tf("Karena {fields} diubah.", { fields }) : tf("Karena {fields} ditolak verifikator.", { fields })}</>;
}

/**
 * Unggah ulang satu dokumen, langsung di barisnya: alasan, kotak pilih berkas,
 * dan — bila sebabnya hanya penolakan — tombol "Berkas lama sudah sesuai".
 */
function DocUploadBlock({
  field,
  vendor,
  need,
  stagedDoc,
  onStage,
  onConfirmDoc,
  npwpNow,
}: {
  field: FieldRef;
  vendor: Vendor;
  need?: FixDocNeed;
  stagedDoc?: StagedDoc;
  onStage: (s: StagedDoc | null) => void;
  onConfirmDoc: (documentId: number) => Promise<void>;
  /** Nomor NPWP terbaru (termasuk yang baru diketik) — nomor kartu NPWP ikut nomor ini. */
  npwpNow?: string;
}) {
  const { t } = useI18n();
  const doc = vendor.documents?.find((d) => `document.${d.id}` === field.key);
  const [busy, setBusy] = useState(false);
  const bolehSesuai = Boolean(need?.confirmable && !need.done && !stagedDoc && doc);
  return (
    <div className="flex flex-col gap-2">
      {need && !need.done && (
        <p className="text-[11px] leading-relaxed text-jne-red">
          <NeedReason need={need} />{" "}
          {need.changed
            ? t("Unggah berkas terbarunya — juga bila isinya sama.")
            : t("Unggah berkas terbarunya. Bila berkas yang ada sudah benar, tekan \"Berkas lama sudah sesuai\" — verifikator akan melihat pernyataan Anda.")}
        </p>
      )}
      {need?.done && need.confirmed && (
        <p className="text-[11px] leading-relaxed text-success-700">
          {t("Anda menyatakan berkas lama sudah sesuai. Verifikator akan memeriksanya lagi; Anda tetap bisa mengunggah berkas baru di bawah.")}
        </p>
      )}
      <StagedDocPicker
        docType={doc?.doc_type ?? field.label}
        doc={doc}
        numberNow={(doc?.doc_type ?? field.label) === "NPWP" ? npwpNow : undefined}
        documentId={doc?.id}
        value={stagedDoc}
        onChange={onStage}
      />
      {bolehSesuai && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirmDoc(doc!.id);
              } finally {
                setBusy(false);
              }
            }}
            className="rounded-full border border-jne-border bg-white px-3 py-1 text-[11px] font-bold text-jne-navy transition-colors hover:bg-jne-bg disabled:opacity-50"
          >
            {t("Berkas lama sudah sesuai")}
          </button>
          <span className="text-[11px] text-zinc-500">{t("Tanpa mengunggah ulang. Pernyataan ini dicatat.")}</span>
        </div>
      )}
    </div>
  );
}

/**
 * Kotak pilih berkas pengganti. Memilih berkas sudah cukup: berkasnya ikut
 * terkirim saat supplier menekan Simpan atau Kirim Ulang — tidak ada lagi
 * tombol "Ganti Dokumen" yang harus ditekan terpisah (uji 2026-12).
 */
function StagedDocPicker({
  docType,
  doc,
  numberNow,
  documentId,
  bankAccountId,
  fromRequired,
  toRequired,
  value,
  onChange,
}: {
  docType: string;
  /** Dokumen yang diganti — nomor & masa berlakunya diisikan lebih dulu. */
  doc?: VendorDocument;
  /**
   * Nomor dokumen yang seharusnya, bila datanya sendiri memuat nomor itu
   * (kartu NPWP = nomor NPWP). Mengisikan nomor berkas LAMA membuat kartu
   * baru tersimpan dengan nomor NPWP yang sudah diganti (uji 2026-12-22).
   */
  numberNow?: string;
  /** Dokumen yang berkasnya diganti; kosong = unggahan baru. */
  documentId?: number;
  /** Rekening pemilik dokumen baru (buku rekening). */
  bankAccountId?: number;
  fromRequired?: boolean;
  toRequired?: boolean;
  value?: StagedDoc;
  onChange: (s: StagedDoc | null) => void;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLInputElement | null>(null);
  // Aturan tanggal: dari kebutuhannya (berkas baru) atau dari dokumen
  // tersimpan menurut data vendornya (annotateDocDates di server).
  const dari = Boolean(fromRequired || doc?.valid_from_required);
  const sampai = Boolean(toRequired || doc?.valid_to_required);
  const jenis = doc?.doc_type ?? docType;
  const salah = value ? docMetaError(value.meta, jenis, t, dari, sampai) : "";
  // Berkas sudah terkirim (atau dibuang dari luar): kotak pilih berkas
  // dikosongkan juga. Tanpa ini nama berkas tetap tertulis di sebelah tombol
  // seolah masih menunggu dikirim (uji 2026-12-22).
  useEffect(() => {
    if (!value && ref.current) ref.current.value = "";
  }, [value]);

  return (
    <div className="rounded-lg border border-jne-border bg-white p-3">
      <label className="block">
        <span className="mb-1 block text-[11px] font-semibold text-zinc-500">
          {documentId ? t("File pengganti") : t("Berkas")}
        </span>
        <FilePicker
          inputRef={ref}
          accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
          onPick={(file) =>
            onChange(
              file
                ? {
                    file,
                    meta:
                      value?.meta ??
                      (numberNow ? { ...docMetaOf(doc), doc_number: numberNow } : docMetaOf(doc)),
                    docType: jenis,
                    documentId: documentId ?? 0,
                    bankAccountId,
                    dari,
                    sampai,
                  }
                : null
            )
          }
          className="w-full text-xs text-zinc-600 file:mr-2 file:rounded-md file:border-0 file:bg-jne-navy/10 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-jne-navy"
        />
      </label>
      {value && (
        <>
          <p className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-success-700">
            <span>
              {t("Ikut terkirim saat Anda menekan Simpan atau Kirim:")}{" "}
              <span className="font-medium">{value.file.name}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                if (ref.current) ref.current.value = "";
                onChange(null);
              }}
              className="font-semibold text-jne-red underline-offset-2 hover:underline"
            >
              {t("Batal")}
            </button>
          </p>
          <DocMetaFields
            docType={jenis}
            value={value.meta}
            onChange={(meta) => onChange({ ...value, meta })}
            fromRequired={dari}
            toRequired={sampai}
          />
          {salah && <p className="mt-1 text-[11px] font-medium text-jne-red">{salah}</p>}
        </>
      )}
    </div>
  );
}

/** Nomor kartu NPWP harus sama dengan NPWP 16 Digit (angkanya saja; NPWP 15
 *  digit lama = "0" + 15 digit). Vendor luar negeri dan isian kosong lolos —
 *  sama dengan NpwpCardMismatch di server. */
function npwpCocok(nomor: string, npwp: string | undefined, country: string | undefined): boolean {
  const c = (country ?? "").trim().toLowerCase();
  if (c !== "" && c !== "id" && c !== "indonesia") return true;
  const a = (npwp ?? "").replace(/\D/g, "");
  const b = nomor.replace(/\D/g, "");
  return a === "" || b === "" || a === b || "0" + a === b || "0" + b === a;
}
