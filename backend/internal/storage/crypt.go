package storage

// Enkripsi berkas di lapisan aplikasi.
//
// Dokumen supplier (NPWP, KTP, rekening koran, akta) dienkripsi backend
// SEBELUM dikirim ke SeaweedFS/S3 atau ditulis ke disk, dan dibuka lagi saat
// dilayani. Yang tersimpan di volume, di bucket, dan di setiap backup-nya hanya
// sandi: orang yang mendapat salinan disk VPS, akses ke SeaweedFS, atau berkas
// backup tidak bisa membaca apa pun tanpa FILE_ENCRYPTION_KEY — kuncinya hanya
// hidup di env backend, tidak pernah di tempat penyimpanan yang sama.
//
// Bentuk berkas tersandi:
//
//	"JNEENC" | versi (1 byte) | id kunci (8 byte) | nonce (12 byte) | sandi + tag GCM
//
// - AES-256-GCM: kerahasiaan sekaligus keutuhan. Satu bit diubah di bucket,
//   berkasnya ditolak, bukan dilayani dalam keadaan rusak.
// - Nonce acak per berkas. Batas aman GCM dengan nonce acak ±2³² berkas per
//   kunci — jauh di atas jumlah dokumen portal ini.
// - Kepala berkas dan NAMA berkas ikut diautentikasi (additional data): sandi
//   milik vendor A yang disalin ke nama berkas vendor B ditolak, jadi orang
//   yang bisa menulis ke bucket tetap tidak bisa menukar dokumen antarvendor.
// - Id kunci = 8 byte pertama SHA-256 kuncinya. Dengan itu rotasi kunci tidak
//   perlu mematikan apa pun: kunci baru di FILE_ENCRYPTION_KEY, kunci lama
//   pindah ke FILE_ENCRYPTION_OLD_KEYS, dan reencryptAll menyandikan ulang
//   semua berkas lama di latar belakang.
//
// Berkas yang tersimpan sebelum enkripsi dinyalakan (tanpa kepala "JNEENC")
// tetap dilayani apa adanya, lalu disandikan oleh reencryptAll saat backend
// menyala — tidak ada langkah migrasi manual.

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
)

const (
	encMagic   = "JNEENC"
	encVersion = 1
	keyIDLen   = 8
	nonceLen   = 12
	// headerLen = panjang kepala sebelum sandi.
	headerLen = len(encMagic) + 1 + keyIDLen + nonceLen
)

// ErrNotFound = berkasnya tidak ada di penyimpanan.
var ErrNotFound = errors.New("berkas tidak ditemukan")

// errTampered = sandi tidak bisa dibuka: kunci salah, berkas diubah, atau
// berkas dipindah ke nama lain.
var errTampered = errors.New("berkas tersandi tidak bisa dibuka (kunci salah atau isinya berubah)")

type fileKey struct {
	id   [keyIDLen]byte
	aead cipher.AEAD
}

// keyring = kunci aktif (untuk menyandikan) + kunci lama (hanya membuka).
type keyring struct {
	current fileKey
	byID    map[[keyIDLen]byte]fileKey
}

// parseKey menerima 32 byte dalam base64 (hasil `openssl rand -base64 32`)
// atau hex 64 karakter (hasil `openssl rand -hex 32`).
func parseKey(raw string) ([]byte, error) {
	raw = strings.TrimSpace(raw)
	if len(raw) == 64 {
		if b, err := hex.DecodeString(raw); err == nil {
			return b, nil
		}
	}
	for _, enc := range []*base64.Encoding{base64.StdEncoding, base64.RawStdEncoding, base64.URLEncoding, base64.RawURLEncoding} {
		if b, err := enc.DecodeString(raw); err == nil {
			if len(b) != 32 {
				return nil, fmt.Errorf("panjangnya %d byte, harus 32 — buat dengan `openssl rand -base64 32`", len(b))
			}
			return b, nil
		}
	}
	return nil, errors.New("bukan base64 atau hex — buat dengan `openssl rand -base64 32`")
}

func newFileKey(master []byte) (fileKey, error) {
	// Kunci AES diturunkan, bukan dipakai mentah: kunci induk yang sama tidak
	// pernah menjadi kunci AES dan bahan id kunci sekaligus.
	m := hmac.New(sha256.New, master)
	m.Write([]byte("jne-portal/storage/aes-256-gcm/v1"))
	block, err := aes.NewCipher(m.Sum(nil))
	if err != nil {
		return fileKey{}, err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return fileKey{}, err
	}
	sum := sha256.Sum256(append([]byte("jne-portal/storage/key-id/v1:"), master...))
	var k fileKey
	copy(k.id[:], sum[:keyIDLen])
	k.aead = aead
	return k, nil
}

// newKeyring menyusun kunci dari env. current kosong = enkripsi mati (nil, nil).
//
// Entri kosong di old dibuang lebih dulu: FILE_ENCRYPTION_OLD_KEYS yang tidak
// diisi dibaca strings.Split sebagai [""], bukan daftar kosong.
func newKeyring(current string, oldRaw []string) (*keyring, error) {
	var old []string
	for _, o := range oldRaw {
		if o = strings.TrimSpace(o); o != "" {
			old = append(old, o)
		}
	}
	if strings.TrimSpace(current) == "" {
		if len(old) > 0 {
			return nil, errors.New("FILE_ENCRYPTION_OLD_KEYS diisi tetapi FILE_ENCRYPTION_KEY kosong — " +
				"berkas lama tidak boleh kembali tersimpan tanpa sandi")
		}
		return nil, nil
	}
	master, err := parseKey(current)
	if err != nil {
		return nil, fmt.Errorf("FILE_ENCRYPTION_KEY: %w", err)
	}
	cur, err := newFileKey(master)
	if err != nil {
		return nil, err
	}
	r := &keyring{current: cur, byID: map[[keyIDLen]byte]fileKey{cur.id: cur}}
	for i, o := range old {
		b, err := parseKey(o)
		if err != nil {
			return nil, fmt.Errorf("FILE_ENCRYPTION_OLD_KEYS #%d: %w", i+1, err)
		}
		k, err := newFileKey(b)
		if err != nil {
			return nil, err
		}
		if _, dup := r.byID[k.id]; !dup {
			r.byID[k.id] = k
		}
	}
	return r, nil
}

// isSealed: diawali kepala JNEENC versi yang dikenal.
func isSealed(b []byte) bool {
	return len(b) >= headerLen && string(b[:len(encMagic)]) == encMagic && b[len(encMagic)] == encVersion
}

// sealedKeyID membaca id kunci dari kepala berkas tersandi.
func sealedKeyID(b []byte) (id [keyIDLen]byte) {
	copy(id[:], b[len(encMagic)+1:len(encMagic)+1+keyIDLen])
	return id
}

// aad = kepala sampai id kunci + nama berkas.
func aad(head []byte, name string) []byte {
	out := make([]byte, 0, len(encMagic)+1+keyIDLen+len(name))
	out = append(out, head[:len(encMagic)+1+keyIDLen]...)
	return append(out, name...)
}

func (r *keyring) seal(name string, plain []byte) ([]byte, error) {
	out := make([]byte, headerLen, headerLen+len(plain)+r.current.aead.Overhead())
	copy(out, encMagic)
	out[len(encMagic)] = encVersion
	copy(out[len(encMagic)+1:], r.current.id[:])
	nonce := out[headerLen-nonceLen : headerLen]
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	return r.current.aead.Seal(out, nonce, plain, aad(out, name)), nil
}

// open membuka berkas tersandi. Berkas tanpa kepala (tersimpan sebelum
// enkripsi dinyalakan) dikembalikan apa adanya.
func (r *keyring) open(name string, data []byte) ([]byte, error) {
	if !isSealed(data) {
		return data, nil
	}
	k, ok := r.byID[sealedKeyID(data)]
	if !ok {
		return nil, fmt.Errorf("%w: id kunci %x tidak ada di FILE_ENCRYPTION_KEY/FILE_ENCRYPTION_OLD_KEYS",
			errTampered, sealedKeyID(data))
	}
	plain, err := k.aead.Open(nil, data[headerLen-nonceLen:headerLen], data[headerLen:], aad(data, name))
	if err != nil {
		return nil, errTampered
	}
	return plain, nil
}

// needsReseal: belum tersandi, atau tersandi dengan kunci lama.
func (r *keyring) needsReseal(head []byte) bool {
	return !isSealed(head) || sealedKeyID(head) != r.current.id
}

// ================= Store bersandi =================

// backend = tempat penyimpanan mentah (disk atau S3) yang dibungkus
// encryptedStore. Selain empat kata kerja Store, ia bisa membaca isi, membaca
// beberapa byte awal, dan mendaftar nama berkas — untuk menyandikan ulang.
type backend interface {
	Store
	Get(name string) ([]byte, error)
	Peek(name string, n int) ([]byte, error)
	List() ([]string, error)
}

type encryptedStore struct {
	inner backend
	keys  *keyring
}

func (e encryptedStore) Put(name string, data []byte, _ string) error {
	sealed, err := e.keys.seal(name, data)
	if err != nil {
		return err
	}
	// Tipe aslinya tidak diberitahukan ke penyimpanan: isinya memang bukan
	// PDF/JPEG lagi, dan Content-Type yang benar ditetapkan saat dilayani.
	return e.inner.Put(name, sealed, "application/octet-stream")
}

func (e encryptedStore) Exists(name string) (bool, error) { return e.inner.Exists(name) }
func (e encryptedStore) Remove(name string) error         { return e.inner.Remove(name) }

// Serve selalu lewat backend: sandi hanya bisa dibuka di sini, jadi signed URL
// langsung ke bucket tidak dipakai saat enkripsi aktif.
func (e encryptedStore) Serve(c *gin.Context, name string) {
	data, err := e.inner.Get(name)
	if errors.Is(err, ErrNotFound) {
		c.JSON(http.StatusNotFound, gin.H{"error": "Berkas tidak ditemukan"})
		return
	}
	if err != nil {
		log.Printf("storage: berkas %q tidak terbaca: %v", name, err)
		c.JSON(http.StatusBadGateway, gin.H{"error": "Penyimpanan berkas sedang tidak dapat dihubungi"})
		return
	}
	plain, err := e.keys.open(name, data)
	if err != nil {
		log.Printf("storage: berkas %q DITOLAK: %v", name, err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Berkas tidak bisa dibuka — hubungi admin"})
		return
	}
	c.Header("Cache-Control", "private, no-store")
	c.Header("Content-Disposition", `inline; filename="`+name+`"`)
	c.Data(http.StatusOK, ContentTypeOf(name), plain)
}

// reencryptAll menyandikan setiap berkas yang belum tersandi atau masih
// memakai kunci lama. Dijalankan sekali di latar belakang saat backend
// menyala; yang sudah memakai kunci aktif hanya dibaca kepalanya (beberapa
// byte), jadi menyala ulang tidak mengunduh ulang seluruh dokumen.
//
// Aman diulang: backend yang mati di tengah jalan melanjutkan dari berkas yang
// tersisa. Isi yang ditulis ulang diperiksa dulu bisa dibuka kembali sebelum
// menimpa aslinya.
func reencryptAll(e encryptedStore) (done, failed int) {
	names, err := e.inner.List()
	if err != nil {
		log.Printf("storage: daftar berkas tidak terbaca, enkripsi berkas lama ditunda: %v", err)
		return 0, 1
	}
	for _, name := range names {
		head, err := e.inner.Peek(name, headerLen)
		if errors.Is(err, ErrNotFound) {
			continue // dihapus sejak didaftar
		}
		if err != nil {
			log.Printf("storage: %q dilewati: %v", name, err)
			failed++
			continue
		}
		if !e.keys.needsReseal(head) {
			continue
		}
		data, err := e.inner.Get(name)
		if errors.Is(err, ErrNotFound) {
			continue
		}
		var plain, sealed []byte
		if err == nil {
			plain, err = e.keys.open(name, data)
		}
		if err == nil {
			sealed, err = e.keys.seal(name, plain)
		}
		if err == nil {
			var back []byte
			if back, err = e.keys.open(name, sealed); err == nil && !bytes.Equal(back, plain) {
				err = errors.New("hasil sandi tidak kembali ke isi semula")
			}
		}
		if err == nil {
			// Dihapus pengguna selagi disandikan? Jangan dihidupkan lagi.
			var ada bool
			if ada, err = e.inner.Exists(name); err == nil && !ada {
				continue
			}
		}
		if err == nil {
			err = e.inner.Put(name, sealed, "application/octet-stream")
		}
		if err != nil {
			log.Printf("storage: %q belum tersandi: %v", name, err)
			failed++
			continue
		}
		done++
	}
	return done, failed
}
