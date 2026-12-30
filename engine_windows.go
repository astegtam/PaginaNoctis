package main

import (
	"archive/zip"
	"context"
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/ncruces/zenity"
)

//go:embed desktop/*
var desktopFiles embed.FS

const runtimeArchive = "electron-v" + runtimeVersion + "-win32-x64.zip"
const runtimeURL = "https://github.com/electron/electron/releases/download/v" + runtimeVersion + "/" + runtimeArchive

type progressWriter struct {
	dialog         zenity.ProgressDialog
	total, written int64
	last           int
}

func (w *progressWriter) Write(data []byte) (int, error) {
	w.written += int64(len(data))
	if w.total > 0 {
		percent := int(min(int64(80), w.written*80/w.total))
		if percent > w.last {
			w.last = percent
			_ = w.dialog.Value(percent)
		}
	}
	return len(data), nil
}
func installEngine(dir string) (string, error) {
	base := filepath.Join(dir, "desktop-runtime")
	pins, err := runtimePins()
	if err != nil {
		return "", err
	}
	if engine := pins.installed(base); engine != "" {
		return engine, nil
	}
	if err := os.MkdirAll(base, 0700); err != nil {
		return "", err
	}
	stage, err := os.MkdirTemp(base, ".install-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(stage)
	progress, err := zenity.Progress(zenity.Title("Pagina Noctis • Desktop setup"), zenity.MaxValue(100))
	if err != nil {
		return "", err
	}
	defer progress.Close()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go func() {
		select {
		case <-progress.Done():
			cancel()
		case <-ctx.Done():
		}
	}()
	exe, err := os.Executable()
	if err != nil {
		return "", err
	}
	src, err := os.Open(filepath.Join(filepath.Dir(exe), runtimeArchive))
	var source io.ReadCloser
	var size int64
	if err == nil {
		source = src
		if info, e := src.Stat(); e == nil {
			size = info.Size()
		}
		_ = progress.Text("Verifying the offline desktop engine…")
	} else if os.IsNotExist(err) {
		_ = progress.Text("Downloading the verified desktop engine (159 MB)…")
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, runtimeURL, nil)
		if err != nil {
			return "", err
		}
		response, err := (&http.Client{Timeout: 15 * time.Minute}).Do(req)
		if err != nil {
			return "", err
		}
		if response.StatusCode != 200 {
			response.Body.Close()
			return "", fmt.Errorf("Desktop engine download: %s", response.Status)
		}
		source = response.Body
		size = response.ContentLength
	} else {
		return "", err
	}
	defer source.Close()
	cache, err := os.CreateTemp(base, ".engine-*.zip")
	if err != nil {
		return "", err
	}
	defer os.Remove(cache.Name())
	digest := sha256.New()
	_, err = io.Copy(io.MultiWriter(cache, digest, &progressWriter{dialog: progress, total: size}), io.LimitReader(source, 180<<20))
	closeErr := cache.Close()
	if err != nil {
		return "", err
	}
	if closeErr != nil {
		return "", closeErr
	}
	if hex.EncodeToString(digest.Sum(nil)) != runtimeHash {
		return "", errors.New("The desktop engine archive did not pass its integrity check.")
	}
	_ = progress.Text("Installing the desktop window…")
	z, err := zip.OpenReader(cache.Name())
	if err != nil {
		return "", err
	}
	defer z.Close()
	for i, f := range z.File {
		if err := ctx.Err(); err != nil {
			return "", err
		}
		name := filepath.FromSlash(strings.TrimSuffix(f.Name, "/"))
		if !filepath.IsLocal(name) {
			return "", errors.New("Invalid engine archive path.")
		}
		dest := filepath.Join(stage, name)
		if f.FileInfo().IsDir() {
			if err = os.MkdirAll(dest, 0700); err != nil {
				return "", err
			}
			continue
		}
		if err = os.MkdirAll(filepath.Dir(dest), 0700); err != nil {
			return "", err
		}
		if err = extractEngineFile(f, dest); err != nil {
			return "", err
		}
		_ = progress.Value(80 + (i+1)*19/len(z.File))
	}
	if err := ctx.Err(); err != nil {
		return "", err
	}
	return pins.activate(base, stage)

}
func extractEngineFile(f *zip.File, name string) error {
	src, err := f.Open()
	if err != nil {
		return err
	}
	defer src.Close()
	dest, err := os.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	_, err = io.Copy(dest, src)
	closeErr := dest.Close()
	if err != nil {
		return err
	}
	return closeErr
}
func installShell(dir string) (string, error) {
	// Install only the embedded shell. Preserve existing user files.
	shell := filepath.Join(dir, "desktop-app")
	err := fs.WalkDir(desktopFiles, "desktop", func(name string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if name == "desktop" {
			return os.MkdirAll(shell, 0700)
		}
		target := filepath.Join(shell, filepath.FromSlash(strings.TrimPrefix(name, "desktop/")))
		if entry.IsDir() {
			return os.MkdirAll(target, 0700)
		}
		data, err := desktopFiles.ReadFile(name)
		if err != nil {
			return err
		}
		return atomicWrite(target, data)
	})
	return shell, err
}
