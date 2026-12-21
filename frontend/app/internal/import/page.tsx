"use client";

// Impor massal master data vendor.
//
// Untuk vendor yang sudah lama berjalan di ERP dan tidak perlu mendaftar ulang
// satu per satu. Dua bentuk berkas diterima: templat Procurement (judul
// berbahasa Indonesia, baris contoh ber-Row Key 1 yang dilewati) dan berkas
// hasil Export (judul Inggris) yang disunting lalu diunggah kembali — lihat
// backend/internal/importer/format.go.
//
// Alurnya dua langkah, dan langkah pertama tidak menyimpan apa pun: pratinjau
// menjawab "kalau saya tekan Jalankan, apa yang akan terjadi" dengan menyebut
// jumlah baris sah, jumlah bermasalah, dan alasannya per baris. Baru sesudah
// itu ada tombol yang menulis ke database.
//
// Yang lolos MASUK, yang gagal dikembalikan sebagai berkas Excel tersendiri
// lengkap dengan kolom Kesalahan — diperbaiki di Excel, lalu diunggah lagi.
// Menahan empat ratus sembilan puluh sembilan vendor yang sudah benar karena
// satu sel yang salah ketik bukan kehati-hatian, melainkan pekerjaan tambahan
// untuk semua orang.
//
// Kemajuannya ditampilkan per baris selagi berjalan, karena jawabannya memang
// datang begitu: server mengirim satu baris JSON per vendor (NDJSON), bukan satu
// objek di akhir. Berkas lima ratus vendor butuh waktu, dan layar yang hanya
// berputar selama itu tidak memberi tahu apa pun.
//
// Lima sheet dibaca: Vendor Master, Address, Contact Person, Vendor Tax, Bank
// Account. Dokumen tidak lewat berkas impor — sheet Dokumen hasil Export
// diabaikan. Dokumen wajibnya dihitung dari isian vendornya, dan berkas beserta
// nomor dan masa berlakunya diunggah di kartu Dokumen Vendor setelah vendornya
// masuk. Vendor hasil impor tetap masuk antrean verifikasi tiga tim, dengan
// asal-usulnya terbaca.

import { useCallback, useEffect, useRef, useState } from "react";
import FilePicker from "@/components/FilePicker";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { StaffIdentity, can } from "@/lib/types";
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

/** Satu baris aliran NDJSON dari /api/import/commit. */
type Progress =
  | { type: "row"; line: number; key: string; name: string; ok: boolean; errors: string[] }
  | { type: "account"; name: string; email: string; created: boolean; notified: boolean; reason?: string }
  | {
      type: "done";
      ok: boolean;
      imported: number;
      total?: number;
      failed?: number;
      orphans?: string[] | null;
      accounts_created?: number;
      accounts_notified?: number;
      message: string;
    };

export default function ImportPage() {
  const guard = useAdminGuard();
  if (guard === "checking") return null;
  return <Importer />;
}

function Importer() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);

  const [boleh, setBoleh] = useState(false);
  const [checked, setChecked] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [done, setDone] = useState<Extract<Progress, { type: "done" }> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Kemajuan per baris, diisi selagi aliran jawabannya dibaca.
  const [rows, setRows] = useState<Extract<Progress, { type: "row" }>[]>([]);
  const [accounts, setAccounts] = useState<Extract<Progress, { type: "account" }>[]>([]);
  const [running, setRunning] = useState(false);
  const [unduh, setUnduh] = useState(false);
  const [unduhTemplat, setUnduhTemplat] = useState(false);

  const onExpired = useCallback(() => {
    void clearAdminSession().finally(() => router.replace(staffUrl("/login?expired=1")));
  }, [router]);

  useEffect(() => {
    adminJson<StaffIdentity>("/api/auth/me")
      .then((me) => setBoleh(can(me, "internal_create")))
      .catch(() => setBoleh(false))
      .finally(() => setChecked(true));
  }, []);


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

  /**
   * Menjalankan impor dan membaca jawabannya baris demi baris.
   *
   * Aliran NDJSON dibaca dengan ReadableStream: tiap potongan yang tiba
   * dipecah pada "\n", dan potongan terakhir yang belum lengkap disimpan untuk
   * digabung dengan potongan berikutnya. Tanpa penyangga itu, satu baris JSON
   * yang kebetulan terbelah di tengah akan gagal di-parse dan hilang.
   */
  const jalankan = async () => {
    if (!file || !preview) return;
    setRunning(true);
    setError("");
    setRows([]);
    setAccounts([]);
    setDone(null);

    try {
      const body = new FormData();
      body.append("file", file);
      body.append("digest", preview.digest);

      const res = await adminFetch("/api/import/commit", { method: "POST", body });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || "Gagal menjalankan impor");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let sisa = "";

      for (;;) {
        const { value, done: habis } = await reader.read();
        if (habis) break;
        sisa += decoder.decode(value, { stream: true });
        const baris = sisa.split("\n");
        sisa = baris.pop() ?? "";
        for (const b of baris) {
          if (!b.trim()) continue;
          terima(JSON.parse(b) as Progress);
        }
      }
      if (sisa.trim()) terima(JSON.parse(sisa) as Progress);
    } catch (e) {
      if (isSessionExpired(e)) {
        onExpired();
        return;
      }
      setError(e instanceof Error ? e.message : "Gagal menjalankan impor");
    } finally {
      setRunning(false);
    }
  };

  const terima = (p: Progress) => {
    if (p.type === "row") {
      setRows((r) => [...r, p]);
      return;
    }
    if (p.type === "account") {
      setAccounts((a) => [...a, p]);
      return;
    }
    setDone(p);
    // Pratinjaunya dicabut begitu ada yang masuk: angkanya sudah tidak
    // menggambarkan keadaan apa pun, dan menekan Jalankan lagi hanya akan
    // ditolak sebagai vendor kembar. Berkasnya SENGAJA dipertahankan — tombol
    // "unduh baris yang gagal" membutuhkannya.
    if (p.imported > 0) setPreview(null);
  };

  /**
   * Mengunduh berkas apa pun yang dikirim server sebagai .xlsx.
   *
   * Dipakai dua tombol: templat kosong dan baris yang gagal. Keduanya sama
   * persis kecuali alamat dan nama berkasnya — menuliskannya dua kali berarti
   * dua tempat yang harus diingat saat pembersihan objek URL-nya diperbaiki.
   */
  const unduhXlsx = async (path: string, nama: string, init?: RequestInit) => {
    const res = await adminFetch(path, init);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data?.error || "Gagal menyusun berkas");
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = nama;
    a.click();
    // Objek URL menahan blobnya di memori sampai dilepas. Tanpa ini, berkas
    // beberapa megabyte tetap tersimpan sampai tabnya ditutup.
    URL.revokeObjectURL(url);
  };

  /** Templat kosong beserta sheet Petunjuk — jawaban "kolomnya diisi apa?". */
  const ambilTemplat = async () => {
    setUnduhTemplat(true);
    setError("");
    try {
      await unduhXlsx("/api/import/template", "templat-impor-vendor.xlsx");
    } catch (e) {
      if (isSessionExpired(e)) {
        onExpired();
        return;
      }
      setError(e instanceof Error ? e.message : "Gagal mengunduh templat");
    } finally {
      setUnduhTemplat(false);
    }
  };

  /** Mengunduh berkas berisi baris yang gagal, untuk diperbaiki di Excel. */
  const unduhGagal = async () => {
    if (!file) return;
    setUnduh(true);
    setError("");
    try {
      const body = new FormData();
      body.append("file", file);
      await unduhXlsx("/api/import/failures", `impor-gagal-${new Date().toISOString().slice(0, 10)}.xlsx`, {
        method: "POST",
        body,
      });
    } catch (e) {
      if (isSessionExpired(e)) {
        onExpired();
        return;
      }
      setError(e instanceof Error ? e.message : "Gagal menyusun berkas baris gagal");
    } finally {
      setUnduh(false);
    }
  };

  const pilihBerkas = (f: File | null) => {
    setFile(f);
    setPreview(null);
    setDone(null);
    setRows([]);
    setAccounts([]);
    setError("");
  };

  if (!checked) return null;

  if (!boleh) {
    return (
      <Shell>
        <div className="rounded-2xl border border-jne-border bg-white p-8 text-center shadow-sm">
          <p className="text-sm text-zinc-500">Impor master data hanya untuk role dengan tanggung jawab Internal Creation.</p>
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
          Gunakan <span className="font-semibold text-jne-navy">templat</span> di bawah, atau berkas{" "}
          <span className="font-semibold text-jne-navy">hasil Export</span> yang disunting. Kelima sheetnya dibaca:{" "}
          <span className="font-mono text-[11px]">Vendor Master</span>,{" "}
          <span className="font-mono text-[11px]">Address</span>,{" "}
          <span className="font-mono text-[11px]">Contact Person</span>,{" "}
          <span className="font-mono text-[11px]">Vendor Tax</span>, dan{" "}
          <span className="font-mono text-[11px]">Bank Account</span>. Kolom dicocokkan menurut judulnya, bukan
          urutannya. Sheet <span className="font-mono text-[11px]">Dokumen</span> tidak perlu diisi — bila ada,
          diabaikan.
        </p>
        <p className="mt-2 max-w-3xl text-xs leading-relaxed text-zinc-500">
          Kolom <span className="font-mono text-[11px]">Row Key</span> hanya menghubungkan satu vendor dengan
          baris-barisnya di sheet lain — pakai angka yang sama di sheet Address, Contact, Tax, dan Bank. Pada templat, baris
          ber-Row Key <span className="font-mono text-[11px]">1</span> hanya contoh dan tidak ikut diimpor: isi mulai
          dari <span className="font-mono text-[11px]">2</span> tanpa menghapus contohnya.{" "}
          <span className="font-semibold text-jne-navy">Nomor registrasinya dibuat sistem</span> setelah tersimpan,
          sama seperti pendaftaran dari supplier. Berkas hasil Export tetap terbaca: kolom{" "}
          <span className="font-mono text-[11px]">Registration No</span>-nya dipakai sebagai Row Key.
        </p>

        {/* Templatnya berdiri sebelum kotak berkas, bukan sesudahnya: yang
            belum pernah mengimpor membaca dari kiri ke kanan dan menemukan
            "ambil templat" sebelum "pilih berkas" — urutan yang sama dengan
            urutan pekerjaannya. */}
        <div className="mt-3">
          <button
            type="button"
            disabled={unduhTemplat}
            onClick={ambilTemplat}
            className="rounded-lg border border-jne-navy/25 bg-white px-4 py-2 text-xs font-bold text-jne-navy transition-all hover:border-jne-navy hover:bg-jne-bg disabled:opacity-40"
          >
            {unduhTemplat ? "Menyusun templat…" : "⬇ Unduh templat kosong (.xlsx)"}
          </button>
          <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-500">
            Berisi keempat sheet dengan judul kolom yang benar, baris contoh ber-Row Key 1, dan sheet{" "}
            <span className="font-mono text-[11px]">Petunjuk</span> yang menyebut tiap kolom: wajib atau tidak,
            formatnya, dan pilihannya.
          </p>
        </div>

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
        <div className="mb-4 rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm font-medium text-jne-red">
          {error}
        </div>
      )}

      {done && (
        <div
          className={`mb-4 rounded-xl border px-4 py-3 text-sm font-medium ${
            done.imported > 0
              ? "border-success-200 bg-success-50 text-success-800"
              : "border-danger-200 bg-danger-50 text-jne-red"
          }`}
        >
          <p>{done.message}</p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            {done.imported > 0 && (
              <Link href={staffUrl()} className="text-xs font-bold underline">
                Lihat di dashboard
              </Link>
            )}
            {(done.failed ?? 0) > 0 && (
              <button
                type="button"
                disabled={unduh || !file}
                onClick={unduhGagal}
                className="rounded-lg bg-jne-red px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:bg-jne-red-dark disabled:opacity-40"
              >
                {unduh ? "Menyusun berkas…" : `Unduh file ${done.failed} vendor gagal (.xlsx)`}
              </button>
            )}
          </div>
        </div>
      )}

      {(running || rows.length > 0) && (
        <ProgressPanel rows={rows} total={preview?.total ?? rows.length} accounts={accounts} running={running} />
      )}

      {preview && (
        <PreviewPanel
          preview={preview}
          busy={busy || running}
          canDownload={preview.invalid > 0 && !!file}
          downloading={unduh}
          onDownloadFailed={unduhGagal}
          onRun={jalankan}
        />
      )}
    </Shell>
  );
}

/**
 * Kemajuan per baris selagi impor berjalan.
 *
 * Yang gagal ditampilkan lengkap dengan alasannya; yang lewat cukup dihitung.
 * Menggelar lima ratus baris hijau akan mengubur satu baris merah di antaranya.
 */
function ProgressPanel({
  rows,
  total,
  accounts,
  running,
}: {
  rows: { line: number; key: string; name: string; ok: boolean; errors: string[] }[];
  total: number;
  accounts: { name: string; email: string; created: boolean; notified: boolean; reason?: string }[];
  running: boolean;
}) {
  const lewat = rows.filter((r) => r.ok).length;
  const gagal = rows.filter((r) => !r.ok);
  const persen = total > 0 ? Math.min(100, Math.round((rows.length / total) * 100)) : 0;
  const dibuat = accounts.filter((a) => a.created);
  // Ter-email = semua vendor yang dikirimi email: akun baru (berisi password)
  // maupun yang akunnya sudah ada (berisi kabar registrasi baru).
  const terEmail = accounts.filter((a) => a.created || a.notified);
  const tanpaAkun = accounts.filter((a) => !a.created && !a.notified);

  return (
    <div className="mb-4 rounded-2xl border border-jne-border bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-bold uppercase tracking-wide text-jne-navy/70">
          {running ? "Sedang berjalan" : "Hasil"}
        </p>
        <p className="text-xs tabular-nums text-zinc-500">
          {rows.length} / {total} baris diproses
        </p>
      </div>

      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-jne-bg">
        <div
          className={`h-full rounded-full transition-all ${gagal.length > 0 ? "bg-jne-red" : "bg-success-500"}`}
          style={{ width: `${persen}%` }}
        />
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <Stat label="Masuk" value={lewat} tone="ok" />
        <Stat label="Gagal" value={gagal.length} tone={gagal.length > 0 ? "bad" : undefined} />
        <Stat label="Akun vendor dibuatkan" value={dibuat.length} />
        <Stat label="Vendor ter-email" value={terEmail.length} />
      </div>

      {/* Emailnya disebutkan satu per satu, bukan cuma dihitung. Password yang
          terkirim ke alamat yang salah ketik tidak akan pernah ketahuan dari
          angka — hanya dari melihat alamatnya. */}
      {accounts.length > 0 && (
        <div className="mt-4 border-t border-jne-border/60 pt-3">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-zinc-400">Akun supplier &amp; email</p>
          <div className="flex flex-col gap-1.5">
            {accounts.map((a, i) => (
              <div
                key={`${a.email}-${i}`}
                className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-2 ${
                  a.created || a.notified ? "border-jne-border bg-jne-bg/40" : "border-warning-200 bg-warning-50/60"
                }`}
              >
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-jne-navy">{a.name}</span>
                {a.email ? (
                  <span className="font-mono text-[11px] text-zinc-500">{a.email}</span>
                ) : (
                  <span className="text-[11px] italic text-warning-800">tanpa email</span>
                )}
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    a.created
                      ? "bg-success-100 text-success-800"
                      : a.notified
                        ? "bg-jne-navy/10 text-jne-navy"
                        : "bg-warning-100 text-warning-900"
                  }`}
                >
                  {a.created ? "Akun dibuat · password dikirim" : a.notified ? "Sudah punya akun · ter-email" : "Tanpa akun"}
                </span>
                {a.reason && <span className="w-full text-[11px] text-warning-800">{a.reason}</span>}
              </div>
            ))}
          </div>
          {tanpaAkun.length > 0 && (
            <p className="mt-2 text-[11px] leading-relaxed text-warning-800">
              {tanpaAkun.length} vendor tidak punya akun portal — mereka tidak bisa melihat datanya sendiri sampai
              kolom Email-nya diisi dan datanya dikoreksi.
            </p>
          )}
        </div>
      )}

      {gagal.length > 0 && (
        <div className="mt-4 border-t border-jne-border/60 pt-3">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-jne-red">Vendor yang gagal</p>
          <div className="flex flex-col gap-1.5">
            {gagal.map((r) => (
              <div key={r.line} className="rounded-lg border border-danger-200 bg-danger-50/60 px-3 py-2">
                <div className="flex flex-wrap items-center gap-x-3">
                  <span className="font-mono text-[11px] text-zinc-500">vendor #{r.line}</span>
                  <span className="text-sm font-semibold text-jne-navy">
                    {r.name || <em className="text-zinc-400">tanpa nama</em>}
                  </span>
                </div>
                <ul className="mt-1 list-inside list-disc text-xs text-jne-red">
                  {r.errors.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function PreviewPanel({
  preview,
  busy,
  canDownload,
  downloading,
  onDownloadFailed,
  onRun,
}: {
  preview: PreviewResult;
  busy: boolean;
  canDownload: boolean;
  downloading: boolean;
  onDownloadFailed: () => void;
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
        <div className="flex flex-wrap items-center gap-2">
          {canDownload && (
            <button
              type="button"
              disabled={downloading}
              onClick={onDownloadFailed}
              className="rounded-lg border border-danger-300 bg-white px-4 py-2.5 text-xs font-bold text-jne-red transition-all hover:bg-danger-50 disabled:opacity-40"
            >
              {downloading ? "Menyusun berkas…" : `Unduh file ${preview.invalid} vendor gagal (.xlsx)`}
            </button>
          )}
          {/* Yang dijalankan hanya baris yang lolos; yang bermasalah dilewati
              dan bisa diunduh untuk diperbaiki. Tombolnya mati hanya kalau
              tidak ada satu pun yang bisa masuk. */}
          <button
            type="button"
            disabled={busy || preview.valid === 0}
            onClick={onRun}
            className="rounded-lg bg-jne-red px-5 py-2.5 text-xs font-bold text-white shadow-sm transition-all hover:bg-jne-red-dark disabled:opacity-40"
          >
            {busy ? "Menjalankan…" : `Jalankan — impor ${preview.valid} vendor`}
          </button>
        </div>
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
                <span className="font-mono text-[11px] text-zinc-400">vendor #{s.line}</span>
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
            Baris bermasalah — akan dilewati, dan bisa diunduh untuk diperbaiki
          </p>
          <div className="flex flex-col gap-1.5">
            {preview.issues.map((it) => (
              <div key={it.line} className="rounded-lg border border-danger-200 bg-danger-50/60 px-3 py-2">
                <div className="flex flex-wrap items-center gap-x-3">
                  <span className="font-mono text-[11px] text-zinc-500">vendor #{it.line}</span>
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
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-warning-700">
            Baris yang tidak menemukan vendornya — tidak akan ikut
          </p>
          <ul className="list-inside list-disc text-xs text-warning-800">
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
    <div className="mt-3 rounded-xl border border-warning-200 bg-warning-50 px-3.5 py-2.5">
      <p className="text-xs font-semibold text-warning-900">Yang perlu diketahui sebelum menjalankan</p>
      <ul className="mt-1 list-inside list-disc text-xs leading-relaxed text-warning-800">
        <li>
          <span className="font-semibold">Dokumen diunggah satu per satu setelah vendornya masuk.</span> Kartu Dokumen
          Vendor di halaman registrasinya menampilkan dokumen wajibnya menurut isian berkas ini — NPWP, KTP, NIB,
          SPPKP / Non PKP, dokumen objek pajak, serta buku rekening untuk tiap rekening (surat pernyataan bank
          opsional). Nomor dan masa berlakunya diisi di sana, bersamaan dengan berkasnya. Selama dokumen wajib belum
          lengkap diunggah, bagian Procurement belum disetujui dan tim Tax maupun Treasury belum dapat melakukan
          verifikasi.
        </li>
        <li>
          <span className="font-semibold">Vendor yang sama tidak bisa masuk dua kali.</span> Baris ditolak bila{" "}
          <span className="font-mono text-[11px]">NPWP 16 / TIN</span> atau{" "}
          <span className="font-mono text-[11px]">Vendor ID</span>-nya sudah dipakai vendor lain — termasuk saat
          berkas yang sama diunggah ulang.
        </li>
        <li>
          <span className="font-semibold">Yang lolos tetap masuk.</span> Baris bermasalah dilewati, bukan
          membatalkan yang lain — unduh yang gagal, perbaiki di Excel, lalu unggah lagi. Mengunggahnya ulang aman:
          yang sudah masuk tertahan oleh pemeriksaan NPWP &amp; Vendor ID.
        </li>
        <li>
          <span className="font-semibold">Vendor hasil impor tetap melewati verifikasi tiga tim</span>, dan ditandai
          sebagai hasil impor supaya asal-usulnya terbaca. Akun portal dibuatkan dari kolom Email, dan passwordnya
          dikirim ke alamat itu.
        </li>
      </ul>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: "ok" | "bad" }) {
  const warna =
    tone === "ok"
      ? "border-success-200 bg-success-50 text-success-800"
      : tone === "bad"
      ? "border-danger-200 bg-danger-50 text-jne-red"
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
