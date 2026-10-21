// Penyimpanan sesi, dipisah per jenis pengguna.
//
// Sebelumnya token staf dan token supplier sama-sama menumpang localStorage
// origin yang sama. Kunci penyimpanannya memang berbeda, tapi localStorage
// tidak mengenal batas halaman: skrip apa pun yang berjalan di halaman supplier
// — termasuk skrip pihak ketiga yang suatu hari ikut terpasang — bisa membaca
// token staf begitu saja. Dua sesi dengan kewenangan yang sangat berbeda
// berbagi satu laci.
//
// Sekarang keduanya dipisah pada dua sumbu:
//
//	tempat — sesi staf di sessionStorage (mati saat tab ditutup), sesi
//	         supplier di localStorage (mengisi formulir registrasi bisa
//	         tertunda berhari-hari, dan itu wajar)
//	waktu  — masuk sebagai salah satu mengakhiri sesi satunya, jadi satu
//	         peramban hanya memegang satu identitas pada satu waktu
//
// Konsekuensi yang disengaja: membuka halaman staf di tab yang benar-benar baru
// (URL diketik manual, bukan diklik dari tab lain) meminta login ulang.

export type Realm = "staff" | "supplier";

/** Kunci penyimpanan milik tiap jenis sesi. */
//
// Yang disimpan hanya PENANDA "sudah masuk" dan profil tampilan — bukan token.
// Tokennya ada di cookie HttpOnly yang tidak bisa dibaca JavaScript; penanda
// ini sekadar mencegah halaman berkedip sebelum server menjawab. Server tetap
// hakimnya: 401 dari API mana pun menghapus penanda dan mengembalikan pengguna
// ke halaman masuk. Kunci *_token lama ikut dibersihkan dari peramban yang
// masih menyimpannya dari versi sebelumnya.
const KEYS: Record<Realm, string[]> = {
  staff: ["jne_admin_session", "jne_admin_token"],
  supplier: ["jne_vendor_session", "jne_vendor_profile", "jne_vendor_token"],
};

const other = (realm: Realm): Realm => (realm === "staff" ? "supplier" : "staff");

/** Laci tempat sesi sebuah realm tinggal. */
function storeFor(realm: Realm): Storage | null {
  if (typeof window === "undefined") return null;
  return realm === "staff" ? window.sessionStorage : window.localStorage;
}

export function readSession(realm: Realm, key: string): string | null {
  return storeFor(realm)?.getItem(key) ?? null;
}

export function writeSession(realm: Realm, key: string, value: string) {
  storeFor(realm)?.setItem(key, value);
}

/**
 * Menghapus seluruh jejak sesi sebuah realm.
 *
 * Dihapus dari kedua laci, bukan hanya laci resminya: sesi staf yang terbit
 * sebelum pemisahan ini masih tertinggal di localStorage, dan sisa seperti itu
 * justru yang paling mudah terlupakan.
 */
export function clearSession(realm: Realm) {
  if (typeof window === "undefined") return;
  KEYS[realm].forEach((k) => {
    window.localStorage.removeItem(k);
    window.sessionStorage.removeItem(k);
  });
}

/**
 * Menandai peramban ini sebagai milik satu realm — sesi realm satunya diakhiri.
 *
 * Dipanggil saat login berhasil. Tanpa ini, seseorang bisa masuk sebagai staf
 * lalu membuka portal supplier di tab sebelah dan tetap menjadi supplier: dua
 * identitas hidup berdampingan tanpa ada yang menyadarinya.
 */
export function claimBrowser(realm: Realm) {
  clearSession(other(realm));
}
