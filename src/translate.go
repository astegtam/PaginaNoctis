package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"
)

func translateWord(w http.ResponseWriter, r *http.Request) {
	var p struct {
		Word, Source, Target string
		Selection            bool
	}
	if err := decode(w, r, &p); err != nil {
		fail(w, err)
		return
	}
	allowed := captionLanguages
	word := strings.TrimSpace(p.Word)
	limit := 80
	if p.Selection {
		limit = 4000
	}
	if word == "" || utf8.RuneCountInString(word) > limit || !allowed[p.Target] {
		fail(w, errors.New("Invalid selection or language"))
		return
	}
	if !allowed[p.Source] {
		p.Source = "auto"
	}
	query := url.Values{"client": {"gtx"}, "dt": {"t"}, "sl": {p.Source}, "tl": {p.Target}, "q": {word}}
	ctx, cancel := context.WithTimeout(r.Context(), 12*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, "GET", "https://translate.googleapis.com/translate_a/single?"+query.Encode(), nil)
	if err != nil {
		fail(w, err)
		return
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		http.Error(w, "Translation service unavailable", 502)
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		http.Error(w, "Translation service unavailable", resp.StatusCode)
		return
	}
	var body []json.RawMessage
	var segments [][]json.RawMessage
	if json.NewDecoder(io.LimitReader(resp.Body, 2<<20)).Decode(&body) != nil || len(body) == 0 || json.Unmarshal(body[0], &segments) != nil {
		http.Error(w, "Invalid translation", 502)
		return
	}
	var result strings.Builder
	for _, s := range segments {
		var part string
		if len(s) > 0 && json.Unmarshal(s[0], &part) == nil {
			result.WriteString(part)
		}
	}
	if result.Len() == 0 {
		http.Error(w, "Translation unavailable", 502)
		return
	}
	jsonReply(w, result.String())
}
