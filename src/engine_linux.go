//go:build !devserver

package main

import (
	"archive/zip"
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

const linuxArchive = "electron-v" + runtimeVersion + "-linux-x64.zip"
const linuxDigest = "fac4e412c83c71d4fe78c098aba46486db84e76e7511bce28dfe914ee2c737a3"
const linuxSize = 124257934

//go:embed electron-linux-files.json
var linuxManifest []byte

func getLinuxRuntime(ctx context.Context, folder string, stage *os.File) error {
	var in io.ReadCloser
	file, err := os.Open(filepath.Join(folder, linuxArchive))
	if err == nil {
		in = file
	} else if os.IsNotExist(err) {
		fmt.Fprintln(os.Stderr, "Downloading verified Electron runtime for Linux (119 MiB)…")
		req, err := http.NewRequestWithContext(ctx, "GET", "https://github.com/electron/electron/releases/download/v"+runtimeVersion+"/"+linuxArchive, nil)
		if err != nil {
			return err
		}
		client := http.Client{Timeout: 10 * time.Minute, CheckRedirect: func(r *http.Request, via []*http.Request) error {
			if r.URL.Scheme != "https" || len(via) > 6 {
				return errors.New("Invalid runtime redirect")
			}
			return nil
		}}
		response, err := client.Do(req)
		if err != nil {
			return err
		}
		if response.StatusCode != 200 {
			response.Body.Close()
			return fmt.Errorf("Download returned %s", response.Status)
		}
		in = response.Body
	} else {
		return err
	}
	defer in.Close()
	h := sha256.New()
	n, err := io.Copy(io.MultiWriter(stage, h), io.LimitReader(in, linuxSize+1))
	if err != nil {
		return err
	}
	if n != linuxSize || hex.EncodeToString(h.Sum(nil)) != linuxDigest {
		return errors.New("Invalid Electron archive size or SHA-256.")
	}
	return nil
}

func extractLinux(file *os.File, dest string, pins runtimeFiles) error {
	z, err := zip.NewReader(file, linuxSize)
	if err != nil {
		return err
	}
	for _, item := range z.File {
		if item.FileInfo().IsDir() {
			continue
		}
		pin, ok := pins[item.Name]
		if !ok || !item.Mode().IsRegular() || !filepath.IsLocal(item.Name) || item.UncompressedSize64 != uint64(pin.Size) {
			return errors.New("Unexpected archive entry")
		}
		path := filepath.Join(dest, item.Name)
		if err = os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			return err
		}
		mode := os.FileMode(0600)
		if item.Name == "electron" || item.Name == "chrome_crashpad_handler" {
			mode = 0700
		}
		if err = extractLinuxFile(item, path, mode, pin.Size); err != nil {
			return err
		}
	}
	return pins.verify(dest)
}
func extractLinuxFile(item *zip.File, path string, mode os.FileMode, size int64) error {
	r, err := item.Open()
	if err != nil {
		return err
	}
	defer r.Close()
	out, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, mode)
	if err != nil {
		return err
	}
	_, err = io.Copy(out, io.LimitReader(r, size+1))
	closeErr := out.Close()
	if err != nil {
		return err
	}
	return closeErr
}
func linuxEngine(ctx context.Context, root, folder string) (string, error) {
	var pins runtimeFiles
	if json.Unmarshal(linuxManifest, &pins) != nil || pins["electron"].Size <= 0 {
		return "", errors.New("Missing Linux runtime pins")
	}
	base := filepath.Join(root, "runtime")
	if err := privateDir(base); err != nil {
		return "", err
	}
	target := filepath.Join(base, "v"+runtimeVersion)
	engine := filepath.Join(target, "electron")
	if pins.verify(target) == nil {
		if err := os.Chmod(filepath.Join(target, "chrome_crashpad_handler"), 0700); err != nil {
			return "", err
		}
		return engine, os.Chmod(engine, 0700)
	}
	tmp, err := os.CreateTemp(base, ".download-")
	if err != nil {
		return "", err
	}
	defer os.Remove(tmp.Name())
	defer tmp.Close()
	if err = getLinuxRuntime(ctx, folder, tmp); err != nil {
		return "", err
	}
	stage, err := os.MkdirTemp(base, ".install-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(stage)
	if err = extractLinux(tmp, stage, pins); err != nil {
		return "", err
	}
	if err = ctx.Err(); err != nil {
		return "", err
	}
	if _, err = os.Lstat(target); err == nil {
		if err = os.Rename(target, stage+".invalid"); err != nil {
			return "", err
		}
	} else if !os.IsNotExist(err) {
		return "", err
	}
	if err = os.Rename(stage, target); err != nil {
		return "", err
	}
	return engine, nil
}
