package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"image/jpeg"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

func (s *Server) cardImage(w http.ResponseWriter, r *http.Request, route string) {
	dir := filepath.Join(s.lib.dir, "card-images")
	if r.Method == "GET" {
		id := strings.TrimPrefix(route, "card-image/")
		if !bookID.MatchString(id) {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "image/jpeg")
		http.ServeFile(w, r, filepath.Join(dir, id))
		return
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 2<<20))
	if err != nil {
		fail(w, err)
		return
	}
	img, err := jpeg.DecodeConfig(bytes.NewReader(data))
	if err != nil || img.Width > 3000 || img.Height > 3000 {
		http.Error(w, "Invalid card image", 400)
		return
	}
	sum := sha256.Sum256(data)
	id := hex.EncodeToString(sum[:])
	if err = os.MkdirAll(dir, 0700); err == nil {
		err = atomicWrite(filepath.Join(dir, id), data)
	}
	if err != nil {
		fail(w, err)
		return
	}
	jsonReply(w, id)
}
