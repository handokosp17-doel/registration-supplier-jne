"use client";

// Kontrol isian untuk form perbaikan supplier.
//
// Aturannya diambil dari server (/api/reference/field-rules) — sumber yang sama
// dengan yang dipakai form registrasi. Jadi kolom yang saat mendaftar berupa
// dropdown tetap dropdown saat diperbaiki, kolom angka tetap menolak huruf, dan
// batas panjangnya sama persis. Sebelumnya form perbaikan hanya menyediakan
// kotak teks polos, sehingga "Status PKP" bisa terisi tulisan bebas.

import { useCallback, useEffect, useMemo, useState } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import { BANKS } from "@/lib/banks";
import { fetchProvinces, fetchRegencies, fetchDistricts, fetchVillages, Wilayah } from "@/lib/wilayah";
import { COUNTRIES } from "@/lib/countries";
import { CURRENCIES } from "@/lib/currencies";
import { Option, OptionList, useOptions } from "@/lib/options";
import { blockOwns, FieldBlock, FieldRule } from "@/lib/types";
import { Translate, useI18n } from "@/lib/i18n";
import { apiFetch } from "@/lib/apiBase";

export const fixInputCls =
  "w-full rounded-lg border border-jne-border bg-white px-3 py-2.5 text-sm text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20";

interface RulesResponse {
  rules: Record<string, FieldRule>;
  blocks: FieldBlock[];
}

/**
 * Memuat aturan field sekali per halaman.
 *
 * Kegagalan tidak membuat halaman ikut gagal: kalau aturannya tidak terambil,
 * field jatuh ke kotak teks biasa dan server tetap menolak nilai yang salah.
 *
 * `country` = kode negara supplier yang sedang dibuka. Ia menamai tiga kolom
 * pajak: yang diisi supplier luar negeri bukan NPWP melainkan TIN, dan pesan
 * kesalahan di form perbaikan harus memakai kata yang sama dengan yang dibaca
 * supplier saat mendaftar. Kosong berarti Indonesia — sama seperti bawaan
 * formulirnya — dan halaman memang memanggil hook ini sebelum datanya tiba,
 * jadi permintaannya diulang begitu negaranya diketahui.
 */
export function useFieldRules(country?: string) {
  const [data, setData] = useState<RulesResponse | null>(null);

  useEffect(() => {
    let alive = true;
    const q = country ? `?country=${encodeURIComponent(country)}` : "";
    apiFetch(`/api/reference/field-rules${q}`)
      .then((r) => r.json())
      .then((d: RulesResponse) => {
        if (alive) setData(d);
      })
      .catch(() => {
        /* jatuh ke kotak teks biasa */
      });
    return () => {
      alive = false;
    };
  }, [country]);

  const ruleFor = useCallback(
    (fixKey: string): FieldRule | undefined => {
      if (!data?.rules) return undefined;
      const parts = fixKey.split(".");
      if (parts.length === 2 && parts[0] === "vendor") return data.rules[fixKey];
      if (parts.length === 3) return data.rules[`${parts[0]}.${parts[2]}`];
      return undefined;
    },
    [data]
  );

  const blockOf = useCallback(
    (fieldKey: string): FieldBlock | undefined =>
      data?.blocks?.find((b) => blockOwns(b, fieldKey)),
    [data]
  );

  return { rules: data?.rules, blocks: data?.blocks ?? [], ruleFor, blockOf };
}

/** Validasi ringan di sisi klien; server tetap memeriksa ulang. */
export function validateValue(
  rule: FieldRule | undefined,
  raw: string,
  i18n?: Translate
): string | null {
  // Penerjemah bersifat opsional supaya fungsi ini tetap bisa dipanggil dari
  // luar komponen. Tanpa penerjemah, pesannya berbahasa Indonesia — sama
  // seperti sebelum dwibahasa ada.
  const t = i18n?.t ?? ((x: string) => x);
  const tf =
    i18n?.tf ??
    ((x: string, vars: Record<string, string | number>) =>
      x.replace(/\{(\w+)\}/g, (whole, k: string) => (k in vars ? String(vars[k]) : whole)));

  const v = raw.trim();
  if (!rule) return null;
  const label = t(rule.label);

  if (!v) return rule.required ? tf("{label} wajib diisi", { label }) : null;
  if (rule.max_len && v.length > rule.max_len)
    return tf("{label} maksimal {n} karakter", { label, n: rule.max_len });
  if (rule.min_len && v.length < rule.min_len)
    return tf("{label} minimal {n} karakter", { label, n: rule.min_len });
  if (rule.input === "digits" && !/^[0-9]+$/.test(v))
    return tf("{label} hanya boleh angka", { label });
  if (rule.input === "email" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v))
    return t("Format email tidak valid");
  if (rule.options?.length && !rule.options.includes(v) && !rule.allow_other)
    return tf("{label} harus dipilih dari daftar", { label });
  return null;
}

/**
 * Satu kontrol isian sesuai aturannya.
 *
 * Field alamat (provinsi/kota/kecamatan/kelurahan) tidak ditangani di sini —
 * keempatnya bertingkat, jadi dirender bersama oleh AddressEditor.
 */
export function FieldEditor({
  rule,
  value,
  onChange,
  autoFocus,
}: {
  rule?: FieldRule;
  value: string;
  onChange: (v: string) => void;
  autoFocus?: boolean;
}) {
  const { t, tf } = useI18n();
  // Daftar yang diatur superadmin: nilainya tetap kode, yang dibaca namanya
  // (Head Office → Kantor Pusat). Didahulukan dari rule.options, yang hanya
  // memuat kodenya.
  if (
    rule?.source === "address_type" ||
    rule?.source === "address_purpose" ||
    rule?.source === "contact_type" ||
    rule?.source === "business_category" ||
    rule?.source === "department" ||
    rule?.source === "job_title"
  ) {
    return (
      <OptionSelect
        list={rule.source}
        label={(o) => t(o.name)}
        value={value}
        onChange={onChange}
        placeholder={tf("Pilih {label}", { label: t(rule.label) })}
        allowManualOther={rule.allow_other}
        manualPlaceholder={
          rule.source === "department" ? t("Ketik departemen") :
          rule.source === "job_title" ? t("Ketik jabatan") : undefined
        }
        manualMaxLength={rule.max_len}
      />
    );
  }

  if (rule?.input === "select" && rule.options?.length) {
    return (
      <SearchableSelect
        options={rule.options.map((o) => ({ value: o, label: o }))}
        selected={value}
        onSelect={onChange}
        placeholder={tf("Pilih {label}", { label: t(rule.label) })}
      />
    );
  }

  // Negara & mata uang disimpan sebagai kode ISO, tetapi yang dipilih orang
  // adalah namanya. Tanpa dua cabang ini keduanya jatuh ke kotak teks biasa,
  // dan supplier bisa mengetik "Indonesia" ke kolom yang hanya menerima "ID".
  if (rule?.source === "country") {
    return (
      <OptionSelect
        list="country"
        fallback={COUNTRY_FALLBACK}
        label={(o) => o.name}
        value={value}
        onChange={onChange}
        placeholder={t("Pilih Negara")}
      />
    );
  }

  if (rule?.source === "currency") {
    return (
      <OptionSelect
        list="currency"
        fallback={CURRENCY_FALLBACK}
        label={(o) => `${o.code} — ${o.name}`}
        value={value}
        onChange={onChange}
        placeholder={t("Pilih Mata Uang")}
      />
    );
  }

  // Bank disimpan menurut NAMANYA (singkatannya diturunkan dari nama itu).
  if (rule?.source === "bank") {
    return (
      <OptionSelect
        list="bank"
        fallback={BANK_FALLBACK}
        label={(o) => o.name}
        pick={(o) => o.name}
        value={value}
        onChange={onChange}
        placeholder={t("Pilih Bank")}
      />
    );
  }

  if (rule?.input === "textarea") {
    return (
      <textarea
        autoFocus={autoFocus}
        className={`${fixInputCls} min-h-20`}
        maxLength={rule.max_len}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }

  const digits = rule?.input === "digits";
  return (
    <input
      autoFocus={autoFocus}
      className={fixInputCls}
      type={rule?.input === "email" ? "email" : "text"}
      inputMode={digits ? "numeric" : undefined}
      maxLength={rule?.max_len}
      value={value}
      placeholder={rule ? "" : t("Isi data yang benar")}
      onChange={(e) => {
        const raw = e.target.value;
        onChange(digits ? raw.replace(/[^0-9]/g, "").slice(0, rule?.max_len ?? 30) : raw);
      }}
    />
  );
}

// ================= Alamat =================

const ADDRESS_KEYS = ["vendor.province", "vendor.city", "vendor.district", "vendor.village"];

export function isAddressKey(fixKey: string) {
  return ADDRESS_KEYS.includes(fixKey);
}

/**
 * Editor wilayah bertingkat: Provinsi → Kota/Kabupaten → Kecamatan → Kelurahan.
 *
 * Nilai yang tersimpan berupa nama, bukan kode, jadi saat dibuka komponen ini
 * menelusuri balik kodenya supaya daftar di bawahnya bisa dimuat. Bila nama
 * lama tidak ditemukan (mis. wilayah yang berganti nama), dropdown di bawahnya
 * dibiarkan kosong dan supplier memilih ulang dari atas.
 */
/**
 * Nama wilayah dicocokkan tanpa membedakan huruf besar/kecil. Data lama dan
 * hasil impor Excel sering berhuruf besar semua ("DENPASAR BARAT"), sementara
 * daftar wilayah memakai "Denpasar Barat" — tanpa ini kecamatannya tidak
 * dikenali dan kelurahan terkunci dengan "Pilih kecamatan dulu".
 */
const sameName = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase();

export function AddressEditor({
  values,
  onChange,
  editable,
  prefix = "vendor",
  labelClassName,
  required,
}: {
  /** Nilai saat ini per key, mis. { `${prefix}.province`: "Jawa Barat" } */
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
  /**
   * Tingkat mana yang boleh diubah. Tanpa ini, memilih kota otomatis menulis
   * ulang provinsi, kecamatan, dan kelurahan — padahal verifikator mungkin
   * hanya menolak kotanya. Yang tidak boleh diubah tetap TAMPIL, karena
   * memilih kota tanpa melihat provinsinya tidak masuk akal, tetapi terkunci.
   */
  editable?: (key: string) => boolean;
  /**
   * Awalan key keempat tingkat: "vendor" untuk Alamat Utama, "address.<id>"
   * (atau address.baru<N>) untuk alamat tambahan.
   */
  prefix?: string;
  /**
   * Gaya label & tanda wajib, supaya di formulir registrasi editor ini tampil
   * sama dengan isian di sekitarnya. Tanpa ini: label kecil layar perbaikan.
   */
  labelClassName?: string;
  required?: boolean;
}) {
  const { t } = useI18n();
  const can = (k: string) => (editable ? editable(k) : true);
  // Penulisan disaring di satu tempat: setiap pengosongan tingkat bawah lewat
  // sini juga, jadi tidak ada jalur yang bisa menembus penguncian.
  const put = (key: string, value: string) => {
    if (can(key)) onChange(key, value);
  };
  const province = values[`${prefix}.province`] ?? "";
  const city = values[`${prefix}.city`] ?? "";
  const district = values[`${prefix}.district`] ?? "";
  const village = values[`${prefix}.village`] ?? "";

  const [provinces, setProvinces] = useState<Wilayah[]>([]);
  // Kota disimpan bersama kode provinsinya, supaya daftar provinsi lain tidak
  // sempat tampil saat provinsi berganti.
  const [loadedCities, setLoadedCities] = useState<{ province: string; list: Wilayah[] }>({ province: "", list: [] });

  useEffect(() => {
    let alive = true;
    fetchProvinces()
      .then((p) => alive && setProvinces(p))
      .catch(() => {
        /* dropdown kosong; nilai yang tersimpan tetap tampil lewat displayLabel */
      });
    return () => {
      alive = false;
    };
  }, []);

  const provinceCode = useMemo(
    () => provinces.find((p) => sameName(p.name, province))?.code ?? "",
    [provinces, province]
  );

  useEffect(() => {
    let alive = true;
    if (provinceCode) {
      fetchRegencies(provinceCode)
        .then((list) => alive && setLoadedCities({ province: provinceCode, list }))
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [provinceCode]);
  const cities = loadedCities.province === provinceCode ? loadedCities.list : NO_WILAYAH;

  const cityCode = useMemo(() => cities.find((c) => sameName(c.name, city))?.code ?? "", [cities, city]);

  const [districts, setDistricts] = useState<Wilayah[]>([]);
  const [villages, setVillages] = useState<Wilayah[]>([]);
  const [loadingD, setLoadingD] = useState(false);
  const [loadingV, setLoadingV] = useState(false);

  // Kecamatan dimuat setiap kota berubah — termasuk saat halaman baru dibuka.
  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (!cityCode) {
        if (alive) setDistricts([]);
        return;
      }
      setLoadingD(true);
      try {
        const d = await fetchDistricts(cityCode);
        if (alive) setDistricts(d);
      } catch {
        if (alive) setDistricts([]);
      } finally {
        if (alive) setLoadingD(false);
      }
    };
    void load();
    return () => {
      alive = false;
    };
  }, [cityCode]);

  const districtCode = useMemo(
    () => districts.find((d) => sameName(d.name, district))?.code ?? "",
    [districts, district]
  );

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (!districtCode) {
        if (alive) setVillages([]);
        return;
      }
      setLoadingV(true);
      try {
        const v = await fetchVillages(districtCode);
        if (alive) setVillages(v);
      } catch {
        if (alive) setVillages([]);
      } finally {
        if (alive) setLoadingV(false);
      }
    };
    void load();
    return () => {
      alive = false;
    };
  }, [districtCode]);

  // Mengganti tingkat atas mengosongkan tingkat di bawahnya, supaya tidak
  // tersisa kecamatan dari kota yang lama.
  const pickProvince = (code: string) => {
    put(`${prefix}.province`, provinces.find((p) => p.code === code)?.name ?? "");
    put(`${prefix}.city`, "");
    put(`${prefix}.district`, "");
    put(`${prefix}.village`, "");
  };
  const pickCity = (code: string) => {
    put(`${prefix}.city`, cities.find((c) => c.code === code)?.name ?? "");
    put(`${prefix}.district`, "");
    put(`${prefix}.village`, "");
  };
  const pickDistrict = (code: string) => {
    put(`${prefix}.district`, districts.find((d) => d.code === code)?.name ?? "");
    put(`${prefix}.village`, "");
  };

  return (
    <div className={`grid grid-cols-1 sm:grid-cols-2 ${labelClassName ? "gap-4" : "gap-3"}`}>
      <Labeled className={labelClassName} required={required} label={t("Provinsi")}>
        <SearchableSelect
          options={provinces.map((p) => ({ value: p.code, label: p.name }))}
          selected={provinceCode}
          displayLabel={province}
          onSelect={pickProvince}
          placeholder={t("Pilih Provinsi")}
          disabled={!can(`${prefix}.province`)}
        />
      </Labeled>
      <Labeled className={labelClassName} required={required} label={t("Kota/Kabupaten")}>
        <SearchableSelect
          options={cities.map((c) => ({ value: c.code, label: c.name }))}
          selected={cityCode}
          displayLabel={city}
          onSelect={pickCity}
          placeholder={provinceCode ? t("Pilih Kota/Kabupaten") : t("Pilih provinsi dulu")}
          disabled={!provinceCode || !can(`${prefix}.city`)}
        />
      </Labeled>
      <Labeled className={labelClassName} required={required} label={t("Kecamatan")}>
        <SearchableSelect
          options={districts.map((d) => ({ value: d.code, label: d.name }))}
          selected={districtCode}
          displayLabel={district}
          onSelect={pickDistrict}
          placeholder={cityCode ? t("Pilih Kecamatan") : t("Pilih kota dulu")}
          disabled={!cityCode || !can(`${prefix}.district`)}
          loading={loadingD}
        />
      </Labeled>
      <Labeled className={labelClassName} required={required} label={t("Kelurahan/Desa")}>
        <SearchableSelect
          options={villages.map((v) => ({ value: v.name, label: v.name }))}
          selected={village}
          onSelect={(v) => put(`${prefix}.village`, v)}
          placeholder={districtCode ? t("Pilih Kelurahan/Desa") : t("Pilih kecamatan dulu")}
          disabled={!districtCode || !can(`${prefix}.village`)}
          loading={loadingV}
        />
      </Labeled>
    </div>
  );
}

const NO_WILAYAH: Wilayah[] = [];
const COUNTRY_FALLBACK: Option[] = COUNTRIES;
const CURRENCY_FALLBACK: Option[] = CURRENCIES;
const BANK_FALLBACK: Option[] = BANKS.map((b) => ({ code: b.abbr, name: b.name }));

/** Dropdown dari satu daftar yang diatur superadmin (lib/options). */
function OptionSelect({
  list,
  fallback,
  label,
  pick = (o) => o.code,
  value,
  onChange,
  placeholder,
  allowManualOther,
  manualPlaceholder,
  manualMaxLength,
}: {
  list: OptionList;
  fallback?: Option[];
  label: (o: Option) => string;
  pick?: (o: Option) => string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  allowManualOther?: boolean;
  manualPlaceholder?: string;
  manualMaxLength?: number;
}) {
  const opts = useOptions(list, fallback);
  const otherOption = allowManualOther
    ? opts.find((o) => o.name.trim().toLowerCase() === "other")
    : undefined;
  const otherValue = otherOption ? pick(otherOption) : "";
  const isOtherSelected =
    !!otherValue &&
    (value === otherValue || (!!value && !opts.some((o) => pick(o) === value)));
  const selected = isOtherSelected && value !== otherValue ? otherValue : value;
  const manualValue = isOtherSelected && value !== otherValue ? value : "";
  return (
    <>
      <SearchableSelect
        options={opts.map((o) => ({ value: pick(o), label: label(o) }))}
        selected={selected}
        onSelect={(next) =>
          onChange(next === otherValue && isOtherSelected && value !== otherValue ? value : next)
        }
        placeholder={placeholder}
      />
      {isOtherSelected && (
        <input
          className={`${fixInputCls} mt-2`}
          maxLength={manualMaxLength}
          value={manualValue}
          onChange={(e) => onChange(e.target.value)}
          placeholder={manualPlaceholder}
        />
      )}
    </>
  );
}

function Labeled({
  label,
  children,
  className,
  required,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
  required?: boolean;
}) {
  return (
    <label className="block">
      <span className={className ?? "mb-1 block text-[11px] font-semibold text-zinc-500"}>
        {label}
        {required && <span className="text-jne-red"> *</span>}
      </span>
      {children}
    </label>
  );
}
