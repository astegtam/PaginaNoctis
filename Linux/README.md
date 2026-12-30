# Pagina Noctis for Linux x64

This is a portable native Linux launcher with a local Go library service and an Electron desktop window. It targets current x86-64 desktop installations of Debian, Linux Mint, Ubuntu and Kali. No Wine, root privileges or package installation is required on a system with the desktop dependencies and sandbox support below. The package is unsigned. Verify its SHA-256 using a trusted copy of the checksums.

## Start

[Download the archive](https://github.com/astegtam/PaginaNoctis/releases/download/linux/PaginaNoctis-linux-x64.tar.gz). In the download directory, run the following commands.

```sh
tar -xzf PaginaNoctis-linux-x64.tar.gz
cd PaginaNoctis
./pagina-noctis
```

Use a normal desktop user and an executable filesystem. Keep this terminal open during the first run. If a file manager silently closes the app, launch it from a terminal to see errors. Only one instance can use a profile. No system files or desktop entries are installed.

At first launch the app downloads [Electron 45.8.2 for Linux x64](https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-linux-x64.zip) over HTTPS (119 MiB). Allow about 500 MiB free for setup. For an offline start, put the original unopened `electron-v45.8.2-linux-x64.zip` beside `pagina-noctis`. Its expected SHA-256 is `fac4e412c83c71d4fe78c098aba46486db84e76e7511bce28dfe914ee2c737a3`. The app checks the ZIP before extraction and all 72 runtime files before use. Corrupt installations are set aside after verification of a replacement. A damaged offline ZIP must be removed or replaced.

## Using the app

- Import books via **Library** and **+**. In Settings, enter an absolute folder path for rescanning. Linux speech availability depends on the system.
- Books, notes and progress live under `$XDG_DATA_HOME/pagina-noctis/library`. The default base is `~/.local/share/pagina-noctis`. Keep the entire base directory when moving your profile, including `profile` for preferences, downloaded models and additional subtitle history. Back it up while the reader is closed. Replacing the launcher preserves it.
- In **Subtitle capture**, select a window or screen and draw a rectangle over visible subtitles. Stop before displaying sensitive content. OCR is local. English is included. Other OCR languages and the optional Latin PaddleOCR model may require downloads. Online translations send recognized text to Google Translate and sometimes MyMemory. No browser extension is needed.
- X11 supports manual selection of screens and windows. Wayland capture depends on PipeWire, xdg-desktop-portal and the desktop's matching portal backend. The system may prompt for a single source. Overlay placement, always-on-top and capture exclusion depend on the compositor. Keep the overlay outside the selected area. Use an X11 login if the portal cannot provide a source. Protected video may be blank.

## Compatibility and security

Use a current glibc desktop with GTK 3, NSS, ATK, GBM, X11 libraries, ALSA and xdg-utils. Package names vary, including t64 variants. If graphics initialization fails, try `PAGINA_SOFTWARE_RENDERING=1 ./pagina-noctis`. The Chromium renderer sandbox stays enabled. Some Ubuntu and derivative AppArmor profiles restrict unprivileged user namespaces for unpackaged applications. If sandbox startup fails, use an administrator-approved application policy or a supported desktop. Do not disable sandboxing, change global security settings or set setuid bits on the downloaded files.

## Source build

From the repository root with Go 1.26.12, GNU tar and gzip, run `bash Linux/build.sh`. The output is `Linux/dist/PaginaNoctis-linux-x64.tar.gz`. The build uses the shared module in [src](../src/) and the [original package documentation](../docs/linux-package/).

See [checks and source layout](../docs/) for tests and runtime verification.
