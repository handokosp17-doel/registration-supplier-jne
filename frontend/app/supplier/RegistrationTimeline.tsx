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

type StepState = "done" | "active" | "alert" | "todo";

interface Step {
  label: string;
  caption: string;
  state: StepState;
}

/** Menyusun langkah-langkah dari keadaan registrasi. */
function buildSteps(v: Vendor): Step[] {
  const status = v.status ?? "submitted";
  const sent = v.submitted_at ?? "";
  const decided = v.reviewed_at ?? "";
  const total = v.total_parts ?? 3;
  const done = v.review_stage ?? 0;

  if (status === "draft") {
    return [
      { label: "Dibuat", caption: v.created_at, state: "done" },
      { label: "Dikirim", caption: "Belum dikirim", state: "active" },
      { label: "Diverifikasi", caption: "Menunggu giliran", state: "todo" },
      { label: "Disetujui", caption: "—", state: "todo" },
    ];
  }

  const steps: Step[] = [
    { label: "Terkirim", caption: sent || "—", state: "done" },
  ];

  if (status === "rejected") {
    steps.push(
      {
        label: "Perlu diperbaiki",
        caption: v.rejected_count ? `${v.rejected_count} data ditolak` : "Ada data yang ditolak",
        state: "alert",
      },
      { label: "Disetujui", caption: "—", state: "todo" }
    );
    return steps;
  }

  if (status === "submitted") {
    steps.push(
      {
        label: "Diverifikasi",
        caption: `${done} dari ${total} tim selesai`,
        state: "active",
      },
      { label: "Disetujui", caption: "—", state: "todo" }
    );
    return steps;
  }

  // Disetujui
  steps.push(
    { label: "Diverifikasi", caption: `${total} tim selesai`, state: "done" },
    { label: "Disetujui", caption: decided || "—", state: "done" }
  );

  // Permintaan perubahan yang masih menggantung adalah babak berikutnya dari
  // perjalanan yang sama, bukan status lain yang berdiri sendiri.
  if (v.edit_request_status === "pending") {
    steps.push({
      label: "Perubahan diajukan",
      caption: "Menunggu Procurement",
      state: "active",
    });
  }

  return steps;
}

const DOT: Record<StepState, string> = {
  done: "border-emerald-500 bg-emerald-500 text-white",
  active: "border-amber-500 bg-white text-amber-600",
  alert: "border-jne-red bg-jne-red text-white",
  todo: "border-zinc-300 bg-white text-zinc-300",
};

const LABEL: Record<StepState, string> = {
  done: "text-jne-navy",
  active: "text-amber-700",
  alert: "text-jne-red",
  todo: "text-zinc-400",
};

export default function RegistrationTimeline({ vendor }: { vendor: Vendor }) {
  const steps = buildSteps(vendor);

  return (
    <ol className="flex flex-col gap-0 sm:flex-row sm:items-start">
      {steps.map((s, i) => {
        const last = i === steps.length - 1;
        // Ruas penghubung ikut warna langkah SESUDAHNYA: garis baru berwarna
        // setelah langkah berikutnya benar-benar tercapai.
        const nextDone = !last && steps[i + 1].state !== "todo";

        return (
          <li key={s.label} className="flex gap-3 sm:flex-1 sm:flex-col sm:gap-0">
            {/* Titik + ruas */}
            <div className="flex flex-col items-center sm:w-full sm:flex-row">
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-bold ${DOT[s.state]}`}
                aria-hidden
              >
                {s.state === "done" ? "✓" : s.state === "alert" ? "!" : i + 1}
              </span>
              {!last && (
                <span
                  className={`w-0.5 flex-1 sm:h-0.5 sm:w-full ${
                    nextDone ? "bg-emerald-400" : "bg-zinc-200"
                  }`}
                  aria-hidden
                />
              )}
            </div>

            {/* Teks */}
            <div className={`pb-4 sm:pb-0 sm:pr-4 sm:pt-2 ${last ? "pb-0" : ""}`}>
              <p className={`text-xs font-bold ${LABEL[s.state]}`}>{s.label}</p>
              <p className="text-[11px] text-zinc-400">{s.caption}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
