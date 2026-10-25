"use client";

// Masa berlaku supplier — kartu di halaman detail registrasi.
//
// Diletakkan di sini, bukan hanya di dashboard, karena menetapkannya adalah
// keputusan tentang SATU vendor dan biasanya diambil sambil melihat dokumennya:
// sampai kapan aktanya berlaku, sampai kapan PKS-nya berjalan. Dari daftar,
// keputusan itu hanya bisa ditebak.
//
// Hanya muncul untuk registrasi yang sudah disetujui. Menetapkan masa berlaku
// pada data yang masih diverifikasi berarti menghitung mundur masa pakai data
// yang mungkin masih akan berubah — backend menolaknya juga.
//
// Kartunya sendiri kini hanya melaporkan keadaan; penyetelannya pindah ke
// ValidityDialog, popup yang sama persis dengan yang dipakai dashboard.
// Sebelumnya kendali itu digelar di sini — tiga tombol preset, satu kolom
// tanggal, tombol Simpan, tombol Hapus — sehingga satu halaman yang isinya
// pemeriksaan data menyimpan sebaris formulir yang jarang dipakai, dan logika
// simpannya ditulis dua kali di dua berkas yang harus terus disamakan.

import { useState } from "react";
import { agingOf, formatDateID } from "@/lib/aging";
import ValidityDialog from "../../ValidityDialog";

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
  vendorName,
  validUntil,
  setBy,
  setAt,
  myRole,
  onSaved,
  onSessionExpired,
}: {
  vendorId: number;
  vendorName: string;
  validUntil: string | null;
  setBy: string;
  setAt: string | null;
  myRole: string;
  onSaved: () => void;
  onSessionExpired: () => void;
}) {
  const boleh = canSetValidity(myRole);
  const [open, setOpen] = useState(false);

  // Acuan waktunya diambil saat komponen dibuat, bukan di setiap render:
  // aturan react-hooks/purity melarang membaca jam saat merender, dan kartu ini
  // toh tidak perlu berdetak.
  const [now] = useState(() => new Date(new Date().toDateString()));

  const aging = agingOf({ status: "approved", valid_until: validUntil }, now);

  return (
    <section className="mb-5 rounded-2xl border border-jne-border bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-jne-navy">Masa Berlaku Supplier</h3>
          <p className="mt-0.5 text-xs text-zinc-500">
            Sampai kapan data supplier ini boleh dipakai. Supplier dan tim Procurement
            menerima pengingat 30 hari dan 7 hari sebelum berakhir.
          </p>

          {validUntil && (
            <p className="mt-2 text-xs text-zinc-500">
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

          {/* Tim lain tetap melihat tanggalnya — mereka perlu tahu data ini
              masih berlaku atau tidak — tetapi tidak melihat kendali yang bukan
              haknya. */}
          {!boleh && !validUntil && (
            <p className="mt-2 text-xs text-zinc-400">
              Belum ditetapkan. Hanya tim Procurement yang dapat menetapkannya.
            </p>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <StatusBadge kind={aging.kind} days={aging.days} validUntil={validUntil} />
          {boleh && (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="rounded-lg bg-jne-red px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:bg-jne-red-dark"
            >
              {validUntil ? "Ubah" : "Atur"}
            </button>
          )}
        </div>
      </div>

      {open && (
        <ValidityDialog
          vendorId={vendorId}
          vendorName={vendorName}
          validUntil={validUntil}
          onClose={() => setOpen(false)}
          onSaved={onSaved}
          onSessionExpired={onSessionExpired}
        />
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
