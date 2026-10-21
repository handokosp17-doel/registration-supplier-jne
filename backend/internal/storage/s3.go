package storage

// Klien S3 minimal: bucket, put, head, delete, get, dan presigned GET — cukup
// untuk SeaweedFS, MinIO, S3, maupun R2. Alamatnya path-style (endpoint/bucket/key), yang
// dikenali semua implementasi S3-compatible tanpa DNS wildcard.
//
// Tanda tangannya AWS Signature Version 4:
// https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-authenticating-requests.html

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"backend/internal/config"
)

const (
	sigAlgorithm    = "AWS4-HMAC-SHA256"
	unsignedPayload = "UNSIGNED-PAYLOAD"
	amzDateFormat   = "20060102T150405Z"
)

type s3Store struct {
	endpoint *url.URL // dipakai backend
	public   *url.URL // dipakai peramban untuk signed URL; nil = diproksi
	region   string
	bucket   string
	access   string
	secret   string
	ttl      time.Duration
	client   *http.Client
	// virtual = alamat bergaya bucket.endpoint/key (virtual-hosted), dipakai
	// Railway Buckets & S3 modern. false = endpoint/bucket/key (path-style),
	// dipakai SeaweedFS, MinIO, Garage.
	virtual bool
}

func newS3(st config.Storage) (*s3Store, error) {
	if st.AccessKey == "" || st.SecretKey == "" {
		return nil, errors.New("S3_ACCESS_KEY dan S3_SECRET_KEY wajib diisi untuk STORAGE_DRIVER=s3")
	}
	if st.Bucket == "" {
		return nil, errors.New("S3_BUCKET wajib diisi untuk STORAGE_DRIVER=s3")
	}
	ep, err := parseEndpoint(st.Endpoint)
	if err != nil {
		return nil, fmt.Errorf("S3_ENDPOINT: %w", err)
	}
	s := &s3Store{
		endpoint: ep,
		region:   st.Region,
		bucket:   st.Bucket,
		access:   st.AccessKey,
		secret:   st.SecretKey,
		ttl:      st.URLTTL,
		client:   &http.Client{Timeout: 60 * time.Second},
		virtual:  st.URLStyle == "virtual",
	}
	if st.PublicEndpoint != "" {
		if s.public, err = parseEndpoint(st.PublicEndpoint); err != nil {
			return nil, fmt.Errorf("S3_PUBLIC_ENDPOINT: %w", err)
		}
	}
	return s, nil
}

func parseEndpoint(raw string) (*url.URL, error) {
	u, err := url.Parse(strings.TrimRight(strings.TrimSpace(raw), "/"))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return nil, fmt.Errorf("%q bukan alamat http(s) yang sah", raw)
	}
	return u, nil
}

// objectURL = endpoint/bucket[/key] (path-style), atau
// bucket.endpoint/[key] (virtual-hosted) bila S3_URL_STYLE=virtual.
func (s *s3Store) objectURL(base *url.URL, key string) *url.URL {
	u := *base
	if s.virtual {
		u.Host = s.bucket + "." + base.Host
		u.Path = strings.TrimRight(base.Path, "/") + "/" + key
	} else {
		u.Path = strings.TrimRight(base.Path, "/") + "/" + s.bucket
		if key != "" {
			u.Path += "/" + key
		}
	}
	u.RawPath = ""
	u.RawQuery = ""
	return &u
}

// do mengirim satu permintaan bertanda tangan dengan payload di body.
func (s *s3Store) do(method, key string, body []byte, contentType string) (*http.Response, error) {
	u := s.objectURL(s.endpoint, key)
	req, err := http.NewRequest(method, u.String(), bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	if body == nil {
		req.Body = http.NoBody
	}
	req.ContentLength = int64(len(body))
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}

	now := time.Now().UTC()
	sum := sha256.Sum256(body)
	payloadHash := hex.EncodeToString(sum[:])
	req.Header.Set("x-amz-date", now.Format(amzDateFormat))
	req.Header.Set("x-amz-content-sha256", payloadHash)

	signed := []string{"host", "x-amz-content-sha256", "x-amz-date"}
	headerVal := map[string]string{
		"host":                 u.Host,
		"x-amz-content-sha256": payloadHash,
		"x-amz-date":           now.Format(amzDateFormat),
	}
	var canonHeaders strings.Builder
	for _, h := range signed {
		canonHeaders.WriteString(h + ":" + headerVal[h] + "\n")
	}
	canonical := strings.Join([]string{
		method,
		canonicalPath(u),
		"",
		canonHeaders.String(),
		strings.Join(signed, ";"),
		payloadHash,
	}, "\n")

	scope, sig := s.sign(now, canonical)
	req.Header.Set("Authorization", fmt.Sprintf("%s Credential=%s/%s, SignedHeaders=%s, Signature=%s",
		sigAlgorithm, s.access, scope, strings.Join(signed, ";"), sig))
	return s.client.Do(req)
}

// sign menghasilkan cakupan kredensial dan tanda tangan untuk canonical request.
func (s *s3Store) sign(t time.Time, canonical string) (scope, signature string) {
	date := t.Format("20060102")
	scope = date + "/" + s.region + "/s3/aws4_request"
	h := sha256.Sum256([]byte(canonical))
	toSign := strings.Join([]string{sigAlgorithm, t.Format(amzDateFormat), scope, hex.EncodeToString(h[:])}, "\n")

	k := hmacSHA256([]byte("AWS4"+s.secret), date)
	k = hmacSHA256(k, s.region)
	k = hmacSHA256(k, "s3")
	k = hmacSHA256(k, "aws4_request")
	return scope, hex.EncodeToString(hmacSHA256(k, toSign))
}

func hmacSHA256(key []byte, data string) []byte {
	m := hmac.New(sha256.New, key)
	m.Write([]byte(data))
	return m.Sum(nil)
}

// canonicalPath meng-encode tiap segmen path, garis miringnya dibiarkan.
func canonicalPath(u *url.URL) string {
	segs := strings.Split(u.Path, "/")
	for i, p := range segs {
		segs[i] = uriEncode(p)
	}
	return strings.Join(segs, "/")
}

// uriEncode = aturan encode SigV4: hanya A-Z a-z 0-9 - _ . ~ yang dibiarkan.
func uriEncode(s string) string {
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		c := s[i]
		if (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') ||
			c == '-' || c == '_' || c == '.' || c == '~' {
			b.WriteByte(c)
		} else {
			fmt.Fprintf(&b, "%%%02X", c)
		}
	}
	return b.String()
}

func drain(resp *http.Response) string {
	defer resp.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(resp.Body, 2048))
	return strings.TrimSpace(string(b))
}

// ensureBucket membuat bucket bila belum ada.
func (s *s3Store) ensureBucket() error {
	resp, err := s.do(http.MethodHead, "", nil, "")
	if err != nil {
		return err
	}
	drain(resp)
	switch resp.StatusCode {
	case http.StatusOK:
		return nil
	case http.StatusNotFound:
		resp, err = s.do(http.MethodPut, "", nil, "")
		if err != nil {
			return err
		}
		msg := drain(resp)
		if resp.StatusCode/100 != 2 {
			return fmt.Errorf("membuat bucket: HTTP %d %s", resp.StatusCode, msg)
		}
		return nil
	default:
		return fmt.Errorf("HTTP %d (periksa S3_ACCESS_KEY/S3_SECRET_KEY/S3_REGION)", resp.StatusCode)
	}
}

func (s *s3Store) Put(name string, data []byte, contentType string) error {
	resp, err := s.do(http.MethodPut, name, data, contentType)
	if err != nil {
		return err
	}
	msg := drain(resp)
	if resp.StatusCode/100 != 2 {
		return fmt.Errorf("unggah %q: HTTP %d %s", name, resp.StatusCode, msg)
	}
	return nil
}

func (s *s3Store) Exists(name string) (bool, error) {
	resp, err := s.do(http.MethodHead, name, nil, "")
	if err != nil {
		return false, err
	}
	drain(resp)
	switch resp.StatusCode {
	case http.StatusOK:
		return true, nil
	case http.StatusNotFound:
		return false, nil
	}
	return false, fmt.Errorf("HTTP %d", resp.StatusCode)
}

func (s *s3Store) Remove(name string) error {
	resp, err := s.do(http.MethodDelete, name, nil, "")
	if err != nil {
		return err
	}
	msg := drain(resp)
	if resp.StatusCode/100 != 2 && resp.StatusCode != http.StatusNotFound {
		return fmt.Errorf("hapus %q: HTTP %d %s", name, resp.StatusCode, msg)
	}
	return nil
}

// Serve: dengan S3_PUBLIC_ENDPOINT, peramban dialihkan ke signed URL yang
// kedaluwarsa sendiri; tanpa itu, backend mengambil berkasnya dan meneruskan.
//
// Hak aksesnya tetap diperiksa backend SEBELUM Serve dipanggil. Signed URL
// hanya menggantikan cara berkasnya dikirim, bukan siapa yang boleh membukanya.
func (s *s3Store) Serve(c *gin.Context, name string) {
	if s.public != nil {
		ok, err := s.Exists(name)
		if err != nil {
			c.JSON(http.StatusBadGateway, gin.H{"error": "Penyimpanan berkas sedang tidak dapat dihubungi"})
			return
		}
		if !ok {
			c.JSON(http.StatusNotFound, gin.H{"error": "Berkas tidak ditemukan"})
			return
		}
		c.Header("Cache-Control", "no-store")
		c.Redirect(http.StatusFound, s.presignGet(name, time.Now().UTC()))
		return
	}

	resp, err := s.do(http.MethodGet, name, nil, "")
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": "Penyimpanan berkas sedang tidak dapat dihubungi"})
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNotFound {
		c.JSON(http.StatusNotFound, gin.H{"error": "Berkas tidak ditemukan"})
		return
	}
	if resp.StatusCode != http.StatusOK {
		c.JSON(http.StatusBadGateway, gin.H{"error": "Berkas tidak bisa diambil dari penyimpanan"})
		return
	}
	c.DataFromReader(http.StatusOK, resp.ContentLength, ContentTypeOf(name), resp.Body,
		map[string]string{"Content-Disposition": `inline; filename="` + name + `"`})
}

// presignGet membuat URL GET bertanda tangan untuk alamat publik.
func (s *s3Store) presignGet(name string, now time.Time) string {
	u := s.objectURL(s.public, name)
	date := now.Format("20060102")
	scope := date + "/" + s.region + "/s3/aws4_request"

	q := map[string]string{
		"X-Amz-Algorithm":              sigAlgorithm,
		"X-Amz-Credential":             s.access + "/" + scope,
		"X-Amz-Date":                   now.Format(amzDateFormat),
		"X-Amz-Expires":                strconv.Itoa(int(s.ttl.Seconds())),
		"X-Amz-SignedHeaders":          "host",
		"response-content-type":        ContentTypeOf(name),
		"response-content-disposition": `inline; filename="` + name + `"`,
	}
	keys := make([]string, 0, len(q))
	for k := range q {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	parts := make([]string, 0, len(keys))
	for _, k := range keys {
		parts = append(parts, uriEncode(k)+"="+uriEncode(q[k]))
	}
	query := strings.Join(parts, "&")

	canonical := strings.Join([]string{
		http.MethodGet,
		canonicalPath(u),
		query,
		"host:" + u.Host + "\n",
		"host",
		unsignedPayload,
	}, "\n")
	_, sig := s.sign(now, canonical)

	u.RawQuery = query + "&X-Amz-Signature=" + sig
	return u.String()
}
