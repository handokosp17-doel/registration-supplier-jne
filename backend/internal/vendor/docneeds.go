package vendor

// Dokumen yang menjadi wajib karena sebuah permintaan ubah data.
//
// Dokumen wajib vendor dihitung dari isian datanya (RequiredDocSlots), jadi
// mengubah isian bisa melahirkan kewajiban baru:
//
//	Status PKP Non-PKP → PKP           SPPKP
//	Tipe Supplier → Corporate          NIB, Surat Keterangan Non PKP
//	Negara luar negeri → Indonesia     NPWP, KTP
//	objek pajak diganti                dokumen objek pajak yang baru (mis. SKET)
//	Sertifikat Khusus dipasang         dokumen sertifikatnya (mis. SKB PPh 23)
//	rekening ditambah                  buku rekening
//	nomor rekening / bank diganti      buku rekening BARU
//	nama/alamat/nomor NPWP diganti     kartu NPWP yang BARU (diunggah ulang)
//
// Tanpa pemeriksaan ini perubahannya disetujui tanpa buktinya, dan kekurangan
// itu baru ketahuan di hilir — faktur pajak ditolak, transfer ke rekening yang
// tidak pernah dibuktikan.
//
// Yang dituntut hanya yang LAHIR dari perubahan ini. Kekurangan lama yang tidak
// berhubungan tidak boleh menahan perubahan alamat atau kontak.
//
// Halaman supplier menanyakan hal yang sama lewat PreviewDocNeeds saat usulan
// diketik, supaya slot unggahnya muncul saat itu juga — bukan baru ketika
// server menolak. Satu hitungan untuk keduanya: salinan aturan di frontend
// akan berbeda tepat ketika objek pajak atau Sertifikat Khusus baru ditambah.

import (
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"

	"backend/internal/httpx"
	"backend/internal/model"
)

// DocNeed = satu berkas yang harus ikut dalam permintaan.
type DocNeed struct {
	DocType string `json:"doc_type"`
	// Owner: "" untuk dokumen vendor, "bank.<id>" untuk rekening yang sudah
	// ada, "bank.baru<N>" untuk rekening yang ditambahkan permintaan ini.
	Owner string `json:"owner"`
	// ReplaceDocID: baris dokumen yang sudah ada dan harus diganti berkasnya
	// (buku rekening lama milik rekening yang nomornya diganti). 0 = dokumen
	// baru.
	ReplaceDocID int `json:"replace_document_id"`
	// BankLabel menyebut rekeningnya di pesan.
	BankLabel string `json:"bank_label"`
	// Because = key perbaikan dalam usulan yang melahirkan kebutuhan ini, supaya
	// layar bisa memasang peringatannya tepat di field yang diubah — bukan
	// hanya di baris dokumen jauh di bawah.
	Because []string `json:"because,omitempty"`
	// Aturan tanggal dokumen menurut data SESUDAH perubahan — objek pajak baru
	// bisa mewajibkan masa berlaku yang belum dituntut data sekarang.
	ValidFromRequired bool `json:"valid_from_required,omitempty"`
	ValidToRequired   bool `json:"valid_to_required,omitempty"`
}

// Name = nama dokumen untuk pesan, lengkap dengan rekeningnya.
func (n DocNeed) Name() string {
	if n.BankLabel == "" {
		return n.DocType
	}
	return n.DocType + " (rekening " + n.BankLabel + ")"
}

// bankChangeCols = kolom rekening yang tercetak di buku rekening, sehingga
// mengubahnya membuat berkas yang tersimpan tidak lagi membuktikan isi barunya.
//
// Nama pemilik ikut sejak UAT 2026-12: namanya tercetak di halaman depan buku
// rekening, dan yang diverifikasi Treasury justru kecocokan nama itu dengan
// nama supplier. Mata uang tidak termasuk — ia tidak tercetak di bukunya.
var bankChangeCols = []string{"bank_account_number", "bank_group", "bank_account_name"}

// npwpCardCols = kolom yang tercetak di kartu NPWP. Mengubah salah satunya
// berarti kartu yang tersimpan tidak lagi membuktikan isi barunya, jadi
// kartunya wajib diunggah ulang — juga bila suppliernya menganggap berkasnya
// sama: yang diverifikasi harus melihat berkas yang memuat isi baru itu.
// Status PKP tidak termasuk; perubahannya menuntut SPPKP, bukan kartu NPWP.
var npwpCardCols = []string{"vendor.npwp_name", "vendor.npwp_address", "vendor.npwp_16", "vendor.npwp_nitku"}

// npwpCardValue = isi tersimpan kolom kartu NPWP, dibaca langsung dari
// datanya — bukan dari daftar tampilan, yang bisa memformat ulang isinya.
func npwpCardValue(v *model.Vendor, key string) string {
	switch key {
	case "vendor.npwp_name":
		return v.NpwpName
	case "vendor.npwp_address":
		return v.NpwpAddress
	case "vendor.npwp_16":
		return v.Npwp16
	case "vendor.npwp_nitku":
		return v.NpwpNitku
	}
	return ""
}

// DocNeedsForChange menghitung dokumen yang menjadi wajib bila usulan
// diterapkan pada v. usul = key perbaikan → nilai baru (tanpa slot dokumen).
//
// refs & provs dipakai untuk membaca dokumen wajib objek pajak dan Sertifikat
// Khusus yang dipilih; boleh nil bila usulannya tidak menyentuh objek pajak.
func DocNeedsForChange(v *model.Vendor, usul map[string]string,
	refs []model.PphReference, provs []model.SpecialProvision) []DocNeed {
	nilai := func(key, sekarang string) string {
		if x, ok := usul[key]; ok {
			return x
		}
		return sekarang
	}

	after := *v
	after.Country = nilai("vendor.country", v.Country)
	after.RecordType = nilai("vendor.record_type", v.RecordType)
	after.VendorTaxCategory = nilai("vendor.vendor_tax_category", v.VendorTaxCategory)
	after.PkpStatus = nilai("vendor.pkp_status", v.PkpStatus)

	after.Mappings = make([]model.TaxMapping, len(v.Mappings))
	for i, m := range v.Mappings {
		if x, ok := usul[fmt.Sprintf("mapping.%d.pph_reference_id", m.ID)]; ok {
			if id, err := strconv.Atoi(strings.TrimSpace(x)); err == nil {
				for _, r := range refs {
					if r.ID == id {
						m.RequiredDoc, m.RequiresValidity = r.RequiredDoc, r.RequiresValidity
					}
				}
			}
			// Mengganti objek pajak melepas Sertifikat Khususnya (lihat
			// fixMappingRef), kecuali sertifikatnya ikut diajukan.
			m.ProvisionDoc, m.ProvisionValidity = "", false
		}
		if x, ok := usul[fmt.Sprintf("mapping.%d.special_provision_id", m.ID)]; ok {
			m.ProvisionDoc, m.ProvisionValidity = "", false
			if id, err := strconv.Atoi(strings.TrimSpace(x)); err == nil {
				for _, sp := range provs {
					if sp.ID == id {
						m.ProvisionDoc, m.ProvisionValidity = sp.RequiredDoc, sp.RequiresValidity
					}
				}
			}
		}
		after.Mappings[i] = m
	}

	// Rekening baru mendapat id negatif sementara: RequiredDocSlots
	// membedakan rekening lewat id-nya, dan id asli selalu positif.
	after.BankAccounts = append([]model.BankAccount{}, v.BankAccounts...)
	baru := map[int]string{}
	for i, row := range newBankRows(usul) {
		id := -(i + 1)
		baru[id] = row
		after.BankAccounts = append(after.BankAccounts, model.BankAccount{
			ID:        id,
			BankGroup: usul[row+".bank_group"],
			AccountNo: usul[row+".bank_account_number"],
		})
	}
	berubah := map[int]bool{}
	for i, b := range v.BankAccounts {
		for _, col := range bankChangeCols {
			key := fmt.Sprintf("bank.%d.%s", b.ID, col)
			if x, ok := usul[key]; ok && strings.TrimSpace(x) != "" {
				berubah[b.ID] = true
				// Labelnya memakai nomor yang baru — itulah rekening yang
				// buku tabungannya diminta.
				after.BankAccounts[i].AccountNo = nilai(fmt.Sprintf("bank.%d.bank_account_number", b.ID), b.AccountNo)
				after.BankAccounts[i].BankGroup = nilai(fmt.Sprintf("bank.%d.bank_group", b.ID), b.BankGroup)
			}
		}
	}

	// Kunci usulan yang mengubah data penentu slot dokumen vendor.
	penentu := []string{}
	for k := range usul {
		if k == "vendor.country" || k == "vendor.record_type" || k == "vendor.vendor_tax_category" ||
			k == "vendor.pkp_status" || strings.HasPrefix(k, "mapping.") {
			penentu = append(penentu, k)
		}
	}
	sort.Strings(penentu)

	sebelum := map[string]bool{}
	for _, s := range RequiredDocSlots(v) {
		if s.BankAccountID == nil && !s.Optional {
			sebelum[strings.ToLower(s.DocType)] = true
		}
	}

	out := []DocNeed{}
	for _, s := range RequiredDocSlots(&after) {
		switch {
		case s.Optional:
			// Slot opsional (surat pernyataan bank) tidak pernah menahan
			// perubahan; berkasnya boleh ikut, tetapi tidak dituntut.
			continue

		case s.BankAccountID == nil:
			if sebelum[strings.ToLower(s.DocType)] {
				continue
			}
			d := findDoc(v, s.DocType, nil)
			if d != nil && strings.TrimSpace(d.StoredName) != "" {
				continue
			}
			n := DocNeed{DocType: s.DocType, Because: penentu,
				ValidFromRequired: s.ValidFromRequired, ValidToRequired: s.ValidToRequired}
			if d != nil {
				n.ReplaceDocID = d.ID
			}
			out = append(out, n)

		case *s.BankAccountID < 0:
			out = append(out, DocNeed{DocType: s.DocType, Owner: baru[*s.BankAccountID], BankLabel: s.BankLabel,
				Because: []string{baru[*s.BankAccountID]}})

		case berubah[*s.BankAccountID]:
			n := DocNeed{DocType: s.DocType, Owner: fmt.Sprintf("bank.%d", *s.BankAccountID), BankLabel: s.BankLabel,
				Because: bankChangeKeys(usul, *s.BankAccountID)}
			if d := findDoc(v, s.DocType, s.BankAccountID); d != nil {
				n.ReplaceDocID = d.ID
			}
			out = append(out, n)
		}
	}

	// Status PKP berganti: dokumen yang membuktikan status BARU wajib diunggah
	// — juga bila berkas berjenis itu pernah ada (mis. SPPKP lama dari masa
	// sebelum supplier dicabut status PKP-nya). Berkas lama itu membuktikan
	// keadaan dulu, bukan keadaan yang sedang diajukan.
	if x, ok := usul["vendor.pkp_status"]; ok && strings.TrimSpace(x) != strings.TrimSpace(v.PkpStatus) {
		for _, s := range RequiredDocSlots(&after) {
			if s.BankAccountID != nil || (s.DocType != DocSPPKP && s.DocType != DocNonPKP) {
				continue
			}
			ada := false
			for _, n := range out {
				if strings.EqualFold(n.DocType, s.DocType) && n.Owner == "" {
					ada = true
				}
			}
			if d := findDoc(v, s.DocType, nil); !ada && d != nil {
				out = append(out, DocNeed{DocType: s.DocType, ReplaceDocID: d.ID,
					Because: []string{"vendor.pkp_status"}})
			}
		}
	}

	// Kartu NPWP: hanya bila kartunya sudah ada dan isinya memang berganti.
	// Vendor yang belum punya kartu NPWP sudah ditangani slot wajib di atas.
	if d := findDoc(v, "NPWP", nil); d != nil {
		sebab := []string{}
		for _, k := range npwpCardCols {
			if x, ok := usul[k]; ok && strings.TrimSpace(x) != "" &&
				strings.TrimSpace(x) != strings.TrimSpace(npwpCardValue(v, k)) {
				sebab = append(sebab, k)
			}
		}
		if len(sebab) > 0 {
			ada := false
			for i := range out {
				if out[i].ReplaceDocID == d.ID {
					out[i].Because = append(out[i].Because, sebab...)
					ada = true
				}
			}
			if !ada {
				out = append(out, DocNeed{DocType: d.DocType, ReplaceDocID: d.ID, Because: sebab})
			}
		}
	}
	return out
}

// bankChangeKeys = kolom rekening bankID dalam usulan yang membuat buku
// rekeningnya harus diganti.
func bankChangeKeys(usul map[string]string, bankID int) []string {
	out := []string{}
	for _, col := range bankChangeCols {
		key := fmt.Sprintf("bank.%d.%s", bankID, col)
		if x, ok := usul[key]; ok && strings.TrimSpace(x) != "" {
			out = append(out, key)
		}
	}
	return out
}

// TouchesTaxObjects menjawab apakah usulan memilih objek pajak atau
// Sertifikat Khusus lain — hanya saat itu daftar referensinya perlu dibaca.
func TouchesTaxObjects(usul map[string]string) bool {
	for k := range usul {
		if strings.HasSuffix(k, ".pph_reference_id") || strings.HasSuffix(k, ".special_provision_id") {
			return true
		}
	}
	return false
}

// newBankRows = key baris rekening baru dalam usulan (bank.baru1, ...), urut.
func newBankRows(usul map[string]string) []string {
	ada := map[string]bool{}
	for k := range usul {
		if IsNewRowKey(k) && strings.HasPrefix(k, "bank.") {
			ada[k[:strings.LastIndex(k, ".")]] = true
		}
	}
	out := make([]string, 0, len(ada))
	for k := range ada {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

// findDoc mencari baris dokumen berjenis docType milik vendor (bank nil) atau
// milik satu rekening.
//
// Dokumen rekening yang BELUM terikat ke rekening mana pun (data lama, hasil
// impor) dianggap milik rekening itu bila vendornya hanya punya satu rekening
// — tidak ada rekening lain yang mungkin memilikinya. Tanpa ini, mengganti
// bank grup menambah buku rekening kedua di samping yang lama, dan Treasury
// memeriksa dua berkas untuk satu rekening, salah satunya sudah tidak berlaku.
// Dengan lebih dari satu rekening pemiliknya tidak bisa dipastikan, jadi
// berkas lama tidak disentuh.
func findDoc(v *model.Vendor, docType string, bank *int) *model.VendorDocument {
	var lepas *model.VendorDocument
	for i := range v.Documents {
		d := &v.Documents[i]
		if !strings.EqualFold(strings.TrimSpace(d.DocType), strings.TrimSpace(docType)) {
			continue
		}
		if bank == nil || (d.BankAccountID != nil && *d.BankAccountID == *bank) {
			return d
		}
		if d.BankAccountID == nil && lepas == nil {
			lepas = d
		}
	}
	if lepas != nil && len(v.BankAccounts) == 1 && v.BankAccounts[0].ID == *bank {
		return lepas
	}
	return nil
}

// docNeedsOf membaca referensi seperlunya lalu menghitung kebutuhannya.
func docNeedsOf(v *model.Vendor, usul map[string]string) ([]DocNeed, error) {
	var refs []model.PphReference
	var provs []model.SpecialProvision
	if TouchesTaxObjects(usul) {
		var err error
		if refs, err = PphReferences(false); err != nil {
			return nil, errors.New("Gagal membaca daftar objek pajak")
		}
		if provs, err = SpecialProvisions(false); err != nil {
			return nil, errors.New("Gagal membaca daftar Sertifikat Khusus")
		}
	}
	return DocNeedsForChange(v, usul, refs, provs), nil
}

// PreviewDocNeeds menjawab "dokumen apa yang wajib ikut bila usulan ini
// diajukan" tanpa menyimpan apa pun. Isinya = key perbaikan → nilai baru.
func PreviewDocNeeds(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	var in struct {
		Fields map[string]string `json:"fields"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		httpx.BadRequest(c, "Data tidak valid: "+err.Error())
		return
	}
	v := loadOwned(c, id)
	if v == nil {
		return
	}
	usul := map[string]string{}
	for k, x := range in.Fields {
		if !strings.HasPrefix(k, "document.") && strings.TrimSpace(x) != "" {
			usul[k] = strings.TrimSpace(x)
		}
	}
	needs, err := docNeedsOf(v, usul)
	if err != nil {
		httpx.Internal(c, "vendor.PreviewDocNeeds", err)
		return
	}
	c.JSON(http.StatusOK, needs)
}
