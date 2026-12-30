package main

import (
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

const runtimeVersion = "45.8.2"
const runtimeHash = "995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3"

//go:embed electron-files.json
var runtimeManifest []byte

type runtimeFiles map[string]struct {
	Size   int64
	SHA256 string
}

func runtimePins() (runtimeFiles, error) {
	var pins runtimeFiles
	if json.Unmarshal(runtimeManifest, &pins) != nil || pins["electron.exe"].Size <= 0 {
		return nil, errors.New("Invalid embedded runtime manifest.")
	}
	return pins, nil
}

func (pins runtimeFiles) verify(root string) error {
	invalid := errors.New("Desktop runtime integrity check failed.")
	directories := map[string]bool{".": true}
	for name := range pins {
		for d := filepath.Dir(filepath.FromSlash(name)); d != "."; d = filepath.Dir(d) {
			directories[d] = true
		}
	}
	count := 0
	err := filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		name, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		info, err := os.Lstat(path)
		if err != nil {
			return err
		}
		if info.IsDir() && directories[name] {
			return nil
		}
		pin, ok := pins[filepath.ToSlash(name)]
		if !ok || !info.Mode().IsRegular() || info.Size() != pin.Size {
			return invalid
		}
		f, err := os.Open(path)
		if err != nil {
			return err
		}
		defer f.Close()
		digest := sha256.New()
		n, err := io.Copy(digest, io.LimitReader(f, pin.Size+1))
		if err != nil || n != pin.Size || hex.EncodeToString(digest.Sum(nil)) != pin.SHA256 {
			return invalid
		}
		count++
		return nil
	})
	if err != nil {
		return err
	}
	if count != len(pins) || count == 0 {
		return invalid
	}
	return nil
}

const generationPrefix = "v" + runtimeVersion + "-"

func activePointer(base string) string { return filepath.Join(base, "v"+runtimeVersion+".active") }

func (pins runtimeFiles) installed(base string) string {
	p := activePointer(base)
	info, err := os.Lstat(p)
	if err != nil || !info.Mode().IsRegular() || info.Size() > 96 {
		return ""
	}
	data, err := os.ReadFile(p)
	if err != nil {
		return ""
	}
	suffix, ok := strings.CutPrefix(string(data), generationPrefix)
	if !ok || suffix == "" || strings.Trim(suffix, "0123456789") != "" {
		return ""
	}
	target := filepath.Join(base, string(data))
	if pins.verify(target) != nil {
		return ""
	}
	return filepath.Join(target, "electron.exe")
}

// Never patch an active tree in place. Only switch the small pointer after
// the complete, independently extracted generation passes verification.
func (pins runtimeFiles) activate(base, stage string) (string, error) {
	if err := pins.verify(stage); err != nil {
		return "", err
	}
	name := generationPrefix + strings.TrimPrefix(filepath.Base(stage), ".install-")
	target := filepath.Join(base, name)
	if err := os.Rename(stage, target); err != nil {
		return "", err
	}
	if err := atomicWrite(activePointer(base), []byte(name)); err != nil {
		os.RemoveAll(target)
		return "", err
	}
	return filepath.Join(target, "electron.exe"), nil
}
