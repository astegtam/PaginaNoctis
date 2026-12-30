package main

import (
	"archive/zip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const backupSignature = "Murekkep library backup v1"

func (s *Server) backup(w http.ResponseWriter, r *http.Request) error {
	l := s.lib
	tmp, err := os.CreateTemp("", "murekkep-export-*.zip")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	defer tmp.Close()
	z := zip.NewWriter(tmp)
	add := func(name string, data []byte) error {
		entry, e := z.Create(name)
		if e == nil {
			_, e = entry.Write(data)
		}
		return e
	}
	copyFile := func(name string) error {
		f, e := os.Open(filepath.Join(l.dir, filepath.FromSlash(name)))
		if e != nil {
			return e
		}
		defer f.Close()
		entry, e := z.CreateHeader(&zip.FileHeader{Name: name, Method: zip.Store})
		if e == nil {
			_, e = io.Copy(entry, f)
		}
		return e
	}
	if err = add("format.txt", []byte(backupSignature)); err != nil {
		return err
	}
	data, err := json.Marshal(l.state)
	if err != nil {
		return err
	}
	if err = add("library.json", data); err != nil {
		return err
	}
	if err = copyFile("organizer.json"); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	if err = copyFile("focus.json"); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	if raw, e := os.ReadFile(filepath.Join(l.dir, "organizer.json")); e == nil {
		var org Organizer
		if e = json.Unmarshal(raw, &org); e != nil {
			return e
		}
		used := map[string]bool{}
		for _, row := range org.Cards {
			var c struct{ Image string }
			if e = json.Unmarshal(row, &c); e != nil {
				return e
			}
			if c.Image != "" && !used[c.Image] {
				if !bookID.MatchString(c.Image) {
					return errors.New("Invalid image ID")
				}
				if e = copyFile("card-images/" + c.Image); e != nil {
					return e
				}
				used[c.Image] = true
			}
		}
	}
	for id, b := range l.state.Books {
		if id == "demo" {
			continue
		}
		if err = copyFile("books/" + id + "." + strings.ToLower(b.Format)); err != nil {
			return err
		}
		if b.HasCover {
			if err = copyFile("covers/" + id); err != nil {
				return err
			}
		}
	}
	if err = z.Close(); err != nil {
		return err
	}
	info, err := tmp.Stat()
	if err != nil {
		return err
	}
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", `attachment; filename="PaginaNoctis-backup.zip"`)
	http.ServeContent(w, r, "PaginaNoctis-backup.zip", info.ModTime(), tmp)
	return nil
}
func validDataPath(name string) bool {
	if name == "focus.json" || name == "library.json" || name == "organizer.json" {
		return true
	}
	dir, base, ok := strings.Cut(name, "/")
	if !ok {
		return false
	}
	if dir == "covers" || dir == "card-images" {
		return bookID.MatchString(base)
	}
	ext := filepath.Ext(base)
	return dir == "books" && bookID.MatchString(strings.TrimSuffix(base, ext)) && formats[ext] != ""
}
func (s *Server) restore(w http.ResponseWriter, r *http.Request) error {
	bad := errors.New("Invalid or incomplete Pagina Noctis backup")
	inbox, err := os.CreateTemp(s.dataRoot, ".restore-upload-*")
	if err != nil {
		return err
	}
	defer os.Remove(inbox.Name())
	defer inbox.Close()
	n, err := io.Copy(inbox, http.MaxBytesReader(w, r.Body, 64<<30))
	if err != nil {
		return err
	}
	z, err := zip.NewReader(inbox, n)
	if err != nil {
		return bad
	}
	stage, err := os.MkdirTemp(s.dataRoot, "library-restore-")
	if err != nil {
		return err
	}
	committed := false
	defer func() {
		if !committed {
			_ = os.RemoveAll(stage)
		}
	}()
	seen := map[string]bool{}
	var total uint64
	for _, entry := range z.File {
		name := entry.Name
		if seen[name] {
			return bad
		}
		seen[name] = true
		if name == "format.txt" {
			v, e := readZipFile(entry, 128)
			if e != nil || string(v) != backupSignature {
				return bad
			}
			continue
		}
		if !validDataPath(name) || entry.UncompressedSize64 > maxFile {
			return bad
		}
		total += entry.UncompressedSize64
		if total > 64<<30 {
			return bad
		}
		path := filepath.Join(stage, filepath.FromSlash(name))
		if err = os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			return err
		}
		if err = restoreFile(entry, path); err != nil {
			return err
		}
	}
	if !seen["format.txt"] || !seen["library.json"] {
		return bad
	}
	next, err := startLibrary(stage)
	if err != nil {
		return err
	}
	if next.state.Books == nil || next.state.Ignored == nil {
		return bad
	}
	for id, b := range next.state.Books {
		if id == "demo" && b.ID == id {
			continue
		}
		if !bookID.MatchString(id) || id != b.ID || !seen["books/"+id+"."+strings.ToLower(b.Format)] || b.HasCover && !seen["covers/"+id] {
			return bad
		}
	}
	if seen["focus.json"] {
		if _, err := readFocus(stage); err != nil {
			return bad
		}
	}
	if seen["organizer.json"] {
		data, e := os.ReadFile(filepath.Join(stage, "organizer.json"))
		if e != nil {
			return e
		}
		var org Organizer
		if json.Unmarshal(data, &org) != nil || !validOrganizerBackup(org) {
			return bad
		}
		for _, row := range org.Cards {
			var c struct{ Image string }
			if json.Unmarshal(row, &c) != nil || c.Image != "" && (!bookID.MatchString(c.Image) || !seen["card-images/"+c.Image]) {
				return bad
			}
		}

	}
	if err = atomicWrite(filepath.Join(s.dataRoot, "active-library"), []byte(filepath.Base(stage))); err != nil {
		return err
	}
	s.lib = next
	committed = true
	jsonReply(w, true)
	return nil
}
func restoreFile(entry *zip.File, path string) error {
	src, err := entry.Open()
	if err != nil {
		return err
	}
	defer src.Close()
	dst, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	digest := sha256.New()
	var out io.Writer = dst
	isBook := strings.HasPrefix(entry.Name, "books/")
	if isBook {
		out = io.MultiWriter(dst, digest)
	}
	_, err = io.Copy(out, src)
	closed := dst.Close()
	if err != nil {
		return err
	}
	if closed != nil {
		return closed
	}
	if isBook && hex.EncodeToString(digest.Sum(nil)) != strings.TrimSuffix(filepath.Base(path), filepath.Ext(path)) {
		return errors.New("Book checksum mismatch")
	}
	return nil
}

// Organizer keeps free-form text, but numeric review data, references and dates
// must retain the types the reader uses when it resumes a restored deck.
func validOrganizerBackup(org Organizer) bool {
	if org.Decks == nil || org.Cards == nil || org.Habits == nil {
		return false
	}
	decks := map[string]bool{}
	for _, raw := range org.Decks {
		var d struct{ ID, Name string }
		if json.Unmarshal(raw, &d) != nil || d.ID == "" || decks[d.ID] || d.Name == "" {
			return false
		}
		decks[d.ID] = true
	}
	type progress struct {
		Level, Reviews, Baseline int
		Due, Last                string
	}
	validProgress := func(p progress) bool {
		_, e := time.Parse("2006-01-02", p.Due)
		return e == nil && p.Level >= 0 && p.Level <= 5 && p.Reviews >= 0
	}
	for _, raw := range org.Cards {
		var c struct {
			progress
			ID, Deck, Front, Book, Unit, Answer, Left, Right, Dictionary string
			Reverse                                                      *progress
			Source                                                       *struct {
				Book             string
				Unit, Start, End int
				Fraction         float64
			}
		}
		if json.Unmarshal(raw, &c) != nil || !decks[c.Deck] || c.ID == "" || c.Front == "" || !validProgress(c.progress) || c.Reverse != nil && !validProgress(*c.Reverse) {
			return false
		}
	}
	for _, raw := range org.Habits {
		var h struct {
			ID, Name string
			Logs     map[string]int
			Plans    []struct {
				From string
				Days []int
			}
		}
		if json.Unmarshal(raw, &h) != nil || h.ID == "" || h.Name == "" || h.Logs == nil || len(h.Plans) == 0 {
			return false
		}
		for _, p := range h.Plans {
			if _, e := time.Parse("2006-01-02", p.From); e != nil || len(p.Days) != 7 {
				return false
			}
			for _, n := range p.Days {
				if n < 0 || n > 1440 {
					return false
				}
			}
		}
		for day, n := range h.Logs {
			if _, e := time.Parse("2006-01-02", day); e != nil || n < 0 || n > 1440 {
				return false
			}
		}
	}
	return true
}
