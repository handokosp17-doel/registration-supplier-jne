"use client";

// Antrean email yang belum sampai.
//
// Panel ini punya dua tempat tinggal, dan keduanya menuntut perilaku berbeda:
//
//   di dashboard (showWhenEmpty tidak diisi) — muncul hanya kalau ada yang
//     perlu dilihat. Dashboard tidak butuh kartu tetap berisi "0 email gagal",
//     karena kartu yang selalu ada akan berhenti dibaca justru pada hari ia
//     akhirnya berisi sesuatu.
//
//   di menu Sistem (showWhenEmpty) — SELALU mengatakan sesuatu. Orang yang
//     menekan "Sistem" sedang bertanya; mengembalikan layar kosong bukan
//     jawaban. Versi sebelumnya mengembalikan null di sini, dan yang tersisa di
//     layar hanyalah satu kalimat menggantung — "Antrean yang sehat tidak
//     menampilkan apa pun di sini." — tanpa apa pun yang dijelaskannya.
//
// Endpointnya khusus admin. Alih-alih menanyakan peran lebih dulu lalu memilih
// merender atau tidak, komponen ini cukup memanggil dan menyesuaikan diri bila
// ditolak: server tetap penjaga sebenarnya, dan satu permintaan lebih sedikit.

import { useCallback, useEffect, useState } from "react";
import {
  EMAIL_STATUS_CLASS,
  EMAIL_STATUS_LABEL,
  EmailQueueEntry,
  EmailQueueSummary,
} from "@/lib/types";
import { adminJson, isSessionExpired } from "@/lib/adminAuth";
import { useI18n } from "@/lib/i18n";

interface QueueResponse {
  summary: EmailQueueSummary;
  entries: EmailQueueEntry[];
}

export default function EmailQueuePanel({
  onSessionExpired,
  showWhenEmpty,
}: {
  onSessionExpired: () => void;
  /** Tetap tampilkan keadaan antrean walaupun sedang bersih. Lihat catatan di atas. */
  showWhenEmpty?: boolean;
}) {
  const { t, tf } = useI18n();
  const [data, setData] = useState<QueueResponse | null>(null);
  // Dibedakan dari data === null: "belum dijawab" dan "ditolak" terlihat sama
  // dari luar, padahal yang pertama tidak boleh menampilkan apa-apa dulu.
  const [phase, setPhase] = useState<"loading" | "ready" | "denied">("loading");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<number | "all" | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(() => {
    adminJson<QueueResponse>("/api/email-queue")
      .then((d) => {
        setData(d);
        setPhase("ready");
      })
      .catch((e: Error) => {
        if (isSessionExpired(e)) return onSessionExpired();
        // Bukan admin, atau antreannya belum bisa dibaca.
        setData(null);
        setPhase("denied");
      });
  }, [onSessionExpired]);

  useEffect(load, [load]);

  const retry = async (id?: number) => {
    setBusy(id ?? "all");
    setError("");
    setNotice("");
    try {
      const res = await adminJson<{ message?: string }>("/api/email-queue/retry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(id ? { id } : {}),
      });
      setNotice(res.message ?? t("Dimasukkan kembali ke antrean."));
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Gagal mengirim ulang"));
    } finally {
      setBusy(null);
    }
  };

  const summary = data?.summary;
  const entries = data?.entries ?? [];
  const bersih = Boolean(summary) && summary!.pending === 0 && summary!.failed === 0;

  if (phase === "loading") return null;

  if (!summary || bersih) {
    if (!showWhenEmpty) return null;
    return (
      <Quiet
        text={
          phase === "denied"
            ? t("Antrean email hanya dapat dilihat dengan akun admin.")
            : t("Antrean email bersih — tidak ada yang gagal atau menunggu kirim.")
        }
        ok={phase !== "denied"}
      />
    );
  }

  const tone = summary.failed > 0 ? "red" : "amber";

  return (
    <section
      className={`mb-5 overflow-hidden rounded-2xl border bg-white shadow-sm ${
        tone === "red" ? "border-danger-200" : "border-warning-200"
      }`}
    >
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={`flex w-full flex-wrap items-center gap-2 px-4 py-3 text-left transition-colors sm:px-5 ${
          tone === "red" ? "bg-danger-50/60 hover:bg-danger-50" : "bg-warning-50/60 hover:bg-warning-50"
        }`}
      >
        <h2 className="text-sm font-bold text-jne-navy">{t("Antrean Email")}</h2>

        {summary.failed > 0 && (
          <span className="rounded-full bg-danger-100 px-2 py-0.5 text-[11px] font-bold text-jne-red">
            {tf("{n} gagal", { n: summary.failed })}
          </span>
        )}
        {summary.pending > 0 && (
          <span className="rounded-full bg-warning-100 px-2 py-0.5 text-[11px] font-bold text-warning-800">
            {tf("{n} menunggu", { n: summary.pending })}
          </span>
        )}

        <span className="ml-auto text-zinc-400" aria-hidden>
          {open ? "▲" : "▼"}
        </span>
      </button>

      {/* Kalimat penjelas selalu terlihat, bahkan saat panel tertutup: yang
          membaca dashboard belum tentu tahu apa arti "3 gagal". */}
      <p className="border-t border-jne-border/60 px-4 py-2 text-[11px] leading-relaxed text-zinc-500 sm:px-5">
        {summary.failed > 0 ? (
          t(
            "Ada email yang berhenti dicoba setelah beberapa kali gagal — penerimanya belum menerima apa pun. Perbaiki penyebabnya, lalu kirim ulang."
          )
        ) : (
          t("Email berikut sedang menunggu giliran kirim. Sistem mencoba ulang sendiri.")
        )}
      </p>

      {notice && (
        <p className="border-t border-success-200 bg-success-50 px-4 py-2.5 text-xs font-medium text-success-800 sm:px-5">
          {notice}
        </p>
      )}
      {error && (
        <p className="border-t border-danger-200 bg-danger-50 px-4 py-2.5 text-xs font-medium text-jne-red sm:px-5">
          {error}
        </p>
      )}

      {open && (
        <>
          {summary.failed > 0 && (
            <div className="border-t border-jne-border/60 px-4 py-2.5 sm:px-5">
              <button
                onClick={() => retry()}
                disabled={busy !== null}
                className="rounded-lg bg-jne-navy px-3.5 py-2 text-xs font-bold text-white transition-all hover:bg-jne-navy/90 disabled:opacity-50"
              >
                {busy === "all"
                  ? t("Mengantre…")
                  : tf("Kirim ulang {n} email gagal", { n: summary.failed })}
              </button>
            </div>
          )}

          <ul className="divide-y divide-jne-border/60 border-t border-jne-border/60">
            {entries.map((e) => (
              <li key={e.id} className="px-4 py-3 sm:px-5">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className="min-w-0 break-all text-sm font-semibold text-jne-navy">
                    {e.recipient}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${EMAIL_STATUS_CLASS[e.status]}`}
                  >
                    {t(EMAIL_STATUS_LABEL[e.status])}
                  </span>
                  <span className="text-[11px] text-zinc-400">
                    {tf("percobaan {n}/{max}", { n: e.attempts, max: e.max_attempts })}
                  </span>
                </div>

                <p className="mt-0.5 break-words text-xs text-zinc-600">{e.subject}</p>

                {/* Pesan errornya ditampilkan apa adanya. Ia memang teknis, tapi
                    justru itu yang dibutuhkan orang yang akan memperbaikinya. */}
                {e.last_error && (
                  <p className="mt-1 break-words rounded bg-jne-bg px-2 py-1 font-mono text-[10px] leading-relaxed text-zinc-500">
                    {e.last_error}
                  </p>
                )}

                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-[11px] text-zinc-400">
                    {e.status === "failed"
                      ? tf("Berhenti dicoba — masuk antrean {at}", { at: e.created_at })
                      : tf("Dicoba lagi {at}", { at: e.next_attempt_at })}
                  </span>
                  <button
                    onClick={() => retry(e.id)}
                    disabled={busy !== null}
                    className="rounded-lg border border-jne-border px-2.5 py-1 text-[11px] font-semibold text-jne-navy transition-all hover:bg-jne-bg disabled:opacity-50"
                  >
                    {busy === e.id ? t("Mengantre…") : t("Kirim ulang")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/**
 * Keadaan yang tidak menuntut apa pun, tetapi tetap perlu dikatakan.
 *
 * Sengaja tidak berbentuk kartu berwarna seperti panel di atasnya: yang ini
 * kabar baik, dan kabar baik yang digambar sekeras kabar buruk akan menumpulkan
 * keduanya.
 */
function Quiet({ text, ok }: { text: string; ok: boolean }) {
  return (
    <div className="mb-5 flex items-center gap-2 rounded-2xl border border-jne-border bg-white px-4 py-3 shadow-sm sm:px-5">
      <span
        className={`size-[7px] shrink-0 rounded-full ${ok ? "bg-success-500" : "bg-zinc-300"}`}
        aria-hidden
      />
      <p className="text-xs text-zinc-500">{text}</p>
    </div>
  );
}
