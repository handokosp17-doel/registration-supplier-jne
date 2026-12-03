"use client";

// Pop-up alasan penolakan PERMINTAAN — permintaan ubah data dari supplier dan
// usulan edit tim internal (UAT 2026-11-26, poin 13): Setuju cukup diklik,
// sedangkan Tolak membuka pop-up ini dulu, alasannya ditulis di sini, baru
// penolakannya dikirim.
//
// Penolakan DATA saat verifikasi (panel verifikasi per field) tidak memakai
// ini: di sana Tolak dicentang dan alasannya ditulis langsung di barisnya.

import { useState } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";

type Props = {
  open: boolean;
  title: string;
  description: React.ReactNode;
  placeholder?: string;
  confirmLabel?: string;
  busy?: boolean;
  onConfirm: (note: string) => void;
  onCancel: () => void;
};

/** Isiannya dibuat ulang setiap kali dibuka (komponen dalamnya baru dipasang saat open). */
export default function RejectReasonDialog(props: Props) {
  if (!props.open) return null;
  return <RejectReasonForm {...props} />;
}

function RejectReasonForm({
  open,
  title,
  description,
  placeholder = "Tulis alasan penolakan",
  confirmLabel = "Tolak",
  busy = false,
  onConfirm,
  onCancel,
}: Props) {
  const [note, setNote] = useState("");
  const missingNote = !note.trim();

  return (
    <ConfirmDialog
      open={open}
      tone="danger"
      title={title}
      description={description}
      confirmLabel={confirmLabel}
      cancelLabel="Batal"
      busy={busy}
      focusConfirm={false}
      confirmDisabled={missingNote}
      onConfirm={() => onConfirm(note.trim())}
      onCancel={onCancel}
    >
      <label className="mt-3 block">
        <span className="mb-1 block text-[11px] font-semibold text-zinc-500">
          Alasan penolakan <span className="text-jne-red">(wajib)</span>
        </span>
        <textarea
          autoFocus
          rows={3}
          className="w-full resize-y rounded-lg border border-jne-border bg-white px-3 py-2 text-sm text-zinc-800 focus:border-jne-red focus:outline-none focus:ring-2 focus:ring-jne-red/20"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={placeholder}
        />
      </label>
    </ConfirmDialog>
  );
}
