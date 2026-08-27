package scanner

// Pemindaian berkas unggahan dengan ClamAV.
//
// Berkas yang masuk ke sistem ini datang dari luar JNE, lalu dibuka oleh staf
// internal di komputer kantor: KTP, akta, buku rekening. Sampai sekarang satu-
// satunya penyaring adalah ekstensi berkas — dan ekstensi hanyalah bagian dari
// nama, yang ditentukan sepenuhnya oleh pengunggah.
//
// ClamAV dijalankan sebagai layanan terpisah, bukan pustaka di dalam proses
// ini. Pemindai adalah program yang mengurai berkas rusak dari sumber yang
// tidak dipercaya — pekerjaan yang paling sering menjadi lubang keamanan.
// Menaruhnya di container sendiri berarti kalau ia jebol, yang jebol bukan
// backend yang memegang koneksi database.
//
// Protokolnya INSTREAM: berkasnya dikirim lewat soket, tidak lewat berkas
// bersama. Dengan begitu backend dan clamd tidak perlu berbagi volume, dan
// tidak ada berkas mentah yang mendarat di disk sebelum dinyatakan bersih.

import (
	"bufio"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"strings"
	"time"

	"backend/internal/config"
)

// ErrUnavailable menandai pemindai tidak bisa dihubungi.
//
// Sengaja dibedakan dari "berkas kotor": keduanya sama-sama menolak unggahan,
// tetapi yang satu kesalahan pengunggah dan yang satu lagi masalah kami. Pesan
// ke supplier tidak boleh sama.
var ErrUnavailable = errors.New("pemindai virus tidak dapat dihubungi")

// Result adalah hasil satu pemindaian.
type Result struct {
	Clean bool
	// Nama signature bila kotor, mis. "Eicar-Test-Signature".
	Signature string
}

// chunkSize — besar potongan yang dikirim per frame INSTREAM.
//
// clamd menolak frame yang lebih besar dari StreamMaxLength; 64 KB jauh di
// bawah nilai bawaan mana pun sekaligus cukup besar untuk tidak membuat
// berkas 10 MB terpecah menjadi ribuan tulisan soket.
const chunkSize = 64 << 10

// Enabled menyatakan pemindaian aktif.
func Enabled() bool { return config.Get().Clamav.Enabled }

// dial membuka koneksi ke clamd dengan batas waktu.
func dial() (net.Conn, error) {
	cfg := config.Get().Clamav
	conn, err := net.DialTimeout("tcp", cfg.Addr, cfg.Timeout)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrUnavailable, err)
	}
	// Satu tenggat untuk seluruh percakapan. Pemindaian berkas 10 MB hitungan
	// detik; kalau lebih lama dari batas ini, yang bermasalah bukan berkasnya.
	if err := conn.SetDeadline(time.Now().Add(cfg.Timeout)); err != nil {
		conn.Close()
		return nil, fmt.Errorf("%w: %v", ErrUnavailable, err)
	}
	return conn, nil
}

// Ping memeriksa clamd hidup dan siap menerima perintah.
func Ping() error {
	conn, err := dial()
	if err != nil {
		return err
	}
	defer conn.Close()

	if _, err := conn.Write([]byte("zPING\x00")); err != nil {
		return fmt.Errorf("%w: %v", ErrUnavailable, err)
	}
	reply, err := bufio.NewReader(conn).ReadString(0)
	if err != nil && !errors.Is(err, io.EOF) {
		return fmt.Errorf("%w: %v", ErrUnavailable, err)
	}
	if !strings.Contains(reply, "PONG") {
		return fmt.Errorf("%w: balasan tak terduga %q", ErrUnavailable, strings.TrimSpace(reply))
	}
	return nil
}

// Scan memindai isi r dan mengembalikan hasilnya.
//
// Mengembalikan ErrUnavailable bila clamd tidak bisa dihubungi. Pemanggil yang
// memutuskan apa artinya itu — di aplikasi ini: unggahan ditolak, karena
// menerima berkas yang belum diperiksa sama saja dengan tidak memindai sama
// sekali, hanya dengan rasa aman yang keliru.
func Scan(r io.Reader) (Result, error) {
	conn, err := dial()
	if err != nil {
		return Result{}, err
	}
	defer conn.Close()

	if _, err := conn.Write([]byte("zINSTREAM\x00")); err != nil {
		return Result{}, fmt.Errorf("%w: %v", ErrUnavailable, err)
	}

	// Setiap potongan didahului panjangnya (4 byte, big-endian). Potongan
	// berpanjang nol menandai akhir aliran.
	buf := make([]byte, chunkSize)
	var header [4]byte
	for {
		n, readErr := r.Read(buf)
		if n > 0 {
			binary.BigEndian.PutUint32(header[:], uint32(n))
			if _, err := conn.Write(header[:]); err != nil {
				return Result{}, fmt.Errorf("%w: %v", ErrUnavailable, err)
			}
			if _, err := conn.Write(buf[:n]); err != nil {
				return Result{}, fmt.Errorf("%w: %v", ErrUnavailable, err)
			}
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			return Result{}, fmt.Errorf("gagal membaca berkas: %w", readErr)
		}
	}

	binary.BigEndian.PutUint32(header[:], 0)
	if _, err := conn.Write(header[:]); err != nil {
		return Result{}, fmt.Errorf("%w: %v", ErrUnavailable, err)
	}

	reply, err := bufio.NewReader(conn).ReadString(0)
	if err != nil && !errors.Is(err, io.EOF) {
		return Result{}, fmt.Errorf("%w: %v", ErrUnavailable, err)
	}
	return parseReply(reply)
}

// parseReply menerjemahkan balasan clamd.
//
//	stream: OK
//	stream: Eicar-Test-Signature FOUND
//	stream: INSTREAM size limit exceeded. ERROR
func parseReply(reply string) (Result, error) {
	line := strings.TrimRight(strings.TrimSpace(reply), "\x00")

	switch {
	case strings.HasSuffix(line, "OK"):
		return Result{Clean: true}, nil

	case strings.HasSuffix(line, "FOUND"):
		sig := strings.TrimSpace(strings.TrimSuffix(line, "FOUND"))
		if i := strings.Index(sig, ":"); i >= 0 {
			sig = strings.TrimSpace(sig[i+1:])
		}
		return Result{Clean: false, Signature: sig}, nil

	case strings.HasSuffix(line, "ERROR"):
		// Kesalahan pemindai, bukan vonis atas berkasnya. Diperlakukan sebagai
		// tidak tersedia supaya tidak ada berkas yang lolos tanpa diperiksa.
		return Result{}, fmt.Errorf("%w: %s", ErrUnavailable, line)

	default:
		return Result{}, fmt.Errorf("%w: balasan tak dikenali %q", ErrUnavailable, line)
	}
}

// CheckAtStartup mencatat keadaan pemindai saat backend menyala.
//
// Tidak menggagalkan startup meski pemindai mati: backend melayani banyak hal
// selain unggahan berkas, dan mematikan seluruhnya karena satu layanan
// pendukung akan mengubah gangguan kecil menjadi gangguan total. Yang ditolak
// hanyalah unggahan, dan itu terjadi di jalurnya sendiri.
func CheckAtStartup() {
	if !Enabled() {
		log.Println("scanner: pemindaian virus DIMATIKAN (CLAMAV_ENABLED=false) — berkas unggahan tidak diperiksa")
		return
	}
	addr := config.Get().Clamav.Addr
	if err := Ping(); err != nil {
		log.Printf("scanner: clamd di %s belum bisa dihubungi (%v) — unggahan akan ditolak sampai ia siap", addr, err)
		return
	}
	log.Printf("scanner: pemindaian virus aktif lewat clamd di %s", addr)
}
