//go:build !devserver

package main

import (
	"context"
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"
)

//go:embed desktop/*
var linuxShell embed.FS

// Use Chromium's file chooser and the existing folder-path UI on Linux.
func chooseFolder(string) (string, error) { return "", errors.New("Enter a folder path.") }
func chooseFiles(string, string) ([]string, error) {
	return nil, errors.New("Use the library file picker.")
}
func openExternal(link string) error {
	cmd := exec.Command("xdg-open", link)
	if err := cmd.Start(); err != nil {
		return err
	}
	go cmd.Wait()
	return nil
}
func speakNative(context.Context, string, string, float64) error {
	return errors.New("System voice unavailable.")
}

func privateDir(path string) error {
	if !filepath.IsAbs(path) {
		return errors.New("Expected an absolute profile path")
	}
	if err := os.MkdirAll(path, 0700); err != nil {
		return err
	}
	info, err := os.Lstat(path)
	if err != nil {
		return err
	}
	if !info.IsDir() || info.Sys().(*syscall.Stat_t).Uid != uint32(os.Getuid()) || info.Mode().Perm()&0077 != 0 {
		return fmt.Errorf("Use a private directory owned by your account: %s", path)
	}
	return nil
}
func desktopLinux(ctx context.Context) error {
	if os.Geteuid() == 0 {
		return errors.New("Run Pagina Noctis as your desktop user, without sudo.")
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return err
	}
	root := os.Getenv("XDG_DATA_HOME")
	if !filepath.IsAbs(root) {
		root = filepath.Join(home, ".local", "share")
	}
	root = filepath.Join(root, "pagina-noctis")
	profile := filepath.Join(root, "profile")
	for _, dir := range []string{root, profile} {
		if err = privateDir(dir); err != nil {
			return err
		}
	}
	lock, err := os.Open(root)
	if err != nil {
		return err
	}
	defer lock.Close()
	if err = syscall.Flock(int(lock.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		return errors.New("Pagina Noctis is already running or the profile cannot be locked.")
	}
	launcher, err := os.Executable()
	if err != nil {
		return err
	}
	engine, err := linuxEngine(ctx, root, filepath.Dir(launcher))
	if err != nil {
		return fmt.Errorf("Electron setup failed. Place the official %s next to the launcher for offline setup. %w", linuxArchive, err)
	}
	shell, err := os.MkdirTemp(root, ".shell-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(shell)
	files, err := fs.Sub(linuxShell, "desktop")
	if err != nil {
		return err
	}
	if err = os.CopyFS(shell, files); err != nil {
		return err
	}
	server, endpoint, err := launch(filepath.Join(root, "library"), false)
	if err != nil {
		return err
	}
	defer stop(server)
	cmd := exec.Command(engine, "--enable-sandbox", "--class=PaginaNoctis", "--user-data-dir="+profile, shell)
	for _, v := range os.Environ() {
		key, _, _ := strings.Cut(v, "=")
		if strings.HasPrefix(key, "ELECTRON_") || strings.HasPrefix(key, "MUREKKEP_") || key == "NODE_OPTIONS" || key == "NODE_PATH" || key == "CHROME_DEVEL_SANDBOX" {
			continue
		}
		cmd.Env = append(cmd.Env, v)
	}
	cmd.Env = append(cmd.Env, "MUREKKEP_SESSION="+endpoint, "MUREKKEP_PROFILE="+profile)
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	// Keep the spawning thread alive while Linux monitors parent death.
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true, Pdeathsig: syscall.SIGTERM}
	if err = cmd.Start(); err != nil {
		return err
	}
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()
	select {
	case err = <-done:
	case <-ctx.Done():
		cmd.Process.Signal(syscall.SIGTERM)
		select {
		case err = <-done:
		case <-time.After(5 * time.Second):
			cmd.Process.Kill()
			err = <-done
		}
	}
	if err != nil {
		return fmt.Errorf("Desktop exited (%w). Check GTK/NSS dependencies and user namespace sandbox support.", err)
	}
	return nil
}
func main() {
	syscall.Umask(0077)
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	if err := desktopLinux(ctx); err != nil {
		fmt.Fprintln(os.Stderr, err)
		if os.Getenv("DISPLAY") != "" || os.Getenv("WAYLAND_DISPLAY") != "" {
			if _, e := exec.LookPath("zenity"); e == nil {
				exec.Command("zenity", "--error", "--no-markup", "--title=Pagina Noctis", "--text="+err.Error()).Run()
			}
		}
		os.Exit(1)
	}
}
