// Daftar bank di Indonesia untuk dropdown "Bank Grup".
//
// Isi yang berlaku diatur superadmin (lib/options, daftar "bank"); daftar di
// sini isian awalnya dan cadangan bila server tidak terjangkau.
// Dikurasi dari daftar bank umum (BUKU IV), bank syariah, bank digital, dan BPD
// yang masih aktif. `abbr` dipakai untuk auto-generate "Nama Bank"
// (3 huruf pertama abbr + "_" + 5 digit terakhir nomor rekening, mis. BCA_54321).

export interface Bank {
  abbr: string;
  name: string;
}

export const BANKS: Bank[] = [
  // Bank umum besar
  { abbr: "BCA", name: "Bank Central Asia (BCA)" },
  { abbr: "BRI", name: "Bank Rakyat Indonesia (BRI)" },
  { abbr: "BNI", name: "Bank Negara Indonesia (BNI)" },
  { abbr: "Mandiri", name: "Bank Mandiri" },
  { abbr: "BSI", name: "Bank Syariah Indonesia (BSI)" },
  { abbr: "BTN", name: "Bank Tabungan Negara (BTN)" },
  { abbr: "CIMB", name: "Bank CIMB Niaga" },
  { abbr: "Permata", name: "Bank Permata" },
  { abbr: "Danamon", name: "Bank Danamon" },
  { abbr: "Panin", name: "Bank Panin" },
  { abbr: "Maybank", name: "Maybank Indonesia" },
  { abbr: "OCBC", name: "Bank OCBC NISP" },
  { abbr: "BTPN", name: "Bank BTPN" },
  { abbr: "Mega", name: "Bank Mega" },
  { abbr: "UOB", name: "Bank UOB Indonesia" },
  { abbr: "DBS", name: "Bank DBS Indonesia" },
  { abbr: "HSBC", name: "Bank HSBC Indonesia" },
  { abbr: "SCB", name: "Standard Chartered Bank" },
  { abbr: "Citibank", name: "Citibank Indonesia" },
  { abbr: "Commonwealth", name: "Bank Commonwealth" },
  { abbr: "Muamalat", name: "Bank Muamalat Indonesia" },
  { abbr: "Bukopin", name: "KB Bukopin" },
  { abbr: "Sinarmas", name: "Bank Sinarmas" },
  { abbr: "Mestika", name: "Bank Mestika Dharma" },
  { abbr: "Ganesha", name: "Bank Ganesha" },
  { abbr: "Mayapada", name: "Bank Mayapada" },
  { abbr: "Nobu", name: "Nobu Bank" },
  { abbr: "QNB", name: "Bank QNB Indonesia" },
  { abbr: "Woori", name: "Bank Woori Saudara (BWS)" },
  { abbr: "Victoria", name: "Bank Victoria" },
  { abbr: "Index", name: "Bank Index Selindo" },
  { abbr: "ArthaGraha", name: "Bank Artha Graha Internasional" },
  { abbr: "Capital", name: "Bank Capital Indonesia" },
  { abbr: "MegaSyariah", name: "Bank Mega Syariah" },

  // Bank digital
  { abbr: "Jago", name: "Bank Jago" },
  { abbr: "SeaBank", name: "SeaBank Indonesia" },
  { abbr: "Neo", name: "Bank Neo Commerce" },
  { abbr: "Allo", name: "Allo Bank Indonesia" },
  { abbr: "Blu", name: "blu by BCA Digital" },
  { abbr: "Jenius", name: "Jenius (Bank BTPN)" },
  { abbr: "Superbank", name: "Superbank" },

  // Bank Pembangunan Daerah (BPD)
  { abbr: "BJB", name: "Bank BJB (Jabar Banten)" },
  { abbr: "BJBS", name: "Bank BJB Syariah" },
  { abbr: "DKI", name: "Bank DKI" },
  { abbr: "Jateng", name: "Bank Jateng" },
  { abbr: "Jatim", name: "Bank Jatim" },
  { abbr: "DIY", name: "BPD DIY" },
  { abbr: "Sumut", name: "Bank Sumut" },
  { abbr: "Nagari", name: "Bank Nagari (Sumbar)" },
  { abbr: "RiauKepri", name: "Bank Riau Kepri Syariah" },
  { abbr: "SumselBabel", name: "Bank Sumsel Babel" },
  { abbr: "Lampung", name: "Bank Lampung" },
  { abbr: "Jambi", name: "Bank Jambi" },
  { abbr: "Bengkulu", name: "Bank Bengkulu" },
  { abbr: "Aceh", name: "Bank Aceh Syariah" },
  { abbr: "Kalbar", name: "Bank Kalbar" },
  { abbr: "Kalsel", name: "Bank Kalsel" },
  { abbr: "Kalteng", name: "Bank Kalteng" },
  { abbr: "Kaltimtara", name: "Bank Kaltimtara" },
  { abbr: "Bali", name: "BPD Bali" },
  { abbr: "NTB", name: "Bank NTB Syariah" },
  { abbr: "NTT", name: "Bank NTT" },
  { abbr: "Sulselbar", name: "Bank Sulselbar" },
  { abbr: "SulutGo", name: "Bank SulutGo" },
  { abbr: "Sultra", name: "Bank Sultra" },
  { abbr: "Sulteng", name: "Bank Sulteng" },
  { abbr: "Maluku", name: "Bank Maluku Malut" },
  { abbr: "Papua", name: "Bank Papua" },
];

// Bank yang dikenal pembantu di bawah: daftar bundel ditimpa daftar dari
// server begitu termuat. Ditimpakan, bukan diganti — bank yang dinonaktifkan
// tetap dikenali singkatannya pada rekening lama.
const KNOWN = new Map(BANKS.map((b) => [b.name, b]));

export function rememberBanks(list: Bank[]) {
  list.forEach((b) => KNOWN.set(b.name, b));
}

/** Singkatan bank menurut namanya; bank yang diketik bebas memakai namanya sendiri. */
export function bankAbbr(name: string): string {
  return KNOWN.get(name)?.abbr ?? name;
}

// Kode 3 huruf dari abbr bank (untuk auto Nama Bank).
export function bankCode3(abbr: string): string {
  return abbr.replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase();
}

// "Nama Bank" otomatis: 3 huruf pertama bank + "_" + 5 digit terakhir nomor rekening.
//
// Bank di luar Indonesia tidak ada di daftar BANKS — namanya diketik bebas.
// Untuk kasus itu, tiga hurufnya diambil dari nama yang diketik. Tanpa ini,
// setiap supplier luar negeri berakhir dengan Nama Bank kosong, dan kolom itu
// ikut kosong sampai ke ERP.
export function makeNamaBank(bankName: string, accountNumber: string): string {
  const known = KNOWN.get(bankName);
  const code = known ? bankCode3(known.abbr) : bankCode3(bankName);
  const digits = accountNumber.replace(/[^0-9]/g, "");
  if (!code || digits.length === 0) return "";
  return `${code}_${digits.slice(-5)}`;
}
