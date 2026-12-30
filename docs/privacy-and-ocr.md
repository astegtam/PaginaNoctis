# Privacy and subtitle recognition

## Privacy and network use

- Books, notes, cards, preferences and reading progress stay in the local profile. Library exports contain personal data. Subtitle history is separate and is excluded from those exports.
- Screen capture is manual. OCR processes the selected area locally. The app does not upload video frames or audio for translation. Stop capture before displaying sensitive content in that area.
- **Translation uses external services.** Selected text and recognized subtitles are sent to Google Translate when translating. For short subtitles with an explicit source language, MyMemory may receive the text if the primary request fails. Online dictionary lookups also send the requested text to a provider. Avoid using these features with confidential text.
- The first launch may download Electron. English OCR is bundled. Other recognition packs and the optional Latin model may require a download. The reader uses a local service bound to the loopback interface.

## Reading subtitles

Choose Subtitle capture, select a window or screen, drag a rectangle around the visible captions and confirm. Capture stays on that source until stopped. It does not follow a browser tab. Stop before switching to sensitive content. The video stream stays local. Only the selected region is processed for recognition. Translation sends recognized text to Google Translate and may use MyMemory for short captions with an explicit source language. A previous browser add-on is no longer used. This build cannot uninstall an add-on from an existing browser profile.

Live subtitles display the original first. A new frame with different text cancels pending live translations and discards late results. History retains the recognized sentences for manual retry. Identical consecutive frames are ignored. Successful results are cached in memory for up to one minute and cleared on stop. Live requests have a 1.2 second budget and one 0.8 second retry. These limits exclude recognition and rendering.

The Windows launcher, reader and Start menu shortcut use the Pagina Noctis identity. The multi-size ICO file is shared by the EXE resources and the installed desktop shell. The seven sizes come from the [original red book SVG](../src/artwork/book.svg). See [artwork provenance](linux-package/ASSETS.md) for regeneration and license details. If a pinned shortcut still opens an older edition, close it, launch the new EXE from a permanent folder and pin Pagina Noctis again from Start.

English OCR uses a verified local asset. All 36 pins are derived from the exact 4.0.0_best_int files in the official npm packages after matching the registry SHA-512 integrity values. The checks apply before recognition and before publishing downloaded data to the cache. DOMPurify 3.5.2 is included locally.

## Optional subtitle recognition

In Subtitle capture, find **Improve subtitle detection**. Select **Download** to fetch the 8,042,023-byte Latin PP-OCRv5 mobile recognizer and **Enable** to opt in. **Disable** keeps the download. **Delete model** removes it and clears the preference. Changing modes during screen capture stops capture. Start it again to apply the choice. The original Tesseract path is the default.

The model reads Latin writing including English and Turkish. With an unsupported source language, the standard engine stays in use. For non-Latin captions choose a specific source language. When detection confidence is low the enhanced mode can fall back to a previously cached language or bundled English without downloading a second model. Translation remains an independent online service and sends recognized text when needed. The OCR worker does not receive audio or the full screen. Temporary worker failures trigger an automatic retry with bounded backoff.

The model URL and publisher LFS SHA-256 are in src/desktop/latin-pin.json. The application checks size and hash before installation and again before loading. An isolated, low-priority Electron utility process runs ONNX Runtime Web from local files, with network functions disabled. Each request carries up to two grayscale lines of at most 960 × 48 pixels each. The model uses a single WASM thread, a 96 MiB WASM memory ceiling and a 64 MiB V8 old-generation setting. The controller stops the process if reported peak or resident memory exceeds 320 MiB at startup or after a result. It also stops on a 15-second initialization timeout, a four-second recognition timeout or 30 seconds idle. The scheduler spaces calls by at least 600 ms, four times the last CPU time and three times the last wall duration, whichever is longest. This is a soft steady-state budget. Startup, compilation and the rest of the app are outside it.
