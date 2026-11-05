package admin

// Pengelolaan akun internal JNE oleh superadmin.
//
// Sebelum ini, satu-satunya cara membuat akun staf adalah lewat seeding saat
// backend start: satu akun per role di REVIEW_STAGES, dengan password dari
// .env. Itu cukup untuk menjalankan alurnya, tetapi tidak cukup untuk sebuah
// tim — dua orang di tim Tax berbagi satu username, dan memindahkan seseorang
// ke tim lain berarti mengedit database langsung.
//
// Yang TIDAK disediakan di sini, dengan sengaja:
//
//   - Menghapus akun. Keputusan verifikasi tercatat atas nama seseorang;
//     menghapus barisnya membuat jejak itu menunjuk ke ketiadaan. Yang ada
//     adalah menonaktifkan — akunnya tidak bisa login, riwayatnya tetap utuh.
//   - Menetapkan atau mengubah password orang lain. Akun baru selalu lahir
//     dengan password default (STAFF_DEFAULT_PASSWORD) dan tautan aktivasi
//     ke emailnya; pemiliknya wajib mengganti password itu saat pertama
//     masuk. Sesudah itu password sepenuhnya urusan pemiliknya.

import (
	"database/sql"
	"errors"
	"net/mail"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/lib/pq"
	"golang.org/x/crypto/bcrypt"

	"backend/internal/auth"
	"backend/internal/config"
	"backend/internal/database"
	"backend/internal/httpx"
	"backend/internal/mailer"
	"backend/internal/model"
	"backend/internal/workflow"
)

// Batas panjang username. Sama dengan yang dipakai jalur login, supaya akun
// yang bisa dibuat di sini pasti bisa dipakai masuk di sana.
const maxUsernameLen = 100

// ListUsers — GET /api/admin/users
func ListUsers(c *gin.Context) {
	rows, err := database.DB.Query(`
		SELECT id, username, role, email, active, activated, to_char(created_at, 'YYYY-MM-DD HH24:MI')
		FROM admin_users ORDER BY active DESC, username`)
	if err != nil {
		httpx.Internal(c, "admin.ListUsers", err)
		return
	}
	defer rows.Close()

	out := []model.StaffUser{}
	for rows.Next() {
		var u model.StaffUser
		if err := rows.Scan(&u.ID, &u.Username, &u.Role, &u.Email, &u.Active, &u.Activated, &u.CreatedAt); err != nil {
			httpx.Internal(c, "admin.ListUsers/scan", err)
			return
		}
		u.RoleLabel = workflow.AccountRoleLabel(u.Role)
		out = append(out, u)
	}
	httpx.OK(c, gin.H{"users": out, "roles": assignableRoles()})
}

type createUserInput struct {
	Username string `json:"username"`
	Role     string `json:"role"`
	Email    string `json:"email"`
}

// CreateUser — POST /api/admin/users
//
// Password tidak diterima dari superadmin: akun selalu lahir dengan password
// default, belum aktif, dan wajib ganti password. Tautan aktivasinya dikirim
// ke email akun, karena itu email di sini wajib — tanpa alamat, akunnya tidak
// akan pernah bisa diaktifkan.
func CreateUser(c *gin.Context) {
	var in createUserInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid: "+err.Error())
		return
	}

	username := strings.TrimSpace(in.Username)
	if msg := checkUsername(username); msg != "" {
		httpx.BadRequest(c, msg)
		return
	}
	email := strings.TrimSpace(in.Email)
	if msg := checkEmail(email); msg != "" {
		httpx.BadRequest(c, msg)
		return
	}
	if !assignable(in.Role) {
		httpx.BadRequest(c, "Role tidak dikenal: "+in.Role)
		return
	}

	password := config.Get().Accounts.DefaultPassword
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		httpx.Internal(c, "admin.CreateUser/hash", err)
		return
	}

	var id int
	err = database.DB.QueryRow(`
		INSERT INTO admin_users (username, password_hash, role, email, activated, must_change_password)
		VALUES ($1, $2, $3, $4, FALSE, TRUE) RETURNING id`,
		username, string(hash), in.Role, email).Scan(&id)
	if isDuplicate(err) {
		httpx.BadRequest(c, "Username \""+username+"\" sudah dipakai akun lain.")
		return
	}
	if err != nil {
		httpx.Internal(c, "admin.CreateUser", err)
		return
	}

	if err := sendActivation(id, username, in.Role, email); err != nil {
		httpx.Internal(c, "admin.CreateUser/activation", err)
		return
	}

	httpx.OK(c, gin.H{"id": id, "message": "Akun " + username + " dibuat. " +
		"Tautan aktivasi dan password default sudah dikirim ke " + email + "."})
}

// ResendActivation — POST /api/admin/users/:id/activation
//
// Untuk akun yang tautannya kedaluwarsa, hilang, atau emailnya baru dibetulkan.
// Tautan lama langsung hangus begitu yang baru terbit.
func ResendActivation(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}

	u, err := findUser(id)
	if errors.Is(err, errNoUser) {
		httpx.NotFound(c, "Akun tidak ditemukan")
		return
	}
	if err != nil {
		httpx.Internal(c, "admin.ResendActivation/find", err)
		return
	}
	if msg := checkEmail(u.Email); msg != "" {
		httpx.BadRequest(c, "Isi email akun ini lebih dulu. "+msg)
		return
	}

	err = sendActivation(id, u.Username, u.Role, u.Email)
	if errors.Is(err, auth.ErrAlreadyActivated) {
		httpx.BadRequest(c, "Akun "+u.Username+" sudah aktif — tidak perlu aktivasi lagi.")
		return
	}
	if err != nil {
		httpx.Internal(c, "admin.ResendActivation", err)
		return
	}
	httpx.OK(c, gin.H{"message": "Tautan aktivasi baru dikirim ke " + u.Email + "."})
}

// sendActivation menerbitkan tautan aktivasi dan mengantrekan emailnya.
func sendActivation(id int, username, role, email string) error {
	token, err := auth.IssueStaffActivation(id)
	if err != nil {
		return err
	}
	cfg := config.Get()
	mailer.StaffActivationEmail(email, username, workflow.AccountRoleLabel(role),
		cfg.Accounts.DefaultPassword, cfg.StaffActivationURL(token))
	return nil
}

type updateUserInput struct {
	// Pointer supaya "tidak dikirim" bisa dibedakan dari "dikosongkan".
	Username *string `json:"username"`
	Role     *string `json:"role"`
	Email    *string `json:"email"`
	Active   *bool   `json:"active"`
}

// UpdateUser — PUT /api/admin/users/:id
func UpdateUser(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}

	var in updateUserInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid: "+err.Error())
		return
	}

	current, err := findUser(id)
	if err != nil {
		if errors.Is(err, errNoUser) {
			httpx.NotFound(c, "Akun tidak ditemukan")
			return
		}
		httpx.Internal(c, "admin.UpdateUser/find", err)
		return
	}

	// Superadmin tidak boleh mengunci dirinya sendiri di luar pintu. Mematikan
	// akunnya sendiri, atau memindahkan dirinya ke role non-admin, akan
	// menghasilkan sistem tanpa satu pun orang yang bisa membetulkannya —
	// perbaikannya harus lewat database, dan justru itu yang layar ini
	// dimaksudkan untuk hindari.
	if current.Username == auth.Username(c) {
		if in.Active != nil && !*in.Active {
			httpx.BadRequest(c, "Anda tidak bisa menonaktifkan akun Anda sendiri.")
			return
		}
		if in.Role != nil && *in.Role != workflow.RoleAdmin {
			httpx.BadRequest(c, "Anda tidak bisa memindahkan akun Anda sendiri ke role lain.")
			return
		}
	}

	next := current
	if in.Username != nil {
		next.Username = strings.TrimSpace(*in.Username)
		if msg := checkUsername(next.Username); msg != "" {
			httpx.BadRequest(c, msg)
			return
		}
	}
	if in.Role != nil {
		if !assignable(*in.Role) {
			httpx.BadRequest(c, "Role tidak dikenal: "+*in.Role)
			return
		}
		next.Role = *in.Role
	}
	if in.Email != nil {
		next.Email = strings.TrimSpace(*in.Email)
	}
	if in.Active != nil {
		next.Active = *in.Active
	}

	// Admin terakhir yang masih aktif tidak boleh dilucuti. Pemeriksaannya di
	// sini, bukan hanya pada akun sendiri, karena superadmin bisa saja mematikan
	// admin LAIN yang kebetulan satu-satunya yang tersisa.
	losingAdmin := current.Role == workflow.RoleAdmin && current.Active &&
		(next.Role != workflow.RoleAdmin || !next.Active)
	if losingAdmin {
		var others int
		if err := database.DB.QueryRow(
			`SELECT count(*) FROM admin_users WHERE role = $1 AND active AND id <> $2`,
			workflow.RoleAdmin, id).Scan(&others); err != nil {
			httpx.Internal(c, "admin.UpdateUser/count", err)
			return
		}
		if others == 0 {
			httpx.BadRequest(c, "Ini satu-satunya akun admin yang aktif. "+
				"Buat atau aktifkan admin lain lebih dulu.")
			return
		}
	}

	_, err = database.DB.Exec(
		`UPDATE admin_users SET username = $1, role = $2, email = $3, active = $4,
		        -- Sesi yang sudah terbit tidak boleh membawa username, role,
		        -- atau status aktif yang lama (lihat auth.staffSessionValid).
		        sessions_valid_after = CASE WHEN username <> $1 OR role <> $2 OR active <> $4
		                                    THEN now() ELSE sessions_valid_after END
		  WHERE id = $5`,
		next.Username, next.Role, next.Email, next.Active, id)
	if isDuplicate(err) {
		httpx.BadRequest(c, "Username \""+next.Username+"\" sudah dipakai akun lain.")
		return
	}
	if err != nil {
		httpx.Internal(c, "admin.UpdateUser", err)
		return
	}

	httpx.OK(c, gin.H{"message": "Akun " + next.Username + " diperbarui."})
}

// DeleteUser — DELETE /api/admin/users/:id
//
// Menghapus akun tidak memutus riwayat verifikasi: vendor_field_reviews
// menyimpan nama pemeriksanya sebagai teks biasa, bukan foreign key, jadi
// keputusan lama tetap menyebut nama yang sama sesudah akunnya hilang. Yang
// hilang hanyalah kemampuan orang itu masuk — sama seperti menonaktifkan,
// tetapi tanpa menyisakan barisnya di daftar.
//
// Dua penjaga yang sama dengan penonaktifan tetap berlaku, dengan alasan yang
// juga sama: sistem tidak boleh berakhir tanpa seorang pun yang bisa
// membetulkannya.
func DeleteUser(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}

	current, err := findUser(id)
	if err != nil {
		if errors.Is(err, errNoUser) {
			httpx.NotFound(c, "Akun tidak ditemukan")
			return
		}
		httpx.Internal(c, "admin.DeleteUser/find", err)
		return
	}

	if current.Username == auth.Username(c) {
		httpx.BadRequest(c, "Anda tidak bisa menghapus akun Anda sendiri.")
		return
	}
	if current.Role == workflow.RoleAdmin && current.Active {
		var others int
		if err := database.DB.QueryRow(
			`SELECT count(*) FROM admin_users WHERE role = $1 AND active AND id <> $2`,
			workflow.RoleAdmin, id).Scan(&others); err != nil {
			httpx.Internal(c, "admin.DeleteUser/count", err)
			return
		}
		if others == 0 {
			httpx.BadRequest(c, "Ini satu-satunya akun admin yang aktif. "+
				"Buat atau aktifkan admin lain lebih dulu.")
			return
		}
	}

	if _, err := database.DB.Exec(`DELETE FROM admin_users WHERE id = $1`, id); err != nil {
		httpx.Internal(c, "admin.DeleteUser", err)
		return
	}
	httpx.OK(c, gin.H{"message": "Akun " + current.Username + " dihapus."})
}

// ---------- Pembantu ----------

var errNoUser = errors.New("akun tidak ditemukan")

func pathID(c *gin.Context) (int, bool) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		httpx.BadRequest(c, "ID akun tidak valid")
		return 0, false
	}
	return id, true
}

func findUser(id int) (model.StaffUser, error) {
	var u model.StaffUser
	err := database.DB.QueryRow(
		`SELECT id, username, role, email, active FROM admin_users WHERE id = $1`, id,
	).Scan(&u.ID, &u.Username, &u.Role, &u.Email, &u.Active)
	if errors.Is(err, sql.ErrNoRows) {
		return u, errNoUser
	}
	return u, err
}

// assignableRoles = admin ditambah seluruh role staf (PIC / Head Department
// per tim) yang timnya aktif di REVIEW_STAGES — role yang timnya tidak aktif
// tidak punya bagian apa pun untuk dikerjakan.
func assignableRoles() []gin.H {
	out := []gin.H{{"role": workflow.RoleAdmin, "label": workflow.RoleLabel(workflow.RoleAdmin)}}
	for _, d := range workflow.RoleDefs() {
		if workflow.RoleIndex(d.Department) < 0 {
			continue
		}
		out = append(out, gin.H{"role": d.Key, "label": d.Name})
	}
	return out
}

func assignable(role string) bool {
	for _, r := range assignableRoles() {
		if r["role"] == role {
			return true
		}
	}
	return false
}

func checkUsername(username string) string {
	if username == "" {
		return "Username wajib diisi."
	}
	if len(username) > maxUsernameLen {
		return "Username terlalu panjang."
	}
	if strings.ContainsAny(username, " \t\n") {
		return "Username tidak boleh mengandung spasi."
	}
	return ""
}

func checkEmail(email string) string {
	if email == "" {
		return "Email wajib diisi — tautan aktivasi dikirim ke alamat ini."
	}
	if _, err := mail.ParseAddress(email); err != nil || strings.ContainsAny(email, " <>") {
		return "Format email tidak valid."
	}
	return ""
}

// isDuplicate mengenali pelanggaran UNIQUE dari Postgres (kode 23505), supaya
// username kembar dijawab sebagai kesalahan pengisian — bukan sebagai kegagalan
// server yang tidak memberi tahu apa yang salah.
func isDuplicate(err error) bool {
	var pgErr *pq.Error
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}
