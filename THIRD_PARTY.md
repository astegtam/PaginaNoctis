# Distribution and licensing

The original MIT notice is retained in LICENSE and web/assets/MIT.txt. It applies to original project source and documentation. Third-party components retain their own licenses. Preserve the source notices, including upstream author credits. The retained internal name MurekkepReader keeps existing data and single-instance handling compatible.

## Artwork

- The red book icon is original project artwork distributed under the MIT license. [ASSETS.md](ASSETS.md) records the source SVG, generation steps, the native Windows resources and the provenance of the retained classic, cover and city artwork.
- The procedural project badges, UI shapes, instructional text and CSS are project code under MIT.
- The archive omits private theme artwork, sample fiction, user books and screenshots. It grants no rights over third-party brands, characters, user files or network service content.

## Reader assets and runtime

The consolidated license texts and copyright notices are in [web/assets/notices.txt](web/assets/notices.txt). Preserve the files below when redistributing. See upstream projects for the source of third-party JavaScript and WebAssembly distributions. They are dependencies, not first-party source.

| Component | Terms and location |
| --- | --- |
| [PDF.js 4.10.38](https://github.com/mozilla/pdf.js/tree/v4.10.38) | Apache-2.0. Local worker modification exposes font metadata for text flow. CMaps and fonts have separate Adobe, Foxit and Liberation notices in web/vendor/cmaps and web/vendor/standard_fonts. |
| [DOMPurify 3.5.2](https://github.com/cure53/DOMPurify) | Apache-2.0 or MPL-2.0, see purify.mjs header and consolidated notices. |
| [djvu-rs 0.46.0](https://crates.io/crates/djvu-rs/0.46.0) | MIT. See web/vendor/djvu/LICENSE and THIRD_PARTY_NOTICES for the linked Rust crates. |
| [Latin PP-OCRv5 mobile](https://huggingface.co/PaddlePaddle/latin_PP-OCRv5_mobile_rec_onnx/tree/89d3a50e2c27e2e7cceeab0e944c25c807d5db4f) | PaddlePaddle, Apache-2.0. Optional model downloaded separately. The CTC dictionary in desktop/ort/latin.json was converted from inference.yml with blank and space labels added. Apache license in web/vendor/ocr/LICENSE.txt. |
| [ONNX Runtime Web 1.31.1](https://github.com/microsoft/onnxruntime/tree/v1.31.1) | Microsoft, MIT. See desktop/ort/LICENSE and ThirdPartyNotices.txt. JS glue limits shared memory to 1,536 pages. The WASM file is gzip-compressed for distribution. Decompressed WASM and main ESM match the upstream release. |
| [Tesseract.js](https://github.com/naptha/tesseract.js), OCR core, English language model | Apache-2.0 and third-party terms in web/vendor/ocr/LICENSE.txt and worker.min.js.LICENSE.txt. Local worker change uses the language code instead of the model buffer in the initialization name. Additional trained models are fetched on demand from @tesseract.js-data packages. |
| franc-min 6.2.0, fflate | MIT. See web/assets/franc-license.txt and notices.txt. |
| Lucide, Feather | ISC and MIT notices in notices.txt. |
| Manrope, Cormorant Garamond, Noto | SIL OFL 1.1. See notices.txt and Noto-LICENSE.txt, including reserved font name provisions. |
| [Electron 45.8.2](https://github.com/electron/electron/releases/tag/v45.8.2) | Separate runtime. Electron MIT plus Chromium and other components. Its distribution includes LICENSE and LICENSES.chromium.html. Retain the complete distribution if providing an offline copy. |
| Go runtime, x/sys, x/image | BSD-style terms. See notices.txt and vendor/golang.org/x/*/LICENSE. |
| zenity, goversioninfo, akavel/rsrc, makefat | The first three use MIT and makefat uses the Unlicense. See vendor/github.com/*/*/LICENSE* and vendor/modules.txt. |

The vendored tree supports Windows and the Linux desktop client. Zenity's optional AppleScript generator and its JSMin source are deliberately omitted. Go module metadata still records upstream transitive references. Neither is used by this build. No generator for macOS is required.

External translation providers, dictionary services, browser stores and language models have their own terms. Attribution accompanies dictionary-derived cards. Chromium manifest.key is the public extension identifier key. It is not a private key. No store signing credentials are included.
