/**
 * Sertifikat Khusus: keadaan supplier yang menggantikan tarif objek pajaknya.
 *
 * Berlaku untuk kategori pajak apa pun — SKB, SKET, dan surat pernyataan
 * royalti bisa dimiliki supplier Badan maupun Orang Pribadi. `applies_to`
 * kosong berarti semua; "Individual" membatasi ke perorangan.
 */
export interface SpecialProvision {
  id: number;
  code: string;
  label: string;
  rate: number | null;
  pph_category: string;
  required_doc: string;
  requires_validity: boolean;
  applies_to: string;
  sort_order: number;
  /** Nonaktif = tidak lagi ditawarkan ke supplier baru; registrasi lama utuh. */
  active: boolean;
  /** CONTOH Kode Bukti Potong Pajak untuk sertifikat ini (Masterfile PPh). */
  kode_boq: string;
}

export interface PphReference {
  id: number;
  tax_category: string;
  object_category: string;
  object_type: string;
  qualification: string;
  rate: number | null;
  rate_note: string;
  pph_category: string;
  required_doc: string;
  requires_validity: boolean;
  active: boolean;
  /** CONTOH Kode Bukti Potong Pajak (Masterfile PPh) — hanya ditampilkan, tidak diisikan. */
  kode_boq: string;
}

export interface TaxMapping {
  id: number;
  pph_reference_id: number;
  tax_category: string;
  object_category: string;
  object_type: string;
  qualification: string;
  rate: number | null;
  rate_note: string;
  pph_category: string;
  required_doc: string;
  kode_boq: string;
  is_default: boolean;
  /** Sertifikat Khusus yang dipilih; tarifnya menggantikan `rate` di atas. */
  special_provision_id: number | null;
  special_provision_label: string;
  special_provision_rate: number | null;
  special_provision_doc: string;
  special_provision_requires_validity: boolean;
  /** Tarif PPh khusus vendor ini (pecahan, 0.015 = 1,5%); null = ikut tabel. */
  rate_override: number | null;
  /** Kategori PPh khusus vendor ini; "" = ikut tabel. */
  pph_category_override: string;
}

// Contact person (mapping): 1-3 kontak per vendor. Kontak pertama = kontak utama.
/** Alamat TAMBAHAN (kartu #2 dst.). Alamat Utama = kolom address_* di Vendor. */
export interface VendorAddress {
  id: number;
  address_type: string;
  address_purpose: string;
  country: string;
  province: string;
  city: string;
  district: string;
  village: string;
  postal_code: string;
  address: string;
}

export interface Contact {
  id: number;
  first_name: string;
  last_name: string;
  /** Gabungan nama depan & belakang, dirakit server. Jangan diedit langsung. */
  name: string;
  contact_type: string;
  /** Kode dari dropdown department; "" = belum diisi (kontak lama). */
  department: string;
  /** Kode dari dropdown job_title; "" = belum diisi (kontak lama). */
  job_title: string;
  email: string;
  phone: string;
  phone2: string;
}

// Validitas dokumen (Valid From/To) melekat pada dokumennya sendiri, bukan pada tax mapping.
export interface VendorDocument {
  id: number;
  doc_type: string;
  doc_number: string;
  file_name: string;
  stored_name: string;
  valid_from: string | null;
  valid_to: string | null;
  uploaded_at: string;
  // Terisi bila dokumen terikat ke satu objek pajak/BOQ (Surat PKS / Penawaran Harga)
  mapping_id: number | null;
  kode_boq: string;
  /** Terisi untuk buku rekening: rekening yang dibuktikannya. */
  bank_account_id: number | null;
  /** Keterangan rekening siap tampil, mis. "Bank Central Asia (BCA) · 1234567890". */
  bank_label: string;
  /** Aturan tanggal menurut data vendornya sekarang (dihitung server). */
  valid_from_required?: boolean;
  valid_to_required?: boolean;
  /** Data yang dibuktikan dokumen ini (vendor.npwp_address, mapping.3, bank.7, …); kosong bila berdiri sendiri. */
  anchor_key?: string;
}

/**
 * Satu dokumen yang wajib dimiliki vendor, dihitung server dari isian datanya
 * (vendor.RequiredDocSlots): identitas, objek pajak, lalu rekening.
 */
export interface RequiredDocSlot {
  doc_type: string;
  /** Terisi untuk dokumen milik satu rekening. */
  bank_account_id: number | null;
  bank_label: string;
  /** Dokumen objek pajak bermasa berlaku: Berlaku Sampai wajib diisi. */
  valid_to_required: boolean;
  /** Berlaku Dari juga wajib (SKB PPh 23). */
  valid_from_required?: boolean;
  /** Ditawarkan tetapi tidak wajib (surat pernyataan bank). */
  optional?: boolean;
}

/**
 * Satu rekening bank. Jumlahnya bebas; yang pertama adalah rekening utama dan
 * itulah yang tersalin ke kolom bank_* di data master vendor.
 */
export interface BankAccount {
  id: number;
  bank_group: string;
  /** Singkatan bank, sumber 3 huruf "Nama Bank". */
  bank_code3: string;
  /** "@@@_#####", disusun otomatis dari singkatan + 5 digit terakhir rekening. */
  bank_name: string;
  bank_account_name: string;
  bank_account_number: string;
  bank_currency: string;
  bank_country: string;
  /** SWIFT/BIC 8 atau 11 karakter, huruf besar. */
  bank_swift_code: string;
  bank_branch: string;
}

export interface Vendor {
  id: number;
  registration_no: string;
  vendor_name: string;
  record_type: string;
  vendor_tax_category: string;
  address_type: string;
  /** Peruntukan Alamat Utama (opsional). */
  address_purpose?: string;
  address: string;
  /** Kode ISO 3166-1 alpha-2; menentukan cabang pengisian wilayah. */
  country: string;
  province: string;
  city: string;
  /** Kecamatan */
  district: string;
  /** Kelurahan/Desa */
  village: string;
  postal_code: string;
  contact_name: string;
  contact_type: string;
  email: string;
  phone: string;
  mobile: string;
  fax: string;
  /** Kategori bidang usaha utama (daftar business_category). */
  business_category: string;
  /** Situs web resmi perusahaan; "" bila tidak ada. */
  web_url: string;
  primary_contact: string;
  /** Nomor NPWP 16 digit (TIN untuk luar negeri). */
  npwp_16?: string;
  npwp_name: string;
  npwp_address: string;
  npwp_nitku: string;
  pkp_status: string;
  payment_method: string;
  bank_name: string;
  bank_account_name: string;
  bank_account_number: string;
  bank_currency: string;
  /** Negara tempat rekening dibuka, kode ISO 3166-1 alpha-2. */
  bank_country: string;
  // Master-only: tidak ada di form registrasi, diisi manual di master data.
  vendor_code: string;
  vendor_group: string;
  business_relationship: string;
  /** Terisi bila vendor masuk lewat impor massal, bukan pendaftaran supplier. */
  imported_by: string;
  imported_at: string | null;
  business_unit: string;
  sales_tax_group: string;
  payment_terms: string;
  pay_group: string;
  bank_group: string;
  bank_description: string;
  bank_code: string;
  // Alur persetujuan
  status: RegistrationStatus;
  /** Jumlah bagian yang sudah dikunci reviewer. */
  review_stage: number;
  /** 0 = kiriman pertama, 1 = perbaikan ke-1, dst. */
  revision: number;
  owner_user_id: number | null;
  owner_email: string;
  submitted_at: string | null;
  reviewed_at: string | null;
  created_at: string;
  /**
   * Masa berlaku data, "YYYY-MM-DD". Ditetapkan Procurement setelah registrasi
   * disetujui.
   *
   * null berarti BELUM ditetapkan, bukan berlaku selamanya — dashboard
   * membedakan keduanya, karena yang pertama adalah pekerjaan yang tertinggal.
   */
  valid_until: string | null;
  validity_set_by: string;
  validity_set_at: string | null;
  contacts: Contact[];
  /** Alamat tambahan; registrasi dari server lama bisa tidak memuatnya. */
  addresses?: VendorAddress[];
  mappings: TaxMapping[];
  bank_accounts: BankAccount[];
  documents: VendorDocument[];
  // Hanya ada di endpoint dashboard supplier
  rejected_count?: number;
  /**
   * Terisi bila registrasi ini punya permintaan ubah data yang menggantung:
   * "pending" (menunggu Procurement) atau "approved" (data sudah dibuka).
   */
  edit_request_status?: EditRequestStatus;
  /** true bila ada usulan edit tim internal yang menunggu Head Department (hanya di endpoint staf). */
  internal_edit_pending?: boolean;
  /**
   * Permintaan ubah data TERAKHIR yang sudah diputuskan, beserta kapan.
   *
   * Mengisi langkah kelima linimasa. Tanpa keduanya, keputusan atas sebuah
   * permintaan membuat linimasanya mundur — "Perubahan diajukan" menghilang
   * seolah pengajuannya tidak pernah ada.
   */
  last_change_status?: EditRequestStatus;
  last_change_at?: string;
  // Hanya ada di endpoint staf — posisi tiap tim verifikator
  teams?: TeamStatus[];
  /** Jumlah dokumen wajib yang belum diunggah untuk vendor input internal. */
  missing_docs_count?: number;
}

/** Posisi satu tim verifikator terhadap satu registrasi. */
export interface TeamStatus {
  role: string;
  role_label: string;
  done: boolean;
  /** Username yang menyelesaikan bagian ini; hanya terisi bila done. */
  reviewer?: string;
  signed_at?: string;
  has_rejection: boolean;
}

export function formatRate(rate: number | null, note: string): string {
  if (rate !== null && rate !== undefined) {
    return `${parseFloat((rate * 100).toFixed(4))}%`;
  }
  return note || "-";
}

// ================= Alur persetujuan =================

export type RegistrationStatus = "draft" | "submitted" | "approved" | "rejected";
export type ReviewStatus = "approved" | "rejected";

// Bagian data yang menjadi tanggung jawab satu role verifikator.
export type Scope = "identity" | "tax" | "bank";

export const SCOPE_LABEL: Record<Scope, string> = {
  identity: "Identitas & Dokumen",
  tax: "Perpajakan",
  bank: "Pembayaran & Bank",
};

// Satu pasangan label–nilai untuk field yang isinya majemuk (kontak, objek pajak,
// dokumen), supaya bisa ditampilkan baris per baris.
export interface FieldDetail {
  label: string;
  value: string;
  /** true = tampilkan tersamar (nomor kontak) sampai tombol lihat ditekan. */
  masked?: boolean;
}

/** Tingkat peringatan otomatis dari server. */
export type WarningLevel = "danger" | "warning";

// Satu unit yang bisa di-approve/reject. Key-nya: "vendor.<kolom>", "contact.<id>",
// "mapping.<id>", atau "document.<id>".
export interface FieldRef {
  key: string;
  group: string;
  scope: Scope;
  label: string;
  /** Ringkasan satu baris — dipakai bila tidak ada details. */
  value: string;
  /** Rincian label–nilai untuk ditampilkan di halaman verifikasi. */
  details?: FieldDetail[];
  /** stored_name dokumen, untuk pratinjau berkas. */
  file_name?: string;
  warning_level?: WarningLevel;
  warning?: string;
  /** true = nilainya dihitung sistem, jadi tidak perlu diputuskan reviewer. */
  system?: boolean;
  /**
   * true = kolom opsional yang belum diisi. Hanya muncul di sisi supplier —
   * reviewer tidak pernah menerimanya, karena tidak ada yang bisa disetujui
   * dari data yang belum ada.
   */
  empty?: boolean;
  /** Penjelasan dari mana nilai otomatis itu berasal. */
  system_note?: string;
  /**
   * Data yang dibuktikan dokumen ini: "bank.4" untuk buku rekening, "mapping.7"
   * untuk Surat PKS. Kosong = dokumen milik vendornya secara umum.
   */
  owner_key?: string;
}

// Penanda satu role sudah mengunci bagiannya.
export interface ReviewSignoff {
  role: string;
  role_label: string;
  reviewer: string;
  has_rejection: boolean;
  signed_at: string;
}

/**
 * Profil staf yang sedang login — jawaban GET /api/auth/me.
 *
 * Dipakai untuk dua hal: mengisi "Tim Anda" tanpa menyuruh penggunanya memilih
 * sendiri, dan menyembunyikan kendali yang memang bukan haknya. Yang kedua
 * hanya soal tampilan; hak sesungguhnya diperiksa backend di setiap request.
 */
/** Tanggung jawab sebuah role staf — sama dengan workflow.Perm* di backend. */
export type Permission =
  | "verify"
  | "edit_internal"
  | "approve_edit_internal"
  | "approve_edit_request"
  | "internal_create"
  | "setup_aging"
  | "setup_relationship"
  | "setup_payment_terms";

/** Apakah profil staf ini memegang sebuah tanggung jawab. */
export function can(me: Pick<StaffIdentity, "permissions"> | null | undefined, perm: Permission): boolean {
  return Boolean(me?.permissions?.includes(perm));
}

export interface StaffIdentity {
  username: string;
  /** Kunci role akun, mis. "tax" (PIC Tax) atau "head_tax". */
  role: string;
  /** Nama role akun, mis. "Head Department Tax". */
  role_label: string;
  /** Tim akun ini (procurement/tax/treasury); kosong untuk admin. */
  department?: string;
  department_label?: string;
  /** Tanggung jawab yang dipegang (lihat Permission). Admin memegang semuanya. */
  permissions?: Permission[];
  role_index: number;
  roles: string[];
  scopes: Scope[];
  scope_label: string;
  /** Masih memakai password default — harus diganti sebelum bisa bekerja. */
  must_change_password?: boolean;
}

/**
 * Akun internal JNE, seperti dilihat layar superadmin.
 *
 * Tidak ada password di sini dan tidak akan pernah ada: akun baru selalu lahir
 * dengan password default dari backend, dan pemiliknya menggantinya sendiri.
 */
export interface StaffUser {
  id: number;
  username: string;
  role: string;
  role_label: string;
  email: string;
  active: boolean;
  /** Pemiliknya sudah membuka tautan aktivasi di emailnya. */
  activated: boolean;
  created_at: string;
}

/** Role yang boleh diberikan ke akun — admin + seluruh REVIEW_STAGES. */
export interface AssignableRole {
  role: string;
  label: string;
}

// Kemajuan satu role, untuk ditampilkan di panel verifikasi.
export interface RoleProgress {
  role: string;
  role_label: string;
  scopes: Scope[];
  scope_label: string;
  total: number;
  decided: number;
  rejected: number;
  done: boolean;
  reviewer: string;
  signed_at: string;
}

export interface FieldReview {
  stage: number;
  role: string;
  field_key: string;
  /** Kolom yang benar-benar ditolak di dalam baris majemuk; kosong = seluruh baris. */
  columns?: string[];
  status: ReviewStatus;
  note: string;
  reviewer: string;
  updated_at: string;
  /**
   * Persetujuan yang dibawa dari putaran verifikasi sebelumnya. Datanya tidak
   * berubah sejak disetujui, jadi keputusannya tidak bisa diubah lagi.
   */
  locked?: boolean;
}

/** Satu keputusan yang pernah disimpan untuk sebuah field, termasuk yang sudah ditimpa. */
/** Satu kolom yang isinya berubah sejak datanya terakhir diputuskan. */
export interface FieldChange {
  label: string;
  old_value: string;
  new_value: string;
  actor: string;
  changed_at: string;
}

export interface FieldReviewEvent {
  role: string;
  role_label: string;
  status: ReviewStatus;
  note?: string;
  columns?: string[];
  reviewer: string;
  decided_at: string;
}

export interface VendorUser {
  id: number;
  email: string;
  name: string;
  created_at: string;
}

export const STATUS_LABEL: Record<RegistrationStatus, string> = {
  draft: "Draft",
  submitted: "Menunggu Verifikasi",
  approved: "Disetujui",
  // Menyebut siapa yang ditunggu, sejajar dengan "Menunggu Verifikasi" (tim
  // JNE). "Perlu Perbaikan" saja tidak menjawab perbaikan oleh siapa.
  rejected: "Menunggu Supplier",
};

export const STATUS_CLASS: Record<RegistrationStatus, string> = {
  draft: "bg-zinc-100 text-zinc-600",
  submitted: "bg-warning-100 text-warning-800",
  approved: "bg-success-100 text-success-800",
  rejected: "bg-danger-100 text-jne-red",
};

/**
 * Status sebagaimana DITAMPILKAN, bukan sebagaimana disimpan.
 *
 * Registrasi yang punya permintaan ubah data menggantung tetap berstatus
 * "approved" di database — datanya memang masih berlaku, dan itu tidak boleh
 * berubah hanya karena ada usulan. Tetapi bagi tim internal keadaannya jelas
 * berbeda: ada yang menunggu keputusan Procurement.
 *
 * Sebelumnya perbedaan itu ditampung panel terpisah di atas dashboard, yang
 * menumpuk seluruh permintaan dari semua supplier jadi satu daftar panjang.
 * Menjadikannya status sendiri membuat permintaan itu tinggal di registrasinya
 * — bisa disaring, dihitung, dan dicari seperti status lain.
 */
export type DisplayStatus = RegistrationStatus | "edit_pending";

export function displayStatusOf(v: Vendor): DisplayStatus {
  // Cukup permintaannya yang menggantung — status registrasinya tidak ikut
  // disyaratkan.
  //
  // Sebelumnya di sini ada syarat tambahan `status === "approved"`, karena
  // server memang hanya mengizinkan permintaan diajukan atas registrasi yang
  // sudah disetujui. Syarat itu tidak menambah keamanan apa pun — server sudah
  // menjaganya — tetapi bila suatu keadaan lolos dari dugaan itu, akibatnya
  // permintaan yang menunggu hilang dari hitungan tanpa jejak. Penjaga yang
  // gagalnya berupa "0" diam-diam lebih berbahaya daripada tidak ada penjaga.
  if (v.edit_request_status === "pending") return "edit_pending";
  return (v.status ?? "submitted") as RegistrationStatus;
}

/**
 * Ringkasan permintaan ubah, dari /api/edit-requests/summary.
 *
 * pending dihitung server langsung dari tabel permintaan, jadi ia menjadi
 * pembanding bagi angka yang diturunkan dari daftar registrasi.
 */
export interface EditRequestSummary {
  pending: number;
  /** Nama tim yang berwenang memutuskan, mis. "Procurement". */
  decider: string;
  /** true bila pembacanya termasuk tim tersebut. */
  can_decide: boolean;
}

export const DISPLAY_STATUS_LABEL: Record<DisplayStatus, string> = {
  ...STATUS_LABEL,
  edit_pending: "Menunggu Persetujuan Perubahan",
};

export const DISPLAY_STATUS_CLASS: Record<DisplayStatus, string> = {
  ...STATUS_CLASS,
  edit_pending: "bg-info-100 text-info-800",
};

// ================= Aturan pengisian field =================

/** Jenis kontrol yang diminta server untuk sebuah field. */
export type FieldInput = "text" | "textarea" | "email" | "digits" | "select";

/**
 * Daftar pilihan yang dikelola frontend karena panjang & sering berubah.
 *
 * Dua yang terakhir datang dari tabel lewat /api/reference/pph dan
 * /api/reference/special-provisions. Nilainya id, dan yang dipilih orang adalah
 * rangkaian bertingkat Jenis Transaksi → Objek Pajak → Kualifikasi — jadi
 * keduanya dirender TaxObjectEditor, bukan satu kotak pilihan biasa.
 */
export type OptionSource =
  | "province"
  | "city"
  | "district"
  | "village"
  | "bank"
  | "country"
  | "currency"
  | "address_type"
  | "address_purpose"
  | "contact_type"
  | "business_category"
  | "department"
  | "job_title"
  | "pph"
  | "provision";

/**
 * Aturan pengisian satu field, dikirim server lewat /api/reference/field-rules.
 *
 * Dipakai form perbaikan supaya batasannya sama persis dengan form registrasi:
 * dropdown tetap dropdown, kolom angka tetap hanya menerima angka.
 */
export interface FieldRule {
  key: string;
  label: string;
  input: FieldInput;
  required: boolean;
  max_len?: number;
  min_len?: number;
  options?: string[];
  source?: OptionSource;
  allow_other?: boolean;
  hint?: string;
}

/** Kelompok field yang nilainya saling bergantung dan harus berubah bersama. */
export interface FieldBlock {
  id: string;
  label: string;
  fields: string[];
  /**
   * Mengklaim seluruh key berawalan ini, untuk data yang jumlahnya bebas.
   * Rekening bank memakainya: key-nya bank.<id>, dan id-nya baru ada setelah
   * rekeningnya dibuat sehingga tidak bisa didaftar di `fields`.
   */
  key_prefix?: string;
  required_doc?: string;
  doc_hint?: string;
}

/** Apakah sebuah key masuk blok ini — lewat daftar field atau lewat awalan. */
export function blockOwns(b: FieldBlock, key: string): boolean {
  return b.fields.includes(key) || (!!b.key_prefix && key.startsWith(b.key_prefix));
}

// ================= Permintaan ubah data setelah disetujui =================

export type EditRequestStatus = "pending" | "approved" | "rejected" | "applied";

/**
 * Edit data oleh tim verifikator yang menunggu persetujuan superadmin.
 * Datanya belum berubah selama statusnya "pending".
 */
export interface CorrectionRequest {
  id: number;
  vendor_id: number;
  registration_no: string;
  vendor_name: string;
  /** fields = edit kolom; document = ganti berkas satu dokumen. */
  kind: "fields" | "document";
  changes: { field_key: string; label: string; old_value: string; new_value: string }[];
  /** Berkas usulan (kind document), bisa dibuka sebelum diputuskan. */
  stored_name?: string;
  /**
   * Berkas yang wajib ikut edit kolom (kind fields) — kartu NPWP untuk nama
   * NPWP yang diedit, buku rekening untuk nomor rekening, SPPKP untuk Status
   * PKP yang menjadi PKP. key = field_key barisnya di changes.
   */
  documents?: {
    key?: string;
    document_id: number;
    label: string;
    old_file_name: string;
    file_name: string;
    stored_name: string;
  }[];
  requested_by: string;
  requested_role: string;
  requested_role_label: string;
  /** Akun yang membaca daftar ini boleh memutuskan usulan ini. */
  can_decide?: boolean;
  status: "pending" | "approved" | "rejected";
  decided_by: string;
  decision_note: string;
  created_at: string;
  decided_at: string | null;
}

export interface EditRequestField {
  field_key: string;
  label: string;
  /** Isi yang berlaku saat permintaan diajukan. */
  old_value: string;
  /** Isi usulan supplier; belum berlaku sampai Procurement menyetujui. */
  new_value: string;
  /** Nama berkas pengganti, untuk field dokumen. */
  new_file_name?: string;
  /** Nomor & masa berlaku berkas pengganti, mis. "No. 123 · 2026-01-01 – 2027-01-01". */
  new_doc_meta?: string;
  /** Alasan cluster yang memuat data ini; anggota satu cluster berbagi alasan. */
  reason: string;
  /** id blok, atau key datanya sendiri bila berdiri sendiri. */
  group_key: string;
  /** false = ikut berubah karena satu blok dengan data yang diminta. */
  requested: boolean;
}

export interface EditRequest {
  id: number;
  vendor_id: number;
  vendor_name?: string;
  registration_no?: string;
  reason: string;
  status: EditRequestStatus;
  decided_by?: string;
  decision_note?: string;
  decided_at?: string;
  created_at: string;
  fields: EditRequestField[];
  required_docs?: string[];
}

/**
 * Label status permintaan ubah data.
 *
 * Semuanya menyebut kata "Perubahan". Layar yang menampilkannya juga memuat
 * status REGISTRASI — yang punya "Disetujui" dan "Ditolak" sendiri — dan label
 * tanpa kata itu membuat keduanya tertukar: "Ditolak" pada baris permintaan
 * terbaca seperti registrasinya yang ditolak.
 */
export const EDIT_REQUEST_LABEL: Record<EditRequestStatus, string> = {
  pending: "Menunggu Persetujuan Perubahan",
  approved: "Perubahan Disetujui",
  rejected: "Perubahan Ditolak",
  applied: "Perubahan Diterapkan",
};

export const EDIT_REQUEST_CLASS: Record<EditRequestStatus, string> = {
  pending: "bg-warning-100 text-warning-800",
  approved: "bg-info-100 text-info-800",
  rejected: "bg-danger-100 text-jne-red",
  applied: "bg-success-100 text-success-800",
};

// ================= Antrean email =================

export type EmailStatus = "pending" | "sending" | "sent" | "failed";

/**
 * Satu baris antrean email.
 *
 * Isi emailnya tidak ikut dikirim server: badan email memuat kode aktivasi dan
 * tautan reset password milik supplier, dan tidak ada alasan staf perlu
 * membacanya untuk memutuskan "kirim ulang".
 */
export interface EmailQueueEntry {
  id: number;
  recipient: string;
  subject: string;
  status: EmailStatus;
  attempts: number;
  max_attempts: number;
  last_error: string;
  next_attempt_at: string;
  created_at: string;
  sent_at: string;
}

export interface EmailQueueSummary {
  pending: number;
  failed: number;
  sent_today: number;
}

export const EMAIL_STATUS_LABEL: Record<EmailStatus, string> = {
  pending: "Menunggu kirim",
  sending: "Sedang dikirim",
  sent: "Terkirim",
  failed: "Gagal permanen",
};

export const EMAIL_STATUS_CLASS: Record<EmailStatus, string> = {
  pending: "bg-warning-100 text-warning-800",
  sending: "bg-info-100 text-info-800",
  sent: "bg-success-100 text-success-800",
  failed: "bg-danger-100 text-jne-red",
};

// ================= Riwayat perubahan =================

/**
 * Satu baris riwayat.
 *
 *	field — nilai sebuah data berubah; old_value & new_value terisi
 *	event — tonggak alur (dikirim, dikembalikan, permintaan diputuskan);
 *	        yang bercerita adalah label & note
 */
export interface ChangeLogEntry {
  id: number;
  revision: number;
  kind: "field" | "event";
  field_key?: string;
  label: string;
  old_value?: string;
  new_value?: string;
  note?: string;
  /** "Supplier", atau username staf yang melakukannya. */
  actor: string;
  created_at: string;
  /** Hanya pada riwayat gabungan lintas registrasi milik satu akun. */
  registration_no?: string;
}

/** Asal terbukanya sebuah field untuk diedit supplier. */
//
// "dependent" = ikut dibuka karena kolom yang menjadi dasarnya ditolak (kota
// ditolak → kecamatan, kelurahan, kode pos ikut diisi ulang). Lihat
// backend/internal/vendor/dependents.go.
export type UnlockReason = "rejected" | "requested" | "block" | "dependent";

export const UNLOCK_LABEL: Record<UnlockReason, string> = {
  rejected: "Perlu diperbaiki",
  requested: "Perubahan yang Anda ajukan",
  block: "Ikut diperiksa",
  dependent: "Ikut diisi ulang",
};

/** Berkas yang wajib diunggah karena perbaikan yang sudah disimpan (fixdocs.go). */
export interface FixDocNeed {
  doc_type: string;
  /** Baris dokumen yang berkasnya diganti; 0 = unggah baru. */
  document_id: number;
  bank_account_id?: number;
  bank_label?: string;
  because: string[];
  because_labels: string[];
  /** true = berkasnya sudah diunggah setelah data penyebabnya diubah/ditolak, atau dinyatakan sesuai. */
  done: boolean;
  /** Sebabnya: data yang diubah supplier, data yang ditolak verifikator, atau keduanya. */
  changed?: boolean;
  rejected?: boolean;
  /** Boleh dijawab "berkas lama sudah sesuai": berkasnya ada dan sebabnya hanya penolakan. */
  confirmable?: boolean;
  /** Supplier sudah menyatakan berkas lamanya sesuai. */
  confirmed?: boolean;
  /** Aturan tanggal berkasnya menurut data sesudah perbaikan. */
  valid_from_required?: boolean;
  valid_to_required?: boolean;
}

// Field mana dari FieldRef.key yang bisa diperbaiki sendiri oleh supplier lewat form teks.
// Dokumen ditangani terpisah (harus upload ulang file).
export function fixKeyFor(fieldKey: string): string | null {
  if (fieldKey.startsWith("vendor.")) {
    const col = fieldKey.slice("vendor.".length);
    // vendor_tax_category dihitung otomatis dari objek pajak, tidak diketik manual.
    return col === "vendor_tax_category" ? null : fieldKey;
  }
  if (fieldKey.startsWith("mapping.")) return `${fieldKey}.kode_boq`;
  return null; // contact.* & document.* punya penanganan sendiri
}
