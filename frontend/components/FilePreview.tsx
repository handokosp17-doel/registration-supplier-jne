"use client";

// Pratinjau berkas yang baru dipilih, sebelum terkirim ke server.
//
// Sebelum ini yang terlihat hanya "No file chosen" berganti jadi nama berkas —
// dan nama berkas dari kamera ponsel berbunyi IMG_20260115_094312.jpg, yang
// tidak memberi tahu apa pun. Supplier yang salah memilih berkas baru
// mengetahuinya setelah ditolak verifikator, berhari-hari kemudian.
//
// Gambar ditampilkan sebagai gambar. PDF dan dokumen lain tidak bisa dilihat
// isinya tanpa pustaka tambahan, jadi yang ditampilkan namanya dan ukurannya —
// cukup untuk menyadari bahwa yang terpilih berkas yang salah.

import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
// Satu perumus ukuran untuk seluruh aplikasi: pratinjau dan pesan penolakan
// harus menyebut angka yang sama untuk berkas yang sama.
import { humanSize } from "@/lib/uploadLimit";

// Tipe MIME tidak selalu diisi peramban — sebagian berkas dari galeri ponsel,
// Google Drive, atau hasil unduhan datang dengan type kosong, dan pratinjaunya
// lalu tidak pernah muncul. Ekstensinya dipakai sebagai cadangan. HEIC tidak
// ikut: kebanyakan peramban tidak bisa menampilkannya.
const IMAGE_EXT = /\.(jpe?g|png|gif|webp)$/i;
const isImage = (file: File) =>
  file.type ? file.type.startsWith("image/") && file.type !== "image/heic" : IMAGE_EXT.test(file.name);

export default function FilePreview({ file }: { file: File | null }) {
  const { t } = useI18n();
  const [url, setUrl] = useState("");

  // URL objek dibuat DAN dilepas di dalam efek yang sama.
  //
  // Sempat ditulis dengan useMemo agar lolos aturan lint "jangan setState di
  // efek". Itu keliru, dan akibatnya gambarnya rusak: React memanggil efek dua
  // kali saat mode ketat — jalan, dibersihkan, jalan lagi — sementara useMemo
  // TIDAK menghitung ulang. Yang dibersihkan pada putaran pertama adalah URL
  // yang sama yang dipakai putaran kedua, jadi src menunjuk alamat yang sudah
  // dicabut dan peramban menjawab ERR_FILE_NOT_FOUND.
  //
  // Membuatnya di dalam efek membuat setiap putaran punya URL sendiri: yang
  // lama dicabut, yang baru dipasang, dan yang tampil selalu yang masih hidup.
  // Ini memang "menyinkronkan dengan sistem di luar React" — persis keadaan
  // yang dikecualikan aturan itu.
  useEffect(() => {
    if (!file || !isImage(file)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setUrl("");
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  if (!file) return null;

  const gambar = isImage(file);

  return (
    <div className="mt-2 flex items-center gap-2.5 rounded-lg border border-jne-border bg-white p-2">
      {gambar && url ? (
        // Gambar dibuka di tab baru saat diklik: pratinjau kecil cukup untuk
        // memastikan berkasnya benar, tetapi tidak cukup untuk membaca tulisan
        // di KTP atau nomor di buku rekening.
        <a href={url} target="_blank" rel="noopener noreferrer" title={t("Buka ukuran penuh")} className="shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={url}
            alt={file.name}
            className="h-14 w-14 rounded-md border border-jne-border object-cover transition hover:opacity-80"
          />
        </a>
      ) : (
        <span
          className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md border border-jne-border bg-jne-bg text-[10px] font-bold uppercase text-zinc-500"
          aria-hidden
        >
          {/* Gambar yang URL-nya belum siap menampilkan jenis berkasnya dulu,
              bukan kotak kosong yang tampak seperti gagal muat. */}
          {file.name.split(".").pop()?.slice(0, 4) || "FILE"}
        </span>
      )}

      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-semibold text-jne-navy" title={file.name}>
          {file.name}
        </span>
        <span className="block text-[11px] text-zinc-500">
          {humanSize(file.size)}
          {gambar && url && (
            <>
              {" · "}
              <a href={url} target="_blank" rel="noopener noreferrer" className="text-jne-navy underline">
                {t("Buka ukuran penuh")}
              </a>
            </>
          )}
        </span>
      </span>
    </div>
  );
}
