package roles

// Penyimpanan role staf dan field ownership, serta layar pengaturannya untuk
// superadmin.
//
// Aturannya sendiri — apa arti sebuah izin, siapa yang memegang data apa —
// ada di package workflow, yang tidak membaca database. Package ini yang
// membaca tabelnya dan memasangnya ke sana: saat backend start (Load) dan
// setiap kali superadmin mengubahnya.

import (
	"fmt"
	"log"
	"regexp"
	"sort"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/lib/pq"

	"backend/internal/auth"
	"backend/internal/database"
	"backend/internal/httpx"
	"backend/internal/options"
	"backend/internal/review"
	"backend/internal/workflow"
)

// Seed memastikan role bawaan ada. Role bawaan yang sudah ada tidak disentuh:
// nama dan izinnya mungkin sudah diubah superadmin.
func Seed() {
	for _, d := range workflow.DefaultRoleDefs() {
		if _, err := database.DB.Exec(`INSERT INTO staff_roles (key, name, level, department, permissions, builtin)
			VALUES ($1, $2, $3, $4, $5, TRUE) ON CONFLICT (key) DO NOTHING`,
			d.Key, d.Name, d.Level, d.Department, pq.Array(d.Permissions)); err != nil {
			log.Fatalf("roles: gagal menyiapkan role bawaan %s: %v", d.Key, err)
		}
	}
	grantOnce("staff_roles + setup_payment_terms (2026-11-10)", workflow.PermSetupPaymentTerms,
		"procurement", "head_procurement", "treasury", "head_treasury")
	// Payment Terms hanya diatur Procurement (dan admin) — Treasury tidak.
	revokeOnce("staff_roles - setup_payment_terms treasury (2026-11-10)", workflow.PermSetupPaymentTerms,
		"treasury", "head_treasury")
}

// grantOnce menambahkan izin baru ke role bawaan yang SUDAH ada di database.
// Seed tidak menyentuh role yang sudah ada, jadi tanpa ini izin baru hanya
// muncul di database kosong. Dicatat di data_fixes supaya hanya sekali: bila
// superadmin kemudian mencabutnya, restart tidak memberikannya kembali.
func grantOnce(name, perm string, keys ...string) {
	if _, err := database.DB.Exec(`CREATE TABLE IF NOT EXISTS data_fixes (
		name TEXT PRIMARY KEY,
		applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`); err != nil {
		log.Printf("roles: data_fixes tidak bisa dibuat, izin %s tidak ditambahkan: %v", perm, err)
		return
	}
	res, err := database.DB.Exec(`INSERT INTO data_fixes (name) VALUES ($1) ON CONFLICT (name) DO NOTHING`, name)
	if err != nil {
		log.Printf("roles: izin %s tidak ditambahkan: %v", perm, err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return // sudah pernah
	}
	if _, err := database.DB.Exec(`UPDATE staff_roles SET permissions = array_append(permissions, $1)
		WHERE key = ANY($2) AND builtin AND NOT ($1 = ANY(permissions))`, perm, pq.Array(keys)); err != nil {
		log.Printf("roles: izin %s gagal ditambahkan ke role bawaan: %v", perm, err)
		_, _ = database.DB.Exec(`DELETE FROM data_fixes WHERE name = $1`, name)
	}
}

// revokeOnce kebalikan grantOnce: mencabut sebuah izin dari role bawaan yang
// sudah ada, sekali saja. Bila superadmin kemudian memberikannya lagi lewat
// Role & Akses, restart tidak mencabutnya ulang.
func revokeOnce(name, perm string, keys ...string) {
	if _, err := database.DB.Exec(`CREATE TABLE IF NOT EXISTS data_fixes (
		name TEXT PRIMARY KEY,
		applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`); err != nil {
		log.Printf("roles: data_fixes tidak bisa dibuat, izin %s tidak dicabut: %v", perm, err)
		return
	}
	res, err := database.DB.Exec(`INSERT INTO data_fixes (name) VALUES ($1) ON CONFLICT (name) DO NOTHING`, name)
	if err != nil {
		log.Printf("roles: izin %s tidak dicabut: %v", perm, err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return // sudah pernah
	}
	if _, err := database.DB.Exec(`UPDATE staff_roles SET permissions = array_remove(permissions, $1)
		WHERE key = ANY($2) AND builtin`, perm, pq.Array(keys)); err != nil {
		log.Printf("roles: izin %s gagal dicabut dari role bawaan: %v", perm, err)
		_, _ = database.DB.Exec(`DELETE FROM data_fixes WHERE name = $1`, name)
	}
}

// Load membaca role dan field ownership lalu memasangnya ke workflow.
func Load() error {
	defs, err := loadRoles()
	if err != nil {
		return err
	}
	owned, err := loadOwnership()
	if err != nil {
		return err
	}
	workflow.SetRoleDefs(defs)
	workflow.SetOwnership(owned)
	return nil
}

func loadRoles() ([]workflow.RoleDef, error) {
	rows, err := database.DB.Query(`SELECT key, name, level, department, permissions, builtin FROM staff_roles`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []workflow.RoleDef{}
	for rows.Next() {
		var d workflow.RoleDef
		var perms pq.StringArray
		if err := rows.Scan(&d.Key, &d.Name, &d.Level, &d.Department, &perms, &d.Builtin); err != nil {
			return nil, err
		}
		d.Permissions = []string(perms)
		out = append(out, d)
	}
	return out, rows.Err()
}

func loadOwnership() (map[string]string, error) {
	rows, err := database.DB.Query(`SELECT item_key, scope FROM field_ownership`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]string{}
	for rows.Next() {
		var k, s string
		if err := rows.Scan(&k, &s); err != nil {
			return nil, err
		}
		out[k] = s
	}
	return out, rows.Err()
}

// reload dipanggil setelah setiap perubahan; gagal membaca berarti perubahan
// sudah tersimpan tetapi belum berlaku, dan itu harus dilaporkan.
func reload(c *gin.Context, where string) bool {
	if err := Load(); err != nil {
		httpx.Internal(c, where+"/reload", err)
		return false
	}
	return true
}

// ================= Role =================

// roleRow = satu role untuk layar superadmin.
type roleRow struct {
	workflow.RoleDef
	LevelLabel      string `json:"level_label"`
	DepartmentLabel string `json:"department_label"`
	Users           int    `json:"users"`
}

// GET /api/admin/roles
func List(c *gin.Context) {
	counts, err := userCounts()
	if err != nil {
		httpx.Internal(c, "roles.List/count", err)
		return
	}
	out := []roleRow{}
	for _, d := range workflow.RoleDefs() {
		out = append(out, roleRow{
			RoleDef:         d,
			LevelLabel:      workflow.LevelLabel[d.Level],
			DepartmentLabel: workflow.DepartmentLabel(d.Department),
			Users:           counts[d.Key],
		})
	}
	depts := []gin.H{}
	for _, d := range workflow.Departments() {
		depts = append(depts, gin.H{
			"key": d, "label": workflow.DepartmentLabel(d),
			"scope": workflow.ScopeOfDepartment(d), "scope_label": workflow.ScopeLabel[workflow.ScopeOfDepartment(d)],
		})
	}
	levels := []gin.H{
		{"key": workflow.LevelPIC, "label": workflow.LevelLabel[workflow.LevelPIC]},
		{"key": workflow.LevelHead, "label": workflow.LevelLabel[workflow.LevelHead]},
	}
	httpx.OK(c, gin.H{
		"roles":       out,
		"permissions": workflow.Permissions,
		"departments": depts,
		"levels":      levels,
		"admin_users": counts[workflow.RoleAdmin],
	})
}

func userCounts() (map[string]int, error) {
	rows, err := database.DB.Query(`SELECT role, count(*) FROM admin_users GROUP BY role`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]int{}
	for rows.Next() {
		var r string
		var n int
		if err := rows.Scan(&r, &n); err != nil {
			return nil, err
		}
		out[r] = n
	}
	return out, rows.Err()
}

type roleInput struct {
	Name        string   `json:"name"`
	Level       string   `json:"level"`
	Department  string   `json:"department"`
	Permissions []string `json:"permissions"`
}

// check merapikan dan memeriksa isian role.
func (in *roleInput) check() string {
	in.Name = strings.Join(strings.Fields(in.Name), " ")
	if in.Name == "" {
		return "Nama role wajib diisi."
	}
	if len(in.Name) > 80 {
		return "Nama role terlalu panjang."
	}
	if _, ok := workflow.LevelLabel[in.Level]; !ok {
		return "Pilih tingkatan: PIC atau Head Department."
	}
	if workflow.ScopeOfDepartment(in.Department) == "" || workflow.RoleIndex(in.Department) < 0 {
		return "Pilih tim: " + strings.Join(departmentLabels(), ", ") + "."
	}
	seen := map[string]bool{}
	perms := []string{}
	for _, p := range in.Permissions {
		if !workflow.KnownPermission(p) {
			return "Tanggung jawab tidak dikenal: " + p
		}
		if !seen[p] {
			seen[p] = true
			perms = append(perms, p)
		}
	}
	// Disimpan menurut urutan daftar izin, bukan urutan klik.
	sort.SliceStable(perms, func(i, j int) bool { return permRank(perms[i]) < permRank(perms[j]) })
	in.Permissions = perms
	return ""
}

func permRank(p string) int {
	for i, d := range workflow.Permissions {
		if d.Key == p {
			return i
		}
	}
	return len(workflow.Permissions)
}

func departmentLabels() []string {
	out := []string{}
	for _, d := range workflow.Departments() {
		out = append(out, workflow.DepartmentLabel(d))
	}
	return out
}

// POST /api/admin/roles
func Create(c *gin.Context) {
	var in roleInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid: "+err.Error())
		return
	}
	if msg := in.check(); msg != "" {
		httpx.BadRequest(c, msg)
		return
	}
	if dup := nameTaken(in.Name, ""); dup {
		httpx.BadRequest(c, "Sudah ada role bernama \""+in.Name+"\".")
		return
	}
	key := newKey(in.Name)
	if _, err := database.DB.Exec(`INSERT INTO staff_roles (key, name, level, department, permissions)
		VALUES ($1, $2, $3, $4, $5)`, key, in.Name, in.Level, in.Department, pq.Array(in.Permissions)); err != nil {
		httpx.Internal(c, "roles.Create", err)
		return
	}
	if !reload(c, "roles.Create") {
		return
	}
	httpx.OK(c, gin.H{"key": key, "message": "Role " + in.Name + " dibuat. Pasang ke akun lewat tab Akun Internal."})
}

// PUT /api/admin/roles/:key
//
// Role bawaan boleh diganti nama dan tanggung jawabnya, tetapi tidak tim dan
// tingkatannya: kuncinya ("tax", "head_tax") sudah menyebut keduanya, dan akun
// bawaan yang dibuat dari REVIEW_STAGES bergantung padanya.
func Update(c *gin.Context) {
	key := c.Param("key")
	cur, ok := workflow.RoleDefOf(key)
	if !ok {
		httpx.NotFound(c, "Role tidak ditemukan")
		return
	}
	var in roleInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid: "+err.Error())
		return
	}
	if cur.Builtin {
		in.Level, in.Department = cur.Level, cur.Department
	}
	if msg := in.check(); msg != "" {
		httpx.BadRequest(c, msg)
		return
	}
	if nameTaken(in.Name, key) {
		httpx.BadRequest(c, "Sudah ada role bernama \""+in.Name+"\".")
		return
	}
	if _, err := database.DB.Exec(`UPDATE staff_roles SET name = $1, level = $2, department = $3, permissions = $4,
			updated_at = now() WHERE key = $5`,
		in.Name, in.Level, in.Department, pq.Array(in.Permissions), key); err != nil {
		httpx.Internal(c, "roles.Update", err)
		return
	}
	if !reload(c, "roles.Update") {
		return
	}
	httpx.OK(c, gin.H{"message": "Role " + in.Name + " diperbarui. Berlaku langsung untuk semua akunnya."})
}

// DELETE /api/admin/roles/:key
//
// Hanya role tambahan yang belum dipakai akun mana pun. Akun tanpa role yang
// dikenal tidak bisa berbuat apa-apa, dan membiarkannya terjadi diam-diam
// lebih buruk daripada meminta akunnya dipindahkan dulu.
func Delete(c *gin.Context) {
	key := c.Param("key")
	cur, ok := workflow.RoleDefOf(key)
	if !ok {
		httpx.NotFound(c, "Role tidak ditemukan")
		return
	}
	if cur.Builtin {
		httpx.BadRequest(c, "Role bawaan tidak bisa dihapus. Nama dan tanggung jawabnya tetap bisa diubah.")
		return
	}
	counts, err := userCounts()
	if err != nil {
		httpx.Internal(c, "roles.Delete/count", err)
		return
	}
	if n := counts[key]; n > 0 {
		httpx.BadRequest(c, fmt.Sprintf("Masih dipakai %d akun. Pindahkan akunnya ke role lain dulu.", n))
		return
	}
	if _, err := database.DB.Exec(`DELETE FROM staff_roles WHERE key = $1 AND NOT builtin`, key); err != nil {
		httpx.Internal(c, "roles.Delete", err)
		return
	}
	if !reload(c, "roles.Delete") {
		return
	}
	httpx.OK(c, gin.H{"message": "Role " + cur.Name + " dihapus."})
}

func nameTaken(name, exceptKey string) bool {
	for _, d := range workflow.RoleDefs() {
		if d.Key != exceptKey && strings.EqualFold(d.Name, name) {
			return true
		}
	}
	return false
}

var nonAlnum = regexp.MustCompile(`[^a-z0-9]+`)

// newKey membentuk kunci role dari namanya: "Head Department Tax 2" →
// "head_department_tax_2". Kunci itulah yang disimpan di akun; ia tidak
// pernah berubah meskipun namanya diganti.
func newKey(name string) string {
	base := strings.Trim(nonAlnum.ReplaceAllString(strings.ToLower(name), "_"), "_")
	if base == "" {
		base = "role"
	}
	if len(base) > 40 {
		base = base[:40]
	}
	key := base
	for i := 2; ; i++ {
		if _, taken := workflow.RoleDefOf(key); !taken && key != workflow.RoleAdmin &&
			workflow.RoleIndex(key) < 0 {
			return key
		}
		key = fmt.Sprintf("%s_%d", base, i)
	}
}

// ================= Field ownership =================

type ownershipRow struct {
	review.OwnershipItem
	Scope string `json:"scope"`
}

// GET /api/admin/field-ownership
func ListOwnership(c *gin.Context) {
	items, err := catalog()
	if err != nil {
		httpx.Internal(c, "roles.ListOwnership", err)
		return
	}
	out := make([]ownershipRow, 0, len(items))
	for _, it := range items {
		out = append(out, ownershipRow{OwnershipItem: it, Scope: workflow.OwnerScope(it.Key, it.DefaultScope)})
	}
	depts := []gin.H{}
	for _, d := range workflow.Departments() {
		s := workflow.ScopeOfDepartment(d)
		depts = append(depts, gin.H{"key": d, "label": workflow.DepartmentLabel(d), "scope": s,
			"scope_label": workflow.ScopeLabel[s]})
	}
	httpx.OK(c, gin.H{"items": out, "departments": depts})
}

// catalog = item non-dokumen dari panel verifikasi, ditambah setiap jenis
// dokumen yang dikenal: dropdown Jenis Dokumen, dokumen yang sudah pernah
// diunggah, dan dokumen yang diminta objek pajak.
func catalog() ([]review.OwnershipItem, error) {
	items := review.OwnershipCatalog()

	types := map[string]bool{}
	opts, err := options.Active("document_type", "")
	if err != nil {
		return nil, err
	}
	for _, o := range opts {
		types[o.Name] = true
	}
	rows, err := database.DB.Query(`SELECT DISTINCT doc_type FROM vendor_documents WHERE doc_type <> ''`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var t string
		if err := rows.Scan(&t); err != nil {
			return nil, err
		}
		types[t] = true
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	names := make([]string, 0, len(types))
	for t := range types {
		names = append(names, t)
	}
	sort.Strings(names)
	for _, t := range names {
		items = append(items, review.OwnershipItem{
			Key: review.DocumentOwnershipKey(t), Label: t, Group: "Dokumen",
			DefaultScope: review.DefaultScopeOfDocument(t),
		})
	}
	return items, nil
}

type ownershipInput struct {
	// Items: key item → tim pemiliknya (procurement/tax/treasury).
	Items map[string]string `json:"items"`
}

// PUT /api/admin/field-ownership
//
// Menerima pemilik setiap item yang dikirim. Item yang pemiliknya sama
// dengan bawaan tidak disimpan — baris tabelnya dibuang — supaya perubahan
// bawaan di kode kelak tetap sampai ke item yang tidak pernah dipindahkan.
func SaveOwnership(c *gin.Context) {
	var in ownershipInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid: "+err.Error())
		return
	}
	items, err := catalog()
	if err != nil {
		httpx.Internal(c, "roles.SaveOwnership/catalog", err)
		return
	}
	known := map[string]review.OwnershipItem{}
	for _, it := range items {
		known[it.Key] = it
	}

	tx, err := database.DB.Begin()
	if err != nil {
		httpx.Internal(c, "roles.SaveOwnership/begin", err)
		return
	}
	defer func() { _ = tx.Rollback() }()
	changed := 0
	for key, dept := range in.Items {
		it, ok := known[key]
		if !ok {
			httpx.BadRequest(c, "Item tidak dikenal: "+key)
			return
		}
		scope := workflow.ScopeOfDepartment(dept)
		if scope == "" {
			httpx.BadRequest(c, "Tim tidak dikenal untuk "+it.Label+": "+dept)
			return
		}
		if scope == it.DefaultScope {
			_, err = tx.Exec(`DELETE FROM field_ownership WHERE item_key = $1`, key)
		} else {
			_, err = tx.Exec(`INSERT INTO field_ownership (item_key, scope, updated_by) VALUES ($1, $2, $3)
				ON CONFLICT (item_key) DO UPDATE SET scope = EXCLUDED.scope, updated_by = EXCLUDED.updated_by,
				updated_at = now()`, key, scope, auth.Username(c))
		}
		if err != nil {
			httpx.Internal(c, "roles.SaveOwnership", err)
			return
		}
		if workflow.OwnerScope(key, it.DefaultScope) != scope {
			changed++
		}
	}
	if err := tx.Commit(); err != nil {
		httpx.Internal(c, "roles.SaveOwnership/commit", err)
		return
	}
	if !reload(c, "roles.SaveOwnership") {
		return
	}
	msg := "Tidak ada yang berubah."
	if changed > 0 {
		msg = fmt.Sprintf("%d item dipindahkan. Berlaku langsung untuk verifikasi dan Edit Internal; "+
			"keputusan yang sudah diberikan tidak berubah.", changed)
	}
	httpx.OK(c, gin.H{"message": msg})
}
