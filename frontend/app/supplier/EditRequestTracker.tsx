"use client";

// Tracker permintaan ubah data, dari sudut pandang supplier.
//
// Dulu perjalanan sebuah permintaan ditempel sebagai langkah 4 & 5 di
// linimasa registrasi. Itu membingungkan begitu perubahannya perlu
// diverifikasi ulang: langkah "Perubahan diterapkan" sudah centang, padahal
// langkah "Diverifikasi" di depannya kembali berputar — urutannya terbaca
// mundur. Permintaan punya perjalanannya sendiri, jadi relnya sendiri:
//
//	Diajukan → Ditinjau JNE → Disetujui / Ditolak → (Verifikasi ulang) → Berlaku
//
// "Verifikasi ulang" hanya muncul bila perubahannya memang diperiksa ulang
// (data milik Tax/Treasury). Perubahan data Procurement langsung berlaku —
// satu langkah. Alasan penolakan ditampilkan di sini, bukan hanya di email.
//
// Seperti linimasa, tidak satu pun captionnya menyebut tim.

import { useI18n } from "@/lib/i18n";
import { Step, TimelineRail } from "./RegistrationTimeline";

/** Permintaan terakhir — edit_track dari GET /api/vendor/registrations/:id. */
export interface EditTrack {
  id: number;
  status: "pending" | "approved" | "rejected" | "applied";
  reason: string;
  decision_note: string;
  created_at: string;
  decided_at: string;
  reverify: boolean;
  field_count: number;
}

export default function EditRequestTracker({
  track,
  vendorStatus,
  approvedAt,
}: {
  track: EditTrack;
  /** Status registrasinya sekarang — menentukan langkah verifikasi ulang. */
  vendorStatus: string;
  /** Kapan registrasi terakhir disetujui (reviewed_at). */
  approvedAt?: string | null;
}) {
  const { t, tf } = useI18n();
  const pending = track.status === "pending";
  const ditolak = track.status === "rejected";
  const disetujui = track.status === "approved" || track.status === "applied";

  const steps: Step[] = [
    { label: t("Diajukan"), caption: track.created_at, state: "done" },
    pending
      ? { label: t("Ditinjau JNE"), caption: t("Menunggu keputusan"), state: "active" }
      : { label: t("Ditinjau JNE"), caption: track.decided_at || t("Selesai"), state: "done" },
  ];

  if (pending) {
    steps.push({ label: t("Keputusan"), caption: "—", state: "todo" });
    steps.push({ label: t("Berlaku"), caption: "—", state: "todo" });
  } else if (ditolak) {
    steps.push({ label: t("Ditolak"), caption: track.decided_at || t("Tidak disetujui"), state: "alert" });
  } else if (disetujui) {
    steps.push({ label: t("Disetujui"), caption: track.decided_at || "—", state: "done" });
    if (track.reverify) {
      // Setelah disetujui, registrasinya kembali diverifikasi untuk data yang
      // berubah. Statusnya sekarang yang menjawab sudah sampai mana.
      const verif: Step =
        vendorStatus === "submitted"
          ? { label: t("Verifikasi ulang"), caption: t("Sedang diperiksa"), state: "active" }
          : vendorStatus === "rejected"
            ? { label: t("Verifikasi ulang"), caption: t("Perlu diperbaiki"), state: "alert" }
            : { label: t("Verifikasi ulang"), caption: t("Selesai"), state: "done" };
      steps.push(verif);
    }
    const berlaku = vendorStatus === "approved";
    steps.push({
      label: t("Berlaku"),
      caption: berlaku ? (track.reverify ? approvedAt || t("Selesai") : track.decided_at || t("Selesai")) : "—",
      state: berlaku ? "done" : "todo",
    });
  }

  return (
    <div className="mb-5 rounded-2xl border border-jne-border bg-white p-5 shadow-sm">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-bold text-jne-navy">{t("Permintaan Perubahan Data")}</h2>
        {track.field_count > 0 && (
          <span className="text-xs text-zinc-500">{tf("{n} data diajukan", { n: track.field_count })}</span>
        )}
      </div>

      <TimelineRail steps={steps} />

      <div className="mt-4 space-y-2 border-t border-jne-border/60 pt-3 text-sm leading-relaxed text-zinc-600">
        {pending && <p>{t("Permintaan Anda sedang ditinjau tim JNE. Anda akan menerima email begitu ada keputusan.")}</p>}
        {disetujui && !track.reverify && vendorStatus === "approved" && (
          <p>{t("Perubahan sudah disetujui dan langsung berlaku.")}</p>
        )}
        {disetujui && track.reverify && vendorStatus === "submitted" && (
          <p>{t("Perubahan sudah diterapkan dan sedang diverifikasi ulang. Data lain yang tidak berubah tetap berlaku.")}</p>
        )}
        {disetujui && track.reverify && vendorStatus === "approved" && (
          <p>{t("Perubahan sudah diverifikasi dan berlaku.")}</p>
        )}
        {ditolak && (
          <div className="rounded-lg border border-danger-200 bg-danger-50 px-3 py-2 text-sm text-jne-red">
            <p className="font-semibold">{t("Alasan penolakan dari tim JNE:")}</p>
            <p className="mt-0.5 whitespace-pre-line text-zinc-700">{track.decision_note || "—"}</p>
            <p className="mt-1.5 text-xs text-zinc-500">
              {t("Data Anda tidak berubah. Anda boleh mengajukan permintaan baru kapan saja.")}
            </p>
          </div>
        )}
        {track.reason && (
          <p className="rounded-lg border border-jne-border bg-jne-bg/60 px-3 py-2 text-xs text-zinc-600">
            <span className="font-semibold">{t("Alasan yang Anda tulis:")} </span>
            {track.reason}
          </p>
        )}
      </div>
    </div>
  );
}
