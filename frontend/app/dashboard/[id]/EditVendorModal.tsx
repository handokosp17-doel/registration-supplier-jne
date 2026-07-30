"use client";

// Form edit data registrasi + kolom master ERP.
// Tetap berupa dialog karena ini form isian, bukan halaman untuk dibaca.

import { useState } from "react";
import { Vendor } from "../../../lib/types";
import { adminJson, isSessionExpired } from "../../../lib/adminAuth";

/** Field yang bisa diedit staf, dikelompokkan sesuai bagian di form registrasi. */
const EDIT_FIELDS: { group: string; fields: { key: string; label: string }[] }[] = [
  {
    group: "Data Supplier",
    fields: [
      { key: "vendor_name", label: "Nama Vendor" },
      { key: "record_type", label: "Record Type" },
      { key: "address_type", label: "Jenis Alamat" },
      { key: "address", label: "Alamat" },
      { key: "province", label: "Provinsi" },
      { key: "city", label: "Kota/Kabupaten" },
      { key: "postal_code", label: "Kode Pos" },
    ],
  },
  {
    group: "Kontak Utama (kontak #1)",
    fields: [
      { key: "contact_name", label: "Nama Kontak" },
      { key: "contact_type", label: "Tipe Kontak" },
      { key: "phone", label: "Nomor Handphone" },
      { key: "email", label: "Email (supplier)" },
      { key: "fax", label: "Fax" },
    ],
  },
  {
    group: "Pajak",
    fields: [
      { key: "npwp_name", label: "Nama NPWP" },
      { key: "npwp_nitku", label: "NPWP / NITKU" },
      { key: "npwp_address", label: "Alamat NPWP" },
      { key: "pkp_status", label: "Status PKP" },
    ],
  },
  {
    group: "Bank",
    fields: [
      { key: "payment_method", label: "Metode Pembayaran" },
      { key: "bank_group", label: "Bank Grup" },
      { key: "bank_name", label: "Nama Bank (kode)" },
      { key: "bank_account_name", label: "Nama Pemilik Rekening" },
      { key: "bank_account_number", label: "No. Rekening" },
    ],
  },
  {
    group: "Master ERP (diisi manual saat staging)",
    fields: [
      { key: "vendor_code", label: "Vendor Code" },
      { key: "vendor_group", label: "Vendor Group" },
      { key: "business_relationship", label: "Business Relationship" },
      { key: "business_unit", label: "Business Unit" },
      { key: "sales_tax_group", label: "Sales Tax Group" },
      { key: "payment_terms", label: "Payment Terms" },
      { key: "pay_group", label: "Pay Group" },
      { key: "bank_description", label: "Bank Description" },
      { key: "bank_code", label: "Bank Code" },
    ],
  },
];

export default function EditVendorModal({
  vendor,
  onClose,
  onSaved,
}: {
  vendor: Vendor;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    const source = vendor as unknown as Record<string, unknown>;
    EDIT_FIELDS.forEach((g) => g.fields.forEach((f) => (initial[f.key] = String(source[f.key] ?? ""))));
    return initial;
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const save = async () => {
    setSaving(true);
    setErr("");
    try {
      await adminJson(`/api/vendors/${vendor.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      onSaved();
    } catch (e) {
      if (isSessionExpired(e)) return;
      setErr(e instanceof Error ? e.message : "Gagal menyimpan");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-jne-border px-5 py-3">
          <div>
            <h3 className="text-sm font-bold text-jne-navy">Edit Registrasi</h3>
            <p className="text-xs text-zinc-400">
              {vendor.registration_no} · {vendor.vendor_name}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-lg leading-none text-zinc-400 hover:bg-jne-bg hover:text-jne-navy"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 overflow-auto p-5">
          {err && (
            <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-jne-red">
              {err}
            </div>
          )}

          {EDIT_FIELDS.map((g) => (
            <div key={g.group} className="mb-5">
              <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-jne-navy/60">{g.group}</div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {g.fields.map((f) => (
                  <label key={f.key} className="block">
                    <span className="mb-1 block text-xs font-semibold text-zinc-500">{f.label}</span>
                    <input
                      className="w-full rounded-lg border border-jne-border bg-white px-3 py-2 text-sm text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20"
                      value={form[f.key] ?? ""}
                      onChange={(e) => setForm((s) => ({ ...s, [f.key]: e.target.value }))}
                    />
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="flex justify-end gap-2 border-t border-jne-border px-5 py-3">
          <button
            onClick={onClose}
            className="rounded-lg border border-jne-border px-4 py-2 text-sm font-semibold text-zinc-600 hover:bg-jne-bg"
          >
            Batal
          </button>
          <button
            onClick={save}
            disabled={saving}
            className="rounded-lg bg-jne-red px-5 py-2 text-sm font-bold text-white hover:bg-jne-red-dark disabled:opacity-50"
          >
            {saving ? "Menyimpan…" : "Simpan Perubahan"}
          </button>
        </div>
      </div>
    </div>
  );
}
