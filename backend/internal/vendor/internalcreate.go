package vendor

// Input supplier oleh tim internal — satu vendor, diisi manual.
//
// Saudara kembar dari impor massal (internal/importer). Keduanya memasukkan
// vendor yang tidak mendaftar sendiri; bedanya hanya jumlah dan bentuk
// masukannya. Karena itu keduanya menghasilkan baris yang sama bentuknya:
// berstatus tercatat, bertanda imported_by, dan dokumennya diunggah lewat
// jalur staff-documents.
//
// Handlernya sengaja TIPIS. Seluruh pekerjaan pembuatan registrasi —
// transaksi, kontak, objek pajak, rekening, nomor registrasi, sinkronisasi
// kolom turunan — sudah ada di Create, dan menyalinnya ke sini berarti dua
// jalur yang harus terus disamakan setiap kali ada kolom baru. Yang dilakukan
// di sini hanya memasang penanda asal-usulnya, lalu menyerahkan sisanya.

import (
	"github.com/gin-gonic/gin"

	"backend/internal/auth"
	"backend/internal/httpx"
	"backend/internal/workflow"
)

// InternalOriginKey = kunci di gin.Context yang menandai bahwa registrasi ini
// dibuat dari layar internal. Isinya username staf yang mengisikannya.
const InternalOriginKey = "jne_internal_origin"

// CreateByStaff — POST /api/internal/vendors
func CreateByStaff(c *gin.Context) {
	role := auth.Role(c)
	if !CanSetValidity(role) {
		httpx.Forbidden(c, "Hanya "+workflow.RoleLabel(RoleProcurement)+
			" yang boleh menginput supplier. Role Anda: "+workflow.RoleLabel(role))
		return
	}

	c.Set(InternalOriginKey, auth.Username(c))
	Create(c)
}
