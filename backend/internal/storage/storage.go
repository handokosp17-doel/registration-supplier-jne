// Package storage menyimpan berkas dokumen supplier.
//
// Dua tempat yang bisa dipilih lewat STORAGE_DRIVER:
//
//	disk  folder UPLOAD_DIR di server backend (cara lama)
//	s3    object storage S3-compatible — SeaweedFS di docker-compose, atau
//	      MinIO / S3 / R2 / Garage mana pun di produksi
//
// Seluruh kode lain hanya mengenal tiga kata kerja: Save, Remove, Serve. Tidak
// ada yang lagi merangkai path ke UPLOAD_DIR sendiri, jadi berpindah tempat
// penyimpanan cukup mengganti satu variabel lingkungan.
//
// Klien S3-nya ditulis sendiri di s3.go (tanda tangan AWS SigV4 dengan pustaka
// standar), bukan memakai minio-go. Yang dibutuhkan hanya lima operasi, dan
// dependensi baru berarti go.sum baru yang harus diunduh dan dipercaya —
// harga yang terlalu mahal untuk lima permintaan HTTP.
package storage

import (
	"fmt"
	"io"
	"log"
	"mime"
	"mime/multipart"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"backend/internal/config"
)

// Store = tempat berkas disimpan.
type Store interface {
	// Put menyimpan isi berkas dengan nama yang sudah final.
	Put(name string, data []byte, contentType string) error
	// Exists menjawab apakah berkas bernama itu sudah ada.
	Exists(name string) (bool, error)
	// Remove membuang berkas. Berkas yang memang tidak ada bukan kesalahan.
	Remove(name string) error
	// Serve mengirim berkas ke peramban: langsung, atau lewat signed URL.
	Serve(c *gin.Context, name string)
}

var current Store

// Init memilih tempat penyimpanan menurut konfigurasi. Dipanggil sekali dari
// main, sebelum server menerima permintaan.
func Init(cfg config.Config) {
	st := cfg.Storage
	switch st.Driver {
	case config.StorageS3:
		s, err := newS3(st)
		if err != nil {
			log.Fatalf("storage: %v", err)
		}
		// Dicoba ulang ±60 detik: di docker-compose layanan penyimpanan dan
		// backend menyala bersamaan, dan S3-nya baru menjawab beberapa detik
		// kemudian. Sesudah itu tetap gagal berarti konfigurasinya yang salah.
		var err2 error
		for i := 0; i < 30; i++ {
			if err2 = s.ensureBucket(); err2 == nil {
				break
			}
			if i == 0 {
				log.Printf("storage: menunggu S3 di %s siap…", st.Endpoint)
			}
			time.Sleep(2 * time.Second)
		}
		if err2 != nil {
			log.Fatalf("storage: bucket %q tidak bisa disiapkan di %s: %v", st.Bucket, st.Endpoint, err2)
		}
		current = s
		mode := "diproksi backend"
		if st.PublicEndpoint != "" {
			mode = fmt.Sprintf("signed URL %s, berlaku %s", st.PublicEndpoint, st.URLTTL)
		}
		log.Printf("storage: S3 %s bucket %q (%s)", st.Endpoint, st.Bucket, mode)
		migrateDisk(s, cfg.Server.UploadDir)
	case config.StorageDisk:
		if err := os.MkdirAll(cfg.Server.UploadDir, 0o755); err != nil {
			log.Fatalf("tidak bisa membuat folder upload %q: %v", cfg.Server.UploadDir, err)
		}
		current = diskStore{dir: cfg.Server.UploadDir}
		log.Printf("storage: disk %s", cfg.Server.UploadDir)
	default:
		log.Fatalf("storage: STORAGE_DRIVER %q tidak dikenal — pakai %q atau %q",
			st.Driver, config.StorageDisk, config.StorageS3)
	}
}

// Get mengembalikan tempat penyimpanan yang aktif.
func Get() Store { return current }

// SaveUpload menyimpan satu berkas unggahan multipart.
//
// Isinya dibaca utuh ke memori. Batas unggahan 10 MB, dan tanda tangan S3
// membutuhkan hash SHA-256 atas seluruh isi sebelum permintaan dikirim.
func SaveUpload(fh *multipart.FileHeader, name string) error {
	src, err := fh.Open()
	if err != nil {
		return err
	}
	defer src.Close()
	data, err := io.ReadAll(src)
	if err != nil {
		return err
	}
	return current.Put(safeName(name), data, ContentTypeOf(name))
}

// Remove membuang berkas; kegagalannya hanya dicatat. Pemanggilnya selalu
// membuang berkas yang sudah tidak ditunjuk baris mana pun, jadi tidak ada
// yang bisa dibatalkan bila penghapusan gagal.
func Remove(name string) {
	if name == "" {
		return
	}
	if err := current.Remove(safeName(name)); err != nil {
		log.Printf("storage: berkas %q tidak terhapus: %v", name, err)
	}
}

// Serve mengirim berkas bernama name.
func Serve(c *gin.Context, name string) {
	allowFraming(c)
	current.Serve(c, safeName(name))
}

// allowFraming mengizinkan berkas dokumen tampil di dalam iframe pratinjau
// frontend — dan HANYA di frontend.
//
// Seluruh respons API membawa X-Frame-Options: DENY (router.securityHeaders).
// Untuk JSON itu benar, tetapi untuk PDF artinya penampil tersemat di panel
// verifikasi selalu kosong: peramban menolak merender berkas itu di dalam
// iframe. Penggantinya CSP frame-ancestors, yang bisa menyebut daftar asal:
// halaman sendiri, FRONTEND_URL, dan origin di ALLOWED_ORIGIN.
func allowFraming(c *gin.Context) {
	cfg := config.Get().Server
	asal := []string{"'self'"}
	if cfg.FrontendURL != "" {
		asal = append(asal, cfg.FrontendURL)
	}
	for _, o := range strings.Split(cfg.AllowedOrigin, ",") {
		if o = strings.TrimRight(strings.TrimSpace(o), "/"); o != "" && o != "*" {
			asal = append(asal, o)
		}
	}
	c.Writer.Header().Del("X-Frame-Options")
	c.Header("Content-Security-Policy", "frame-ancestors "+strings.Join(asal, " "))
}

// safeName menolak nama yang keluar direktori. Nama berkas selalu dibentuk
// server ("12_1712…_npwp.pdf"), tetapi yang datang lewat URL tidak.
func safeName(name string) string { return filepath.Base(strings.TrimSpace(name)) }

// ContentTypeOf menebak tipe berkas dari ekstensinya. Daftar kecilnya ditulis
// sendiri karena tabel MIME image Alpine tidak selalu mengenal .docx.
func ContentTypeOf(name string) string {
	switch strings.ToLower(filepath.Ext(name)) {
	case ".pdf":
		return "application/pdf"
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".png":
		return "image/png"
	case ".doc":
		return "application/msword"
	case ".docx":
		return "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
	}
	if t := mime.TypeByExtension(filepath.Ext(name)); t != "" {
		return t
	}
	return "application/octet-stream"
}

// ================= Disk =================

type diskStore struct{ dir string }

func (d diskStore) path(name string) string { return filepath.Join(d.dir, name) }

func (d diskStore) Put(name string, data []byte, _ string) error {
	return os.WriteFile(d.path(name), data, 0o644)
}

func (d diskStore) Exists(name string) (bool, error) {
	_, err := os.Stat(d.path(name))
	if os.IsNotExist(err) {
		return false, nil
	}
	return err == nil, err
}

func (d diskStore) Remove(name string) error {
	if err := os.Remove(d.path(name)); err != nil && !os.IsNotExist(err) {
		return err
	}
	return nil
}

func (d diskStore) Serve(c *gin.Context, name string) {
	if ok, _ := d.Exists(name); !ok {
		c.JSON(http.StatusNotFound, gin.H{"error": "Berkas tidak ditemukan"})
		return
	}
	c.File(d.path(name))
}

// ================= Pindahan dari disk =================

// SubdirPindah = tempat berkas lokal diletakkan setelah berhasil disalin ke
// S3. Tidak langsung dihapus: satu salinan cadangan tetap ada sampai admin
// yakin semuanya sudah terbaca dari bucket, lalu menghapus foldernya sendiri.
const SubdirPindah = "sudah-dipindah-ke-s3"

// migrateDisk menyalin berkas lama di UPLOAD_DIR ke bucket, sekali saja.
//
// "Sekali" dijaga oleh tempatnya, bukan oleh catatan terpisah: berkas yang
// sudah tersalin dipindah ke SubdirPindah, jadi yang tersisa di akar folder
// selalu yang belum. Backend yang mati di tengah jalan melanjutkan dari yang
// tersisa saat menyala lagi, dan berkas yang ternyata sudah ada di bucket
// tidak diunggah dua kali.
func migrateDisk(s Store, dir string) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		if !os.IsNotExist(err) {
			log.Printf("storage: folder lama %s tidak terbaca: %v", dir, err)
		}
		return
	}

	var pindah, gagal int
	for _, e := range entries {
		if e.IsDir() || strings.HasPrefix(e.Name(), ".") {
			continue
		}
		name := e.Name()
		src := filepath.Join(dir, name)

		ada, err := s.Exists(name)
		if err != nil {
			log.Printf("storage: pindahan %q ditunda: %v", name, err)
			gagal++
			continue
		}
		if !ada {
			data, err := os.ReadFile(src)
			if err == nil {
				err = s.Put(name, data, ContentTypeOf(name))
			}
			if err != nil {
				log.Printf("storage: pindahan %q gagal: %v", name, err)
				gagal++
				continue
			}
		}

		tujuan := filepath.Join(dir, SubdirPindah)
		if err := os.MkdirAll(tujuan, 0o755); err == nil {
			_ = os.Rename(src, filepath.Join(tujuan, name))
		}
		pindah++
	}

	if pindah+gagal > 0 {
		log.Printf("storage: %d berkas lama dipindah ke S3, %d gagal (dicoba lagi saat backend menyala berikutnya). "+
			"Salinan lokalnya ada di %s", pindah, gagal, filepath.Join(dir, SubdirPindah))
	}
}
