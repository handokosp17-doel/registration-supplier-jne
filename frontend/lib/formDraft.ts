// Draf formulir yang tersimpan sendiri di peramban.
//
// Formulir registrasi supplier panjang: enam langkah, puluhan kolom, dan
// beberapa dokumen. Sampai sekarang semuanya hidup di memori halaman saja —
// satu tab tertutup, satu ponsel mati, satu klik "kembali" yang tidak disengaja,
// dan seluruhnya hilang tanpa sisa. Orang yang mengisi formulir seperti ini
// hampir selalu perlu berhenti di tengah: mencari nomor akta, menunggu bagian
// keuangan mengirim nomor rekening. Berhenti di tengah seharusnya bukan
// kesalahan yang dihukum.
//
// Yang disimpan hanya isian teks dan pilihan. Berkas tidak bisa ikut: objek File
// milik peramban tidak dapat diserialkan, dan menyimpan isinya berarti menaruh
// KTP dan buku rekening di localStorage — tempat yang tidak pantas untuk itu.
//
// Draf hanya mencatat BAHWA berkas sempat dipilih, bukan nama-namanya. Menyebut
// "npwp-scan.pdf" pada layar yang sedang menjelaskan bahwa berkasnya hilang
// justru membuat orang membaca sebaliknya: bahwa berkas itu ada, sudah
// terunggah, dan tidak perlu disentuh lagi. Satu kalimat yang tidak
// menyebut apa pun lebih jujur daripada daftar yang tampak seperti bukti.

const PREFIX = "jne_draft_registrasi/";

/**
 * Versi bentuk draf.
 *
 * Naikkan bila susunan datanya berubah. Draf versi lama dibuang diam-diam:
 * memulihkan data ke dalam bentuk yang sudah tidak cocok jauh lebih
 * membingungkan daripada memulai dari kosong.
 */
const VERSION = 3;

export interface Draft<T> {
  version: number;
  /** ISO timestamp, untuk memberi tahu "disimpan pukul berapa". */
  savedAt: string;
  data: T;
  /**
   * Sempat ada berkas terpilih saat draf disimpan.
   *
   * Sengaja sebatas ya/tidak. Jumlah maupun namanya tidak disimpan: keduanya
   * hanya berguna untuk menyusun kalimat yang terdengar seperti tanda terima.
   */
  hadFiles: boolean;
}

/** Draf dikunci per akun, supaya dua orang di satu komputer tidak bertukar isian. */
export function draftKey(email: string): string {
  return PREFIX + (email || "anon").toLowerCase();
}

export function loadDraft<T>(key: string): Draft<T> | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(key);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Draft<T>;
    if (parsed.version !== VERSION) {
      window.localStorage.removeItem(key);
      return null;
    }
    return parsed;
  } catch {
    // Draf rusak lebih buruk daripada tidak ada draf.
    window.localStorage.removeItem(key);
    return null;
  }
}

/**
 * Menyimpan draf. Mengembalikan waktu simpan, atau null bila gagal.
 *
 * Kegagalan yang paling mungkin adalah kuota localStorage penuh. Itu tidak boleh
 * menghentikan pengisian formulir — pemanggil cukup berhenti menampilkan
 * penanda "tersimpan", dan pekerjaan berjalan terus di memori seperti dulu.
 */
export function saveDraft<T>(key: string, data: T, hadFiles: boolean): Date | null {
  if (typeof window === "undefined") return null;
  const savedAt = new Date();
  const envelope: Draft<T> = {
    version: VERSION,
    savedAt: savedAt.toISOString(),
    data,
    hadFiles,
  };
  try {
    window.localStorage.setItem(key, JSON.stringify(envelope));
    return savedAt;
  } catch {
    return null;
  }
}

export function clearDraft(key: string) {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(key);
}

/** "14:32" — cukup untuk meyakinkan bahwa penyimpanan barusan benar terjadi. */
export function formatSavedAt(d: Date | string): string {
  const date = typeof d === "string" ? new Date(d) : d;
  if (isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
}

/** "hari ini pukul 14:32" / "22 Agu 2026 pukul 14:32" — untuk draf yang dipulihkan. */
export function describeSavedAt(iso: string): string {
  const date = new Date(iso);
  if (isNaN(date.getTime())) return "";
  const today = new Date();
  const sameDay =
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate();
  const time = formatSavedAt(date);
  if (sameDay) return `hari ini pukul ${time}`;
  return `${date.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })} pukul ${time}`;
}
