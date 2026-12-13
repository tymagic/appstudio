package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	_ "github.com/go-sql-driver/mysql"
	cos "github.com/tencentyun/cos-go-sdk-v5"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strings"
	"time"
)

type Storage interface {
	Put(context.Context, string, []byte, string) error
	Get(context.Context, string) ([]byte, error)
}
type Bucket struct{ client *cos.Client }

func bucket(name string) Bucket {
	u, e := url.Parse(env(name))
	if e != nil || u.Scheme != "https" || u.Host == "" {
		panic(name)
	}
	return Bucket{cos.NewClient(&cos.BaseURL{BucketURL: u}, &http.Client{Timeout: 10 * time.Second, Transport: &cos.AuthorizationTransport{SecretID: env("TENCENTCLOUD_SECRET_ID"), SecretKey: env("TENCENTCLOUD_SECRET_KEY"), SessionToken: os.Getenv("TENCENTCLOUD_SESSION_TOKEN")}})}
}
func (b Bucket) Put(c context.Context, k string, v []byte, mime string) error {
	_, e := b.client.Object.Put(c, k, bytes.NewReader(v), &cos.ObjectPutOptions{ObjectPutHeaderOptions: &cos.ObjectPutHeaderOptions{ContentType: mime}})
	return e
}
func (b Bucket) Get(c context.Context, k string) ([]byte, error) {
	r, e := b.client.Object.Get(c, k, nil)
	if e != nil {
		return nil, e
	}
	defer r.Body.Close()
	return io.ReadAll(io.LimitReader(r.Body, 2000000))
}
func env(k string) string {
	v := os.Getenv(k)
	if v == "" {
		panic(k + " missing")
	}
	return v
}
func id() string {
	var b [24]byte
	if _, e := rand.Read(b[:]); e != nil {
		panic(e)
	}
	return hex.EncodeToString(b[:])
}
func hash(b []byte) string { return fmt.Sprintf("%x", sha256.Sum256(b)) }

var valid = regexp.MustCompile("^[0-9a-f]{48}$")

type API struct {
	db                 *sql.DB
	private, sites     Storage
	origin, cdn, token string
}
type Input struct {
	ID, Prompt, Key, Lease, Phase, HTML, Parent string
	Files                                       map[string]string
	Tokens                                      int
}

func send(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(v)
}
func fail(w http.ResponseWriter, status int) { http.Error(w, http.StatusText(status), status) }
func (a API) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	c := r.Context()
	w.Header().Set("Cache-Control", "no-store")
	trace := id()
	w.Header().Set("X-Trace-ID", trace)
	defer func(start time.Time) {
		log.Printf("trace=%s path=%q ms=%d", trace, r.URL.Path, time.Since(start).Milliseconds())
	}(time.Now())
	if r.Method != "POST" || r.Header.Get("Content-Type") != "application/json" {
		fail(w, 405)
		return
	}
	var b Input
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 2000000)).Decode(&b) != nil {
		fail(w, 400)
		return
	}
	if strings.HasPrefix(r.URL.Path, "/internal/") {
		if len(a.token) < 32 || subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+a.token)) != 1 {
			fail(w, 403)
			return
		}
		a.worker(c, w, r.URL.Path, b)
		return
	}
	if r.Header.Get("Origin") != a.origin {
		fail(w, 403)
		return
	}
	cookie, e := r.Cookie("__Host-studio")
	if e != nil || !valid.MatchString(cookie.Value) {
		if r.URL.Path != "/api/session" {
			fail(w, 401)
			return
		}
		cookie = &http.Cookie{Name: "__Host-studio", Value: id(), HttpOnly: true, Secure: true, Path: "/", SameSite: http.SameSiteStrictMode, MaxAge: 2592000}
		http.SetCookie(w, cookie)
	}
	owner := hash([]byte(cookie.Value))
	if r.URL.Path == "/api/session" {
		send(w, true)
		return
	}
	if r.URL.Path == "/api/create" {
		if len(strings.TrimSpace(b.Prompt)) == 0 || len([]rune(b.Prompt)) > 1200 || !valid.MatchString(b.Key) {
			fail(w, 400)
			return
		}
		if b.Parent != "" {
			var state string
			if a.db.QueryRowContext(c, "SELECT phase FROM jobs WHERE id=? AND owner=?", b.Parent, owner).Scan(&state) != nil || state != "ready" {
				fail(w, 409)
				return
			}
		}
		tx, e := a.db.BeginTx(c, nil)
		if e != nil {
			fail(w, 503)
			return
		}
		defer tx.Rollback()
		// A single row per UTC day serializes budget reservation and idempotency.
		if _, e = tx.ExecContext(c, "INSERT IGNORE INTO budgets(day,used) VALUES(UTC_DATE(),0)"); e != nil {
			fail(w, 503)
			return
		}
		var used int
		if tx.QueryRowContext(c, "SELECT used FROM budgets WHERE day=UTC_DATE() FOR UPDATE").Scan(&used) != nil {
			fail(w, 503)
			return
		}
		var old, prior, base string
		err := tx.QueryRowContext(c, "SELECT id,prompt,parent FROM jobs WHERE owner=? AND request_key=?", owner, b.Key).Scan(&old, &prior, &base)
		if err == nil {
			if prior != b.Prompt || base != b.Parent {
				fail(w, 409)
				return
			}
			send(w, map[string]string{"id": old})
			return
		}
		if err != sql.ErrNoRows {
			fail(w, 503)
			return
		}
		if used >= 10 {
			fail(w, 429)
			return
		}
		key := id()
		_, e = tx.ExecContext(c, "INSERT INTO jobs(id,owner,request_key,prompt,parent,phase) VALUES(?,?,?,?,?,'queued')", key, owner, b.Key, b.Prompt, b.Parent)
		if e != nil {
			fail(w, 503)
			return
		}
		if _, e = tx.ExecContext(c, "UPDATE budgets SET used=used+1 WHERE day=UTC_DATE()"); e != nil || tx.Commit() != nil {
			fail(w, 503)
			return
		}
		send(w, map[string]string{"id": key})
		return
	}
	var phase, ref string
	if !valid.MatchString(b.ID) || a.db.QueryRowContext(c, "SELECT phase,artifact FROM jobs WHERE owner=? AND id=?", owner, b.ID).Scan(&phase, &ref) != nil {
		fail(w, 404)
		return
	}
	data := map[string]any{"phase": phase}
	if r.URL.Path != "/api/get" && r.URL.Path != "/api/publish" {
		fail(w, 404)
		return
	}
	if phase == "ready" {
		raw, e := a.private.Get(c, ref)
		var out Input
		if e != nil || ref != "objects/"+hash(raw) || json.Unmarshal(raw, &out) != nil {
			fail(w, 502)
			return
		}
		if r.URL.Path == "/api/publish" {
			key := "apps/" + b.ID + "/" + hash([]byte(out.HTML)) + ".html"
			if a.sites.Put(c, key, []byte(out.HTML), "text/html; charset=utf-8") != nil {
				fail(w, 502)
				return
			}
			data["url"] = a.cdn + "/" + key
		} else {
			data["html"] = out.HTML
			data["files"] = out.Files
		}
	} else if r.URL.Path == "/api/publish" {
		fail(w, 409)
		return
	}
	send(w, data)
}

// Workers never receive database or bucket credentials. A lease fences late results.
func (a API) worker(c context.Context, w http.ResponseWriter, path string, b Input) {
	if path == "/internal/claim" {
		tx, e := a.db.BeginTx(c, nil)
		if e != nil {
			fail(w, 503)
			return
		}
		defer tx.Rollback()
		var job Input
		_, e = tx.ExecContext(c, "UPDATE jobs SET phase='expired' WHERE phase='running' AND deadline<NOW()")
		if e != nil {
			fail(w, 503)
			return
		}
		err := tx.QueryRowContext(c, "SELECT id,prompt,parent FROM jobs WHERE phase='queued' ORDER BY created LIMIT 1 FOR UPDATE SKIP LOCKED").Scan(&job.ID, &job.Prompt, &job.Parent)
		if err == sql.ErrNoRows {
			if tx.Commit() != nil {
				fail(w, 503)
				return
			}
			send(w, nil)
			return
		}
		if err != nil {
			fail(w, 503)
			return
		}
		if job.Parent != "" {
			var ref string
			if tx.QueryRowContext(c, "SELECT artifact FROM jobs WHERE id=? AND phase='ready'", job.Parent).Scan(&ref) != nil {
				fail(w, 409)
				return
			}
			raw, e := a.private.Get(c, ref)
			var original Input
			if e != nil || ref != "objects/"+hash(raw) || json.Unmarshal(raw, &original) != nil {
				fail(w, 502)
				return
			}
			job.Files = original.Files
		}
		job.Lease = id()
		_, e = tx.ExecContext(c, "UPDATE jobs SET phase='running', lease=?,deadline=DATE_ADD(NOW(),INTERVAL 12 MINUTE) WHERE id=?", job.Lease, job.ID)
		if e != nil || tx.Commit() != nil {
			fail(w, 503)
			return
		}
		send(w, job)
		return
	}
	if path != "/internal/finish" || !valid.MatchString(b.ID) || !valid.MatchString(b.Lease) || (b.Phase != "ready" && b.Phase != "failed") {
		fail(w, 400)
		return
	}
	var n int
	if a.db.QueryRowContext(c, "SELECT COUNT(*) FROM jobs WHERE id=? AND phase='running' AND lease=? AND deadline>=NOW()", b.ID, b.Lease).Scan(&n) != nil || n != 1 {
		fail(w, 409)
		return
	}
	ref := ""
	if b.Phase == "ready" {
		if b.Files["App.tsx"] == "" || b.Files["style.css"] == "" || !strings.HasPrefix(b.HTML, "<!doctype html>") {
			fail(w, 422)
			return
		}
		raw, e := json.Marshal(Input{HTML: b.HTML, Files: b.Files})
		if e != nil || len(raw) > 1900000 {
			fail(w, 413)
			return
		}
		ref = "objects/" + hash(raw)
		if a.private.Put(c, ref, raw, "application/json") != nil {
			fail(w, 502)
			return
		}
	}
	r, e := a.db.ExecContext(c, "UPDATE jobs SET phase=?,artifact=?,tokens=?,lease='' WHERE id=? AND lease=? AND phase='running' AND deadline>=NOW()", b.Phase, ref, b.Tokens, b.ID, b.Lease)
	if e != nil {
		fail(w, 503)
		return
	}
	if n, _ := r.RowsAffected(); n != 1 {
		fail(w, 409)
		return
	}
	send(w, true)
}
func main() {
	db, e := sql.Open("mysql", env("MYSQL_DSN"))
	if e != nil {
		panic("database configuration")
	}
	db.SetMaxOpenConns(4)
	db.SetConnMaxLifetime(3 * time.Minute)
	api := API{db, bucket("PRIVATE_BUCKET_URL"), bucket("SITE_BUCKET_URL"), env("STUDIO_ORIGIN"), env("EDGE_ORIGIN"), env("WORKER_TOKEN")}
	if !strings.HasPrefix(api.cdn, "https://") || api.cdn == api.origin || len(api.token) < 32 {
		panic("origin or worker token")
	}
	srv := http.Server{Addr: ":9000", Handler: api, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 20 * time.Second, WriteTimeout: 35 * time.Second}
	log.Fatal(srv.ListenAndServe())
}
