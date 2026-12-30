# Developer guide

[Privacy and subtitle recognition](privacy-and-ocr.md)

## Source layout

- [Windows x64](../Windows/) and [Linux x64](../Linux/) contain build scripts and installation instructions. Build from the repository root.
- [src](../src/) is the single Go module. The platform-specific Go files live beside the common code because they share one package. Go selects them by filename and build constraint. Embedded assets, tests and vendored dependencies stay relative to this module.
- [linux-package](linux-package/) contains the exact documents included in the published Linux archive. They retain the release layout and commands for reproducibility. Use the platform instructions above for this checkout.

## Licenses and artwork

The [MIT license](../LICENSE), [third-party credits](linux-package/THIRD_PARTY.md), [notices](../src/web/assets/notices.txt) and [artwork provenance](linux-package/ASSETS.md) accompany the shared source. The [book SVG](../src/artwork/book.svg) and [icon generator](../src/tools/book-icon.cjs) are in the module.

## Building

Run the scripts from the checkout root. [Windows x64](../Windows/) has PowerShell and Bash entry points. [Linux x64](../Linux/) uses Bash. Both read the same Go module in `src/` and write to a platform-specific `dist/` directory. Only the Linux package includes the frozen Markdown files in `docs/linux-package/`.

### Windows build

Use the official Go 1.26.12 toolchain. The build targets Windows 10/11 x64. No previous application, downloaded Electron runtime, private profile, npm, Python, compiler for C, or signing certificate is needed to compile the EXE. The Go modules and static web dependencies are in the tree. All first-party JavaScript is included as source. Third-party fonts, trained OCR data, JS distributions and WebAssembly are shipped as runtime assets. Keep the vendor directories intact. The PDF worker and Tesseract WASM are stored as lossless gzip files. The Go asset server streams their original contents to the reader.

From the repository root in PowerShell, run

```powershell
.\Windows\build.ps1
Get-FileHash .\Windows\dist\PaginaNoctis.exe -Algorithm SHA256
```

From the repository root on Linux x64, run

```sh
bash Windows/build.sh
sha256sum Windows/dist/PaginaNoctis.exe
```

Both scripts use local Go tools, disable dependency downloads, generate the Windows icon and version resource from source, then build with CGO disabled. Compare the output to the supplied checksum. Use the same Linux toolchain for the reference build. The scripts intentionally remove their generated .syso intermediate. Do not mix in old generated resources. Windows users with restricted PowerShell can run the Go commands from build.ps1 directly.

### Windows first launch

Run Windows/dist/PaginaNoctis.exe. The launcher installs Electron 45.8.2 once for the current Windows user. It verifies the official archive SHA-256 before extraction. It checks every runtime file against the embedded manifest on each launch. A mismatched tree triggers a fresh install in a different generation. The active pointer changes only after verification. A damaged old generation is left inactive. It does not depend on Microsoft Edge WebView2 or a browser extension. For offline installation, put the unopened [official Windows x64 archive](https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-win32-x64.zip) beside the EXE with its original name. Its SHA-256 is `995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3`.

Close any earlier edition before upgrading. Existing installations use the same local profile and single-instance identifier. Back up your library before switching versions. The app preserves the previous data directory under %LOCALAPPDATA%\MurekkepReader. Full migration from every private build has not been tested. Testing in a fresh Windows account avoids touching the current library. The release has no Authenticode signature.

The application uses a random session URL on the loopback interface. The Go service checks the host, origin and random path. Closing the reader flushes pending writes. The launcher owns the browser process tree through a Windows job.
### Linux build

Run `bash Linux/build.sh` with Go 1.26.12, GNU tar and gzip. The result is `Linux/dist/PaginaNoctis-linux-x64.tar.gz`. See [Linux setup and sandbox requirements](../Linux/README.md).

## Checks

Run these commands from the repository root with Go 1.26.12 and Node.js 24.

```sh
cd src
go test -mod=vendor ./...
go vet -mod=vendor ./...
node --test tests/*.test.cjs
```

All paths below are relative to `src/`. With Inkscape 1.4 available, `node tools/book-icon.cjs --check` verifies the generated icon sizes. Set `PN_LINUX_ENGINE` to an extracted official Linux runtime to include its manifest check. Run `python3 tools/linux-manifest.py electron-v45.8.2-linux-x64.zip` to compare with `electron-linux-files.json`.

For the optional model, run `python3 tools/verify-latin.py` with PyYAML to compare release pins to the publisher. Set PN_MODEL_FIXTURE to an absolute path to the verified inference.onnx to include the persistence and resource test in `node --test tests/*.test.cjs`.

Run tests/latin-smoke.cjs in place of tests/smoke.cjs with the temporary profile described below. By default it exercises the official download. A PN_MODEL_FIXTURE replaces the response body for offline testing. PN_CAPTURE_FIXTURE=1 additionally runs real screen capture of a synthetic window on an isolated test display. Use only a disposable profile. The test removes the downloaded model. The printed CPU metric measures the worker after the first result in units of one core. Peak RSS covers the worker process, including startup.


Run `node --test tests/*.test.cjs` with Node 24. Run `python3 tools/verify-upstream.py` for the optional online package checks. Use `python3 tools/electron-manifest.py electron-v45.8.2-win32-x64.zip` to print the official verified file manifest for comparison. Set PN_TEST_ENGINE to an extracted clean runtime directory to verify it during Go tests. On Windows, compile the tests with `go test -c`, place the official ZIP next to the test executable, set PN_OFFLINE_REPAIR=1 and run from the source root to exercise installation and repair. The test only modifies a temporary copy.

With Go available in PATH run `go test -mod=vendor ./...` and `go vet -mod=vendor ./...`. On Windows these include a two-pass installation test in a temporary directory. The other tests exercise import, state persistence, focus checkpoints, revision conflicts, backup round trips, expired captions, invalid requests and origin checks. The optional tests/instance.py runs with Windows Python in a clean test profile: pass only the new EXE path. It creates a temporary window and mutex, and verifies restoration and dialog branding. Do not run that fixture with another reader open.

For the optional Linux renderer test, run `go run -tags devserver . -data /path/to/empty-test-data` and keep its printed local session URL private. Set MUREKKEP_SESSION to that URL and MUREKKEP_PROFILE to a temporary absolute directory, then run `electron tests/smoke.cjs` with Electron 45.8.2 and an available display. This tests the real Go API and the Electron UI. Use only a temporary profile.

## Distribution

Read [ASSETS.md](linux-package/ASSETS.md), [THIRD_PARTY.md](linux-package/THIRD_PARTY.md) and [LICENSE](../LICENSE). Keep the original copyright notices. Commit only project sources and their dependencies. Do not add a library, backups, user profiles, screenshots, store credentials or output binaries. The historical project identifier appears in internal paths and legal notices.
