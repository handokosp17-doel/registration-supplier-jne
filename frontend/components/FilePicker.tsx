"use client";

// Kotak pilih berkas yang menolak yang kelewat besar SEJAK DIPILIH.
//
// Sebelum ini setiap titik unggah memakai <input type="file"> polos, dan
// satu-satunya yang memeriksa ukuran adalah server. Akibatnya berkas 40 MB
// tetap terunggah seluruhnya lebih dulu — di sambungan seluler bisa semenit
// penuh — baru kemudian ditolak. Yang ditunggu supplier adalah jawaban yang
// sebenarnya sudah bisa diberikan pada detik ia memilih berkasnya.
//
// Pilihan yang ditolak DIKOSONGKAN kembali (`e.target.value = ""`). Tanpa itu,
// nama berkasnya tetap tertulis di sebelah tombol seolah terpilih, sementara
// tidak ada apa pun yang akan terkirim — dan itu jenis kebohongan yang baru
// ketahuan saat tombol Kirim ditekan.
//
// Server tetap memeriksa hal yang sama. Yang di sini kenyamanan, bukan
// pengaman: siapa pun bisa memanggil endpoint-nya tanpa melewati layar ini.

import { useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { humanSize, isTooLarge, MAX_UPLOAD_BYTES } from "@/lib/uploadLimit";

export default function FilePicker({
  accept,
  className,
  onPick,
  onReject,
  inputRef,
  hidden = false,
}: {
  accept: string;
  className?: string;
  /** Dipanggil hanya dengan berkas yang lolos, atau null saat pilihan dibatalkan. */
  onPick: (file: File | null) => void;
  /**
   * Penerima pesan penolakan. Bila diisi, pesannya TIDAK digambar di sini —
   * dipakai pemanggil yang sudah punya tempat pesan sendiri, atau yang
   * inputnya disembunyikan sehingga tidak ada tempat menaruh pesan.
   */
  onReject?: (message: string) => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  hidden?: boolean;
}) {
  const { tf } = useI18n();
  const cadangan = useRef<HTMLInputElement | null>(null);
  const ref = inputRef ?? cadangan;
  const [error, setError] = useState("");

  return (
    <>
      <input
        ref={ref}
        type="file"
        accept={accept}
        className={hidden ? "hidden" : className}
        onChange={(e) => {
          const file = e.target.files?.[0] ?? null;
          if (isTooLarge(file)) {
            // Ukuran sebenarnya ikut disebut. "Terlalu besar" saja membuat
            // orang menebak seberapa harus dikecilkan; "12,4 MB, maksimal
            // 10 MB" menjawabnya sekaligus.
            const alasan = tf("Ukuran berkas {size} melebihi batas. Maksimal {max}.", {
              size: humanSize(file!.size),
              max: humanSize(MAX_UPLOAD_BYTES),
            });
            // Dikosongkan lebih dulu, baru dilaporkan: pemanggil yang membaca
            // input lewat ref harus mendapati kotaknya memang sudah kosong.
            e.target.value = "";
            if (onReject) onReject(alasan);
            else setError(alasan);
            onPick(null);
            return;
          }
          setError("");
          onPick(file);
        }}
      />
      {error && !onReject && (
        <p className="mt-1 text-[11px] font-semibold text-jne-red">{error}</p>
      )}
    </>
  );
}
