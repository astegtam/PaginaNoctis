package main

import (
	"archive/zip"
	"compress/gzip"
	"context"
	"crypto/rand"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"mime"
	"net"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"

	"time"
)

//go:embed web
var embedded embed.FS

type Server struct {
	captionMu sync.Mutex
	history   cueLog
	gate      sync.RWMutex
	dataRoot  string
	lib       *Library
	origin    string
	key       string
	native    bool
}

func runServer(lib *Library, native bool, dataRoot string) (*http.Server, string, error) {
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return nil, "", err
	}
	secret := make([]byte, 18)
	if _, err = rand.Read(secret); err != nil {
		listener.Close()
		return nil, "", err
	}
	key := "/" + hex.EncodeToString(secret) + "/"
	origin := "http://" + listener.Addr().String()
	app := &Server{dataRoot: dataRoot, lib: lib, key: key, origin: origin, native: native}
	sub, _ := fs.Sub(embedded, "web")
	mime.AddExtensionType(".wasm", "application/wasm")
	mime.AddExtensionType(".json", "application/json")
	mime.AddExtensionType(".mjs", "text/javascript; charset=utf-8")
	mux := http.NewServeMux()
	mux.Handle("/api/", http.HandlerFunc(app.api))
	// Keep the same URLs and content types for the two compressed worker assets.
	for _, name := range []string{"vendor/pdf.worker.mjs", "vendor/ocr/tesseract-core-lstm.wasm"} {
		mux.HandleFunc("GET /"+name, func(w http.ResponseWriter, r *http.Request) {
			f, err := sub.Open(name + ".gz")
			if err != nil {
				http.NotFound(w, r)
				return
			}
			defer f.Close()
			reader, err := gzip.NewReader(f)
			if err != nil {
				http.Error(w, "Invalid bundled asset", 500)
				return
			}
			defer reader.Close()
			w.Header().Set("Content-Type", mime.TypeByExtension(path.Ext(name)))
			if r.Method != "HEAD" {
				_, _ = io.Copy(w, reader)
			}
		})
	}
	mux.Handle("/", http.FileServer(http.FS(sub)))
	guarded := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != listener.Addr().String() || !strings.HasPrefix(r.URL.Path, key) {
			http.NotFound(w, r)
			return
		}
		if origin := r.Header.Get("Origin"); origin != "" && origin != app.origin {
			http.Error(w, "", 403)
			return
		}
		w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
		http.StripPrefix(strings.TrimSuffix(key, "/"), mux).ServeHTTP(w, r)
	})
	server := &http.Server{Handler: guarded, ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 30 * time.Second}
	done := make(chan struct{})
	server.RegisterOnShutdown(func() { close(done) })
	go func() {
		ticker := time.NewTicker(15 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-done:
				return
			case <-ticker.C:
				app.captionMu.Lock()
				if app.history.load(dataRoot) == nil {
					_ = app.history.prune(dataRoot)
				}
				app.captionMu.Unlock()
			}
		}
	}()
	go func() {
		if err := server.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Print(err)
		}
	}()
	return server, origin + key, nil
}
func jsonReply(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	_ = json.NewEncoder(w).Encode(v)
}
func fail(w http.ResponseWriter, err error) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(http.StatusBadRequest)
	jsonReply(w, map[string]string{"error": err.Error()})
}
func decode(w http.ResponseWriter, r *http.Request, v any) error {
	return json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(v)
}
func (s *Server) api(w http.ResponseWriter, r *http.Request) {
	route := strings.TrimPrefix(r.URL.Path, "/api/")
	if route == "backup" && (r.Method == "GET" || r.Method == "POST") {
		s.gate.Lock()
		defer s.gate.Unlock()
		var err error
		if r.Method == "GET" {
			err = s.backup(w, r)
		} else {
			err = s.restore(w, r)
		}
		if err != nil {
			fail(w, err)
		}
		return
	}
	s.gate.RLock()
	defer s.gate.RUnlock()
	l := s.lib
	if (route == "card-image" && r.Method == "POST") || (strings.HasPrefix(route, "card-image/") && r.Method == "GET") {
		s.cardImage(w, r, route)
		return
	}
	if r.Method == "POST" && strings.HasPrefix(route, "resolve-cover/") {
		s.resolveCover(w, r, strings.TrimPrefix(route, "resolve-cover/"))
		return
	}
	switch r.Method + " " + route {
	case "GET focus", "POST focus":
		s.focus(w, r)
	case "GET captions", "POST captions":
		s.captions(w, r)
	case "GET organizer", "POST organizer":
		s.organize(w, r)
	case "GET state":
		jsonReply(w, map[string]any{"state": l.snapshot(), "native": s.native})
	case "POST patch":
		var delta StatePatch
		if err := decode(w, r, &delta); err != nil {
			fail(w, err)
			return
		}
		if err := l.update(delta); err != nil {
			fail(w, err)
			return
		}
		jsonReply(w, true)
	case "POST folder":
		var p struct {
			Path   string
			Title  string
			Remove bool
		}
		if err := decode(w, r, &p); err != nil {
			fail(w, err)
			return
		}
		if p.Path == "" && s.native {
			selected, err := chooseFolder(p.Title)
			if err != nil {
				fail(w, err)
				return
			}
			if selected == "" {
				jsonReply(w, nil)
				return
			}
			p.Path = selected
		}
		if err := l.changeFolder(p.Path, !p.Remove); err != nil {
			fail(w, err)
			return
		}
		if !p.Remove {
			jsonReply(w, l.scan(false))
		} else {
			jsonReply(w, true)
		}
	case "POST scan":
		var p struct{ Force bool }
		if err := decode(w, r, &p); err != nil {
			fail(w, err)
			return
		}
		jsonReply(w, l.scan(p.Force))
	case "POST choose":
		var p struct{ Title, Filter string }
		if err := decode(w, r, &p); err != nil {
			fail(w, err)
			return
		}
		choices, err := chooseFiles(p.Title, p.Filter)
		if err != nil {
			fail(w, err)
			return
		}
		report := ScanReport{Errors: []string{}}
		for _, name := range choices {
			f, err := os.Open(name)
			if err == nil {
				var added bool
				added, err = l.importFile(name, f, true)
				f.Close()
				if added {
					report.Added++
				}
			}
			if err != nil {
				report.Errors = append(report.Errors, filepath.Base(name)+": "+err.Error())
			}
		}
		jsonReply(w, report)
	case "POST upload":
		name := r.URL.Query().Get("name")
		added, err := l.importFile(name, r.Body, true)
		if err != nil {
			fail(w, err)
			return
		}
		jsonReply(w, added)
	case "POST translate":
		translateWord(w, r)
	case "POST lookup":
		lookup(w, r)
	case "POST dictionary":
		var p struct{ Word, Language string }
		if err := decode(w, r, &p); err != nil {
			fail(w, err)
			return
		}
		if p.Word == "" || len(p.Word) > 160 {
			fail(w, errors.New("Sözlük için kısa bir sözcük seç."))
			return
		}
		allowed := map[string]bool{"tr": true, "en": true, "de": true, "la": true, "ru": true, "fr": true, "es": true, "it": true, "ja": true}
		lang := strings.ToLower(strings.SplitN(p.Language, "-", 2)[0])
		if !allowed[lang] {
			lang = "tr"
		}
		value := "https://" + lang + ".wiktionary.org/wiki/" + url.PathEscape(p.Word)
		if err := openExternal(value); err != nil {
			fail(w, err)
			return
		}
		jsonReply(w, true)
	case "POST speech":
		var p struct {
			Text string
			Lang string
			Rate float64
		}
		if err := decode(w, r, &p); err != nil {
			fail(w, err)
			return
		}
		if len(p.Text) == 0 || len(p.Text) > 2400 {
			fail(w, errors.New("Okunacak metin sınırı aşıldı."))
			return
		}
		if err := speakNative(r.Context(), p.Text, p.Lang, p.Rate); err != nil {
			if r.Context().Err() == nil {
				fail(w, err)
			}
			return
		}
		jsonReply(w, true)
	default:
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.NotFound(w, r)
			return
		}
		kind, id, found := strings.Cut(route, "/")
		if !found {
			http.NotFound(w, r)
			return
		}
		if id == "demo" && kind == "book" {
			data, _ := embedded.ReadFile("web/assets/demo.txt")
			w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			_, _ = w.Write(data)
			return
		}
		if !bookID.MatchString(id) {
			http.NotFound(w, r)
			return
		}
		l.mu.Lock()
		b, ok := l.state.Books[id]
		l.mu.Unlock()
		if !ok {
			http.NotFound(w, r)
			return
		}
		switch kind {
		case "book":
			contentTypes := map[string]string{"DJVU": "image/vnd.djvu", "PDF": "application/pdf", "TXT": "text/plain; charset=utf-8"}
			w.Header().Set("Content-Type", contentTypes[b.Format])
			w.Header().Set("Cache-Control", "private, max-age=3600")
			http.ServeFile(w, r, l.bookPath(b))
		case "cover":
			if !b.HasCover {
				http.NotFound(w, r)
				return
			}
			filename := filepath.Join(l.dir, "covers", id)
			data, err := os.ReadFile(filename)
			if err != nil {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("Content-Type", http.DetectContentType(data))
			if strings.Contains(string(data[:min(len(data), 300)]), "<svg") {
				w.Header().Set("Content-Type", "image/svg+xml")
			}
			w.Header().Set("Cache-Control", "private, max-age=3600")
			_, _ = w.Write(data)
		case "archive", "entry":
			if b.Format != "EPUB" && b.Format != "CBZ" {
				http.NotFound(w, r)
				return
			}
			s.archive(w, r, b, kind)
		default:
			http.NotFound(w, r)
		}
	}
}
func (s *Server) archive(w http.ResponseWriter, r *http.Request, b Book, kind string) {
	z, err := zip.OpenReader(s.lib.bookPath(b))
	if err != nil {
		fail(w, err)
		return
	}
	defer z.Close()
	if kind == "archive" {
		names := []string{}
		for _, f := range z.File {
			if !f.FileInfo().IsDir() && (b.Format != "CBZ" || isImage(f.Name)) {
				names = append(names, f.Name)
			}
		}
		jsonReply(w, names)
		return
	}
	name := r.URL.Query().Get("path")
	for _, f := range z.File {
		if f.Name != name {
			continue
		}
		if f.UncompressedSize64 > 64<<20 {
			fail(w, errors.New("Arşivdeki öğe çok büyük."))
			return
		}
		reader, err := f.Open()
		if err != nil {
			fail(w, err)
			return
		}
		defer reader.Close()
		contentType := "text/plain; charset=utf-8"
		if isImage(name) || strings.EqualFold(path.Ext(name), ".svg") {
			if m := mime.TypeByExtension(strings.ToLower(path.Ext(name))); m != "" {
				contentType = m
			}
		}
		w.Header().Set("Content-Type", contentType)
		w.Header().Set("Content-Length", fmt.Sprint(f.UncompressedSize64))
		w.Header().Set("Cache-Control", "private, max-age=3600")
		if r.Method != http.MethodHead {
			_, _ = io.Copy(w, reader)
		}
		return
	}
	http.NotFound(w, r)
}
func launch(dataDir string, native bool) (*http.Server, string, error) {
	root, err := filepath.Abs(dataDir)
	if err != nil {
		return nil, "", err
	}
	active := root
	pointer, e := os.ReadFile(filepath.Join(root, "active-library"))
	if e == nil {
		name := string(pointer)
		if !strings.HasPrefix(name, "library-restore-") || filepath.Base(name) != name {
			return nil, "", errors.New("Invalid library location")
		}
		active = filepath.Join(root, name)
	} else if !errors.Is(e, os.ErrNotExist) {
		return nil, "", e
	}
	lib, err := startLibrary(active)
	if err != nil {
		return nil, "", err
	}
	return runServer(lib, native, root)
}
func stop(server *http.Server) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if err := server.Shutdown(ctx); err != nil {
		_ = server.Close()
	}
}
