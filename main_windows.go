package main

import (
	"context"
	"errors"
	"math"
	"os"
	"os/exec"
	"path/filepath"

	"strconv"
	"strings"
	"syscall"

	"unsafe"

	"github.com/ncruces/zenity"
	"golang.org/x/sys/windows"
)

func chooseFolder(title string) (string, error) {
	folder, err := zenity.SelectFile(zenity.Title(title), zenity.Directory())
	if errors.Is(err, zenity.ErrCanceled) {
		return "", nil
	}
	return folder, err
}
func chooseFiles(title, filter string) ([]string, error) {
	files, err := zenity.SelectFileMultiple(zenity.Title(title), zenity.FileFilters{
		{Name: filter, Patterns: []string{"*.epub", "*.pdf", "*.txt", "*.cbz", "*.djvu", "*.djv"}},
	})
	if errors.Is(err, zenity.ErrCanceled) {
		return nil, nil
	}
	return files, err
}
func openExternal(link string) error {
	target, err := windows.UTF16PtrFromString(link)
	if err != nil {
		return err
	}
	return windows.ShellExecute(0, nil, target, nil, nil, 1)
}
func speakNative(ctx context.Context, text, lang string, rate float64) error {
	script := `$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Speech
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $lang = $env:MUREKKEP_VOICE_LANGUAGE
  $wanted = $voice.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.TwoLetterISOLanguageName -eq $lang } | Select-Object -First 1
  if (-not $wanted) { throw 'Voice unavailable' }
  $voice.SelectVoice($wanted.VoiceInfo.Name)
  $voice.Rate = [int]$env:MUREKKEP_VOICE_RATE
  $voice.Speak([Console]::In.ReadToEnd())
} finally { $voice.Dispose() }`
	cmd := exec.CommandContext(ctx, "powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	cmd.Stdin = strings.NewReader(text)
	lang = strings.ToLower(strings.SplitN(lang, "-", 2)[0])
	speed := strconv.Itoa(int(math.Round(max(-8, min(8, (rate-1)*7)))))
	cmd.Env = append(os.Environ(), "MUREKKEP_VOICE_LANGUAGE="+lang, "MUREKKEP_VOICE_RATE="+speed)
	if err := cmd.Run(); err != nil {
		return errors.New("Çevrimdışı konuşma sesi bulunamadı.")
	}
	return nil
}
func message(title, body string) {
	user32 := windows.NewLazySystemDLL("user32.dll")
	text, _ := windows.UTF16PtrFromString(body)
	caption, _ := windows.UTF16PtrFromString(title)
	_, _, _ = user32.NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(text)), uintptr(unsafe.Pointer(caption)), 0x40)
}

// Keep the launcher and Electron in the same Windows taskbar group.
// The legacy mutex and profile directory below remain shared across upgrades.
func setLauncherIdentity() {
	data, err := desktopFiles.ReadFile("desktop/app-id.txt")
	if err != nil {
		return
	}
	id, err := windows.UTF16PtrFromString(strings.TrimSpace(string(data)))
	if err != nil {
		return
	}
	setID := windows.NewLazySystemDLL("shell32.dll").NewProc("SetCurrentProcessExplicitAppUserModelID")
	if setID.Find() == nil {
		setID.Call(uintptr(unsafe.Pointer(id)))
	}
}
func main() {
	setLauncherIdentity()
	dir := os.Getenv("LOCALAPPDATA")
	if dir == "" {
		dir, _ = os.UserConfigDir()
	}
	dir = filepath.Join(dir, "MurekkepReader")

	name, _ := windows.UTF16PtrFromString(`Local\MurekkepReader.Desktop`)
	handle, err := windows.CreateMutex(nil, false, name)
	if handle != 0 {
		defer windows.CloseHandle(handle)
	}
	if errors.Is(err, windows.ERROR_ALREADY_EXISTS) {
		title, _ := windows.UTF16PtrFromString("Pagina Noctis")
		user32 := windows.NewLazySystemDLL("user32.dll")
		hwnd, _, _ := user32.NewProc("FindWindowW").Call(0, uintptr(unsafe.Pointer(title)))
		if hwnd != 0 {
			user32.NewProc("ShowWindow").Call(hwnd, 9)
			user32.NewProc("SetForegroundWindow").Call(hwnd)
		} else {
			message("Pagina Noctis", "Pagina Noctis is already running. If you are updating, close the previous version and try again in a moment.")
		}
		return
	}
	if err != nil {
		message("Pagina Noctis", err.Error())
		return
	}
	engine, err := installEngine(dir)
	if err != nil {
		if !errors.Is(err, context.Canceled) {
			message("Pagina Noctis", err.Error()+"\n\nFor offline setup, place "+runtimeArchive+" next to PaginaNoctis.exe.")
		}
		return
	}
	shell, err := installShell(dir)
	if err != nil {
		message("Pagina Noctis", err.Error())
		return
	}
	server, link, err := launch(dir, true)
	if err != nil {
		message("Pagina Noctis", err.Error())
		return
	}
	defer stop(server)
	if err := runDesktop(engine, shell, link, filepath.Join(dir, "DesktopProfile")); err != nil {
		message("Pagina Noctis", "The desktop window could not start. "+err.Error())
	}
}
