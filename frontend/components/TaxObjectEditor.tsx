"use client";

// Pemilih objek pajak untuk layar perbaikan & pengajuan perubahan.
//
// Di formulir registrasi, objek pajak dipilih bertingkat: Jenis Transaksi Pajak
// → Objek Pajak Supplier → Kualifikasi / Kondisi. Yang tersimpan hanyalah id
// baris referensinya; tarif, kategori PPh, dan dokumen wajibnya menyusul
// sendiri dari baris itu.
//
// Sebelum berkas ini ada, satu-satunya yang bisa diubah supplier pada sebuah
// objek pajak adalah Kode BOQ — lima kolom lainnya tampil sebagai nilai mati,
// karena tidak satu pun dari kelimanya berdiri sendiri di basis data. Yang
// kurang bukan izinnya, melainkan kontrolnya: mengubahnya berarti memilih ulang
// barisnya, dan itu memerlukan daftar bertingkat yang sama dengan formulir.
//
// Subjek Pajak Supplier sengaja tidak ditawarkan. Ia dikunci satu untuk seluruh
// registrasi — Vendor Tax Category yang dikirim ke ERP diturunkan darinya, dan
// dua kedudukan pajak dalam satu registrasi berarti dua tarif potong. Daftar di
// sini disaring ke subjek pajak yang sekarang, dan server menolak yang di luar
// itu; penyaringan ini kenyamanan, bukan pengaman.

import { useEffect, useMemo, useState } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import { useI18n } from "@/lib/i18n";
import { apiUrl } from "@/lib/apiBase";
import { PphReference, SpecialProvision, formatRate } from "@/lib/types";

const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];

/**
 * Referensi pajak dimuat sekali per halaman, dibagi semua baris objek pajak.
 *
 * Satu registrasi bisa punya banyak objek pajak, dan tanpa ini setiap kartunya
 * memanggil dua endpoint yang sama begitu terbuka.
 */
export function useTaxReference() {
  const [refs, setRefs] = useState<PphReference[]>([]);
  const [provisions, setProvisions] = useState<SpecialProvision[]>([]);

  useEffect(() => {
    let alive = true;
    fetch(apiUrl("/api/reference/pph"))
      .then((r) => r.json())
      .then((d: PphReference[]) => alive && Array.isArray(d) && setRefs(d))
      .catch(() => {
        /* daftarnya kosong; kontrolnya menjelaskan sendiri */
      });
    fetch(apiUrl("/api/reference/special-provisions"))
      .then((r) => r.json())
      .then((d: SpecialProvision[]) => alive && Array.isArray(d) && setProvisions(d))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  return { refs, provisions };
}

/**
 * Tiga dropdown bertingkat yang menghasilkan satu id baris referensi.
 *
 * `taxCategory` = subjek pajak yang berlaku untuk registrasi ini; daftarnya
 * tidak pernah keluar dari situ. `recordType` menyaring Sertifikat Khusus
 * dengan aturan yang sama seperti formulir.
 */
export function TaxObjectEditor({
  refs,
  value,
  taxCategory,
  onChange,
}: {
  refs: PphReference[];
  value: string;
  taxCategory: string;
  onChange: (v: string) => void;
}) {
  const { t } = useI18n();

  const pilihan = useMemo(
    () => refs.filter((r) => r.tax_category === taxCategory && r.active),
    [refs, taxCategory]
  );

  // Baris yang SEDANG dipilih dicari di seluruh daftar, bukan di `pilihan`:
  // objek pajak yang sudah dinonaktifkan superadmin tetap melekat pada
  // registrasi lama, dan kalau ia tidak ketemu di sini kedua dropdown di
  // bawahnya akan tampil kosong seolah supplier belum pernah memilih apa pun.
  const terpilih = useMemo(
    () => refs.find((r) => String(r.id) === value),
    [refs, value]
  );

  const jenisList = useMemo(() => uniq(pilihan.map((r) => r.object_category)), [pilihan]);
  const jenis = terpilih?.object_category ?? "";

  const objekList = useMemo(
    () => uniq(pilihan.filter((r) => r.object_category === jenis).map((r) => r.object_type)),
    [pilihan, jenis]
  );
  const objek = terpilih?.object_type ?? "";

  const kualifikasiRows = useMemo(
    () => pilihan.filter((r) => r.object_category === jenis && r.object_type === objek),
    [pilihan, jenis, objek]
  );
  const perluKualifikasi = kualifikasiRows.length > 1 || Boolean(kualifikasiRows[0]?.qualification);

  // Memilih di tingkat atas langsung menurunkan pilihannya ke bawah, supaya
  // tidak pernah ada keadaan setengah jadi yang tersimpan: nilai yang dikirim
  // ke atas selalu berupa id satu baris yang utuh, atau tidak berubah.
  const pilihJenis = (j: string) => {
    const kandidat = pilihan.filter((r) => r.object_category === j);
    if (kandidat.length > 0) onChange(String(kandidat[0].id));
  };

  const pilihObjek = (o: string) => {
    const kandidat = pilihan.filter((r) => r.object_category === jenis && r.object_type === o);
    if (kandidat.length > 0) onChange(String(kandidat[0].id));
  };

  return (
    <div className="space-y-2">
      <SearchableSelect
        options={jenisList.map((j) => ({ value: j, label: j }))}
        selected={jenis}
        onSelect={pilihJenis}
        placeholder={t("Pilih Jenis Transaksi Pajak")}
      />
      {jenis && (
        <SearchableSelect
          options={objekList.map((o) => ({ value: o, label: o }))}
          selected={objek}
          onSelect={pilihObjek}
          placeholder={t("Pilih Objek Pajak Supplier")}
        />
      )}
      {jenis && objek && perluKualifikasi && (
        <SearchableSelect
          options={kualifikasiRows.map((r) => ({
            value: String(r.id),
            label: r.qualification || t("Tanpa kualifikasi khusus"),
          }))}
          selected={value}
          onSelect={onChange}
          placeholder={t("Pilih Kualifikasi / Kondisi")}
        />
      )}
      {terpilih && (
        <p className="text-[11px] text-zinc-500">
          {t("Tarif PPh")}: {formatRate(terpilih.rate, terpilih.rate_note)} · {t("Kategori PPh")}:{" "}
          {terpilih.pph_category || "—"}
        </p>
      )}
    </div>
  );
}

/**
 * Pemilih Sertifikat Khusus. Kosong berarti tidak memakai sertifikat apa pun —
 * itu keadaan yang sah, jadi ia punya pilihannya sendiri di daftar.
 */
export function ProvisionEditor({
  provisions,
  value,
  recordType,
  onChange,
}: {
  provisions: SpecialProvision[];
  value: string;
  recordType: string;
  onChange: (v: string) => void;
}) {
  const { t } = useI18n();

  // Aturan penyaringnya sama dengan formulir: sertifikat yang menyebut siapa
  // yang berhak hanya muncul untuk tipe supplier itu.
  const tersedia = provisions.filter(
    (p) => p.active && (!p.applies_to || p.applies_to === recordType)
  );

  return (
    <SearchableSelect
      options={[
        { value: "", label: t("Tanpa Sertifikat Khusus") },
        ...tersedia.map((p) => ({ value: String(p.id), label: p.label })),
      ]}
      selected={value}
      onSelect={onChange}
      placeholder={t("Pilih Sertifikat Khusus")}
    />
  );
}
