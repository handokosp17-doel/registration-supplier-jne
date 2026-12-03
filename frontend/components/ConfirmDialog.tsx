"use client";

// Dialog konfirmasi bergaya aplikasi, pengganti window.confirm().
//
// Selain tampilannya, ada satu keuntungan penting: tombolnya bisa diberi nama
// sesuai aksinya ("Simpan & Kirim Ulang", "Hapus Permanen"), bukan OK/Cancel
// bawaan browser yang memaksa pengguna menebak apa yang akan terjadi.

import { useEffect, useRef } from "react";

export type ConfirmTone = "danger" | "primary" | "success";

export default function ConfirmDialog({
  open,
  tone = "primary",
  title,
  description,
  highlight,
  confirmLabel,
  cancelLabel = "Batal",
  busy = false,
  hideCancel = false,
  confirmDisabled = false,
  focusConfirm = true,
  children,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  /** danger = aksi merusak/tidak bisa dibatalkan. */
  tone?: ConfirmTone;
  title: string;
  description: React.ReactNode;
  /** Kotak penekanan opsional, mis. nama data yang akan dihapus. */
  highlight?: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  /** Pemberitahuan satu tombol (mis. "berhasil tersimpan"), tanpa Batal. */
  hideCancel?: boolean;
  /** Tombol utama dimatikan, mis. selama alasan penolakan belum diisi. */
  confirmDisabled?: boolean;
  /** false = fokus awal diserahkan ke isian di dalam dialog. */
  focusConfirm?: boolean;
  /** Isian tambahan di bawah deskripsi (mis. kolom alasan penolakan). */
  children?: React.ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const confirmRef = useRef<HTMLButtonElement>(null);

  // Esc untuk membatalkan, fokus ke tombol utama, dan halaman di belakang
  // tidak ikut tergulir selama dialog terbuka.
  useEffect(() => {
    if (!open) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKey);

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (focusConfirm) confirmRef.current?.focus();

    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, busy, onCancel, focusConfirm]);

  if (!open) return null;

  const danger = tone === "danger";
  const success = tone === "success";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[150] flex items-center justify-center bg-jne-navy/40 p-4 backdrop-blur-sm"
      onClick={() => !busy && onCancel()}
    >
      <div
        className="w-full max-w-md animate-fade-in overflow-hidden rounded-2xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex gap-4 p-6">
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
              danger ? "bg-danger-100" : success ? "bg-success-100" : "bg-jne-navy/10"
            }`}
            aria-hidden
          >
            {danger ? <TrashIcon /> : success ? <CheckIcon /> : <QuestionIcon />}
          </div>

          <div className="min-w-0 flex-1">
            <h3 className="text-base font-bold text-jne-navy">{title}</h3>
            <div className="mt-1.5 text-sm leading-relaxed text-zinc-600">{description}</div>

            {highlight && (
              <div className="mt-3 rounded-lg border border-jne-border bg-jne-bg/60 px-3 py-2 text-xs text-zinc-600">
                {highlight}
              </div>
            )}
            {children}
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-2 border-t border-jne-border bg-jne-bg/40 px-4 py-3.5 sm:px-6">
          {!hideCancel && (
            <button
              onClick={onCancel}
              disabled={busy}
              className="rounded-lg border border-jne-border bg-white px-4 py-2.5 text-sm font-semibold text-zinc-600 transition-all hover:bg-jne-bg disabled:opacity-50"
            >
              {cancelLabel}
            </button>
          )}
          <button
            ref={confirmRef}
            onClick={onConfirm}
            disabled={busy || confirmDisabled}
            className={`rounded-lg px-5 py-2.5 text-sm font-bold text-white shadow-sm transition-all hover:shadow disabled:opacity-50 ${
              danger ? "bg-jne-red hover:bg-jne-red-dark" : "bg-jne-navy hover:bg-jne-navy/90"
            }`}
          >
            {busy ? "Memproses…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function TrashIcon() {
  return (
    <svg className="h-5 w-5 text-jne-red" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M6 7h12M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2m1 0v12a1 1 0 01-1 1H8a1 1 0 01-1-1V7h10z"
      />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg className="h-5 w-5 text-success-800" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
    </svg>
  );
}

function QuestionIcon() {
  return (
    <svg className="h-5 w-5 text-jne-navy" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093v1m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
      />
    </svg>
  );
}
