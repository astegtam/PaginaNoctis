package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

type Session struct {
	ID     string `json:"id"`
	Source string `json:"source"`
	Task   string `json:"task"`
	Label  string `json:"label"`
	Start  int64  `json:"start"`
	End    int64  `json:"end"`
}
type Task struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Created int64  `json:"created"`
	DoneDay string `json:"doneDay"`
}
type Durations struct {
	Work int `json:"work"`
	Rest int `json:"rest"`
}
type Focus struct {
	Revision    uint64             `json:"revision"`
	Sessions    map[string]Session `json:"sessions"`
	Tasks       map[string]Task    `json:"tasks"`
	Goal        int                `json:"goal"`
	GoalHistory map[string]int     `json:"goalHistory"`
	Durations   *Durations         `json:"durations,omitempty"`
	Rank        json.RawMessage    `json:"rank,omitempty"`
}

func validDay(day string) bool { _, err := time.Parse(time.DateOnly, day); return err == nil }
func validID(s string) bool {
	return len(s) > 0 && len(s) <= 128 && s != "__proto__" && s != "constructor" && s != "prototype"
}
func validGoal(n int) bool { return n > 0 && n <= 1440 }
func validSession(a Session) bool {
	return validID(a.ID) && (a.Source == "timer" || a.Source == "reading" || a.Source == "manual") && a.Start > 0 && a.End > a.Start && a.End < 253402300800000 && a.End-a.Start < 366*86400000 && len(a.Label) <= 8192 && len(a.Task) <= 256
}
func validTask(a Task) bool {
	return validID(a.ID) && strings.TrimSpace(a.Name) != "" && len(a.Name) <= 512 && (a.DoneDay == "" || validDay(a.DoneDay))
}
func validRank(b json.RawMessage) bool {
	if len(b) == 0 || string(b) == "null" {
		return true
	}
	var rank struct {
		Simple, Ghoul int
		Exam          *struct {
			Rank  int
			Start string
		}
		Notices []json.RawMessage
	}
	return len(b) < 512<<10 && json.Unmarshal(b, &rank) == nil && rank.Simple >= 0 && rank.Simple <= 10 && rank.Ghoul >= 0 && rank.Ghoul <= 6 && (rank.Exam == nil || rank.Exam.Rank >= 2 && rank.Exam.Rank <= 6 && validDay(rank.Exam.Start))
}
func validDurations(d *Durations) bool {
	return d == nil || d.Work > 0 && d.Work <= 10800 && d.Rest > 0 && d.Rest <= 3600
}

var errFocus = errors.New("Invalid focus data")

func readFocus(dir string) (Focus, error) {
	f := Focus{Goal: 60, Sessions: map[string]Session{}, Tasks: map[string]Task{}, GoalHistory: map[string]int{}}
	b, e := os.ReadFile(filepath.Join(dir, "focus.json"))
	if errors.Is(e, os.ErrNotExist) {
		return f, nil
	}
	if e != nil {
		return f, e
	}
	if json.Unmarshal(b, &f) != nil || !validGoal(f.Goal) || !validRank(f.Rank) || !validDurations(f.Durations) {
		return f, errFocus
	}
	if f.Sessions == nil {
		f.Sessions = map[string]Session{}
	}
	if f.Tasks == nil {
		f.Tasks = map[string]Task{}
	}
	if f.GoalHistory == nil {
		f.GoalHistory = map[string]int{}
	}
	for k, v := range f.Sessions {
		if k != v.ID || !validSession(v) {
			return f, errFocus
		}
	}
	for k, v := range f.Tasks {
		if k != v.ID || !validTask(v) {
			return f, errFocus
		}
	}
	for k, v := range f.GoalHistory {
		if !validDay(k) || !validGoal(v) {
			return f, errFocus
		}
	}
	return f, nil
}
func (s *Server) focus(w http.ResponseWriter, r *http.Request) {
	var patch struct {
		Revision  *uint64
		Task      *Task
		Session   *Session
		Goal      *int
		GoalDay   string
		Durations *Durations
		Rank      json.RawMessage
	}
	if r.Method == "POST" && decode(w, r, &patch) != nil {
		fail(w, errFocus)
		return
	}
	l := s.lib
	l.mu.Lock()
	defer l.mu.Unlock()
	state, e := readFocus(l.dir)
	if e != nil {
		fail(w, e)
		return
	}
	if r.Method == "GET" {
		jsonReply(w, state)
		return
	}
	// A running timer sends another checkpoint with the same ID. Only advance its end.
	switch {
	case patch.Session != nil:
		a := *patch.Session
		if !validSession(a) {
			fail(w, errFocus)
			return
		}
		if prior, ok := state.Sessions[a.ID]; ok {
			if prior.Start != a.Start || prior.Source != a.Source {
				fail(w, errFocus)
				return
			}
			if prior.End >= a.End {
				jsonReply(w, true)
				return
			}
		}
		state.Sessions[a.ID] = a
	case patch.Task != nil && validTask(*patch.Task):
		state.Tasks[patch.Task.ID] = *patch.Task
	case patch.Durations != nil && validDurations(patch.Durations):
		state.Durations = patch.Durations
	case patch.Goal != nil && validGoal(*patch.Goal) && validDay(patch.GoalDay):
		if len(state.GoalHistory) == 0 {
			state.GoalHistory["0001-01-01"] = state.Goal
		}
		state.Goal = *patch.Goal
		state.GoalHistory[patch.GoalDay] = state.Goal
	case patch.Rank != nil && validRank(patch.Rank):
		if patch.Revision == nil || state.Revision != *patch.Revision {
			w.WriteHeader(http.StatusConflict)
			return
		}
		state.Rank = patch.Rank
	default:
		fail(w, errFocus)
		return
	}
	state.Revision++
	b, e := json.Marshal(state)
	if e == nil {
		e = atomicWrite(filepath.Join(l.dir, "focus.json"), b)
	}
	if e != nil {
		fail(w, e)
		return
	}
	jsonReply(w, true)
}
