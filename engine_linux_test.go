//go:build !devserver

package main

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestLinuxManifest(t *testing.T) {
	var pins runtimeFiles
	if json.Unmarshal(linuxManifest, &pins) != nil || len(pins) != 72 || pins["electron"].Size <= 0 {
		t.Fatal("missing manifest")
	}
	if dir := os.Getenv("PN_LINUX_ENGINE"); dir != "" {
		if err := pins.verify(dir); err != nil {
			t.Fatal(err)
		}
	}
}
func TestLinuxUntrustedRuntime(t *testing.T) {
	dir := t.TempDir()
	base := filepath.Join(dir, "runtime")
	target := filepath.Join(base, "v"+runtimeVersion)
	if err := os.MkdirAll(target, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(target, "electron"), []byte("corrupt"), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, linuxArchive), []byte("untrusted"), 0600); err != nil {
		t.Fatal(err)
	}
	if exe, err := linuxEngine(context.Background(), dir, dir); err == nil || exe != "" {
		t.Fatal("unverified engine accepted")
	}
	if files, err := os.ReadDir(base); err != nil || len(files) != 1 {
		t.Fatal("partial download left behind")
	}
	if err := os.Symlink(target, filepath.Join(dir, "link")); err != nil {
		t.Fatal(err)
	}
	if privateDir(filepath.Join(dir, "link")) == nil {
		t.Fatal("profile symlink accepted")
	}
}
