package auth

// Pembatas percobaan login (sliding window in-memory).
//
//	per IP          : maks 100 percobaan gagal / 15 menit
//	per IP+identitas: maks 5 percobaan gagal / 15 menit
//
// Batas per IP sengaja longgar. Satu kantor sering keluar ke internet lewat
// satu IP, dan batas 20 membuat beberapa orang yang salah ketik sudah cukup
// untuk mengunci login seluruh kantor selama 15 menit. Batas per orang (5)
// yang menjaga satu akun dari penebakan; batas per IP hanya menahan satu
// sumber yang mencoba ratusan akun sekaligus.
//
// Cukup untuk satu instance backend. Bila nanti di-scale ke banyak instance,
// bagian ini yang perlu dipindah ke Redis. Hitungannya hilang saat backend
// restart atau deploy ulang.

import (
	"sync"
	"time"
)

const (
	throttleWindow   = 15 * time.Minute
	maxFailPerIP     = 100
	maxFailPerPerson = 5
)

type attemptCounter struct {
	count   int
	startAt time.Time
}

var (
	throttleMu sync.Mutex
	attempts   = map[string]*attemptCounter{}
)

// BlockedFor mengembalikan sisa waktu blokir. Nol berarti boleh mencoba login.
func BlockedFor(ip, identity string) time.Duration {
	throttleMu.Lock()
	defer throttleMu.Unlock()

	if d := remaining("ip:"+ip, maxFailPerIP); d > 0 {
		return d
	}
	return remaining("who:"+ip+"|"+identity, maxFailPerPerson)
}

// RecordFailure mencatat satu percobaan login yang gagal.
func RecordFailure(ip, identity string) {
	throttleMu.Lock()
	defer throttleMu.Unlock()

	pruneExpired()
	bump("ip:" + ip)
	bump("who:" + ip + "|" + identity)
}

// ClearFailures dipanggil setelah login berhasil.
func ClearFailures(ip, identity string) {
	throttleMu.Lock()
	defer throttleMu.Unlock()

	delete(attempts, "who:"+ip+"|"+identity)
}

func remaining(key string, max int) time.Duration {
	e, ok := attempts[key]
	if !ok {
		return 0
	}
	elapsed := time.Since(e.startAt)
	if elapsed > throttleWindow {
		delete(attempts, key)
		return 0
	}
	if e.count >= max {
		return throttleWindow - elapsed
	}
	return 0
}

func bump(key string) {
	e, ok := attempts[key]
	if !ok || time.Since(e.startAt) > throttleWindow {
		attempts[key] = &attemptCounter{count: 1, startAt: time.Now()}
		return
	}
	e.count++
}

// pruneExpired menjaga map tidak tumbuh tanpa batas.
func pruneExpired() {
	if len(attempts) <= 10000 {
		return
	}
	for k, e := range attempts {
		if time.Since(e.startAt) > throttleWindow {
			delete(attempts, k)
		}
	}
}
