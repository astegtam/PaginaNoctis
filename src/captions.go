package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

var captionLanguages = func() map[string]bool {
	m := map[string]bool{}
	for _, language := range strings.Fields("en tr de es fr it pt ru ja ko zh-CN zh-TW ar hi nl pl uk id vi th fa sv el ro cs hu da fi no he bn ur ta ms az la") {
		m[language] = true
	}
	return m
}()

type Cue struct {
	Time        int64  `json:"time"`
	Text        string `json:"text"`
	Source      string `json:"source"`
	Target      string `json:"target"`
	Translation string `json:"translation"`
}

func validCue(c Cue) bool {
	return (c.Source == "auto" || captionLanguages[c.Source]) && captionLanguages[c.Target] && strings.TrimSpace(c.Text) != "" && utf8.RuneCountInString(c.Text) <= 4000 && len(c.Translation) <= 64000
}

type cueLog struct {
	loaded  bool
	minutes int
	rows    []Cue
}

func (log *cueLog) load(dir string) error {
	if log.loaded {
		return nil
	}
	var next cueLog
	b, err := os.ReadFile(filepath.Join(dir, "caption-retention.json"))
	if err == nil {
		if json.Unmarshal(b, &next.minutes) != nil || next.minutes < 0 || next.minutes > 5256000 {
			return errors.New("Invalid retention")
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	f, err := os.Open(filepath.Join(dir, "caption-history.jsonl"))
	if err == nil {
		defer f.Close()
		scan := bufio.NewScanner(f)
		scan.Buffer(nil, 512<<10)
		for scan.Scan() {
			var c Cue
			if json.Unmarshal(scan.Bytes(), &c) != nil || !validCue(c) || c.Time <= 0 {
				return errors.New("Cannot safely load caption history")
			}
			next.rows = append(next.rows, c)
		}
		if err := scan.Err(); err != nil {
			return err
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	sort.SliceStable(next.rows, func(i, j int) bool { return next.rows[i].Time < next.rows[j].Time })
	next.loaded = true
	*log = next
	return nil
}
func (log *cueLog) prune(dir string) error {
	if log.minutes == 0 {
		return nil
	}
	cutoff := time.Now().Add(-time.Duration(log.minutes) * time.Minute).UnixMilli()
	n := sort.Search(len(log.rows), func(i int) bool { return log.rows[i].Time > cutoff })
	if n == 0 {
		return nil
	}
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	for _, c := range log.rows[n:] {
		if err := enc.Encode(c); err != nil {
			return err
		}
	}
	if err := atomicWrite(filepath.Join(dir, "caption-history.jsonl"), buf.Bytes()); err != nil {
		return err
	}
	for _, c := range log.rows[:n] {
		_ = os.Remove(answerPath(dir, c.Time))
	}
	clear(log.rows[:n])
	log.rows = log.rows[n:]
	return nil
}
func answerPath(dir string, stamp int64) string {
	return filepath.Join(dir, "caption-translations", strconv.FormatInt(stamp, 10)+".txt")
}
func (s *Server) captions(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	var cue Cue
	var settings struct{ Minutes int }
	bad := errors.New("Invalid caption request")
	if r.Method == "POST" {
		if q.Has("retention") {
			if decode(w, r, &settings) != nil || settings.Minutes < 0 || settings.Minutes > 5256000 {
				fail(w, bad)
				return
			}
		} else if decode(w, r, &cue) != nil || !validCue(cue) {
			fail(w, bad)
			return
		}
	}
	s.captionMu.Lock()
	defer s.captionMu.Unlock()
	log := &s.history
	dir := s.dataRoot
	if err := log.load(dir); err != nil {
		fail(w, err)
		return
	}
	if q.Has("retention") && r.Method == "POST" {
		if err := atomicWrite(filepath.Join(dir, "caption-retention.json"), []byte(strconv.Itoa(settings.Minutes))); err != nil {
			fail(w, err)
			return
		}
		log.minutes = settings.Minutes
	}
	if err := log.prune(dir); err != nil {
		fail(w, err)
		return
	}
	if q.Has("retention") {
		jsonReply(w, log.minutes)
		return
	}
	if r.Method == "GET" {
		end := len(log.rows)
		if q.Has("before") {
			stamp, err := strconv.ParseInt(q.Get("before"), 10, 64)
			if err != nil || stamp <= 0 {
				fail(w, bad)
				return
			}
			end = sort.Search(end, func(i int) bool { return log.rows[i].Time >= stamp })
		}
		rows := []Cue{}
		var before int64
		for end > 0 && len(rows) < 50 {
			end--
			c := log.rows[end]
			if b, err := os.ReadFile(answerPath(dir, c.Time)); err == nil {
				c.Translation = string(b)
			}
			rows = append(rows, c)
		}
		if end > 0 {
			before = rows[len(rows)-1].Time
		}
		jsonReply(w, map[string]any{"rows": rows, "before": before})
		return
	}
	if q.Has("translation") {
		i := sort.Search(len(log.rows), func(i int) bool { return log.rows[i].Time >= cue.Time })
		if i == len(log.rows) || log.rows[i].Time != cue.Time || log.rows[i].Text != cue.Text {
			fail(w, bad)
			return
		}
		dest := answerPath(dir, cue.Time)
		if err := os.MkdirAll(filepath.Dir(dest), 0700); err != nil {
			fail(w, err)
			return
		}
		if err := atomicWrite(dest, []byte(cue.Translation)); err != nil {
			fail(w, err)
			return
		}
		jsonReply(w, true)
		return
	}
	cue.Time = time.Now().UnixMilli()
	if n := len(log.rows); n > 0 {
		cue.Time = max(cue.Time, log.rows[n-1].Time+1)
	}
	f, err := os.OpenFile(filepath.Join(dir, "caption-history.jsonl"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
	if err != nil {
		fail(w, err)
		return
	}
	err = json.NewEncoder(f).Encode(cue)
	closeErr := f.Close()
	if err != nil || closeErr != nil {
		fail(w, errors.Join(err, closeErr))
		return
	}
	log.rows = append(log.rows, cue)
	jsonReply(w, cue)
}
