package vendor

// Hubungan bisnis vendor: Prospective atau Spend Authorized.
//
// Kolom business_relationship sudah ada di tabel vendors sejak awal, ikut
// terbawa ke export ERP — tetapi tidak pernah ada yang mengisinya. Ia ditandai
// "master-only: diisi manual saat staging ke ERP", yang dalam praktiknya
// berarti seseorang menyunting spreadsheet hasil export sebelum mengunggahnya.
//
// Dua nilainya bukan karangan JNE, melainkan istilah vendor master ERP:
//
//	Prospective      — vendor sudah terdaftar dan datanya benar, tetapi belum
//	                   boleh ditransaksikan. Ia bisa diundang ikut sourcing,
//	                   dinilai, diminta melengkapi kualifikasi.
//	Spend Authorized — vendor boleh menerima PO dan pembayaran.
//
// Yang menetapkannya Procurement, dengan aturan akses yang sama persis dengan
// masa berlaku data (vendor.CanSetValidity): keduanya keputusan pengadaan atas
// data yang sudah dinyatakan benar, bukan pemeriksaan ulang isinya.

import (
	"fmt"
	"strings"

	"github.com/gin-gonic/gin"

	"backend/internal/auth"
	"backend/internal/database"
	"backend/internal/httpx"
	"backend/internal/workflow"
)

// Nilai yang boleh disimpan. Ditulis persis seperti yang diharapkan ERP, karena
// kolom ini masuk ke berkas export apa adanya — menyimpan kode pendek lalu
// menerjemahkannya saat export hanya menambah satu tempat lagi yang bisa
// ketinggalan ketika nilainya bertambah.
const (
	RelationshipProspective     = "Prospective"
	RelationshipSpendAuthorized = "Spend Authorized"
)

// relationshipValues juga menjadi jawaban atas "apa saja pilihannya" — frontend
// tidak menyusun daftarnya sendiri.
var relationshipValues = []string{RelationshipProspective, RelationshipSpendAuthorized}

// RelationshipValues dipakai handler lain (dan tes) untuk membaca daftarnya.
func RelationshipValues() []string { return append([]string(nil), relationshipValues...) }

func validRelationship(v string) bool {
	if v == "" {
		return true // mengosongkan = mencabut penetapan
	}
	for _, x := range relationshipValues {
		if x == v {
			return true
		}
	}
	return false
}

type relationshipInput struct {
	BusinessRelationship string `json:"business_relationship"`
}

// SetRelationship — PUT /api/vendors/:id/relationship
func SetRelationship(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}

	role := auth.Role(c)
	if !CanSetValidity(role) {
		httpx.Forbidden(c, fmt.Sprintf(
			"Hanya %s yang boleh menetapkan hubungan bisnis vendor. Role Anda: %s",
			workflow.RoleLabel(RoleProcurement), workflow.RoleLabel(role)))
		return
	}

	var in relationshipInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid: "+err.Error())
		return
	}
	baru := strings.TrimSpace(in.BusinessRelationship)
	if !validRelationship(baru) {
		httpx.BadRequest(c, "Hubungan bisnis hanya boleh \""+RelationshipProspective+
			"\" atau \""+RelationshipSpendAuthorized+"\".")
		return
	}

	v, err := LoadByID(id)
	if err != nil {
		httpx.Internal(c, "vendor.SetRelationship/load", err)
		return
	}
	if v == nil {
		httpx.NotFound(c, "Registrasi tidak ditemukan")
		return
	}

	// Alasannya sama dengan masa berlaku: menyatakan vendor boleh dibelanjakan
	// sementara datanya masih diperiksa berarti memberi izin atas sesuatu yang
	// belum tentu benar.
	if v.Status != workflow.StatusApproved {
		httpx.Conflict(c, "Hubungan bisnis hanya bisa ditetapkan untuk registrasi yang sudah disetujui")
		return
	}

	if v.BusinessRelationship == baru {
		httpx.OK(c, gin.H{"business_relationship": baru, "unchanged": true})
		return
	}

	staf := auth.Username(c)
	if _, err := database.DB.Exec(
		`UPDATE vendors SET business_relationship = $1 WHERE id = $2`, baru, id); err != nil {
		httpx.Internal(c, "vendor.SetRelationship/update", err)
		return
	}

	// Tercatat di riwayat seperti perubahan data lain. Ini keputusan yang
	// membuka atau menutup pintu pembayaran; siapa yang membukanya dan kapan
	// adalah hal yang akan ditanyakan suatu saat.
	LogFieldChange(database.DB, id, v.Revision, "vendor.business_relationship",
		"Hubungan Bisnis", v.BusinessRelationship, baru, staf)

	httpx.OK(c, gin.H{"business_relationship": baru})
}
