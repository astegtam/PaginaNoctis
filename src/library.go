package main

import (
	"archive/zip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"maps"

	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
)

const maxFile = 512 << 20

var formats = map[string]string{".epub": "EPUB", ".pdf": "PDF", ".txt": "TXT", ".cbz": "CBZ", ".djvu": "DJVU", ".djv": "DJVU"}
var bookID = regexp.MustCompile("^[a-f0-9]{64}$")
var errTooBig = errors.New("Dosya 512 MB sınırını aşıyor.")

type InsertSheet struct {
	Ink     []string `json:"ink,omitempty"`
	ID      string   `json:"id"`
	Unit    int      `json:"unit"`
	Before  bool     `json:"before"`
	Created int64    `json:"created"`
	Paper   string   `json:"paper"`
	Title   string   `json:"title"`
	Text    string   `json:"text"`
	Quote   string   `json:"quote,omitempty"`
	Start   int      `json:"start,omitempty"`
	End     int      `json:"end,omitempty"`
}
type Position struct {
	Sheet    string  `json:"sheet,omitempty"`
	Unit     int     `json:"unit"`
	Offset   int     `json:"offset"`
	Fraction float64 `json:"fraction"`
	Percent  float64 `json:"percent"`
	Extent   int     `json:"extent,omitempty"`
}
type Mark struct {
	Points       string  `json:"points,omitempty"`
	DisplayQuote string  `json:"displayQuote,omitempty"`
	ID           string  `json:"id"`
	Kind         string  `json:"kind"`
	Color        string  `json:"color"`
	Quote        string  `json:"quote"`
	Note         string  `json:"note"`
	UnitLabel    string  `json:"unitLabel"`
	Unit         int     `json:"unit"`
	Start        int     `json:"start"`
	End          int     `json:"end"`
	Fraction     float64 `json:"fraction"`
	Created      int64   `json:"created"`
}
type Book struct {
	Shelf        string        `json:"shelf,omitempty"`
	Sheets       []InsertSheet `json:"sheets,omitempty"`
	CoverVersion int           `json:"coverVersion,omitempty"`
	ID           string        `json:"id"`
	Title        string        `json:"title"`
	Author       string        `json:"author"`
	Language     string        `json:"language,omitempty"`
	Format       string        `json:"format"`
	Added        int64         `json:"added"`
	Opened       int64         `json:"opened"`
	Source       string        `json:"source"`
	Favorite     bool          `json:"favorite"`
	HasCover     bool          `json:"hasCover"`
	Progress     Position      `json:"progress"`
	Marks        []Mark        `json:"marks"`
}
type TypePreset struct {
	ID        string  `json:"id"`
	Name      string  `json:"name"`
	Font      string  `json:"font"`
	Size      int     `json:"size"`
	Line      float64 `json:"line"`
	Width     int     `json:"width"`
	Paper     string  `json:"paper"`
	Tracking  float64 `json:"tracking"`
	WordSpace float64 `json:"wordSpace"`
	Layout    string  `json:"layout"`
}
type Preferences struct {
	CaptionFont         int          `json:"captionFont,omitempty"`
	CaptionTransparency int          `json:"captionTransparency,omitempty"`
	CaptionMode         string       `json:"captionMode,omitempty"`
	ReadingWPM          int          `json:"readingWpm,omitempty"`
	SharpText           bool         `json:"sharpText,omitempty"`
	TypePresets         []TypePreset `json:"typePresets,omitempty"`
	ComicMode           string       `json:"comicMode,omitempty"`
	WordSpace           float64      `json:"wordSpace,omitempty"`
	Advanced            bool         `json:"advanced,omitempty"`
	Ruler               bool         `json:"ruler,omitempty"`
	TypedRecall         bool         `json:"typedRecall,omitempty"`
	ContextFirst        bool         `json:"contextFirst,omitempty"`
	SessionMinutes      int          `json:"sessionMinutes,omitempty"`
	SourceOverride      bool         `json:"sourceOverride,omitempty"`
	Tracking            float64      `json:"tracking,omitempty"`
	PDFfit              string       `json:"pdfFit,omitempty"`
	PageFit             string       `json:"pageFit,omitempty"`
	HoverTranslation    bool         `json:"hoverTranslation"`
	TranslationTarget   string       `json:"translationTarget,omitempty"`
	TranslationSource   string       `json:"translationSource,omitempty"`
	ReaderTheme         string       `json:"readerTheme,omitempty"`
	Still               bool         `json:"still,omitempty"`
	Locale              string       `json:"locale"`
	Language            string       `json:"language"`
	Theme               string       `json:"theme"`
	Paper               string       `json:"paper"`
	Font                string       `json:"font"`
	Size                int          `json:"size"`
	Line                float64      `json:"line"`
	Width               int          `json:"width"`
	Auto                bool         `json:"auto"`
	Rate                float64      `json:"rate"`
	Layout              string       `json:"layout"`
}
type ReadingTime struct {
	Session string `json:"session"`
	Day     string `json:"day"`
	Book    string `json:"book"`
	Millis  int64  `json:"millis"`
}
type State struct {
	Shelves           map[string]string      `json:"shelves,omitempty"`
	Reading           map[string]ReadingTime `json:"reading,omitempty"`
	AppearanceVersion int                    `json:"appearanceVersion"`
	Books             map[string]Book        `json:"books"`
	Folders           []string               `json:"folders"`
	Ignored           map[string]bool        `json:"ignored"`
	Settings          Preferences            `json:"settings"`
}
type ShelfEdit struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Remove bool   `json:"remove"`
}
type StatePatch struct {
	ShelfEdit     *ShelfEdit   `json:"shelfEdit,omitempty"`
	MoveTo        *string      `json:"moveTo,omitempty"`
	ResetSettings bool         `json:"resetSettings,omitempty"`
	Sheet         *InsertSheet `json:"sheet,omitempty"`
	DeleteSheet   string       `json:"deleteSheet,omitempty"`
	Reading       *ReadingTime `json:"reading"`
	Settings      *Preferences `json:"settings"`
	BookID        string       `json:"bookId"`
	Opened        bool         `json:"opened"`
	Progress      *Position    `json:"progress"`
	Favorite      *bool        `json:"favorite"`
	Mark          *Mark        `json:"mark"`
	DeleteMark    string       `json:"deleteMark"`
	Hide          bool         `json:"hide"`
}
type Library struct {
	scanCache map[string]fileStamp
	mu        sync.Mutex
	imports   sync.Mutex
	dir       string
	state     State
}
type ScanReport struct {
	Added  int      `json:"added"`
	Errors []string `json:"errors"`
}

func defaultState() State {
	return State{AppearanceVersion: 2, Books: map[string]Book{}, Folders: []string{}, Ignored: map[string]bool{}, Settings: Preferences{
		HoverTranslation: true, TranslationTarget: "tr", Locale: "en", Language: "auto", Theme: "classic", Paper: "auto", Font: "serif", Size: 23, Line: 1.78, Width: 760, Auto: true, Rate: 1, Layout: "single",
	}}
}
func startLibrary(dir string) (*Library, error) {
	dir, err := filepath.Abs(dir)
	if err != nil {
		return nil, err
	}
	for _, sub := range []string{"books", "covers"} {
		if err := os.MkdirAll(filepath.Join(dir, sub), 0700); err != nil {
			return nil, err
		}
	}
	l := &Library{dir: dir, state: defaultState(), scanCache: make(map[string]fileStamp)}
	data, err := os.ReadFile(filepath.Join(dir, "library.json"))
	if err == nil {
		l.state.AppearanceVersion = 0
		if err = json.Unmarshal(data, &l.state); err != nil {
			return nil, fmt.Errorf("Kütüphane verisi okunamadı: %w", err)
		}
		if l.state.AppearanceVersion < 2 {
			l.state.Settings.Locale = "en"
			l.state.Settings.Theme = "classic"
			l.state.AppearanceVersion = 2
			if err := l.saveLocked(l.state); err != nil {
				return nil, err
			}
		}
		if l.state.Settings.Theme != "classic" && l.state.Settings.Theme != "classic-dark" && l.state.Settings.Theme != "ghoul" {
			l.state.Settings.Theme = "classic-dark"
		}
		if l.state.Settings.ReaderTheme != "" && l.state.Settings.ReaderTheme != "classic" && l.state.Settings.ReaderTheme != "classic-dark" && l.state.Settings.ReaderTheme != "ghoul" {
			l.state.Settings.ReaderTheme = "classic-dark"
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	return l, nil
}
func atomicWrite(target string, data []byte) error {
	file, err := os.CreateTemp(filepath.Dir(target), ".save-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	if _, err = file.Write(data); err == nil {
		err = file.Sync()
	}
	closeErr := file.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(file.Name(), target)
}
func (l *Library) snapshot() State {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.cloneLocked()
}
func (l *Library) cloneLocked() State {
	next := l.state
	next.Folders = append([]string{}, l.state.Folders...)
	next.Books = make(map[string]Book, len(l.state.Books))
	for id, b := range l.state.Books {
		b.Marks = append([]Mark{}, b.Marks...)
		next.Books[id] = b
	}
	next.Ignored = make(map[string]bool, len(l.state.Ignored))
	for id, v := range l.state.Ignored {
		next.Ignored[id] = v
	}
	return next
}
func (l *Library) saveLocked(next State) error {
	data, err := json.Marshal(next)
	if err != nil {
		return err
	}
	if err = atomicWrite(filepath.Join(l.dir, "library.json"), data); err != nil {
		return err
	}
	l.state = next
	return nil
}
func (l *Library) bookPath(b Book) string {
	return filepath.Join(l.dir, "books", b.ID+"."+strings.ToLower(b.Format))
}
func (l *Library) update(delta StatePatch) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	next := l.state
	if edit := delta.ShelfEdit; edit != nil {
		if len(edit.ID) != 36 {
			return errors.New("Klasör bulunamadı.")
		}
		next.Shelves = maps.Clone(next.Shelves)
		if next.Shelves == nil {
			next.Shelves = make(map[string]string)
		}
		if edit.Remove {
			delete(next.Shelves, edit.ID)
			next.Books = maps.Clone(next.Books)
			for id, book := range next.Books {
				if book.Shelf == edit.ID {
					book.Shelf = ""
					next.Books[id] = book
				}
			}
		} else {
			name := strings.TrimSpace(edit.Name)
			if name == "" || len([]rune(name)) > 80 {
				return errors.New("Bir ad gir.")
			}
			for id, existing := range next.Shelves {
				if id != edit.ID && strings.EqualFold(existing, name) {
					return errors.New("Bu klasör adı kullanılıyor.")
				}
			}
			next.Shelves[edit.ID] = name
		}
	}
	if delta.ResetSettings {
		next.Settings = defaultState().Settings
	}
	if delta.BookID != "" {
		next.Books = maps.Clone(next.Books)
		if delta.Hide {
			next.Ignored = maps.Clone(next.Ignored)
		}
	}
	if record := delta.Reading; record != nil {
		if _, err := time.Parse("2006-01-02", record.Day); err != nil || len(record.Session) > 64 || record.Millis < 0 || record.Millis > 86400000 || record.Book != "demo" && !bookID.MatchString(record.Book) {
			return errors.New("Invalid reading session")
		}
		key := record.Session + "/" + record.Day
		next.Reading = make(map[string]ReadingTime, len(l.state.Reading)+1)
		for k, v := range l.state.Reading {
			next.Reading[k] = v
		}
		if next.Reading[key].Millis < record.Millis {
			next.Reading[key] = *record
		}
	}
	if delta.Settings != nil {
		next.Settings = *delta.Settings
	}
	if delta.BookID == "demo" {
		if _, ok := next.Books["demo"]; !ok {
			next.Books["demo"] = Book{ID: "demo", Title: "Welcome to Pagina Noctis", Marks: []Mark{}, Author: "Pagina Noctis", Language: "en", Format: "TXT", Added: 1, HasCover: true}
		}
	}
	if delta.BookID != "" {
		b, ok := next.Books[delta.BookID]
		if !ok {
			return errors.New("Kitap bulunamadı.")
		}
		if delta.MoveTo != nil {
			if *delta.MoveTo != "" && next.Shelves[*delta.MoveTo] == "" {
				return errors.New("Klasör bulunamadı.")
			}
			b.Shelf = *delta.MoveTo
		}
		if delta.Sheet != nil || delta.DeleteSheet != "" {
			b.Sheets = slices.Clone(b.Sheets)
			if sheet := delta.Sheet; sheet != nil {
				if sheet.ID == "" || sheet.Unit < 0 {
					return errors.New("Invalid note page")
				}
				index := slices.IndexFunc(b.Sheets, func(item InsertSheet) bool { return item.ID == sheet.ID })
				if index < 0 {
					b.Sheets = append(b.Sheets, *sheet)
				} else {
					b.Sheets[index] = *sheet
				}
			} else {
				b.Sheets = slices.DeleteFunc(b.Sheets, func(item InsertSheet) bool { return item.ID == delta.DeleteSheet })
			}
		}
		if delta.Opened {
			b.Opened = time.Now().UnixMilli()
		}
		if delta.Progress != nil {
			b.Progress = *delta.Progress
		}
		if delta.Favorite != nil {
			b.Favorite = *delta.Favorite
		}
		if delta.DeleteMark != "" || delta.Mark != nil {
			b.Marks = append([]Mark{}, b.Marks...)
		}
		if delta.DeleteMark != "" {
			b.Marks = slices.DeleteFunc(b.Marks, func(m Mark) bool { return m.ID == delta.DeleteMark })
		}
		if delta.Mark != nil {
			m := *delta.Mark
			replaced := false
			for i, old := range b.Marks {
				if old.ID == m.ID {
					b.Marks[i] = m
					replaced = true
					break
				}
			}
			if !replaced {
				b.Marks = append(b.Marks, m)
			}
		}
		if delta.Hide {
			delete(next.Books, b.ID)
			next.Ignored[b.ID] = true
		} else {
			next.Books[b.ID] = b
		}
	}
	if err := l.saveLocked(next); err != nil {
		return err
	}
	if delta.Hide && delta.BookID != "demo" && bookID.MatchString(delta.BookID) {
		for _, ext := range []string{".pdf", ".epub", ".txt", ".cbz", ".djvu"} {
			_ = os.Remove(filepath.Join(l.dir, "books", delta.BookID+ext))
		}
		_ = os.Remove(filepath.Join(l.dir, "covers", delta.BookID))
	}
	return nil
}
func (l *Library) changeFolder(folder string, add bool) error {
	folder = filepath.Clean(folder)
	if !filepath.IsAbs(folder) {
		return errors.New("Tam klasör yolu gerekli.")
	}
	if add {
		info, err := os.Stat(folder)
		if err != nil || !info.IsDir() {
			return errors.New("Klasör açılamadı.")
		}
		rel, err := filepath.Rel(l.dir, folder)
		if err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
			return errors.New("Uygulama veri klasörü eklenemez.")
		}
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	next := l.cloneLocked()
	next.Folders = slices.DeleteFunc(next.Folders, func(p string) bool { return p == folder })
	if add {
		next.Folders = append(next.Folders, folder)
	}
	return l.saveLocked(next)
}
func (l *Library) importFile(name string, in io.Reader, explicit bool) (bool, error) {
	format, ok := formats[strings.ToLower(filepath.Ext(name))]
	if !ok {
		return false, errors.New("Desteklenen dosyalar: EPUB, PDF, TXT, CBZ ve DjVu.")
	}
	tmp, err := os.CreateTemp(filepath.Join(l.dir, "books"), ".import-*")
	if err != nil {
		return false, err
	}
	defer os.Remove(tmp.Name())
	digest := sha256.New()
	n, err := io.Copy(io.MultiWriter(tmp, digest), io.LimitReader(in, maxFile+1))
	closeErr := tmp.Close()
	if err != nil {
		return false, err
	}
	if closeErr != nil {
		return false, closeErr
	}
	if n > maxFile {
		return false, errTooBig
	}
	id := hex.EncodeToString(digest.Sum(nil))
	l.mu.Lock()
	_, exists := l.state.Books[id]
	ignored := l.state.Ignored[id]
	l.mu.Unlock()
	if exists || (ignored && !explicit) {
		return false, nil
	}
	b := Book{ID: id, Title: strings.TrimSuffix(filepath.Base(name), filepath.Ext(name)), Format: format, Source: name, Added: time.Now().UnixMilli(), Marks: []Mark{}}
	var cover []byte
	switch format {
	case "EPUB":
		cover, err = readEPUBMeta(tmp.Name(), &b)
	case "PDF":
		var f *os.File
		f, err = os.Open(tmp.Name())
		if err == nil {
			head, _ := io.ReadAll(io.LimitReader(f, 1024))
			f.Close()
			if !strings.Contains(string(head), "%PDF-") {
				err = errors.New("PDF dosyası okunamadı.")
			}
		}
	case "DJVU":
		f, e := os.Open(tmp.Name())
		if e != nil {
			return false, e
		}
		head := make([]byte, 16)
		_, e = io.ReadFull(f, head)
		f.Close()
		if e != nil || string(head[:8]) != "AT&TFORM" {
			err = errors.New("Invalid DjVu document")
		}
	case "CBZ":
		cover, err = comicCover(tmp.Name())
	}
	if err != nil {
		return false, err
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if _, exists = l.state.Books[id]; exists || (l.state.Ignored[id] && !explicit) {
		return false, nil
	}
	if err = os.Rename(tmp.Name(), l.bookPath(b)); err != nil {
		return false, err
	}
	if len(cover) > 0 && atomicWrite(filepath.Join(l.dir, "covers", id), cover) == nil {
		b.HasCover = true
	}
	next := l.cloneLocked()
	if b.Format != "PDF" {
		b.CoverVersion = 1
	}
	next.Books[id] = b
	delete(next.Ignored, id)
	if err = l.saveLocked(next); err != nil {
		_ = os.Remove(l.bookPath(b))
		_ = os.Remove(filepath.Join(l.dir, "covers", id))
		return false, err
	}
	return true, nil
}

type fileStamp struct {
	size  int64
	mtime int64
}

func (l *Library) scan(force bool) ScanReport {
	report := ScanReport{Errors: []string{}}
	l.imports.Lock()
	defer l.imports.Unlock()
	state := l.snapshot()
	attempted := map[string]bool{}
	trackErr := func(name string, err error) {
		if len(report.Errors) < 15 {
			report.Errors = append(report.Errors, filepath.Base(name)+": "+err.Error())
		}
	}
	for _, folder := range state.Folders {
		err := filepath.WalkDir(folder, func(full string, d fs.DirEntry, err error) error {
			if err != nil {
				trackErr(full, err)
				return nil
			}
			if d.IsDir() {
				if full == l.dir || strings.HasPrefix(d.Name(), ".") && full != folder {
					return filepath.SkipDir
				}
				return nil
			}
			if d.Type()&fs.ModeSymlink != 0 || attempted[full] {
				return nil
			}
			if _, ok := formats[strings.ToLower(filepath.Ext(full))]; !ok {
				return nil
			}
			attempted[full] = true
			info, err := d.Info()
			if err != nil {
				trackErr(full, err)
				return nil
			}
			if !info.Mode().IsRegular() {
				return nil
			}
			stamp := fileStamp{size: info.Size(), mtime: info.ModTime().UnixNano()}
			if !force && l.scanCache[full] == stamp {
				return nil
			}
			f, err := os.Open(full)
			if err != nil {
				trackErr(full, err)
				return nil
			}
			added, err := l.importFile(full, f, false)
			f.Close()
			if err != nil {
				trackErr(full, err)
				return nil
			}
			l.scanCache[full] = stamp
			if added {
				report.Added++
			}
			return nil
		})
		if err != nil {
			trackErr(folder, err)
		}
	}
	for key := range l.scanCache {
		if !attempted[key] {
			delete(l.scanCache, key)
		}
	}
	return report
}
func isImage(name string) bool {
	switch strings.ToLower(path.Ext(name)) {
	case ".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif", ".bmp":
		return true
	}
	return false
}
func readZipFile(f *zip.File, limit int64) ([]byte, error) {
	if f.UncompressedSize64 > uint64(limit) {
		return nil, errors.New("Arşivdeki öğe çok büyük.")
	}
	r, err := f.Open()
	if err != nil {
		return nil, err
	}
	defer r.Close()
	return io.ReadAll(io.LimitReader(r, limit+1))
}

type manifestItem struct {
	ID    string `xml:"id,attr"`
	Href  string `xml:"href,attr"`
	Media string `xml:"media-type,attr"`
	Props string `xml:"properties,attr"`
}

func readEPUBMeta(name string, b *Book) ([]byte, error) {
	z, err := zip.OpenReader(name)
	if err != nil {
		return nil, errors.New("EPUB arşivi açılamadı.")
	}
	defer z.Close()
	read := func(name string, limit int64) ([]byte, error) {
		for _, f := range z.File {
			if f.Name == name {
				return readZipFile(f, limit)
			}
		}
		return nil, os.ErrNotExist
	}
	var container struct {
		Roots []struct {
			Package string `xml:"full-path,attr"`
		} `xml:"rootfiles>rootfile"`
	}
	raw, err := read("META-INF/container.xml", 1<<20)
	if err != nil || xml.Unmarshal(raw, &container) != nil || len(container.Roots) == 0 || container.Roots[0].Package == "" {
		return nil, errors.New("EPUB kitap bilgisi bulunamadı.")
	}
	var doc struct {
		Title  string `xml:"metadata>title"`
		Author string `xml:"metadata>creator"`
		Lang   string `xml:"metadata>language"`
		Meta   []struct {
			Name    string `xml:"name,attr"`
			Content string `xml:"content,attr"`
		} `xml:"metadata>meta"`
		Items []manifestItem `xml:"manifest>item"`
		Guide []struct {
			Type string `xml:"type,attr"`
			Href string `xml:"href,attr"`
		} `xml:"guide>reference"`
		Spine []struct {
			ID string `xml:"idref,attr"`
		} `xml:"spine>itemref"`
	}
	packageName := container.Roots[0].Package
	raw, err = read(packageName, 8<<20)
	if err != nil || xml.Unmarshal(raw, &doc) != nil {
		return nil, errors.New("EPUB kitap bilgisi okunamadı.")
	}
	if strings.TrimSpace(doc.Title) != "" {
		b.Title = strings.TrimSpace(doc.Title)
	}
	b.Author = strings.TrimSpace(doc.Author)
	b.Language = strings.TrimSpace(doc.Lang)
	coverID := ""
	for _, m := range doc.Meta {
		if m.Name == "cover" {
			coverID = m.Content
		}
	}
	var choices []string
	for _, item := range doc.Items {
		if slices.Contains(strings.Fields(item.Props), "cover-image") || coverID != "" && item.ID == coverID {
			choices = append(choices, item.Href)
		}
	}
	for _, g := range doc.Guide {
		if strings.EqualFold(g.Type, "cover") {
			choices = append(choices, g.Href)
		}
	}
	for _, item := range doc.Items {
		base := strings.ToLower(path.Base(item.Href))
		if (strings.Contains(base, "cover") || strings.Contains(strings.ToLower(item.ID), "cover")) && !strings.Contains(base, "back") {
			choices = append(choices, item.Href)
		}
	}
	if len(doc.Spine) > 0 {
		for _, item := range doc.Items {
			if item.ID == doc.Spine[0].ID && openingArtwork(packageName, item, read) {
				choices = append(choices, item.Href)
				break
			}
		}
	}
	return epubCover(packageName, doc.Items, choices, read), nil
}
