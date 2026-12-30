package main

import (
	"archive/zip"
	"bytes"
	"encoding/base64"
	"encoding/xml"
	"errors"
	"image/jpeg"
	"io"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
)

func zipRelative(base, ref string) string {
	u, err := url.Parse(strings.TrimSpace(ref))
	if err != nil || u.Scheme != "" || u.Host != "" || u.Path == "" {
		return ""
	}
	if strings.HasPrefix(u.Path, "/") {
		return path.Clean(strings.TrimPrefix(u.Path, "/"))
	}
	return path.Join(path.Dir(base), u.Path)
}

// Without publisher metadata, only treat an illustration as the cover when
// the opening page actually consists of artwork and at most a short caption.
func openingArtwork(packageName string, item manifestItem, read func(string, int64) ([]byte, error)) bool {
	if strings.HasPrefix(item.Media, "image/") {
		return true
	}
	data, err := read(zipRelative(packageName, item.Href), 4<<20)
	if err != nil {
		return false
	}
	decoder := xml.NewDecoder(bytes.NewReader(data))
	decoder.Strict = false
	inBody, artwork := false, false
	words := 0
	for {
		tok, e := decoder.Token()
		if e != nil {
			break
		}
		switch tag := tok.(type) {
		case xml.StartElement:
			if tag.Name.Local == "body" {
				inBody = true
			}
			if inBody && (tag.Name.Local == "img" || tag.Name.Local == "image" || tag.Name.Local == "object") {
				artwork = true
			}
		case xml.EndElement:
			if tag.Name.Local == "body" {
				inBody = false
			}
		case xml.CharData:
			if inBody {
				words += len(strings.Fields(string(tag)))
				if words > 18 {
					return false
				}
			}
		}
	}
	return artwork
}
func inlineCover(ref string) []byte {
	header, encoded, ok := strings.Cut(ref, ",")
	if !ok || !strings.HasPrefix(header, "data:image/") || !strings.HasSuffix(header, ";base64") {
		return nil
	}
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return nil
	}
	switch http.DetectContentType(data) {
	case "image/png", "image/jpeg", "image/gif", "image/webp":
		return data
	}
	return nil
}
func epubCover(packageName string, items []manifestItem, candidates []string, read func(string, int64) ([]byte, error)) []byte {
	byPath := map[string]manifestItem{}
	for _, item := range items {
		byPath[zipRelative(packageName, item.Href)] = item
	}
	seen := map[string]bool{}
	var resolve func(string, int) []byte
	resolve = func(file string, depth int) []byte {
		if file == "" || depth > 3 || seen[file] {
			return nil
		}
		seen[file] = true
		media := byPath[file].Media
		if isImage(file) || strings.HasPrefix(media, "image/") && media != "image/svg+xml" {
			data, _ := read(file, 20<<20)
			return data
		}
		data, err := read(file, 4<<20)
		if err != nil {
			return nil
		}
		decoder := xml.NewDecoder(bytes.NewReader(data))
		decoder.Strict = false
		for {
			tok, e := decoder.Token()
			if e != nil {
				break
			}
			tag, ok := tok.(xml.StartElement)
			if !ok {
				continue
			}
			if tag.Name.Local != "img" && tag.Name.Local != "image" && tag.Name.Local != "object" {
				continue
			}
			for _, a := range tag.Attr {
				if a.Name.Local == "href" || a.Name.Local == "src" || a.Name.Local == "data" {
					if img := inlineCover(a.Value); len(img) > 0 {
						return img
					}
					if img := resolve(zipRelative(file, a.Value), depth+1); len(img) > 0 {
						return img
					}
				}
			}
		}
		if strings.HasSuffix(strings.ToLower(file), ".svg") || media == "image/svg+xml" {
			return data
		}
		return nil
	}
	for _, href := range candidates {
		if data := resolve(zipRelative(packageName, href), 0); len(data) > 0 {
			return data
		}
	}
	return nil
}
func naturalLess(a, b string) bool {
	a = strings.ToLower(a)
	b = strings.ToLower(b)
	for len(a) > 0 && len(b) > 0 {
		if a[0] >= '0' && a[0] <= '9' && b[0] >= '0' && b[0] <= '9' {
			digits := func(s string) int {
				i := 0
				for i < len(s) && s[i] >= '0' && s[i] <= '9' {
					i++
				}
				return i
			}
			i, j := digits(a), digits(b)
			x, y := strings.TrimLeft(a[:i], "0"), strings.TrimLeft(b[:j], "0")
			if len(x) != len(y) {
				return len(x) < len(y)
			}
			if x != y {
				return x < y
			}
			a, b = a[i:], b[j:]
			continue
		}
		if a[0] != b[0] {
			return a[0] < b[0]
		}
		a, b = a[1:], b[1:]
	}
	return len(a) < len(b)
}
func comicCover(name string) ([]byte, error) {
	z, err := zip.OpenReader(name)
	if err != nil {
		return nil, err
	}
	defer z.Close()
	var images []*zip.File
	for _, f := range z.File {
		if isImage(f.Name) && !strings.Contains("/"+f.Name, "/__MACOSX/") && !strings.HasPrefix(path.Base(f.Name), ".") {
			images = append(images, f)
		}
	}
	rank := func(s string) int {
		n := strings.ToLower(strings.TrimSuffix(path.Base(s), path.Ext(s)))
		if n == "cover" || n == "front" || n == "frontcover" || n == "front-cover" {
			return 0
		}
		return 1
	}
	slices.SortStableFunc(images, func(a, b *zip.File) int {
		if d := rank(a.Name) - rank(b.Name); d != 0 {
			return d
		}
		if naturalLess(a.Name, b.Name) {
			return -1
		}
		if naturalLess(b.Name, a.Name) {
			return 1
		}
		return 0
	})
	for _, f := range images {
		if data, e := readZipFile(f, 20<<20); e == nil && len(data) > 0 {
			return data, nil
		}
	}
	return nil, errors.New("CBZ dosyasında okunabilir görsel yok.")
}
func (l *Library) saveCover(id string, data []byte) (bool, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	b, ok := l.state.Books[id]
	if !ok {
		return false, os.ErrNotExist
	}
	if b.CoverVersion == 1 && b.HasCover {
		return true, nil
	}
	if len(data) > 0 {
		if err := atomicWrite(filepath.Join(l.dir, "covers", id), data); err != nil {
			return false, err
		}
		b.HasCover = true
	}
	b.CoverVersion = 1
	next := l.cloneLocked()
	next.Books[id] = b
	return b.HasCover, l.saveLocked(next)
}
func (s *Server) resolveCover(w http.ResponseWriter, r *http.Request, id string) {
	if !bookID.MatchString(id) {
		http.NotFound(w, r)
		return
	}
	l := s.lib
	l.mu.Lock()
	b, ok := l.state.Books[id]
	l.mu.Unlock()
	if !ok {
		http.NotFound(w, r)
		return
	}
	if b.CoverVersion == 1 && (b.HasCover || b.Format != "PDF") {
		jsonReply(w, b.HasCover)
		return
	}
	var data []byte
	var err error
	switch b.Format {
	case "PDF":
		data, err = io.ReadAll(http.MaxBytesReader(w, r.Body, 2<<20))
		if err == nil {
			cfg, e := jpeg.DecodeConfig(bytes.NewReader(data))
			if e != nil || cfg.Width < 1 || cfg.Height < 1 || cfg.Width > 1000 || cfg.Height > 1000 {
				err = errors.New("Invalid cover")
			}
		}
	case "EPUB":
		data, err = readEPUBMeta(l.bookPath(b), &b)
	case "CBZ":
		data, err = comicCover(l.bookPath(b))
	default:
		jsonReply(w, false)
		return
	}
	if err != nil {
		fail(w, err)
		return
	}
	has, err := l.saveCover(id, data)
	if err != nil {
		fail(w, err)
		return
	}
	jsonReply(w, has)
}
