"use client";

// Menonaktifkan & menghapus registrasi — dua tahap, dua tombol yang berbeda.
//
// Tahap satu (Nonaktifkan) bisa dibatalkan: registrasinya hilang dari daftar
// kerja dan dari export, tetapi barisnya, riwayatnya, dan dokumennya utuh.
// Tahap dua (Hapus permanen) tidak bisa dibatalkan, dan baru muncul setelah
// tahap satu dijalankan — backend menolaknya juga bila dilewati.
//
// Kartunya berdiri paling bawah halaman, di luar panel verifikasi, dan diberi
// tepi merah. Tindakan yang tidak bisa dibatalkan tidak boleh duduk di antara
// tombol-tombol yang dipakai setiap hari.

import { useState } from "react";
import { adminFetch, isSessionExpired } from "@/lib/adminAuth";
import { canSetValidity } from "./ValidityCard";

export default function RemovalCard({
  vendorId,
  vendorName,
  registrationNo,
  deactivatedAt,
  deactivatedBy,
  deactivationReason,
  myRole,
  onChanged,
  onDeleted,
  onSessionExpired,
}: {
  vendorId: number;
  vendorName: string;
  registrationNo: string;
  deactivatedAt: string;
  deactivatedBy: string;
  deactivationReason: string;
  myRole: string;
  onChanged: () => void;
  onDeleted: () => void;
  onSessionExpired: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  /** Teks konfirmasi yang diketik sebelum penghapusan permanen. */
  const [confirm, setConfirm] = useState("");
  const [confirming, setConfirming] = useState(false);

  // Menyalin aturan backend (vendor.CanRemove) hanya supaya tombol yang pasti
  // ditolak tidak ditawarkan. Penjaganya tetap di server.
  if (!canSetValidity(myRole)) return null;

  const nonaktif = deactivatedAt !== "";

  const panggil = async (path: string, body?: unknown, method = "PUT") => {
    setBusy(true);
    setError("");
    try {
      const res = await adminFetch(`/api/vendors/${vendorId}${path}`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Gagal memproses permintaan");
      return true;
    } catch (e) {
      if (isSessionExpired(e)) {
        onSessionExpired();
        return false;
      }
      setError(e instanceof Error ? e.message : "Gagal memproses permintaan");
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mb-5 overflow-hidden rounded-2xl border border-red-200 bg-white shadow-sm">
      <header className="border-b border-red-200 bg-red-50/60 px-5 py-3">
        <h2 className="text-sm font-bold text-jne-red">Nonaktifkan &amp; Hapus</h2>
        <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-600">
          Dua langkah terpisah. Menonaktifkan bisa dibatalkan; menghapus tidak.
        </p>
      </header>

      <div className="space-y-4 px-5 py-4">
        {nonaktif ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-xs text-amber-900">
            <p className="font-bold">Registrasi ini nonaktif.</p>
            <p className="mt-0.5">
              Dinonaktifkan oleh {deactivatedBy || "tim internal"} · {deactivatedAt}
            </p>
            {deactivationReason && <p className="mt-0.5">Alasan: {deactivationReason}</p>}
          </div>
        ) : (
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-zinc-500">
              Alasan menonaktifkan <span className="font-normal text-zinc-400">(opsional, tercatat di riwayat)</span>
            </label>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="mis. vendor sudah tidak bekerja sama sejak 2026"
              className="w-full rounded-lg border border-jne-border px-3 py-2 text-xs text-zinc-800 focus:border-jne-navy focus:outline-none focus:ring-2 focus:ring-jne-navy/15"
            />
          </div>
        )}

        {error && <p className="text-[11px] font-semibold text-jne-red">{error}</p>}

        <div className="flex flex-wrap items-center justify-end gap-2">
          {nonaktif ? (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                if (await panggil("/reactivate")) onChanged();
              }}
              className="rounded-lg border border-jne-navy/25 bg-white px-3.5 py-1.5 text-[11px] font-bold text-jne-navy transition hover:border-jne-navy hover:bg-jne-bg disabled:opacity-50"
            >
              Aktifkan kembali
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                if (await panggil("/deactivate", { reason })) onChanged();
              }}
              className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-1.5 text-[11px] font-bold text-amber-900 transition hover:bg-amber-100 disabled:opacity-50"
            >
              Nonaktifkan
            </button>
          )}
        </div>

        {/* Tahap dua hanya ada setelah tahap satu. Menampilkannya sebagai tombol
            mati yang selalu terlihat justru mengajak mencobanya. */}
        {nonaktif && (
          <div className="rounded-lg border border-red-200 bg-red-50/40 px-3 py-3">
            <p className="text-[11px] font-bold text-jne-red">Hapus permanen</p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-600">
              Menghapus baris registrasi {registrationNo}, seluruh kontak, rekening, objek pajak, riwayat
              verifikasi, dan berkas dokumen yang pernah diunggah. Tidak bisa dibatalkan.
            </p>

            {confirming ? (
              <>
                <label className="mt-2.5 block text-[11px] font-semibold text-zinc-600">
                  Ketik <span className="font-mono font-bold text-jne-red">{registrationNo}</span> untuk
                  memastikan Anda menghapus registrasi yang benar.
                </label>
                <input
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  autoFocus
                  className="mt-1 w-full rounded-lg border border-red-200 bg-white px-3 py-2 font-mono text-xs text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20"
                />
                <div className="mt-2.5 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirming(false);
                      setConfirm("");
                    }}
                    className="rounded-lg border border-jne-border px-3 py-1.5 text-[11px] font-semibold text-zinc-600 transition hover:bg-white"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={busy || confirm.trim() !== registrationNo}
                    onClick={async () => {
                      if (await panggil("", undefined, "DELETE")) onDeleted();
                    }}
                    className="rounded-lg bg-jne-red px-3.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-jne-red-dark disabled:opacity-40"
                  >
                    {busy ? "Menghapus…" : `Hapus ${vendorName}`}
                  </button>
                </div>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                className="mt-2.5 rounded-lg border border-red-300 bg-white px-3.5 py-1.5 text-[11px] font-bold text-jne-red transition hover:bg-red-50"
              >
                Hapus permanen…
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
