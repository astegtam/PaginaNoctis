//go:build !windows && (!linux || devserver)

package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"os"
	"os/exec"
)

func chooseFolder(string) (string, error)          { return "", errors.New("Klasör yolunu gir.") }
func chooseFiles(string, string) ([]string, error) { return nil, nil }
func openExternal(link string) error               { return exec.Command("xdg-open", link).Start() }
func speakNative(context.Context, string, string, float64) error {
	return errors.New("Sistem sesi kullanılamıyor.")
}
func main() {
	dir := flag.String("data", "./test-library", "Kütüphane klasörü")
	flag.Parse()
	server, url, err := launch(*dir, false)
	if err != nil {
		log.Fatal(err)
	}
	defer stop(server)
	fmt.Fprintln(os.Stdout, url)
	select {}
}
