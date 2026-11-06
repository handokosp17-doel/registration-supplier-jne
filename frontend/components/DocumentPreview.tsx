"use client";

// Pratinjau dokumen langsung di halaman, tanpa perlu membuka tab baru.
//
//   gambar → tampil langsung; diklik membuka tampilan penuh (lightbox)
//   PDF    → tombol "Lihat isi" membuka penampil tersemat di tempat
//   lainnya (DOC/DOCX) → tidak bisa dipratinjau di browser, tetap berupa tautan
//
// Dipakai bersama oleh halaman verifikasi staf dan halaman detail supplier;
// yang membedakan hanya URL berkasnya (lihat lib/documents.ts).

import { useEffect, useState } from "react";
import { FileKind, extensionLabel, kindOf } from "../lib/documents";
import { useI18n } from "@/lib/i18n";

export default function DocumentPreview({
  fileName,
  url,
  label,
  compact = false,
}: {
  /** Nama berkas asli, dipakai untuk menebak jenisnya. */
  fileName: string;
  /** URL berkas (sesi dibawa cookie; backend bisa mengalihkan ke signed URL). */
  url: string;
  /** Nama dokumen untuk teks alternatif gambar. */
  label: string;
  /** compact = pratinjau lebih kecil, untuk daftar yang padat. */
  compact?: boolean;
}) {
  const { t } = useI18n();
  const kind: FileKind = kindOf(fileName);

  // key={url}: setiap berkas punya state pratinjaunya sendiri. Tanpa ini React
  // memakai ulang komponen yang sama saat dokumennya diganti (berkas baru,
  // nama baru) — dan tanda "gagal dimuat" milik berkas lama ikut menempel,
  // sehingga gambar yang sebenarnya ada tidak pernah dicoba dimuat lagi.
  if (kind === "image") return <ImagePreview key={url} url={url} label={label} compact={compact} />;
  if (kind === "pdf") return <PdfPreview key={url} url={url} label={label} compact={compact} />;

  return (
    <div className="mt-2 flex items-center gap-2">
      <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-bold text-zinc-500">
        {extensionLabel(fileName)}
      </span>
      <a href={url} target="_blank" rel="noreferrer" className="text-xs font-semibold text-jne-red hover:underline">
        {t("Unduh berkas →")}
      </a>
      <span className="text-[11px] text-zinc-400">{t("(tidak bisa dipratinjau di browser)")}</span>
    </div>
  );
}

// ================= Gambar =================

/** URL yang sama dengan penanda percobaan, supaya peramban tidak memakai
 *  jawaban gagal yang tersimpan dari percobaan sebelumnya. */
function withAttempt(url: string, attempt: number): string {
  if (attempt === 0) return url;
  return url + (url.includes("?") ? "&" : "?") + "r=" + attempt;
}

/** Jumlah percobaan ulang otomatis sebelum menyerah. */
const AUTO_RETRY = 2;

function ImagePreview({ url, label, compact }: { url: string; label: string; compact: boolean }) {
  const { t } = useI18n();
  const [zoomed, setZoomed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<"loading" | "ok" | "failed">("loading");
  const src = withAttempt(url, attempt);

  // Kegagalan pertama sering hanya sesaat: penyimpanan berkas baru menyala,
  // signed URL kedaluwarsa di tengah jalan, atau puluhan gambar dimuat
  // bersamaan. Dicoba ulang dua kali dengan jeda sebelum menyatakan gagal.
  const onError = () => {
    if (attempt < AUTO_RETRY) {
      setTimeout(() => setAttempt((n) => n + 1), 800 * (attempt + 1));
      return;
    }
    setState("failed");
  };

  if (state === "failed") {
    return (
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <a href={url} target="_blank" rel="noreferrer" className="text-xs font-semibold text-jne-red hover:underline">
          {t("Buka gambar →")}
        </a>
        <button
          type="button"
          onClick={() => {
            setState("loading");
            setAttempt((n) => n + 1);
          }}
          className="text-xs font-semibold text-jne-navy hover:underline"
        >
          {t("Coba muat ulang")}
        </button>
        <span className="text-[11px] text-zinc-400">{t("(pratinjau gagal dimuat)")}</span>
      </div>
    );
  }

  return (
    <>
      <button
        onClick={() => setZoomed(true)}
        title={t("Klik untuk memperbesar")}
        className="group mt-2 block w-full overflow-hidden rounded-lg border border-jne-border bg-jne-bg/40 transition-all hover:border-jne-red/40 hover:shadow-sm"
      >
        {state === "loading" && (
          <span className={`block w-full animate-pulse bg-jne-bg ${compact ? "h-32" : "h-56"}`} aria-hidden />
        )}
        {/* Memakai <img> biasa, bukan next/image: berkas ini dibuka lewat
            sesi (cookie) dan signed URL, dan tidak boleh lewat optimizer Next.js. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          key={src}
          src={src}
          alt={label}
          onLoad={() => setState("ok")}
          onError={onError}
          className={`w-full object-contain transition-transform group-hover:scale-[1.02] ${
            compact ? "max-h-32" : "max-h-56"
          } ${state === "ok" ? "" : "h-0"}`}
        />
        <span className="block bg-white px-2 py-1 text-left text-[10px] font-semibold text-zinc-400">
          {t("Klik untuk memperbesar")}
        </span>
      </button>

      {zoomed && <Lightbox url={src} label={label} onClose={() => setZoomed(false)} />}
    </>
  );
}

/** Lightbox menampilkan gambar seukuran layar di atas seluruh halaman. */
function Lightbox({ url, label, onClose }: { url: string; label: string; onClose: () => void }) {
  const { t } = useI18n();
  // Escape untuk menutup, dan cegah halaman di belakang ikut tergulir.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[200] flex flex-col items-center justify-center bg-black/80 p-4"
      onClick={onClose}
    >
      <div className="mb-3 flex w-full max-w-5xl items-center justify-between gap-3">
        <p className="truncate text-sm font-semibold text-white">{label}</p>
        <div className="flex shrink-0 items-center gap-2">
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
          >
            {t("Buka di tab baru")}
          </a>
          <button
            onClick={onClose}
            className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
          >
            {t("Tutup ✕")}
          </button>
        </div>
      </div>

      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={url}
        alt={label}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[80vh] max-w-full rounded-lg bg-white object-contain shadow-2xl"
      />
      <p className="mt-3 text-xs text-white/50">{t("Klik di luar gambar atau tekan Esc untuk menutup")}</p>
    </div>
  );
}

// ================= PDF =================

function PdfPreview({ url, label, compact }: { url: string; label: string; compact: boolean }) {
  const { t } = useI18n();
  // PDF tidak dimuat otomatis: satu halaman verifikasi bisa berisi banyak
  // dokumen, dan memuat semuanya sekaligus membuat halaman berat.
  const [open, setOpen] = useState(false);
  // Dinaikkan setiap kali dibuka, supaya iframe meminta signed URL baru —
  // URL lama bisa sudah kedaluwarsa bila halaman dibiarkan terbuka lama.
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const src = withAttempt(url, attempt);

  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded bg-danger-50 px-1.5 py-0.5 text-[10px] font-bold text-jne-red">PDF</span>
        <button
          onClick={() => {
            if (!open) {
              setLoaded(false);
              setAttempt((n) => n + 1);
            }
            setOpen((v) => !v);
          }}
          className="text-xs font-semibold text-jne-red hover:underline"
        >
          {open ? t("Sembunyikan isi") : t("Lihat isi dokumen")}
        </button>
        <a href={url} target="_blank" rel="noreferrer" className="text-xs font-semibold text-zinc-500 hover:underline">
          {t("Buka di tab baru →")}
        </a>
      </div>

      {open && (
        <div className="relative mt-2 overflow-hidden rounded-lg border border-jne-border bg-jne-bg/40">
          {!loaded && (
            <p className="absolute inset-x-0 top-3 text-center text-[11px] text-zinc-400">{t("Memuat dokumen…")}</p>
          )}
          <iframe
            key={src}
            src={src}
            title={label}
            onLoad={() => setLoaded(true)}
            className={`relative w-full ${compact ? "h-64" : "h-[32rem]"}`}
          />
          <p className="border-t border-jne-border bg-white px-2 py-1 text-[10px] text-zinc-400">
            {t("Isi tidak tampil? Gunakan \"Buka di tab baru\".")}
          </p>
        </div>
      )}
    </div>
  );
}
