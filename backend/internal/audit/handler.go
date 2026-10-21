package audit

// Layar audit log untuk superadmin: daftar berhalaman dan export CSV, dengan
// filter yang sama. Rutenya di bawah /api/admin, jadi penjaganya admin.Only.

import (
	"encoding/csv"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"backend/internal/database"
	"backend/internal/httpx"
)

// exportLimit = batas baris satu berkas CSV. Rentang yang lebih besar
// dipecah per tanggal oleh yang mengunduh.
const exportLimit = 50000

// filter dibaca dari query dan diubah menjadi WHERE berparameter.
type filter struct {
	where []string
	args  []any
}

func (f *filter) add(cond string, v any) {
	f.args = append(f.args, v)
	f.where = append(f.where, strings.ReplaceAll(cond, "?", "$"+strconv.Itoa(len(f.args))))
}

func (f *filter) sql() string {
	if len(f.where) == 0 {
		return ""
	}
	return " WHERE " + strings.Join(f.where, " AND ")
}

func readFilter(c *gin.Context) (*filter, error) {
	f := &filter{}
	if v := strings.TrimSpace(c.Query("from")); v != "" {
		t, err := time.ParseInLocation("2006-01-02", v, time.Local)
		if err != nil {
			return nil, fmt.Errorf("tanggal 'dari' tidak sah: %s", v)
		}
		f.add("at >= ?", t)
	}
	if v := strings.TrimSpace(c.Query("to")); v != "" {
		t, err := time.ParseInLocation("2006-01-02", v, time.Local)
		if err != nil {
			return nil, fmt.Errorf("tanggal 'sampai' tidak sah: %s", v)
		}
		f.add("at < ?", t.AddDate(0, 0, 1)) // inklusif sampai akhir hari itu
	}
	if v := strings.TrimSpace(c.Query("actor")); v != "" {
		f.add("actor ILIKE ?", "%"+v+"%")
	}
	if v := strings.TrimSpace(c.Query("action")); v != "" {
		f.add("action = ?", v)
	}
	if v := strings.TrimSpace(c.Query("outcome")); v == "ok" || v == "fail" {
		f.add("outcome = ?", v)
	}
	if v := strings.TrimSpace(c.Query("target_type")); v != "" {
		f.add("target_type = ?", v)
	}
	if v := strings.TrimSpace(c.Query("target_id")); v != "" {
		f.add("target_id = ?", v)
	}
	if v := strings.TrimSpace(c.Query("ip")); v != "" {
		f.add("ip = ?", v)
	}
	return f, nil
}

const selectCols = `SELECT at, actor, actor_kind, role, ip, user_agent, action, method, route,
	target_type, target_id, status, outcome, detail FROM audit_log`

func query(f *filter, limit, offset int) ([]Entry, error) {
	args := append(append([]any{}, f.args...), limit, offset)
	n := len(f.args)
	rows, err := database.DB.Query(selectCols+f.sql()+
		fmt.Sprintf(" ORDER BY at DESC, id DESC LIMIT $%d OFFSET $%d", n+1, n+2), args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	labels := Labels()
	out := []Entry{}
	for rows.Next() {
		var e Entry
		var detail []byte
		if err := rows.Scan(&e.At, &e.Actor, &e.ActorKind, &e.Role, &e.IP, &e.UserAgent, &e.Action,
			&e.Method, &e.Route, &e.TargetType, &e.TargetID, &e.Status, &e.Outcome, &detail); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(detail, &e.Detail)
		e.Label = labels[e.Action]
		if e.Label == "" {
			e.Label = e.Action
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

// List — GET /api/admin/audit
func List(c *gin.Context) {
	f, err := readFilter(c)
	if err != nil {
		httpx.BadRequest(c, err.Error())
		return
	}
	page, _ := strconv.Atoi(c.DefaultQuery("page", "1"))
	if page < 1 {
		page = 1
	}
	size, _ := strconv.Atoi(c.DefaultQuery("size", "50"))
	if size < 10 || size > 200 {
		size = 50
	}

	var total int
	if err := database.DB.QueryRow(`SELECT count(*) FROM audit_log`+f.sql(), f.args...).Scan(&total); err != nil {
		httpx.Internal(c, "audit.List/count", err)
		return
	}
	rows, err := query(f, size, (page-1)*size)
	if err != nil {
		httpx.Internal(c, "audit.List", err)
		return
	}

	labels := Labels()
	opsi := make([]gin.H, 0, len(labels))
	for k, v := range labels {
		opsi = append(opsi, gin.H{"action": k, "label": v})
	}
	httpx.OK(c, gin.H{"rows": rows, "total": total, "page": page, "size": size, "actions": opsi})
}

// Export — GET /api/admin/audit/export (CSV, filter sama dengan List)
func Export(c *gin.Context) {
	f, err := readFilter(c)
	if err != nil {
		httpx.BadRequest(c, err.Error())
		return
	}
	rows, err := query(f, exportLimit, 0)
	if err != nil {
		httpx.Internal(c, "audit.Export", err)
		return
	}

	nama := "audit-log-" + time.Now().Format("20060102-1504") + ".csv"
	c.Header("Content-Type", "text/csv; charset=utf-8")
	c.Header("Content-Disposition", `attachment; filename="`+nama+`"`)
	// BOM supaya Excel membaca UTF-8 dengan benar.
	_, _ = c.Writer.Write([]byte("\xEF\xBB\xBF"))

	w := csv.NewWriter(c.Writer)
	_ = w.Write([]string{"Waktu", "Pelaku", "Jenis", "Role", "IP", "Aksi", "Kode Aksi", "Target",
		"ID Target", "Status", "Hasil", "Detail", "Metode", "Rute", "User Agent"})
	for _, e := range rows {
		detail, _ := json.Marshal(e.Detail)
		_ = w.Write([]string{
			e.At.Local().Format("2006-01-02 15:04:05"), csvSafe(e.Actor), e.ActorKind, e.Role, e.IP,
			e.Label, e.Action, e.TargetType, csvSafe(e.TargetID), strconv.Itoa(e.Status), e.Outcome,
			csvSafe(string(detail)), e.Method, e.Route, csvSafe(e.UserAgent),
		})
	}
	w.Flush()
}

// csvSafe mencegah formula injection: sel yang diawali = + - @ dibuka Excel
// sebagai rumus. Pelaku dan user-agent datang dari input orang luar.
func csvSafe(s string) string {
	if s != "" && strings.ContainsRune("=+-@\t\r", rune(s[0])) {
		return "'" + s
	}
	return s
}
