package main

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"
)

func TestDesktopInstall(t *testing.T) {
	dir := t.TempDir()
	for range 2 {
		shell, err := installShell(dir)
		if err != nil {
			t.Fatal(err)
		}
		for _, obsolete := range []string{"browser-extension", "browser-link.cjs", "chrome-caption.cjs"} {
			if _, err := os.Stat(filepath.Join(shell, obsolete)); !os.IsNotExist(err) {
				t.Fatal("unexpected browser component", obsolete)
			}
		}
		for _, name := range []string{"package.json", "branding.cjs", "app-id.txt", "PaginaNoctis.ico", "icon.png", "main.cjs", "preload.cjs", "ocr-pins.json", "latin.cjs", "latin-worker.mjs", "latin-pin.json", "ort/latin.json", "ort/ort.wasm.min.mjs", "ort/ort-wasm-simd-threaded.wasm.gz", "ort/ort-wasm-simd-threaded.mjs", "translation.cjs", "captions.cjs", "history.cjs", "focus-desktop.cjs"} {
			b, e := os.ReadFile(filepath.Join(shell, name))
			if e != nil || len(b) == 0 {
				t.Fatal(name, e)
			}
			if name == "PaginaNoctis.ico" {
				original, _ := desktopFiles.ReadFile("desktop/PaginaNoctis.ico")
				if !bytes.Equal(b, original) {
					t.Fatal("shortcut icon differs from PE input")
				}
			}

		}
	}
}

// Opt in only with the official offline ZIP next to the test executable.
func TestOfflineRepair(t *testing.T) {
	if os.Getenv("PN_OFFLINE_REPAIR") != "1" {
		t.Skip("requires local runtime archive")
	}
	dir := t.TempDir()
	first, err := installEngine(dir)
	if err != nil {
		t.Fatal(err)
	}
	if again, e := installEngine(dir); e != nil || again != first {
		t.Fatal("cache", e)
	}
	bad := filepath.Join(filepath.Dir(first), "version")
	info, err := os.Stat(bad)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(bad, make([]byte, info.Size()), 0600); err != nil {
		t.Fatal(err)
	}
	next, err := installEngine(dir)
	if err != nil || next == first {
		t.Fatal("repair", err)
	}
	pins, _ := runtimePins()
	if err = pins.verify(filepath.Dir(next)); err != nil {
		t.Fatal(err)
	}
}
