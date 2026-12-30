package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
)

type Organizer struct {
	DueReviews map[string]map[string]bool `json:"dueReviews,omitempty"`
	Revision   uint64                     `json:"revision"`
	Decks      []json.RawMessage          `json:"decks"`
	Cards      []json.RawMessage          `json:"cards"`
	Habits     []json.RawMessage          `json:"habits"`
}

// Writes use an optimistic revision under the library lock, so a save from an
// older view cannot erase a just-recorded review or activity.
func (s *Server) organize(w http.ResponseWriter, r *http.Request) {
	l := s.lib
	l.mu.Lock()
	defer l.mu.Unlock()
	filename := filepath.Join(l.dir, "organizer.json")
	state := Organizer{Decks: []json.RawMessage{}, Cards: []json.RawMessage{}, Habits: []json.RawMessage{}}
	data, err := os.ReadFile(filename)
	if err == nil {
		err = json.Unmarshal(data, &state)
	}
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		fail(w, err)
		return
	}
	if r.Method == http.MethodGet {
		jsonReply(w, state)
		return
	}
	var next Organizer
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 32<<20)).Decode(&next); err != nil {
		fail(w, err)
		return
	}
	if next.Revision != state.Revision {
		w.WriteHeader(http.StatusConflict)
		return
	}
	if next.Decks == nil || next.Cards == nil || next.Habits == nil {
		http.Error(w, "Invalid organizer data", 400)
		return
	}
	next.Revision++
	encoded, err := json.Marshal(next)
	if err == nil {
		err = atomicWrite(filename, encoded)
	}
	if err != nil {
		fail(w, err)
		return
	}
	jsonReply(w, true)
}
