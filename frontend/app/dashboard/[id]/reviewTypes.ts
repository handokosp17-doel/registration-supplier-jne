// Tipe yang dipakai bersama oleh halaman detail dan panel verifikasi.
// Diletakkan terpisah dari page.tsx karena berkas page hanya boleh
// mengekspor komponen halaman itu sendiri.

import { FieldRef, FieldReview, RegistrationStatus, ReviewStatus, Vendor } from "../../../lib/types";

/** Bentuk respons GET /api/vendors/:id/review */
export interface ReviewResponse {
  vendor: Vendor;
  fields: FieldRef[];
  reviews: FieldReview[];
  stages: string[];
  stage: number;
  stage_label: string;
  my_role: string;
  can_review: boolean;
  status: RegistrationStatus;
}

/** Keputusan reviewer terhadap satu field, sebelum dikirim ke backend. */
export interface Decision {
  status: ReviewStatus;
  note: string;
}
