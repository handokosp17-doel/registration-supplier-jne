"use client";

// Masa berlaku data vendor — kartu di halaman detail registrasi.
//
// Diletakkan di sini, bukan di dashboard, karena menetapkannya adalah keputusan
// tentang SATU vendor dan biasanya diambil sambil melihat dokumennya: sampai
// kapan aktanya berlaku, sampai kapan PKS-nya berjalan. Dari daftar, keputusan
// itu hanya bisa ditebak.
//
// Hanya muncul untuk registrasi yang sudah disetujui. Menetapkan masa berlaku
// pada data yang masih diverifikasi berarti menghitung mundur masa pakai data
// yang mungkin masih akan berubah — backend menolaknya juga.

import { useState } from "react";
import { adminJson, isSessionExpired } from "@/lib/adminAuth";
import { addMonths, agingOf, formatDateID } from "@/lib/aging";

/** Tombol cepat. Nilainya bulan, bukan tahun, supaya 18 bulan bisa ditambahkan. */
const PRESETS = [
  { label: "1 tahun", months: 12 },
  { label: "2 tahun", months: 24 },
  { label: "3 tahun", months: 36 },
];

/**
 * Role yang boleh menetapkan masa berlaku.
 *
 * Menyalin aturan backend (vendor.CanSetValidity) dengan sengaja: yang di sini
 * hanya menyembunyikan kendali supaya tidak menawarkan tombol yang pasti
 * ditolak. Penjaga sesungguhnya tetap di backend, dan halaman ini tidak boleh
 * dianggap sebagai salah satunya.
 */
export function canSetValidity(role: string): boolean {
  return role === "procurement" || role === "admin";
}

export default function ValidityCard({
  vendorId,
  validUntil,
  setBy,
  setAt,
  myRole,
  onSaved,
  onSessionExpired,
}: {
  vendorId: number;
  validUntil: string | null;
  setBy: string;
  setAt: string | null;
  myRole: string;
  onSaved: () => void;
  onSessionExpired: () => void;
}) {
  const boleh = canSetValidity(myRole);

  const [draft, setDraft] = useState(validUntil ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Acuan waktunya diambil saat komponen dibuat, bukan di setiap render:
  // aturan react-hooks/purity melarang membaca jam saat merender, dan kartu ini
  // toh tidak perlu berdetak.
  const [now] = useState(() => new Date(new Date().toDateString()));

  const aging = agingOf({ status: "approved", valid_until: validUntil }, now);

  const simpan = async (nilai: string) => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await adminJson(`/api/vendors/${vendorId}/validity`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ valid_until: nilai }),
      });
      setNotice(nilai ? "Masa berlaku tersimpan." : "Masa berlaku dihapus.");
      onSaved();
    } catch (e) {
      if (isSessionExpired(e)) return onSessionExpired();
      setError(e instanceof Error ? e.message : "Gagal menyimpan");
    } finally {
      setSaving(false);
    }
  };

  const pilihPreset = (months: number) => {
    const tanggal = addMonths(now, months);
    setDraft(tanggal);
    void simpan(tanggal);
  };

  return (
    <section className="mb-5 rounded-2xl border border-jne-border bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-jne-navy">Masa Berlaku Data</h3>
          <p className="mt-0.5 text-xs text-zinc-500">
            Sampai kapan data supplier ini boleh dipakai. Supplier dan tim Procurement
            menerima pengingat 30 hari dan 7 hari sebelum berakhir.
          </p>
        </div>
        <StatusBadge kind={aging.kind} days={aging.days} validUntil={validUntil} />
      </div>

      {validUntil && (
        <p className="mt-3 text-xs text-zinc-500">
          Berlaku sampai <span className="font-semibold text-jne-navy">{formatDateID(validUntil)}</span>
          {setBy && (
            <>
              {" · ditetapkan "}
              <span className="font-semibold text-zinc-600">{setBy}</span>
              {setAt && ` pada ${setAt}`}
            </>
          )}
        </p>
      )}

      {!boleh ? (
        // Tim lain tetap melihat tanggalnya — mereka perlu tahu data ini masih
        // berlaku atau tidak — tetapi tidak melihat kendali yang bukan haknya.
        !validUntil && (
          <p className="mt-3 text-xs text-zinc-400">
            Belum ditetapkan. Hanya tim Procurement yang dapat menetapkannya.
          </p>
        )
      ) : (
        <div className="mt-4 border-t border-jne-border/60 pt-4">
          <div className="flex flex-wrap items-end gap-2">
            {PRESETS.map((p) => (
              <button
                key={p.months}
                type="button"
                disabled={saving}
                onClick={() => pilihPreset(p.months)}
                title={`Berlaku sampai ${formatDateID(addMonths(now, p.months))}`}
                className="rounded-lg border border-jne-border bg-white px-3 py-2 text-xs font-bold text-jne-navy transition-all hover:bg-jne-bg disabled:opacity-50"
              >
                {p.label}
              </button>
            ))}

            <span className="mx-1 hidden self-center text-xs text-zinc-300 sm:inline">atau</span>

            {/* Tanggal bebas untuk kontrak yang tidak bulat setahun. Tombol
                cepat mengisi kolom ini juga, jadi yang terlihat setelah diklik
                adalah tanggalnya — bukan sekadar tombol yang menyala. */}
            <label className="flex flex-col gap-1">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                Tanggal berakhir
              </span>
              <input
                type="date"
                value={draft}
                min={addMonths(now, 0)}
                onChange={(e) => setDraft(e.target.value)}
                className="rounded-lg border border-jne-border bg-white px-3 py-2 text-sm text-zinc-800 shadow-sm focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20"
              />
            </label>

            <button
              type="button"
              disabled={saving || draft === (validUntil ?? "")}
              onClick={() => void simpan(draft)}
              className="rounded-lg bg-jne-red px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:bg-jne-red-dark disabled:opacity-40"
            >
              {saving ? "Menyimpan…" : "Simpan"}
            </button>

            {validUntil && (
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setDraft("");
                  void simpan("");
                }}
                className="rounded-lg px-3 py-2 text-xs font-semibold text-zinc-500 transition-all hover:bg-jne-bg hover:text-jne-navy disabled:opacity-40"
              >
                Hapus
              </button>
            )}
          </div>

          {error && <p className="mt-2 text-xs font-semibold text-jne-red">{error}</p>}
          {notice && <p className="mt-2 text-xs font-semibold text-emerald-700">{notice}</p>}
        </div>
      )}
    </section>
  );
}

function StatusBadge({
  kind,
  days,
  validUntil,
}: {
  kind: string;
  days: number;
  validUntil: string | null;
}) {
  if (kind === "unset") {
    return (
      <span className="rounded-full bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-700">
        Belum ditetapkan
      </span>
    );
  }
  if (kind === "expired") {
    return (
      <span className="rounded-full bg-red-50 px-2.5 py-1 text-[11px] font-bold text-jne-red">
        Kedaluwarsa {-days} hari
      </span>
    );
  }
  if (kind === "soon") {
    return (
      <span
        className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-800"
        title={`Berlaku sampai ${formatDateID(validUntil)}`}
      >
        {days === 0 ? "Berakhir hari ini" : `${days} hari lagi`}
      </span>
    );
  }
  return (
    <span
      className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700"
      title={`Berlaku sampai ${formatDateID(validUntil)}`}
    >
      Berlaku · {days} hari lagi
    </span>
  );
}
