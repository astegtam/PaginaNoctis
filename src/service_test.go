package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func call(t *testing.T, server, route, body string, want int) []byte {
	t.Helper()
	var request *http.Request
	var err error
	if body == "" {
		request, err = http.NewRequest("GET", server+"api/"+route, nil)
	} else {
		request, err = http.NewRequest("POST", server+"api/"+route, strings.NewReader(body))
	}
	if err != nil {
		t.Fatal(err)
	}
	client := http.Client{Timeout: 10 * time.Second}
	response, err := client.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	b, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatal(err)
	}
	if response.StatusCode != want {
		t.Fatalf("%s: got %d expected %d %.100s", route, response.StatusCode, want, b)
	}
	return b
}
func fixture(t *testing.T, dir string) string {
	t.Helper()
	srv, address, e := launch(dir, false)
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() { stop(srv) })
	return address
}
func TestFocusAndRestore(t *testing.T) {
	dir := t.TempDir()
	u := fixture(t, dir)
	call(t, u, "focus", `{"task":{"id":"a","name":"Reading","created":123}}`, 200)
	call(t, u, "focus", `{"durations":{"work":1200,"rest":240}}`, 200)
	call(t, u, "focus", `{"goal":45,"goalDay":"2026-01-02"}`, 200)
	for _, end := range []int64{80000, 150000, 70000} {
		call(t, u, "focus", fmt.Sprintf(`{"session":{"id":"b","source":"timer","task":"a","start":1000,"end":%d}}`, end), 200)
	}
	call(t, u, "focus", `{"revision":0,"rank":{"simple":1,"ghoul":0,"notices":[]}}`, 409)
	call(t, u, "focus", `{"revision":5,"rank":{"simple":1,"ghoul":0,"notices":[]}}`, 200)
	call(t, u, "focus", `{"session":{"id":"c","source":"timer","start":2000,"end":1}}`, 400)
	call(t, u, "focus", `{"durations":{"work":0,"rest":100000}}`, 400)
	call(t, u, "organizer", `{"revision":0,"decks":[{"id":"d","name":"Practice"}],"cards":[{"id":"c","deck":"d","front":"Sample","due":"2026-01-01","level":0}],"habits":[],"dueReviews":{"2026-01-01":{"c":true}}}`, 200)
	call(t, u, "organizer", `{"revision":0,"decks":[],"cards":[],"habits":[]}`, 409)
	call(t, u, "upload?name=example.txt", "Sample text for a round trip.", 200)
	call(t, u, "patch", `{"settings":{"theme":"ghoul","locale":"en","captionFont":22,"captionTransparency":34,"captionMode":"auto"}}`, 200)
	original := call(t, u, "focus", "", 200)
	var f Focus
	if json.Unmarshal(original, &f) != nil || f.Sessions["b"].End != 150000 || len(f.Sessions) != 1 || f.Tasks["a"].Name != "Reading" || f.Goal != 45 || f.Durations.Work != 1200 || f.Revision != 6 {
		t.Fatalf("focus %s", original)
	}
	backup := call(t, u, "backup", "", 200)
	v := fixture(t, t.TempDir())
	call(t, v, "backup", string(backup), 200)
	if !bytes.Equal(call(t, v, "focus", "", 200), original) {
		t.Fatal("restore lost focus")
	}
	if !bytes.Contains(call(t, v, "organizer", "", 200), []byte("dueReviews")) {
		t.Fatal("restore lost review credit")
	}
	state := call(t, v, "state", "", 200)
	for _, s := range []string{"example", "ghoul", "captionFont", "captionTransparency"} {
		if !bytes.Contains(state, []byte(s)) {
			t.Fatal("restore lost " + s)
		}
	}
	call(t, v, "backup", "damaged", 400)
	if !bytes.Equal(call(t, v, "focus", "", 200), original) {
		t.Fatal("failed restore changed data")
	}
}
func TestHistory(t *testing.T) {
	dir := t.TempDir()
	u := fixture(t, dir)
	call(t, u, "captions?retention", `{"minutes":5}`, 200)
	call(t, u, "captions?retention", `{"minutes":-5}`, 400)
	call(t, u, "captions", `{"text":"x","target":"none","source":"auto"}`, 400)
	data := call(t, u, "captions", `{"text":"One.","source":"en","target":"tr"}`, 200)
	var cue Cue
	if json.Unmarshal(data, &cue) != nil || cue.Time == 0 {
		t.Fatal("missing timestamp")
	}
	cue.Translation = "Bir."
	data, _ = json.Marshal(cue)
	call(t, u, "captions?translation=1", string(data), 200)
	if !bytes.Contains(call(t, u, "captions", "", 200), []byte("Bir.")) {
		t.Fatal("translation lost")
	}
	for i := 0; i < 50; i++ {
		call(t, u, "captions", `{"text":"Example","source":"auto","target":"es"}`, 200)
	}
	var page struct {
		Rows   []Cue
		Before int64
	}
	json.Unmarshal(call(t, u, "captions", "", 200), &page)
	if len(page.Rows) != 50 || page.Before == 0 {
		t.Fatal("invalid page")
	}
	if !bytes.Contains(call(t, u, fmt.Sprintf("captions?before=%d", page.Before), "", 200), []byte("One.")) {
		t.Fatal("missing older cue")
	}
	if bytes.Contains(call(t, u, "backup", "", 200), []byte("caption-history")) {
		t.Fatal("backup leaked history")
	}
}
func TestExpiry(t *testing.T) {
	dir := t.TempDir()
	log := cueLog{minutes: 5, rows: []Cue{{Time: time.Now().Add(-6 * time.Minute).UnixMilli()}}}
	if err := log.prune(dir); err != nil || len(log.rows) > 0 {
		t.Fatal("expired cue survived")
	}
}
func TestPersistence(t *testing.T) {
	dir := t.TempDir()
	srv, u, e := launch(dir, false)
	if e != nil {
		t.Fatal(e)
	}
	call(t, u, "focus", `{"task":{"id":"x","name":"Study","created":123}}`, 200)
	call(t, u, "captions", `{"text":"Saved","target":"tr","source":"en"}`, 200)
	stop(srv)
	v := fixture(t, dir)
	if !bytes.Contains(call(t, v, "focus", "", 200), []byte("Study")) || !bytes.Contains(call(t, v, "captions", "", 200), []byte("Saved")) {
		t.Fatal("restart lost data")
	}
}
func TestLocalOnly(t *testing.T) {
	u := fixture(t, t.TempDir())
	for _, tc := range []struct {
		url, origin string
		status      int
	}{{u + "api/state", "https://example.invalid", 403}, {u[:strings.LastIndex(u[:len(u)-1], "/")] + "/api/state", "", 404}} {
		req, _ := http.NewRequest("GET", tc.url, nil)
		req.Header.Set("Origin", tc.origin)
		r, e := http.DefaultClient.Do(req)
		if e != nil {
			t.Fatal(e)
		}
		r.Body.Close()
		if r.StatusCode != tc.status {
			t.Fatalf("unexpected status %d", r.StatusCode)
		}
	}
	for _, v := range []string{"../library.json", "books/../x", "books/../../../other", "focus.json/extra", "C:/temp"} {
		if validDataPath(v) {
			t.Fatal("unsafe archive entry")
		}
	}
}
func TestLoginDataExcluded(t *testing.T) {
	for _, tree := range []string{"desktop", "web"} {
		filepath.WalkDir(tree, func(name string, e os.DirEntry, err error) error {
			if err != nil {
				t.Fatal(err)
			}
			switch strings.ToLower(filepath.Ext(name)) {
			case ".key", ".exe", ".env", ".pem", ".sqlite", ".db", ".epub", ".pdf", ".jsonl":
				t.Fatal("unexpected file " + name)
			}
			return nil
		})
	}
}

func TestCompressedWorkerAssets(t *testing.T) {
	base := fixture(t, t.TempDir())
	for asset, expected := range map[string]string{
		"vendor/pdf.worker.mjs":               "7912745906b930b72f7d3f6d6e6c4601b953c6ee9889a01ea6af0abe5981ab4e",
		"vendor/ocr/tesseract-core-lstm.wasm": "220e2e87551edccb85519796a170469f8ab2a8055216789e3b8b1ada18b7bc2b",
	} {
		r, err := http.Get(base + asset)
		if err != nil {
			t.Fatal(err)
		}
		hash := sha256.New()
		_, err = io.Copy(hash, r.Body)
		r.Body.Close()
		if err != nil || r.StatusCode != 200 || fmt.Sprintf("%x", hash.Sum(nil)) != expected {
			t.Fatal(asset, err)
		}
		mime := r.Header.Get("Content-Type")
		if !strings.HasPrefix(mime, "text/javascript") && mime != "application/wasm" {
			t.Fatal(mime)
		}
	}
}
