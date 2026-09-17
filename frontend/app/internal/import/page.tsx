"use client";

// Impor massal master data vendor.
//
// Untuk vendor yang sudah lama berjalan di ERP dan tidak perlu mendaftar ulang
// satu per satu. Templatnya adalah berkas hasil Export — sheet dan judul
// kolomnya sama persis — jadi tim bisa mengekspor apa yang ada, menyuntingnya,
// lalu mengunggahnya kembali, dan tidak ada templat kedua yang harus dirawat.
//
// Alurnya dua langkah, dan langkah pertama tidak menyimpan apa pun: pratinjau
// menjawab "kalau saya tekan Jalankan, apa yang akan terjadi" dengan menyebut
// jumlah baris sah, jumlah bermasalah, dan alasannya per baris. Baru sesudah
// itu ada tombol yang menulis ke database.
//
// Dua hal yang TIDAK dilakukan impor ini, dan keduanya disebut di layar:
// dokumen tidak ikut (dokumen adalah berkas, bukan sel), dan vendor hasil impor
// ditandai tersendiri — statusnya "approved" tanpa satu pun tim pernah
// memeriksanya.

import { useCallback, useEffect, useRef, useState } from "react";
import FilePicker from "@/components/FilePicker";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { StaffIdentity } from "@/lib/types";
import { adminFetch, adminJson, clearAdminSession, isSessionExpired } from "@/lib/adminAuth";
import { useAdminGuard } from "@/lib/useAuthGuard";
import { staffUrl } from "@/lib/staffPath";

type Issue = { line: number; key: string; name: string; errors: string[] };
type Sample = { line: number; key: string; name: string; banks: number; taxes: number; relation: string };

type PreviewResult = {
  digest: string;
  total: number;
  valid: number;
  invalid: number;
  orphans: string[] | null;
  issues: Issue[];
  sample: Sample[];
};

export default function ImportPage() {
  const guard = useAdminGuard();
  if (guard === "checking") return null;
  return <Importer />;
}

function Importer() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);

  const [role, setRole] = useState("");
  const [checked, setChecked] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [done, setDone] = useState<{ imported: number; skipped: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const onExpired = useCallback(() => {
    clearAdminSession();
    router.replace(staffUrl("/login?expired=1"));
  }, [router]);

  useEffect(() => {
    adminJson<StaffIdentity>("/api/auth/me")
      .then((me) => setRole(me.role ?? ""))
      .catch(() => setRole(""))
      .finally(() => setChecked(true));
  }, []);

  const boleh = role === "procurement" || role === "admin";

  /**
   * Berkasnya diunggah dua kali, sekali untuk tiap langkah.
   *
   * Menyimpan hasil pratinjau di server berarti menyimpan keadaan yang harus
   * dibersihkan, kedaluwarsa, dan dijaga agar tidak terbaca orang lain. Yang
   * perlu dijaga cuma satu hal — bahwa yang dijalankan sama dengan yang
   * dipratinjau — dan itu dijaga sidik jari isi berkasnya.
   */
  const kirim = async (path: string, digest?: string) => {
    if (!file) return null;
    setBusy(true);
    setError("");
    try {
      const body = new FormData();
      body.append("file", file);
      if (digest) body.append("digest", digest);

      const res = await adminFetch(`/api/import/${path}`, { method: "POST", body });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || data?.message || "Gagal memproses berkas");
      return data;
    } catch (e) {
      if (isSessionExpired(e)) {
        onExpired();
        return null;
      }
      setError(e instanceof Error ? e.message : "Gagal memproses berkas");
      return null;
    } finally {
      setBusy(false);
    }
  };

  const pilihBerkas = (f: File | null) => {
    setFile(f);
    setPreview(null);
    setDone(null);
    setError("");
  };

  if (!checked) return null;

  if (!boleh) {
    return (
      <Shell>
        <div className="rounded-2xl border border-jne-border bg-white p-8 text-center shadow-sm">
          <p className="text-sm text-zinc-500">Impor master data hanya untuk tim Procurement.</p>
          <Link href={staffUrl()} className="mt-4 inline-block text-sm font-semibold text-jne-red hover:underline">
            ← Kembali ke Dashboard
          </Link>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="mb-4 rounded-2xl border border-jne-border bg-white p-4 shadow-sm sm:p-5">
        <h2 className="text-sm font-bold text-jne-navy">Berkas</h2>
        <p className="mt-1 max-w-3xl text-xs leading-relaxed text-zinc-500">
          Gunakan berkas <span className="font-semibold text-jne-navy">hasil Export</span> sebagai templat — sheet dan judul
          kolomnya sudah pasti cocok. Yang dibaca hanya sheet{" "}
          <span className="font-mono text-[11px]">Vendor Master</span>,{" "}
          <span className="font-mono text-[11px]">Bank Account</span>, dan{" "}
          <span className="font-mono text-[11px]">Vendor Tax</span>. Kolom dicocokkan menurut judulnya, bukan urutannya.
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <FilePicker
            inputRef={inputRef}
            accept=".xlsx"
            onPick={pilihBerkas}
            /* Halaman ini sudah punya kotak pesan sendiri di atas; menaruh
               pesan kedua tepat di bawah kotak berkas hanya membuat dua tempat
               yang harus dibaca untuk satu kejadian. */
            onReject={(pesan) => {
              pilihBerkas(null);
              setError(pesan);
            }}
            className="rounded-lg border border-dashed border-jne-border bg-white px-3 py-2 text-xs text-zinc-600 file:mr-3 file:rounded file:border-0 file:bg-jne-navy file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
          />
          <button
            type="button"
            disabled={!file || busy}
            onClick={async () => {
              const d = await kirim("preview");
              if (d) setPreview(d as PreviewResult);
            }}
            className="rounded-lg bg-jne-navy px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:bg-jne-navy/90 disabled:opacity-40"
          >
            {busy && !preview ? "Memeriksa…" : "Periksa Berkas"}
          </button>
        </div>

        <Warning />
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-jne-red">
          {error}
        </div>
      )}

      {done && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
          {done.imported} vendor diimpor{done.skipped > 0 && `, ${done.skipped} baris dilewati`}.{" "}
          <Link href={staffUrl()} className="font-bold underline">
            Lihat di dashboard
          </Link>
        </div>
      )}

      {preview && !done && (
        <PreviewPanel
          preview={preview}
          busy={busy}
          onRun={async () => {
            const d = await kirim("commit", preview.digest);
            if (d) {
              setDone(d as { imported: number; skipped: number });
              setPreview(null);
              setFile(null);
              if (inputRef.current) inputRef.current.value = "";
            }
          }}
        />
      )}
    </Shell>
  );
}

function PreviewPanel({
  preview,
  busy,
  onRun,
}: {
  preview: PreviewResult;
  busy: boolean;
  onRun: () => void;
}) {
  const orphans = preview.orphans ?? [];

  return (
    <div className="rounded-2xl border border-jne-border bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Stat label="Baris terbaca" value={preview.total} />
          <Stat label="Siap diimpor" value={preview.valid} tone="ok" />
          <Stat label="Bermasalah" value={preview.invalid} tone={preview.invalid > 0 ? "bad" : undefined} />
        </div>
        <button
          type="button"
          disabled={busy || preview.valid === 0}
          onClick={onRun}
          className="rounded-lg bg-jne-red px-5 py-2.5 text-xs font-bold text-white shadow-sm transition-all hover:bg-jne-red-dark disabled:opacity-40"
        >
          {busy ? "Menjalankan…" : `Jalankan — impor ${preview.valid} vendor`}
        </button>
      </div>

      {preview.valid > 0 && preview.sample.length > 0 && (
        <div className="mt-4 border-t border-jne-border/60 pt-3">
          {/* Beberapa baris pertama ditampilkan apa adanya — bukti bahwa
              kolomnya terbaca sebagaimana yang diharapkan pembacanya, sebelum
              ratusan baris ditulis atas dasar tebakan itu. */}
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-zinc-400">Contoh baris yang akan masuk</p>
          <div className="flex flex-col gap-1.5">
            {preview.sample.map((s) => (
              <div key={s.line} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-jne-border bg-jne-bg/40 px-3 py-2">
                <span className="font-mono text-[11px] text-zinc-400">baris {s.line}</span>
                <span className="font-mono text-[11px] font-semibold text-jne-red">{s.key}</span>
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-jne-navy">{s.name}</span>
                <span className="text-[11px] text-zinc-500">
                  {s.banks} rekening · {s.taxes} objek pajak
                </span>
                {s.relation && (
                  <span className="rounded-full bg-jne-navy/10 px-2 py-0.5 text-[10px] font-bold text-jne-navy">
                    {s.relation}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {preview.issues.length > 0 && (
        <div className="mt-4 border-t border-jne-border/60 pt-3">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-jne-red">
            Baris bermasalah — akan dilewati
          </p>
          <div className="flex flex-col gap-1.5">
            {preview.issues.map((it) => (
              <div key={it.line} className="rounded-lg border border-red-200 bg-red-50/60 px-3 py-2">
                <div className="flex flex-wrap items-center gap-x-3">
                  <span className="font-mono text-[11px] text-zinc-500">baris {it.line}</span>
                  <span className="text-sm font-semibold text-jne-navy">{it.name || <em className="text-zinc-400">tanpa nama</em>}</span>
                </div>
                <ul className="mt-1 list-inside list-disc text-xs text-jne-red">
                  {it.errors.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      {orphans.length > 0 && (
        <div className="mt-4 border-t border-jne-border/60 pt-3">
          {/* Rekening yang salah ketik nomor registrasinya adalah rekening yang
              hilang tanpa jejak — dan hilangnya baru ketahuan saat ada
              pembayaran yang tidak bisa dijalankan. */}
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-amber-700">
            Baris yang tidak menemukan vendornya — tidak akan ikut
          </p>
          <ul className="list-inside list-disc text-xs text-amber-800">
            {orphans.map((o) => (
              <li key={o}>{o}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Warning() {
  return (
    <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5">
      <p className="text-xs font-semibold text-amber-900">Dua hal yang perlu diketahui sebelum menjalankan</p>
      <ul className="mt-1 list-inside list-disc text-xs leading-relaxed text-amber-800">
        <li>
          <span className="font-semibold">Dokumen tidak ikut.</span> Dokumen adalah berkas, bukan sel — NPWP, akta, dan
          buku rekening tetap harus diunggah terpisah lewat permintaan ubah data.
        </li>
        <li>
          <span className="font-semibold">Vendor hasil impor langsung berstatus disetujui</span> tanpa melewati verifikasi
          tiga tim, dan ditandai sebagai hasil impor supaya bisa dibedakan dari yang benar-benar diperiksa.
        </li>
      </ul>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: "ok" | "bad" }) {
  const warna =
    tone === "ok"
      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
      : tone === "bad"
      ? "border-red-200 bg-red-50 text-jne-red"
      : "border-jne-border bg-jne-bg/50 text-jne-navy";
  return (
    <div className={`rounded-xl border px-3.5 py-2 ${warna}`}>
      <span className="block text-lg font-extrabold tabular-nums leading-tight">{value}</span>
      <span className="block text-[10px] font-bold uppercase tracking-wide opacity-70">{label}</span>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-jne-bg pb-20">
      <header className="sticky top-0 z-40 bg-white shadow-sm">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Image src="/jne-logo.svg" alt="JNE Express" width={120} height={44} priority className="h-9 w-auto shrink-0 sm:h-11" />
            <div className="hidden sm:block h-8 w-px bg-jne-border" />
            <div className="hidden min-w-0 sm:block">
              <h1 className="text-sm font-bold text-jne-navy">Impor Master Data</h1>
              <p className="truncate text-[11px] text-zinc-400">Vendor lama, dari berkas Excel</p>
            </div>
          </div>
          <Link
            href={staffUrl()}
            className="rounded-lg bg-jne-navy px-4 py-2 text-sm font-semibold text-white transition-all hover:bg-jne-navy/90"
          >
            ← Dashboard
          </Link>
        </div>
        <div className="jne-accent-line" />
      </header>

      <main className="mx-auto mt-6 max-w-5xl px-4">{children}</main>
    </div>
  );
}
