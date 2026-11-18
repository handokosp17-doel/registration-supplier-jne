// Payment Terms vendor: "D" + tiga digit jumlah hari (D030 = 30 hari).
//
// Vendor tidak mengisinya; semua mulai dari D030, lalu Procurement
// boleh menimpanya. Cerminan backend/internal/vendor/paymentterms.go.

export const DEFAULT_PAYMENT_TERMS = "D030";

/** Jumlah hari (0–999) → "D030". null bila bukan jumlah hari. */
export function paymentTermsOf(hari: string): string | null {
  const s = hari.trim();
  if (!/^\d{1,3}$/.test(s)) return null;
  return "D" + s.padStart(3, "0");
}

/** Nilai tersimpan, kosong dibaca sebagai default D030. */
export function paymentTermsValue(v: string | null | undefined): string {
  return v || DEFAULT_PAYMENT_TERMS;
}

/** "D030" → 30. */
export function paymentTermsDays(v: string): number {
  return Number(v.replace(/^D/, "")) || 0;
}
