package options

import (
	"database/sql"
	"errors"
	"fmt"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/lib/pq"

	"backend/internal/database"
	"backend/internal/httpx"
)

// ---------- Publik ----------

// publicOption = yang dibutuhkan dropdown: kode untuk disimpan, nama untuk dibaca.
type publicOption struct {
	Code string `json:"code"`
	Name string `json:"name"`
}

// GetPublic — GET /api/reference/options/:list?parent=<kode induk>
//
// Hanya pilihan aktif. Daftar bertingkat wajib menyebut induknya: seluruh
// kelurahan/desa sekaligus (83 ribu baris) bukan jawaban yang dibutuhkan
// dropdown mana pun.
func GetPublic(c *gin.Context) {
	l, ok := ListOf(c.Param("list"))
	if !ok {
		httpx.NotFound(c, "Daftar pilihan tidak dikenal")
		return
	}
	parent := strings.TrimSpace(c.Query("parent"))
	if l.Parent != "" && parent == "" {
		httpx.BadRequest(c, "Daftar "+l.Label+" membutuhkan kode induknya (parent)")
		return
	}
	if l.Parent == "" {
		parent = ""
	}
	opts, err := Active(l.Key, parent)
	if err != nil {
		httpx.Internal(c, "options.GetPublic", err)
		return
	}
	out := make([]publicOption, len(opts))
	for i, o := range opts {
		out[i] = publicOption{Code: o.Code, Name: o.Name}
	}
	httpx.OK(c, out)
}

// ---------- Superadmin ----------

// AdminLists — GET /api/admin/options. Definisi daftar beserta jumlah isinya.
func AdminLists(c *gin.Context) {
	rows, err := database.DB.Query(`
		SELECT list, count(*), count(*) FILTER (WHERE NOT active)
		FROM dropdown_options GROUP BY list`)
	if err != nil {
		httpx.Internal(c, "options.AdminLists", err)
		return
	}
	defer rows.Close()
	total, inactive := map[string]int{}, map[string]int{}
	for rows.Next() {
		var k string
		var n, off int
		if err := rows.Scan(&k, &n, &off); err != nil {
			httpx.Internal(c, "options.AdminLists/scan", err)
			return
		}
		total[k], inactive[k] = n, off
	}

	type listInfo struct {
		List
		Total    int `json:"total"`
		Inactive int `json:"inactive"`
	}
	out := make([]listInfo, len(Lists))
	for i, l := range Lists {
		out[i] = listInfo{List: l, Total: total[l.Key], Inactive: inactive[l.Key]}
	}
	httpx.OK(c, out)
}

// adminLimit membatasi satu halaman layar admin. Kelurahan/desa satu kecamatan
// paling banyak puluhan; batas ini menjaga pencarian tanpa induk.
const adminLimit = 300

// AdminList — GET /api/admin/options/:list?parent=&q=
//
// Termasuk yang nonaktif: layar ini satu-satunya tempat pilihan nonaktif bisa
// dinyalakan lagi.
func AdminList(c *gin.Context) {
	l, ok := adminListOf(c)
	if !ok {
		return
	}
	parent := strings.TrimSpace(c.Query("parent"))
	q := strings.TrimSpace(c.Query("q"))

	// Daftar bertingkat tanpa induk hanya boleh dicari, tidak dibaca utuh.
	if l.Parent != "" && parent == "" && q == "" {
		httpx.OK(c, gin.H{"options": []Option{}, "total": 0, "truncated": false})
		return
	}

	where := []string{"list = $1"}
	args := []any{l.Key}
	if parent != "" {
		args = append(args, parent)
		where = append(where, fmt.Sprintf("parent_code = $%d", len(args)))
	}
	if q != "" {
		args = append(args, "%"+q+"%")
		where = append(where, fmt.Sprintf("(name ILIKE $%d OR code ILIKE $%d)", len(args), len(args)))
	}
	cond := strings.Join(where, " AND ")

	var total int
	if err := database.DB.QueryRow(`SELECT count(*) FROM dropdown_options WHERE `+cond, args...).Scan(&total); err != nil {
		httpx.Internal(c, "options.AdminList/count", err)
		return
	}
	rows, err := database.DB.Query(`
		SELECT id, code, name, parent_code, sort_order, active, locked
		FROM dropdown_options WHERE `+cond+`
		ORDER BY sort_order, name LIMIT `+strconv.Itoa(adminLimit), args...)
	if err != nil {
		httpx.Internal(c, "options.AdminList", err)
		return
	}
	defer rows.Close()
	out := []Option{}
	for rows.Next() {
		var o Option
		if err := rows.Scan(&o.ID, &o.Code, &o.Name, &o.ParentCode, &o.SortOrder, &o.Active, &o.Locked); err != nil {
			httpx.Internal(c, "options.AdminList/scan", err)
			return
		}
		out = append(out, o)
	}
	httpx.OK(c, gin.H{"options": out, "total": total, "truncated": total > len(out)})
}

type createInput struct {
	Code       string `json:"code"`
	Name       string `json:"name"`
	ParentCode string `json:"parent_code"`
}

// AdminCreate — POST /api/admin/options/:list
//
// Kode wilayah boleh dikosongkan: ia dibuat berurutan dari kode induknya,
// mengikuti pola Kemendagri (32.04 → 32.04.01). Untuk daftar yang namanya
// adalah nilainya sendiri, kode kosong = namanya.
func AdminCreate(c *gin.Context) {
	l, ok := adminListOf(c)
	if !ok {
		return
	}
	var in createInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid: "+err.Error())
		return
	}
	in.Code = strings.TrimSpace(in.Code)
	in.Name = strings.TrimSpace(in.Name)
	in.ParentCode = strings.TrimSpace(in.ParentCode)
	if l.NameIsCode {
		if in.Code == "" {
			in.Code = in.Name
		}
		in.Name = in.Code
	}
	if in.Name == "" {
		httpx.BadRequest(c, "Nama wajib diisi.")
		return
	}

	if l.Parent == "" {
		in.ParentCode = ""
	} else {
		parentList, _ := ListOf(l.Parent)
		if in.ParentCode == "" {
			httpx.BadRequest(c, parentList.Label+" induknya wajib dipilih.")
			return
		}
		var exists bool
		if err := database.DB.QueryRow(
			`SELECT EXISTS (SELECT 1 FROM dropdown_options WHERE list = $1 AND code = $2)`,
			l.Parent, in.ParentCode).Scan(&exists); err != nil {
			httpx.Internal(c, "options.AdminCreate/parent", err)
			return
		}
		if !exists {
			httpx.BadRequest(c, parentList.Label+" induk "+in.ParentCode+" tidak ditemukan.")
			return
		}
		if in.Code == "" {
			code, err := nextWilayahCode(l.Key, in.ParentCode)
			if err != nil {
				httpx.Internal(c, "options.AdminCreate/code", err)
				return
			}
			in.Code = code
		}
	}
	if in.Code == "" {
		httpx.BadRequest(c, l.CodeLabel+" wajib diisi.")
		return
	}
	if len([]rune(in.Code)) > 80 || len([]rune(in.Name)) > 200 {
		httpx.BadRequest(c, "Kode maksimal 80 karakter dan nama maksimal 200 karakter.")
		return
	}

	// Pilihan baru ditaruh paling bawah; urutannya bisa diubah sesudahnya.
	var id int
	err := database.DB.QueryRow(`
		INSERT INTO dropdown_options (list, code, parent_code, name, sort_order)
		VALUES ($1, $2, $3, $4,
			(SELECT COALESCE(max(sort_order), -1) + 1 FROM dropdown_options WHERE list = $1 AND parent_code = $3))
		RETURNING id`, l.Key, in.Code, in.ParentCode, in.Name).Scan(&id)
	if isDuplicate(err) {
		httpx.BadRequest(c, fmt.Sprintf("%s \"%s\" sudah ada di daftar %s.", l.CodeLabel, in.Code, l.Label))
		return
	}
	if err != nil {
		httpx.Internal(c, "options.AdminCreate", err)
		return
	}
	Invalidate(l.Key)
	httpx.OK(c, gin.H{"id": id, "message": fmt.Sprintf("\"%s\" ditambahkan ke %s.", in.Name, l.Label)})
}

// nextWilayahCode = kode anak berikutnya: induk + "." + nomor urut, selebar
// kode saudara-saudaranya (kecamatan dua digit, kelurahan/desa empat).
func nextWilayahCode(list, parent string) (string, error) {
	rows, err := database.DB.Query(
		`SELECT code FROM dropdown_options WHERE list = $1 AND parent_code = $2`, list, parent)
	if err != nil {
		return "", err
	}
	defer rows.Close()
	max, width := 0, 2
	if list == "village" {
		width = 4
	}
	for rows.Next() {
		var code string
		if err := rows.Scan(&code); err != nil {
			return "", err
		}
		suffix := strings.TrimPrefix(code, parent+".")
		if n, err := strconv.Atoi(suffix); err == nil {
			if n > max {
				max = n
			}
			if len(suffix) > width {
				width = len(suffix)
			}
		}
	}
	return fmt.Sprintf("%s.%0*d", parent, width, max+1), rows.Err()
}

type updateInput struct {
	Name      string `json:"name"`
	SortOrder *int   `json:"sort_order"`
	Active    *bool  `json:"active"`
}

// AdminUpdate — PUT /api/admin/options/:list/:id
//
// Kode tidak bisa diubah — yang tersimpan pada vendor adalah kodenya. Pilihan
// yang salah kode dihapus lalu dibuat ulang.
func AdminUpdate(c *gin.Context) {
	l, ok := adminListOf(c)
	if !ok {
		return
	}
	o, ok := loadOption(c, l)
	if !ok {
		return
	}
	var in updateInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid: "+err.Error())
		return
	}

	name := strings.TrimSpace(in.Name)
	if l.NameIsCode || name == "" {
		name = o.Name
	}
	if len([]rune(name)) > 200 {
		httpx.BadRequest(c, "Nama maksimal 200 karakter.")
		return
	}
	sortOrder := o.SortOrder
	if in.SortOrder != nil {
		sortOrder = *in.SortOrder
	}
	active := o.Active
	if in.Active != nil {
		active = *in.Active
	}
	if o.Locked && !active {
		httpx.Conflict(c, fmt.Sprintf("\"%s\" dipakai langsung oleh aturan aplikasi, jadi tidak bisa dinonaktifkan.", o.Name))
		return
	}

	if _, err := database.DB.Exec(
		`UPDATE dropdown_options SET name = $1, sort_order = $2, active = $3 WHERE id = $4`,
		name, sortOrder, active, o.ID); err != nil {
		httpx.Internal(c, "options.AdminUpdate", err)
		return
	}
	Invalidate(l.Key)
	httpx.OK(c, gin.H{"message": fmt.Sprintf("\"%s\" disimpan.", name)})
}

// AdminDelete — DELETE /api/admin/options/:list/:id
//
// Registrasi yang sudah memakai pilihan ini tidak ikut berubah (yang tersimpan
// teksnya), tetapi pilihan itu hilang dari formulir dan dari pemeriksaan isian.
// Wilayah yang masih punya anak tidak bisa dihapus: anaknya akan menunjuk
// induk yang tidak ada.
func AdminDelete(c *gin.Context) {
	l, ok := adminListOf(c)
	if !ok {
		return
	}
	o, ok := loadOption(c, l)
	if !ok {
		return
	}
	if o.Locked {
		httpx.Conflict(c, fmt.Sprintf("\"%s\" dipakai langsung oleh aturan aplikasi, jadi tidak bisa dihapus.", o.Name))
		return
	}
	if child := childListOf(l.Key); child != nil {
		var n int
		if err := database.DB.QueryRow(
			`SELECT count(*) FROM dropdown_options WHERE list = $1 AND parent_code = $2`,
			child.Key, o.Code).Scan(&n); err != nil {
			httpx.Internal(c, "options.AdminDelete/children", err)
			return
		}
		if n > 0 {
			httpx.Conflict(c, fmt.Sprintf("\"%s\" masih punya %d %s. Nonaktifkan saja — ia hilang dari formulir tanpa memutus anak-anaknya.",
				o.Name, n, child.Label))
			return
		}
	}
	if _, err := database.DB.Exec(`DELETE FROM dropdown_options WHERE id = $1`, o.ID); err != nil {
		httpx.Internal(c, "options.AdminDelete", err)
		return
	}
	Invalidate(l.Key)
	httpx.OK(c, gin.H{"message": fmt.Sprintf("\"%s\" dihapus dari %s.", o.Name, l.Label)})
}

// ---------- Potongan kecil ----------

func adminListOf(c *gin.Context) (List, bool) {
	l, ok := ListOf(c.Param("list"))
	if !ok {
		httpx.NotFound(c, "Daftar pilihan tidak dikenal")
	}
	return l, ok
}

func loadOption(c *gin.Context, l List) (Option, bool) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		httpx.BadRequest(c, "ID tidak valid")
		return Option{}, false
	}
	var o Option
	err = database.DB.QueryRow(`
		SELECT id, code, name, parent_code, sort_order, active, locked
		FROM dropdown_options WHERE id = $1 AND list = $2`, id, l.Key).
		Scan(&o.ID, &o.Code, &o.Name, &o.ParentCode, &o.SortOrder, &o.Active, &o.Locked)
	if errors.Is(err, sql.ErrNoRows) {
		httpx.NotFound(c, "Pilihan tidak ditemukan")
		return Option{}, false
	}
	if err != nil {
		httpx.Internal(c, "options.loadOption", err)
		return Option{}, false
	}
	return o, true
}

func childListOf(key string) *List {
	for i := range Lists {
		if Lists[i].Parent == key {
			return &Lists[i]
		}
	}
	return nil
}

func isDuplicate(err error) bool {
	var pgErr *pq.Error
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}
