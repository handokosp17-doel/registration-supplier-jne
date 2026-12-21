package storage

import (
	"bytes"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func kunciAcak(t *testing.T) string {
	t.Helper()
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		t.Fatal(err)
	}
	return base64.StdEncoding.EncodeToString(b)
}

func ring(t *testing.T, cur string, old ...string) *keyring {
	t.Helper()
	r, err := newKeyring(cur, old)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func TestSandiBolakBalik(t *testing.T) {
	r := ring(t, kunciAcak(t))
	isi := []byte("%PDF-1.7 isi NPWP vendor")
	s, err := r.seal("12_npwp.pdf", isi)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(s, []byte("NPWP vendor")) {
		t.Fatal("isi asli masih terbaca di sandi")
	}
	if !isSealed(s) {
		t.Fatal("kepala JNEENC tidak ada")
	}
	got, err := r.open("12_npwp.pdf", s)
	if err != nil || !bytes.Equal(got, isi) {
		t.Fatalf("buka: %v %q", err, got)
	}
	// Nonce acak: berkas sama → sandi beda.
	s2, _ := r.seal("12_npwp.pdf", isi)
	if bytes.Equal(s, s2) {
		t.Fatal("dua sandi berkas yang sama identik — nonce tidak acak")
	}
}

func TestSandiDitolak(t *testing.T) {
	r := ring(t, kunciAcak(t))
	s, _ := r.seal("12_npwp.pdf", []byte("rahasia"))

	ubah := append([]byte(nil), s...)
	ubah[len(ubah)-1] ^= 1
	if _, err := r.open("12_npwp.pdf", ubah); err == nil {
		t.Fatal("sandi yang diubah satu bit tetap terbuka")
	}
	if _, err := r.open("13_npwp.pdf", s); err == nil {
		t.Fatal("sandi yang dipindah ke nama berkas lain tetap terbuka")
	}
	if _, err := ring(t, kunciAcak(t)).open("12_npwp.pdf", s); err == nil {
		t.Fatal("kunci lain bisa membuka")
	}
}

func TestBerkasLamaTanpaSandiTetapTerbaca(t *testing.T) {
	r := ring(t, kunciAcak(t))
	got, err := r.open("lama.pdf", []byte("%PDF lama"))
	if err != nil || string(got) != "%PDF lama" {
		t.Fatalf("%v %q", err, got)
	}
}

func TestBentukKunci(t *testing.T) {
	raw := make([]byte, 32)
	rand.Read(raw)
	for _, k := range []string{base64.StdEncoding.EncodeToString(raw), hex.EncodeToString(raw),
		base64.RawURLEncoding.EncodeToString(raw)} {
		if _, err := parseKey(k); err != nil {
			t.Errorf("%q: %v", k, err)
		}
	}
	for _, k := range []string{"rahasia", base64.StdEncoding.EncodeToString(raw[:16])} {
		if _, err := parseKey(k); err == nil {
			t.Errorf("%q diterima", k)
		}
	}
	if r, err := newKeyring("", nil); r != nil || err != nil {
		t.Fatal("kunci kosong harus berarti enkripsi mati")
	}
	// Bentuk yang sebenarnya datang dari config saat kedua env kosong:
	// strings.Split("", ",") = [""]. Pernah menghentikan backend produksi.
	if r, err := newKeyring("", strings.Split("", ",")); r != nil || err != nil {
		t.Fatalf("env kunci lama kosong harus berarti enkripsi mati: %v", err)
	}
	if r, err := newKeyring(kunciAcak(t), strings.Split(" , ", ",")); err != nil || len(r.byID) != 1 {
		t.Fatalf("entri kosong di kunci lama harus dibuang: %v", err)
	}
	if _, err := newKeyring("", []string{kunciAcak(t)}); err == nil {
		t.Fatal("kunci lama tanpa kunci aktif harus ditolak")
	}
}

func TestSandiUlangDiskDanRotasi(t *testing.T) {
	dir := t.TempDir()
	d := diskStore{dir: dir}
	os.WriteFile(filepath.Join(dir, "1_lama.pdf"), []byte("%PDF lama"), 0o644)
	os.MkdirAll(filepath.Join(dir, SubdirPindah), 0o755)
	os.WriteFile(filepath.Join(dir, SubdirPindah, "x.pdf"), []byte("cadangan"), 0o644)

	k1 := kunciAcak(t)
	e := encryptedStore{inner: d, keys: ring(t, k1)}
	if err := e.Put("2_baru.pdf", []byte("%PDF baru"), "application/pdf"); err != nil {
		t.Fatal(err)
	}
	if done, failed := reencryptAll(e); done != 1 || failed != 0 {
		t.Fatalf("pertama: %d disandikan, %d gagal", done, failed)
	}
	for _, n := range []string{"1_lama.pdf", "2_baru.pdf"} {
		b, _ := os.ReadFile(filepath.Join(dir, n))
		if !isSealed(b) {
			t.Fatalf("%s di disk belum tersandi", n)
		}
	}
	if done, _ := reencryptAll(e); done != 0 {
		t.Fatalf("ulangan menyandikan %d berkas lagi", done)
	}
	if b, _ := os.ReadFile(filepath.Join(dir, SubdirPindah, "x.pdf")); string(b) != "cadangan" {
		t.Fatal("subfolder cadangan ikut diubah")
	}

	// Rotasi: kunci baru aktif, kunci lama hanya membuka.
	k2 := kunciAcak(t)
	e2 := encryptedStore{inner: d, keys: ring(t, k2, k1)}
	if done, failed := reencryptAll(e2); done != 2 || failed != 0 {
		t.Fatalf("rotasi: %d disandikan, %d gagal", done, failed)
	}
	if _, err := ring(t, k2).open("1_lama.pdf", mustRead(t, dir, "1_lama.pdf")); err != nil {
		t.Fatalf("setelah rotasi kunci lama tidak lagi diperlukan: %v", err)
	}

	// Serve membuka sandinya.
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	e2.Serve(c, "1_lama.pdf")
	if w.Code != http.StatusOK || w.Body.String() != "%PDF lama" || w.Header().Get("Content-Type") != "application/pdf" {
		t.Fatalf("serve: %d %q %q", w.Code, w.Body.String(), w.Header().Get("Content-Type"))
	}
	w = httptest.NewRecorder()
	c, _ = gin.CreateTestContext(w)
	e2.Serve(c, "tidak-ada.pdf")
	if w.Code != http.StatusNotFound {
		t.Fatalf("berkas hilang: %d", w.Code)
	}
}

func mustRead(t *testing.T, dir, name string) []byte {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(dir, name))
	if err != nil {
		t.Fatal(err)
	}
	return b
}
