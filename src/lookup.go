package main

import (
	"context"
	"encoding/json"
	"html"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
)

var glossTag = regexp.MustCompile("<[^>]*>")

func lookup(w http.ResponseWriter, r *http.Request) {
	var p struct{ Word, Language string }
	if err := decode(w, r, &p); err != nil {
		fail(w, err)
		return
	}
	word := strings.TrimSpace(p.Word)
	if word == "" || len([]rune(word)) > 80 || strings.ContainsAny(word, "/\\") {
		jsonReply(w, []string{})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 7*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, "GET", "https://en.wiktionary.org/api/rest_v1/page/definition/"+url.PathEscape(word), nil)
	if err != nil {
		fail(w, err)
		return
	}
	req.Header.Set("User-Agent", "PaginaNoctis/15.1 (desktop e-book dictionary)")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		http.Error(w, "", 502)
		return
	}
	defer resp.Body.Close()
	result := []string{}
	if resp.StatusCode == 404 {
		jsonReply(w, result)
		return
	}
	if resp.StatusCode != 200 {
		http.Error(w, "", 502)
		return
	}
	var body map[string][]struct{ Definitions []struct{ Definition string } }
	err = json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(&body)
	if err != nil {
		http.Error(w, "", 502)
		return
	}
	for _, group := range body[strings.Split(strings.ToLower(p.Language), "-")[0]] {
		for _, sense := range group.Definitions {
			gloss := strings.TrimSpace(html.UnescapeString(glossTag.ReplaceAllString(sense.Definition, "")))
			if gloss != "" && len(result) < 24 {
				result = append(result, gloss)
			}
		}
	}
	jsonReply(w, result)
}
