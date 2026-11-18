"use client";

// Linimasa perjalanan satu registrasi.
//
// Menggantikan lencana status. Lencana hanya menjawab "sekarang di mana",
// padahal yang biasanya ditanyakan supplier adalah "sudah sampai mana, dan
// tinggal apa lagi" — dua pertanyaan yang tidak terjawab oleh satu kata.
//
// Ini juga alasan kartu ringkasan angka dihapus dari portal: satu supplier
// hanya punya satu registrasi, jadi tiga kartu berisi 0, 0, dan 1 tidak
// menyampaikan apa pun yang tidak sudah terlihat di sini.

import { Vendor } from "@/lib/types";
import { useI18n } from "@/lib/i18n";
import styles from "./RegistrationTimeline.module.css";

export type StepState = "done" | "active" | "alert" | "todo";

export interface Step {
  label: string;
  caption: string;
  state: StepState;
}

/**
 * Tiga langkah dasar (Terkirim → Diverifikasi → Disetujui), ditambah dua
 * langkah perubahan data HANYA bila supplier pernah mengajukan ubah data.
 *
 * Supplier yang belum pernah mengajukan perubahan tidak perlu melihat dua
 * langkah abu-abu "Perubahan diajukan — Belum ada" yang tidak berarti apa pun
 * baginya. Begitu ia mengajukan, langkah 4 & 5 muncul dan tetap ada: keputusan
 * mengisi langkah kelima, pengajuan berikutnya kembali ke langkah empat —
 * relnya tidak pernah memendek lagi.
 *
 * Tidak satu pun captionnya menyebut tim. Verifikasi paralel tiga tim adalah
 * cara JNE bekerja di dalam; dari luar yang bisa dijawab hanya "sudah sampai
 * mana".
 */
function buildSteps(v: Vendor, t: (s: string) => string, tf: (s: string, vars: Record<string, string | number>) => string): Step[] {
  const status = v.status ?? "submitted";
  const sent = v.submitted_at ?? "";
  const decided = v.reviewed_at ?? "";
  const pending = v.edit_request_status === "pending";
  const lastChange = v.last_change_status ?? "";
  const lastChangeAt = v.last_change_at ?? "";
  // Pernah mengajukan ubah data: sedang menunggu, sedang dibuka, atau sudah
  // diputuskan. Hanya saat itu langkah 4 & 5 ditampilkan.
  const adaAjuan = pending || v.edit_request_status === "approved" || lastChange !== "";

  // Langkah 4 & 5 sama untuk setiap cabang status di bawah, jadi disusun
  // sekali di sini.
  const ajuan: Step = pending
    ? { label: t("Perubahan diajukan"), caption: t("Menunggu keputusan"), state: "active" }
    : lastChange
      ? { label: t("Perubahan diajukan"), caption: t("Sudah diputuskan"), state: "done" }
      : { label: t("Perubahan diajukan"), caption: t("Belum ada"), state: "todo" };

  const hasil: Step = (() => {
    if (pending || !lastChange) {
      return { label: t("Perubahan selesai"), caption: "—", state: "todo" };
    }
    if (lastChange === "rejected") {
      return { label: t("Perubahan ditolak"), caption: lastChangeAt || t("Tidak disetujui"), state: "alert" };
    }
    return { label: t("Perubahan diterapkan"), caption: lastChangeAt || "—", state: "done" };
  })();

  const lanjutan: Step[] = adaAjuan ? [ajuan, hasil] : [];

  if (status === "draft") {
    return [
      { label: t("Dibuat"), caption: v.created_at, state: "done" },
      { label: t("Dikirim"), caption: t("Belum dikirim"), state: "active" },
      { label: t("Diverifikasi"), caption: t("Menunggu giliran"), state: "todo" },
      { label: t("Disetujui"), caption: "—", state: "todo" },
    ];
  }

  const terkirim: Step = { label: t("Terkirim"), caption: sent || "—", state: "done" };

  if (status === "rejected") {
    return [
      terkirim,
      {
        label: t("Perlu diperbaiki"),
        caption: v.rejected_count ? tf("{n} data ditolak", { n: v.rejected_count }) : t("Ada data yang ditolak"),
        state: "alert",
      },
      { label: t("Disetujui"), caption: "—", state: "todo" },
      ...lanjutan,
    ];
  }

  if (status === "submitted") {
    return [
      terkirim,
      { label: t("Diverifikasi"), caption: t("Sedang diperiksa"), state: "active" },
      { label: t("Disetujui"), caption: "—", state: "todo" },
      ...lanjutan,
    ];
  }

  // Disetujui
  return [
    terkirim,
    { label: t("Diverifikasi"), caption: t("Selesai"), state: "done" },
    { label: t("Disetujui"), caption: decided || "—", state: "done" },
    ...lanjutan,
  ];
}

/** Format timestamp menjadi tanggal dan waktu singkat. */
function fmtDate(raw: string): { date: string; time: string } | null {
  if (!raw || raw === "—") return null;
  try {
    const d = new Date(raw);
    if (isNaN(d.getTime())) return null;
    return {
      date: d.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" }),
      time: d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }),
    };
  } catch {
    return null;
  }
}

// ─── Ikon SVG ───────────────────────────────────────────────────────────

function CheckIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5" aria-hidden>
      <path
        fillRule="evenodd"
        d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
        clipRule="evenodd"
      />
    </svg>
  );
}

function AlertIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5" aria-hidden>
      <path
        fillRule="evenodd"
        d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.168 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z"
        clipRule="evenodd"
      />
    </svg>
  );
}

function ClockIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className={className || "h-3 w-3"} aria-hidden>
      <path
        fillRule="evenodd"
        d="M10 18a8 8 0 100-16 8 8 0 000 16zm.75-13a.75.75 0 00-1.5 0v5c0 .414.336.75.75.75h4a.75.75 0 000-1.5h-3.25V5z"
        clipRule="evenodd"
      />
    </svg>
  );
}

// ─── Komponen ───────────────────────────────────────────────────────────

export default function RegistrationTimeline({ vendor }: { vendor: Vendor }) {
  const { t, tf } = useI18n();
  return <TimelineRail steps={buildSteps(vendor, t, tf)} />;
}

/**
 * Rel langkah-langkahnya saja. Dipakai linimasa registrasi dan tracker
 * permintaan ubah data (EditRequestTracker), supaya keduanya terbaca sebagai
 * satu bahasa visual.
 */
export function TimelineRail({ steps }: { steps: Step[] }) {
  const doneCount = steps.filter((s) => s.state === "done").length;
  // The track spans from dot 1 to dot N. If only the first dot is done,
  // the fill is 0% (just the starting point). All done = 100%.
  const pct = steps.length > 1 ? (Math.max(0, doneCount - 1) / (steps.length - 1)) * 100 : 0;

  // The track should start at the center of the first dot and end at the
  // center of the last dot. Each step occupies (100 / n)% of the width,
  // so the center of the first step is at (100 / n / 2)%.
  const stepWidth = 100 / steps.length;
  const trackInset = `${stepWidth / 2}%`;

  return (
    <div className={styles.root}>
      {/* ── Progress track (desktop) ── */}
      <div
        className={styles.track}
        style={{ left: trackInset, right: trackInset }}
        aria-hidden
      >
        <div className={styles.trackBg} />
        <div className={styles.trackFill} style={{ width: `${pct}%` }} />
      </div>

      {/* ── Steps ── */}
      <ol className={styles.steps}>
        {steps.map((s, i) => {
          const last = i === steps.length - 1;
          const nextDone = !last && steps[i + 1].state !== "todo";
          const parsed = fmtDate(s.caption);

          return (
            <li key={s.label} className={styles.step} data-state={s.state}>
              {/* Ruas penghubung vertikal (mobile) */}
              {!last && (
                <span
                  className={`${styles.connector} ${nextDone ? styles.connectorDone : ""}`}
                  aria-hidden
                />
              )}

              {/* Ikon titik */}
              <span className={`${styles.dot} ${styles[`dot_${s.state}`]}`}>
                {s.state === "done" ? (
                  <CheckIcon />
                ) : s.state === "alert" ? (
                  <AlertIcon />
                ) : s.state === "active" ? (
                  <ClockIcon className="h-3.5 w-3.5" />
                ) : (
                  <span className={styles.dotNumber}>{i + 1}</span>
                )}
                {s.state === "active" && <span className={styles.dotPulse} />}
              </span>

              {/* Label & caption */}
              <div className={styles.label}>
                <p className={`${styles.labelText} ${styles[`labelText_${s.state}`]}`}>
                  {s.label}
                </p>
                {parsed ? (
                  <p className={styles.caption}>
                    <span className={styles.captionDate}>{parsed.date}</span>
                    <span className={styles.captionTime}>{parsed.time}</span>
                  </p>
                ) : (
                  <p className={styles.caption}>{s.caption}</p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
