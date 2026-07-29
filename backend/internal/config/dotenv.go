package config

// Pembaca file .env sederhana (tanpa dependency tambahan).
//
// Aturan mainnya sengaja dibuat konservatif:
//   - Variable yang sudah ada di environment TIDAK pernah ditimpa oleh file .env.
//     Jadi di Docker/Kubernetes, environment asli selalu menang.
//   - Format: KEY=VALUE, satu per baris. Baris kosong dan yang diawali # diabaikan.
//   - Nilai boleh dibungkus tanda kutip tunggal atau ganda.
//   - Prefix "export " diabaikan supaya file yang sama bisa di-`source` dari shell.

import (
	"bufio"
	"log"
	"os"
	"strings"
)

// loadDotEnvFiles membaca beberapa file .env secara berurutan.
// File yang tidak ada dilewati tanpa error — itu kondisi normal di produksi.
func loadDotEnvFiles(paths ...string) {
	for _, path := range paths {
		if path == "" {
			continue
		}
		n, err := loadDotEnvFile(path)
		if err != nil {
			log.Printf("config: gagal membaca %s: %v", path, err)
			continue
		}
		if n > 0 {
			log.Printf("config: memuat %d variable dari %s", n, path)
		}
	}
}

func loadDotEnvFile(path string) (int, error) {
	f, err := os.Open(path)
	if err != nil {
		if os.IsNotExist(err) {
			return 0, nil
		}
		return 0, err
	}
	defer f.Close()

	loaded := 0
	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		key, value, ok := parseDotEnvLine(scanner.Text())
		if !ok {
			continue
		}
		// Environment asli selalu menang atas isi file.
		if _, exists := os.LookupEnv(key); exists {
			continue
		}
		if err := os.Setenv(key, value); err != nil {
			return loaded, err
		}
		loaded++
	}
	return loaded, scanner.Err()
}

func parseDotEnvLine(line string) (key, value string, ok bool) {
	line = strings.TrimSpace(line)
	if line == "" || strings.HasPrefix(line, "#") {
		return "", "", false
	}
	line = strings.TrimPrefix(line, "export ")

	eq := strings.Index(line, "=")
	if eq <= 0 {
		return "", "", false
	}
	key = strings.TrimSpace(line[:eq])
	value = strings.TrimSpace(line[eq+1:])

	// Lepas tanda kutip pembungkus bila ada.
	if len(value) >= 2 {
		first, last := value[0], value[len(value)-1]
		if (first == '"' && last == '"') || (first == '\'' && last == '\'') {
			return key, value[1 : len(value)-1], true
		}
	}
	// Komentar di akhir baris hanya berlaku untuk nilai tanpa kutip.
	if i := strings.Index(value, " #"); i >= 0 {
		value = strings.TrimSpace(value[:i])
	}
	return key, value, true
}
