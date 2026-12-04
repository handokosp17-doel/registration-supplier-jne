"use client";

// Satu kartu ALAMAT TAMBAHAN di formulir registrasi (kartu #2 dst.).
//
// Alamat Utama (#1) tetap diisi lewat isian formulir yang sudah ada, karena ia
// disimpan di kolom vendors dan dipakai di mana-mana. Kartu ini untuk kantor
// lain atas nama perusahaan yang sama — mis. alamat penagihan yang berbeda
// dari alamat pengiriman PO (Data Model 2026-12: alamat Multiple + Peruntukan
// Alamat).
//
// Wilayah di Indonesia dipilih lewat AddressEditor yang sama dengan layar
// perbaikan data, jadi yang tersimpan selalu nama wilayah dari daftar resmi.

import { AddressEditor } from "@/components/FieldEditor";
import SearchableSelect from "@/components/SearchableSelect";
import { useI18n } from "@/lib/i18n";
import type { Option } from "@/lib/options";

export interface ExtraAddress {
  address_type: string;
  address_purpose: string;
  country: string;
  province: string;
  city: string;
  district: string;
  village: string;
  postal_code: string;
  address: string;
}

export const emptyExtraAddress = (): ExtraAddress => ({
  address_type: "",
  address_purpose: "",
  country: "ID",
  province: "",
  city: "",
  district: "",
  village: "",
  postal_code: "",
  address: "",
});

const REGION = ["province", "city", "district", "village"] as const;
const PREFIX = "alamat";

/**
 * Pesan kesalahan pertama kartu ini, atau null bila sudah lengkap. `nomor` =
 * nomor kartunya (Alamat Utama #1, jadi alamat tambahan mulai #2).
 */
export function extraAddressError(
  a: ExtraAddress,
  nomor: number,
  tf: (s: string, v: Record<string, string | number>) => string
): string | null {
  const wajib = (label: string) => tf("Alamat #{n}: {label} wajib diisi.", { n: nomor, label });
  if (!a.address_type) return wajib("Jenis Alamat");
  if (!a.country) return wajib("Negara");
  if (!a.province.trim()) return wajib("Provinsi");
  if (!a.city.trim()) return wajib("Kota/Kabupaten");
  if (a.country === "ID") {
    if (!a.district.trim()) return wajib("Kecamatan");
    if (!a.village.trim()) return wajib("Kelurahan/Desa");
    if (!/^\d{5}$/.test(a.postal_code.trim())) return tf("Alamat #{n}: Kode Pos harus 5 angka.", { n: nomor });
  } else if (!a.postal_code.trim()) {
    return wajib("Kode Pos");
  }
  if (a.address.trim().length < 5) return wajib("Alamat Lengkap");
  return null;
}

export default function ExtraAddressCard({
  nomor,
  value,
  onChange,
  onRemove,
  addressTypes,
  addressPurposes,
  countries,
  inputCls,
  labelCls,
}: {
  nomor: number;
  value: ExtraAddress;
  onChange: (patch: Partial<ExtraAddress>) => void;
  onRemove: () => void;
  addressTypes: Option[];
  addressPurposes: Option[];
  countries: Option[];
  inputCls: string;
  /** Gaya label formulir induk, supaya kartu ini tampil sama dengan Alamat Utama. */
  labelCls: string;
}) {
  const { t } = useI18n();
  const foreign = value.country !== "ID";
  const label = (text: string, required = false) => (
    <span className={labelCls}>
      {text} {required && <span className="text-jne-red">*</span>}
    </span>
  );

  return (
    <div className="rounded-xl border border-jne-border bg-white shadow-sm transition-all duration-200 hover:shadow">
      <div className="flex items-center justify-between gap-3 rounded-t-xl border-b border-jne-border/50 bg-jne-bg px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-jne-navy text-xs font-bold text-white">
            {nomor}
          </span>
          <span className="text-sm font-semibold text-jne-navy">{t("Alamat Tambahan")}</span>
        </div>
        <button
          type="button"
          onClick={onRemove}
          title={t("Hapus alamat")}
          className="rounded-full p-1.5 text-zinc-400 transition hover:bg-danger-50 hover:text-jne-red"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 7h12M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2m1 0v12a1 1 0 01-1 1H8a1 1 0 01-1-1V7h10z" />
          </svg>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2">
        <div>
          {label(t("Jenis Alamat"), true)}
          <SearchableSelect
            options={addressTypes.map((x) => ({ value: x.code, label: t(x.name) }))}
            selected={value.address_type}
            onSelect={(v) => onChange({ address_type: v })}
            placeholder={t("Pilih Jenis Alamat")}
          />
        </div>
        <div>
          {label(t("Peruntukan Alamat"))}
          <SearchableSelect
            options={addressPurposes.map((x) => ({ value: x.code, label: t(x.name) }))}
            selected={value.address_purpose}
            onSelect={(v) => onChange({ address_purpose: v })}
            placeholder={t("Opsional")}
          />
        </div>
        <div className="sm:col-span-2">
          {label(t("Negara"), true)}
          <SearchableSelect
            options={countries.map((c) => ({ value: c.code, label: c.name }))}
            selected={value.country}
            onSelect={(v) =>
              // Ganti negara = wilayah lama tidak berlaku lagi.
              onChange({ country: v, province: "", city: "", district: "", village: "", postal_code: "" })
            }
            placeholder={t("Pilih Negara")}
          />
        </div>

        {foreign ? (
          <>
            <div>
              {label(t("State / Province"), true)}
              <input className={inputCls} value={value.province} onChange={(e) => onChange({ province: e.target.value })} />
            </div>
            <div>
              {label(t("City"), true)}
              <input className={inputCls} value={value.city} onChange={(e) => onChange({ city: e.target.value })} />
            </div>
          </>
        ) : (
          <div className="sm:col-span-2">
            <AddressEditor
              prefix={PREFIX}
              labelClassName={labelCls}
              required
              values={Object.fromEntries(REGION.map((r) => [`${PREFIX}.${r}`, value[r]]))}
              onChange={(key, v) => onChange({ [key.slice(PREFIX.length + 1)]: v } as Partial<ExtraAddress>)}
            />
          </div>
        )}

        <div>
          {label(t("Kode Pos"), true)}
          {foreign ? (
            <input className={inputCls} value={value.postal_code} maxLength={12} onChange={(e) => onChange({ postal_code: e.target.value })} />
          ) : (
            <input
              className={inputCls}
              inputMode="numeric"
              value={value.postal_code}
              onChange={(e) => onChange({ postal_code: e.target.value.replace(/\D/g, "").slice(0, 5) })}
              placeholder={t("mis. 12930")}
            />
          )}
        </div>
        <div className="sm:col-span-2">
          {label(t("Alamat Lengkap"), true)}
          <textarea
            className={`${inputCls} min-h-20`}
            value={value.address}
            onChange={(e) => onChange({ address: e.target.value })}
            placeholder={t("Jl. Gatot Subroto No. 88, RT/RW, Kelurahan, Kecamatan")}
          />
        </div>
      </div>
    </div>
  );
}
