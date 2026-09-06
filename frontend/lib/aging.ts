// Aging: berapa lama sebuah registrasi sudah berjalan, dan berapa lama lagi
// datanya berlaku.
//
// Satu kolom di dashboard, dua arti — dan itu disengaja. Yang ditanyakan
// reviewer tentang sebuah baris selalu "sudah berapa lama ini menggantung",
// tetapi jawabannya berpindah begitu registrasi disetujui:
//
//   masih diverifikasi → sudah berapa hari menunggu tim internal
//   sudah disetujui    → tinggal berapa hari datanya berlaku
//
// Memisahkannya jadi dua kolom pernah dipertimbangkan dan ditolak: masing-masing
// akan kosong pada separuh baris, dan tabel dengan dua kolom setengah kosong
// lebih sulit dibaca daripada satu kolom yang artinya mengikuti status.
//
// Tanggal batas berlaku ditetapkan Procurement, bukan supplier — lihat
// backend/internal/vendor/validity.go untuk alasannya.

/** Ambang peringatan, dalam sisa hari. Sama dengan ambang email pengingat. */
export const EXPIRY_SOON_DAYS = 30;

/** Tanggal dari backend: "2026-09-03" atau "2026-09-03 14:05". */
export function parseDate(s?: string | null): Date | null {
  if (!s) return null;
  const d = new Date(s.trim().replace(" ", "T"));
  return isNaN(d.getTime()) ? null : d;
}

/** Selisih hari kalender antara dua tanggal, mengabaikan jamnya. */
function dayDiff(from: Date, to: Date): number {
  const a = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const b = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((b - a) / 86_400_000);
}

/** Bagian Vendor yang dibutuhkan perhitungan ini. Sengaja sempit supaya bisa diuji. */
export interface AgingSource {
  status?: string | null;
  submitted_at?: string | null;
  created_at?: string | null;
  valid_until?: string | null;
}

export type AgingKind =
  | "queue" // masih diverifikasi: umur antrean
  | "valid" // disetujui dan masih berlaku
  | "soon" // disetujui, berlaku kurang dari EXPIRY_SOON_DAYS hari lagi
  | "expired" // disetujui, masa berlakunya sudah lewat
  | "unset" // disetujui, tetapi Procurement belum menetapkan masa berlaku
  | "unknown"; // tidak ada tanggal sama sekali (data lama)

export interface Aging {
  kind: AgingKind;
  /** Untuk "queue": umur dalam hari. Untuk sisanya: sisa hari (negatif = lewat). */
  days: number;
}

/**
 * Aging satu registrasi pada saat `now`.
 *
 * `now` diminta sebagai argumen, bukan dibaca dari Date.now() di dalam, supaya
 * fungsinya murni: bisa diuji tanpa membekukan waktu, dan aman dipanggil dari
 * render React (lihat aturan react-hooks/purity).
 */
export function agingOf(v: AgingSource, now: Date): Aging {
  const disetujui = (v.status ?? "submitted") === "approved";

  if (!disetujui) {
    // Diukur dari saat DIKIRIM, bukan dibuat: draf yang tergeletak sebulan di
    // sisi supplier bukan keterlambatan tim internal. Bila submitted_at kosong
    // (data lama), created_at dipakai sebagai perkiraan terbaik.
    const d = parseDate(v.submitted_at ?? v.created_at);
    if (!d) return { kind: "unknown", days: 0 };
    return { kind: "queue", days: Math.max(0, dayDiff(d, now)) };
  }

  const batas = parseDate(v.valid_until);
  if (!batas) return { kind: "unset", days: 0 };

  const sisa = dayDiff(now, batas);
  if (sisa < 0) return { kind: "expired", days: sisa };
  if (sisa <= EXPIRY_SOON_DAYS) return { kind: "soon", days: sisa };
  return { kind: "valid", days: sisa };
}

/** Sudah lewat masa berlakunya. */
export const isExpired = (a: Aging) => a.kind === "expired";

/** Perlu perhatian Procurement: sudah lewat, hampir lewat, atau belum diatur. */
export const needsAttention = (a: Aging) =>
  a.kind === "expired" || a.kind === "soon" || a.kind === "unset";

/**
 * Urutan tampil: yang paling mendesak di atas.
 *
 * Skor lebih besar = lebih mendesak. Antrean dan masa berlaku diberi rentang
 * yang tidak bertumpuk, supaya keduanya bisa diurutkan dalam satu kolom tanpa
 * registrasi yang menunggu tiga hari tersembunyi di bawah data yang masih
 * berlaku dua tahun lagi.
 */
export function agingRank(a: Aging): number {
  switch (a.kind) {
    case "expired":
      return 3_000_000 - a.days; // days negatif → makin lama lewat, makin atas
    case "queue":
      return 2_000_000 + a.days;
    case "soon":
      return 1_000_000 - a.days;
    case "unset":
      return 500_000;
    case "valid":
      return -a.days;
    default:
      return -9_000_000;
  }
}

/**
 * Tanggal `bulan` bulan dari hari ini, dalam bentuk "YYYY-MM-DD".
 *
 * Dipakai tombol cepat "1 tahun / 2 tahun / 3 tahun" pada kendali masa berlaku.
 * Ditulis manual dan bukan lewat toISOString(): toISOString memakai UTC, jadi
 * pengguna di WIB yang menekan tombol pada malam hari akan mendapat tanggal
 * kemarin.
 */
export function addMonths(now: Date, bulan: number): string {
  const d = new Date(now.getFullYear(), now.getMonth() + bulan, now.getDate());
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** Tanggal untuk dibaca manusia: "4 September 2026". */
export function formatDateID(iso: string | null | undefined): string {
  const d = parseDate(iso);
  if (!d) return "";
  const bulan = [
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember",
  ];
  return `${d.getDate()} ${bulan[d.getMonth()]} ${d.getFullYear()}`;
}
