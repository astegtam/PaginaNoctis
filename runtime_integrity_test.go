package main

import (
	"crypto/sha256"
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

func TestEmbeddedManifest(t *testing.T) {
	pins, err := runtimePins()
	if err != nil || len(pins) != 73 {
		t.Fatal(err, len(pins))
	}
	if root := os.Getenv("PN_TEST_ENGINE"); root != "" {
		if err = pins.verify(root); err != nil {
			t.Fatal(err)
		}
	}
}
func TestRuntimeReplacement(t *testing.T) {
	base := t.TempDir()
	const exe = "electron.exe"
	pins := runtimeFiles{exe: {4, fmt.Sprintf("%x", sha256.Sum256([]byte("good")))}}
	makeStage := func(body string) string {
		d, e := os.MkdirTemp(base, ".install-")
		if e != nil {
			t.Fatal(e)
		}
		if e = os.WriteFile(filepath.Join(d, exe), []byte(body), 0600); e != nil {
			t.Fatal(e)
		}
		return d
	}
	first, err := pins.activate(base, makeStage("good"))
	if err != nil || pins.installed(base) != first {
		t.Fatal(err)
	}
	if _, err = pins.activate(base, makeStage("evil")); err == nil || pins.installed(base) != first {
		t.Fatal("failed activation changed pointer")
	}
	if err = os.WriteFile(first, []byte("evil"), 0600); err != nil {
		t.Fatal(err)
	}
	if pins.installed(base) != "" {
		t.Fatal("equal length tampering")
	}
	fresh, err := pins.activate(base, makeStage("good"))
	if err != nil || fresh == first || pins.installed(base) != fresh {
		t.Fatal("repair", err)
	}
	extra := filepath.Join(filepath.Dir(fresh), "unexpected.dll")
	if err = os.WriteFile(extra, nil, 0600); err != nil {
		t.Fatal(err)
	}
	if pins.installed(base) != "" {
		t.Fatal("extra dll")
	}
	if err = os.Remove(extra); err != nil {
		t.Fatal(err)
	}
	if err = os.Remove(fresh); err != nil {
		t.Fatal(err)
	}
	if pins.installed(base) != "" {
		t.Fatal("missing exe")
	}
	if err = os.Symlink(first, fresh); err == nil && pins.installed(base) != "" {
		t.Fatal("symlink accepted")
	}
	if err = atomicWrite(activePointer(base), []byte("../outside")); err != nil || pins.installed(base) != "" {
		t.Fatal("invalid pointer")
	}
}
