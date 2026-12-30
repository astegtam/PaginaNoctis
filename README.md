# Pagina Noctis

Pagina Noctis is a Windows and Linux desktop reader for language learners. Keep a sentence from a book or a video, check its meaning and practise it later without retyping the original.

## Download

- [Windows x64 (.exe)](https://github.com/astegtam/PaginaNoctis/releases/download/windows/PaginaNoctis.exe)
- [Linux x64 (.tar.gz)](https://github.com/astegtam/PaginaNoctis/releases/download/linux/PaginaNoctis-linux-x64.tar.gz)
- [Release notes and checksums](https://github.com/astegtam/PaginaNoctis/releases)

## Getting started

For the portable **Linux x64** build, see [Linux setup, privacy and limitations](LINUX.md). Run `bash build-linux.sh` to build it from source.

1. Save `PaginaNoctis.exe` in a permanent folder on Windows 10 or 11 x64. Close any running copy before opening it. The first launch normally downloads the Electron runtime.
2. In **Library**, use **+** to add a book. To revisit a folder, add it in **Settings**. The sample book gives you a place to try the reader.
3. Select a word or sentence. Highlight it, add a note, translate it or save it to **Carts**. Include enough context to remember how the word was used.
4. Open **Carts** to review your cards. Rate each answer to schedule the next review. Use **Focus** for a timed reading session and **Habits** for recurring goals.

**Unsigned Windows executable.** Windows may display an unknown publisher warning. Verify the SHA-256 digest against a trusted copy of the release checksums before opening the file. A matching checksum confirms the file contents, not the identity of the publisher.

```powershell
Get-FileHash .\PaginaNoctis.exe -Algorithm SHA256
```

## Privacy and network use

- Books, notes, cards, preferences and reading progress stay in the local profile. Library exports contain personal data. Subtitle history is separate and is excluded from those exports.
- Screen capture is manual. OCR processes the selected area locally. The app does not upload video frames or audio for translation. Stop capture before displaying sensitive content in that area.
- **Translation uses external services.** Selected text and recognized subtitles are sent to Google Translate when translating. For short subtitles with an explicit source language, MyMemory may receive the text if the primary request fails. Online dictionary lookups also send the requested text to a provider. Avoid using these features with confidential text.
- The first launch may download Electron. English OCR is bundled. Other recognition packs and the optional Latin model may require a download. The reader uses a local service bound to the loopback interface.

## Windows build from a clean checkout

Use the official Go 1.26.12 toolchain. The build targets Windows 10/11 x64. No previous application, downloaded Electron runtime, private profile, npm, Python, compiler for C, or signing certificate is needed to compile the EXE. The Go modules and static web dependencies are in the tree. All first-party JavaScript is included as source. Third-party fonts, trained OCR data, JS distributions and WebAssembly are shipped as runtime assets. Keep the vendor directories intact. The PDF worker and Tesseract WASM are stored as lossless gzip files. The Go asset server streams their original contents to the reader.

On Windows x64 open PowerShell in the extracted folder and run

```powershell
.\build.ps1
Get-FileHash .\dist\PaginaNoctis.exe -Algorithm SHA256
```

On Linux x64 with Bash and coreutils run

```sh
bash build.sh
sha256sum dist/PaginaNoctis.exe
```

Both scripts use local Go tools, disable dependency downloads, generate the Windows icon and version resource from source, then build with CGO disabled. Compare the output to the supplied checksum. Use the same Linux toolchain for the reference build. The scripts intentionally remove their generated .syso intermediate. Do not mix in old generated resources. Windows users with restricted PowerShell can run the Go commands from build.ps1 directly.

## Windows first launch

Run dist/PaginaNoctis.exe. The launcher installs Electron 45.8.2 once for the current Windows user. It verifies the official archive SHA-256 before extraction. It checks every runtime file against the embedded manifest on each launch. A mismatched tree triggers a fresh install in a different generation. The active pointer changes only after verification. A damaged old generation is left inactive. It does not depend on Microsoft Edge WebView2 or a browser extension. For offline installation, put the unopened [official Windows x64 archive](https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-win32-x64.zip) beside the EXE with its original name. Its SHA-256 is `995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3`.

Close any earlier edition before upgrading. Existing installations use the same local profile and single-instance identifier. Back up your library before switching versions. The app preserves the previous data directory under %LOCALAPPDATA%\MurekkepReader. Full migration from every private build has not been tested. Testing in a fresh Windows account avoids touching the current library. The release has no Authenticode signature.

The application uses a random session URL on the loopback interface. The Go service checks the host, origin and random path. Closing the reader flushes pending writes. The launcher owns the browser process tree through a Windows job.

## Reading subtitles

Choose Subtitle capture, select a window or screen, drag a rectangle around the visible captions and confirm. Capture stays on that source until stopped. It does not follow a browser tab. Stop before switching to sensitive content. The video stream stays local. Only the selected region is processed for recognition. Translation sends recognized text to Google Translate and may use MyMemory for short captions with an explicit source language. A previous browser add-on is no longer used. This build cannot uninstall an add-on from an existing browser profile.

Live subtitles display the original first. A new frame with different text cancels pending live translations and discards late results. History retains the recognized sentences for manual retry. Identical consecutive frames are ignored. Successful results are cached in memory for up to one minute and cleared on stop. Live requests have a 1.2 second budget and one 0.8 second retry. These limits exclude recognition and rendering.

The Windows launcher, reader and Start menu shortcut use the Pagina Noctis identity. The multi-size ICO file is shared by the EXE resources and the installed desktop shell. The seven sizes come from the [original red book SVG](artwork/book.svg). See [artwork provenance](ASSETS.md) for regeneration and license details. If a pinned shortcut still opens an older edition, close it, launch the new EXE from a permanent folder and pin Pagina Noctis again from Start.

English OCR uses a verified local asset. All 36 pins are derived from the exact 4.0.0_best_int files in the official npm packages after matching the registry SHA-512 integrity values. The checks apply before recognition and before publishing downloaded data to the cache. DOMPurify 3.5.2 is included locally.

## Optional subtitle recognition

In Subtitle capture, find **Improve subtitle detection**. Select **Download** to fetch the 8,042,023-byte Latin PP-OCRv5 mobile recognizer and **Enable** to opt in. **Disable** keeps the download. **Delete model** removes it and clears the preference. Changing modes during screen capture stops capture. Start it again to apply the choice. The original Tesseract path is the default.

The model reads Latin writing including English and Turkish. With an unsupported source language, the standard engine stays in use. For non-Latin captions choose a specific source language. When detection confidence is low the enhanced mode can fall back to a previously cached language or bundled English without downloading a second model. Translation remains an independent online service and sends recognized text when needed. The OCR worker does not receive audio or the full screen. Temporary worker failures trigger an automatic retry with bounded backoff.

The model URL and publisher LFS SHA-256 are in desktop/latin-pin.json. The application checks size and hash before installation and again before loading. An isolated, low-priority Electron utility process runs ONNX Runtime Web from local files, with network functions disabled. Each request carries up to two grayscale lines of at most 960 × 48 pixels each. The model uses a single WASM thread, a 96 MiB WASM memory ceiling and a 64 MiB V8 old-generation setting. The controller stops the process if reported peak or resident memory exceeds 320 MiB at startup or after a result. It also stops on a 15-second initialization timeout, a four-second recognition timeout or 30 seconds idle. The scheduler spaces calls by at least 600 ms, four times the last CPU time and three times the last wall duration, whichever is longest. This is a soft steady-state budget. Startup, compilation and the rest of the app are outside it.

## Checks

For the optional model, run `python3 tools/verify-latin.py` with PyYAML to compare release pins to the publisher. Set PN_MODEL_FIXTURE to an absolute path to the verified inference.onnx to include the persistence and resource test in `node --test tests/*.test.cjs`.

Run tests/latin-smoke.cjs in place of tests/smoke.cjs with the temporary profile described below. By default it exercises the official download. A PN_MODEL_FIXTURE replaces the response body for offline testing. PN_CAPTURE_FIXTURE=1 additionally runs real screen capture of a synthetic window on an isolated test display. Use only a disposable profile. The test removes the downloaded model. The printed CPU metric measures the worker after the first result in units of one core. Peak RSS covers the worker process, including startup.


Run `node --test tests/*.test.cjs` with Node 24. Run `python3 tools/verify-upstream.py` for the optional online package checks. Use `python3 tools/electron-manifest.py electron-v45.8.2-win32-x64.zip` to print the official verified file manifest for comparison. Set PN_TEST_ENGINE to an extracted clean runtime directory to verify it during Go tests. On Windows, compile the tests with `go test -c`, place the official ZIP next to the test executable, set PN_OFFLINE_REPAIR=1 and run from the source root to exercise installation and repair. The test only modifies a temporary copy.

With Go available in PATH run `go test -mod=vendor ./...` and `go vet -mod=vendor ./...`. On Windows these include a two-pass installation test in a temporary directory. The other tests exercise import, state persistence, focus checkpoints, revision conflicts, backup round trips, expired captions, invalid requests and origin checks. The optional tests/instance.py runs with Windows Python in a clean test profile: pass only the new EXE path. It creates a temporary window and mutex, and verifies restoration and dialog branding. Do not run that fixture with another reader open.

For the optional Linux renderer test, run `go run -tags devserver . -data /path/to/empty-test-data` and keep its printed local session URL private. Set MUREKKEP_SESSION to that URL and MUREKKEP_PROFILE to a temporary absolute directory, then run `electron tests/smoke.cjs` with Electron 45.8.2 and an available display. This tests the real Go API and the Electron UI. Use only a temporary profile.

## Distribution

Read [ASSETS.md](ASSETS.md), [THIRD_PARTY.md](THIRD_PARTY.md) and [LICENSE](LICENSE). Keep the original copyright notices. Commit only project sources and their dependencies. Do not add a library, backups, user profiles, screenshots, store credentials or output binaries. The historical project identifier appears in internal paths and legal notices.
