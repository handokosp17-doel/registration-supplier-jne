package main

// Berkas Drive yang lebih besar dari batas unggah backend (10 MB) dikecilkan
// dulu, bukan diganti dummy:
//
//   - PDF lewat Ghostscript (`gs`) — gambar hasil scan di dalamnya diturunkan
//     resolusinya: 150 dpi dulu (/ebook, masih jelas dibaca), 72 dpi
//     (/screen) bila masih kebesaran. Ghostscript harus terpasang:
//     `brew install ghostscript` (macOS) atau `apt install ghostscript`.
//   - JPG/PNG diperkecil ukurannya lalu disimpan ulang sebagai JPG.
//
// Isinya tetap dokumen yang sama; yang berkurang hanya ketajaman gambarnya.

import (
	"bytes"
	"fmt"
	"image"
	"image/jpeg"
	_ "image/png"
	"os"
	"os/exec"
	"path/filepath"

	xdraw "golang.org/x/image/draw"
)

// kecilkan mengembalikan berkas yang muat di bawah batasBerkas, beserta
// ekstensi dan MIME-nya (gambar PNG menjadi JPG).
func kecilkan(isi []byte, ext string) ([]byte, string, string, error) {
	if ext == ".pdf" {
		return kecilkanPDF(isi)
	}
	return kecilkanGambar(isi)
}

func kecilkanPDF(isi []byte) ([]byte, string, string, error) {
	gs, err := exec.LookPath("gs")
	if err != nil {
		return nil, "", "", fmt.Errorf("lebih dari 10 MB dan Ghostscript belum terpasang (brew install ghostscript)")
	}
	dir, err := os.MkdirTemp("", "inject-uat-pdf-")
	if err != nil {
		return nil, "", "", err
	}
	defer os.RemoveAll(dir)
	masuk := filepath.Join(dir, "asli.pdf")
	if err := os.WriteFile(masuk, isi, 0o600); err != nil {
		return nil, "", "", err
	}
	for _, mutu := range []string{"/ebook", "/screen"} {
		keluar := filepath.Join(dir, "kecil.pdf")
		cmd := exec.Command(gs, "-sDEVICE=pdfwrite", "-dCompatibilityLevel=1.4",
			"-dPDFSETTINGS="+mutu, "-dNOPAUSE", "-dBATCH", "-dQUIET", "-dSAFER",
			"-sOutputFile="+keluar, masuk)
		if out, err := cmd.CombinedOutput(); err != nil {
			return nil, "", "", fmt.Errorf("Ghostscript gagal: %v %s", err, bytes.TrimSpace(out))
		}
		hasil, err := os.ReadFile(keluar)
		if err != nil {
			return nil, "", "", err
		}
		if len(hasil) <= batasBerkas && bytes.HasPrefix(hasil, []byte("%PDF")) {
			return hasil, ".pdf", "application/pdf", nil
		}
	}
	return nil, "", "", fmt.Errorf("sudah dikecilkan Ghostscript, masih lebih dari 10 MB")
}

func kecilkanGambar(isi []byte) ([]byte, string, string, error) {
	src, _, err := image.Decode(bytes.NewReader(isi))
	if err != nil {
		return nil, "", "", fmt.Errorf("gambar tidak bisa dibaca: %w", err)
	}
	// Sisi terpanjang diturunkan bertahap; 2000 px masih cukup untuk KTP atau
	// buku rekening hasil foto.
	for _, sisi := range []int{3000, 2000, 1400} {
		b := src.Bounds()
		w, h := b.Dx(), b.Dy()
		if w > sisi || h > sisi {
			if w >= h {
				h, w = h*sisi/w, sisi
			} else {
				w, h = w*sisi/h, sisi
			}
		}
		dst := image.NewRGBA(image.Rect(0, 0, w, h))
		xdraw.CatmullRom.Scale(dst, dst.Bounds(), src, b, xdraw.Src, nil)
		for _, q := range []int{85, 70} {
			var buf bytes.Buffer
			if err := jpeg.Encode(&buf, dst, &jpeg.Options{Quality: q}); err != nil {
				return nil, "", "", err
			}
			if buf.Len() <= batasBerkas {
				return buf.Bytes(), ".jpg", "image/jpeg", nil
			}
		}
	}
	return nil, "", "", fmt.Errorf("gambar sudah diperkecil, masih lebih dari 10 MB")
}
