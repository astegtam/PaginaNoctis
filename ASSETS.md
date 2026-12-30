# Artwork provenance

## Red book icon

The canonical source is [artwork/book.svg](artwork/book.svg). It was authored for Pagina Noctis in this change as a small set of SVG paths, a rounded rectangle and gradients. The gap down the middle separates the red pages. A notch on the right page forms a bookmark. The drawing uses no font glyphs, linked images, imported paths, traced bitmap or resources extracted from a previous executable.

The SVG, [generation script](tools/book-icon.cjs) and generated icon files below are distributed under the project's [MIT license](LICENSE). Keep the license notice with redistributions. This grant covers the artwork and code, and makes no trademark claim.

| File | Origin and use |
| --- | --- |
| `desktop/PaginaNoctis.ico` | Seven independent renders of the SVG at 16, 24, 32, 48, 64, 128 and 256 pixels. The Windows build reads this ICO through `versioninfo.json`. The desktop shell uses the same ICO for windows, the Start shortcut and taskbar relaunch. |
| `desktop/icon.png` | The 256 px layer, also used by the desktop shell on other platforms. |
| `web/assets/icon.png` | The identical 256 px PNG for the reader favicon. |

## Regeneration

The generated files are included, so building the application requires no graphics editor. To regenerate from the repository root with Node.js 24 and Inkscape 1.4 available on PATH, run the following commands.

```sh
node tools/book-icon.cjs
node tools/book-icon.cjs --check
node --test tests/branding.test.cjs
```

The check renders all seven sizes again and compares the bytes without modifying the files. The reference render used Inkscape 1.4 (e7c3feb100) on Linux x64. Different versions of the renderer or PNG encoder can produce different bytes. The Windows build generates both PE icon groups from the checked-in ICO. It does not import an older executable or resource file.

## Retained artwork

The independent asset review identified `web/assets/classic.png` and `web/assets/cover.webp` as byte-for-byte matches for the earlier MIT-licensed geometric artwork. The project-native `web/assets/ghoul-city.svg` is an original MIT-licensed vector drawing. These three files are unchanged. Project-drawn rank badges and UI shapes are MIT-licensed. For third-party fonts and icon sets, see [THIRD_PARTY.md](THIRD_PARTY.md).
