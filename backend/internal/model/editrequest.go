package model

// Permintaan supplier untuk mengubah data yang sudah disetujui.
//
// Registrasi yang sudah disetujui menjadi sumber data master vendor, jadi
// isinya tidak boleh berubah diam-diam. Supplier tetap boleh memperbaruinya —
// misalnya pindah kantor atau ganti rekening — tetapi harus lewat permintaan
// yang disetujui Procurement lebih dulu.

// Status permintaan.
//
// Menyetujui langsung menerapkan perubahannya, jadi tidak ada lagi keadaan
// "disetujui tapi belum diubah" — begitu approved, datanya sudah diperbarui dan
// registrasinya masuk antrean verifikasi.
const (
	EditRequestPending  = "pending"  // menunggu keputusan Procurement
	EditRequestApproved = "approved" // disetujui & langsung diterapkan
	EditRequestRejected = "rejected" // ditolak; supplier boleh mengajukan lagi

	// EditRequestApplied hanya tersisa untuk baris lama dari alur dua langkah.
	EditRequestApplied = "applied"
)

// EditRequestField = satu field pada sebuah permintaan.
//
// Requested membedakan field yang benar-benar diminta supplier dari field yang
// ikut terbuka karena satu blok dengannya (lihat workflow.Blocks). Pembedaan ini
// dipakai antarmuka untuk menjelaskan "ini bukan permintaan Anda, tetapi harus
// ikut ditinjau supaya datanya tidak saling bertentangan".
type EditRequestField struct {
	FieldKey string `json:"field_key"`
	Label    string `json:"label"`
	// OldValue = isi yang berlaku saat permintaan diajukan. Disimpan, bukan
	// dibaca ulang saat ditampilkan, supaya perbandingannya tetap jujur
	// walaupun datanya sempat berubah lewat jalur lain.
	OldValue string `json:"old_value"`
	// NewValue = isi usulan supplier. Belum menyentuh data asli sampai
	// Procurement menyetujui.
	NewValue string `json:"new_value"`
	// NewFileName terisi untuk field dokumen: nama berkas pengganti yang
	// diunggah supplier bersama permintaannya.
	NewFileName string `json:"new_file_name,omitempty"`
	// NewDocMeta = ringkasan nomor & masa berlaku berkas pengganti, mis.
	// "No. 123 · 2026-01-01 – 2027-01-01".
	NewDocMeta string `json:"new_doc_meta,omitempty"`
	// Reason = alasan untuk paket yang memuat data ini. Anggota satu blok
	// berbagi alasan yang sama karena memang satu peristiwa.
	Reason string `json:"reason"`
	// GroupKey = id blok, atau key datanya sendiri bila berdiri sendiri.
	GroupKey  string `json:"group_key"`
	Requested bool   `json:"requested"`
}

// EditRequest = satu permintaan ubah data.
type EditRequest struct {
	ID             int                `json:"id"`
	VendorID       int                `json:"vendor_id"`
	VendorName     string             `json:"vendor_name,omitempty"`
	RegistrationNo string             `json:"registration_no,omitempty"`
	Reason         string             `json:"reason"`
	Status         string             `json:"status"`
	DecidedBy      string             `json:"decided_by,omitempty"`
	DecisionNote   string             `json:"decision_note,omitempty"`
	DecidedAt      string             `json:"decided_at,omitempty"`
	CreatedAt      string             `json:"created_at"`
	Fields         []EditRequestField `json:"fields"`

	// RequiredDocs = dokumen yang wajib diunggah ulang karena blok yang
	// tersentuh, mis. kartu NPWP saat identitas pajak diubah.
	RequiredDocs []string `json:"required_docs,omitempty"`
}

// EditRequestFieldInput = satu field beserta nilai usulannya.
//
// Untuk field dokumen, NewValue dibiarkan kosong; berkas penggantinya dikirim
// sebagai bagian berkas pada permintaan multipart yang sama.
type EditRequestFieldInput struct {
	Key      string `json:"key"`
	NewValue string `json:"new_value"`
	// Reason diisi per paket: seluruh anggota satu blok mengirim alasan yang
	// sama, sedangkan data yang berdiri sendiri punya alasannya masing-masing.
	Reason string `json:"reason"`
	// Owner hanya untuk dokumen baru: rekening pemiliknya ("bank.<id>" atau
	// "bank.baru<N>"). Kosong = dokumen milik vendor.
	Owner string `json:"owner"`
}

// EditRequestInput = pengajuan dari supplier.
//
// Sejak alurnya disatukan, pengajuan sudah memuat nilai barunya sekaligus —
// supplier tidak lagi menunggu persetujuan hanya untuk bisa mulai mengetik.
type EditRequestInput struct {
	Fields []EditRequestFieldInput `json:"fields" binding:"required"`
	// Reason lama (satu untuk seluruh permintaan) masih diterima sebagai
	// cadangan bagi pemanggil yang belum mengirim alasan per paket.
	Reason string `json:"reason"`
}

// EditDecisionInput = keputusan Procurement atas sebuah permintaan.
type EditDecisionInput struct {
	Action string `json:"action" binding:"required"` // approve | reject
	Note   string `json:"note"`
}

// ValidityInput = masa berlaku data yang ditetapkan Procurement.
//
// Sengaja tanpa binding:"required": string kosong adalah masukan yang sah, dan
// artinya "hapus masa berlaku yang pernah ditetapkan".
type ValidityInput struct {
	ValidUntil string `json:"valid_until"` // "2027-09-04" atau "" untuk menghapus
}

// ================= Riwayat perubahan =================

// Jenis baris riwayat.
const (
	ChangeKindField = "field" // nilai sebuah data berubah
	ChangeKindEvent = "event" // tonggak alur, mis. dikirim ulang
)

// ChangeLogEntry = satu baris riwayat perubahan registrasi.
//
// Untuk kind "field", OldValue dan NewValue berisi nilai sebelum dan sesudah.
// Untuk kind "event", keduanya kosong dan yang bercerita adalah Label & Note.
type ChangeLogEntry struct {
	ID       int    `json:"id"`
	Revision int    `json:"revision"`
	Kind     string `json:"kind"`
	FieldKey string `json:"field_key,omitempty"`
	Label    string `json:"label"`
	OldValue string `json:"old_value,omitempty"`
	NewValue string `json:"new_value,omitempty"`
	Note     string `json:"note,omitempty"`
	// Actor = "Supplier", atau username staf yang melakukannya.
	Actor     string `json:"actor"`
	CreatedAt string `json:"created_at"`
	// RegistrationNo hanya terisi pada riwayat gabungan lintas registrasi,
	// supaya supplier dengan beberapa registrasi tahu baris ini milik yang mana.
	RegistrationNo string `json:"registration_no,omitempty"`
}
