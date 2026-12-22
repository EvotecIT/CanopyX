# OfficeIMO browser document writers

These bundles are built from OfficeIMO.JavaScript (`@evotecit/officeimo`), published under the MIT license. `LICENSE` preserves its license and copyright notice.

They come from [EvotecIT/OfficeIMO](https://github.com/EvotecIT/OfficeIMO) commit `fb007fa7cc5ff1943d05342e0211ea403c14dd19`, folder `Sources/OfficeIMO.JavaScript/bundles`. The adapter accepts visible-row scope in workbook metadata, fills the standard tones by default, appends badge labels to text cells and styles the XLSX header like the PDF heading.

| File | SHA-256 |
| --- | --- |
| `officeimo.js` | `19fe543daabaa128950dbc7980168eba10c7791e8bede7d228d22d77536cd5fc` |
| `officeimo.min.js` | `b17a7eaab8b1df55b4dfb0085fa6954ad38607baf46620e0c74db4fe1265c33f` |
| `officeimo-canopyx-adapter.js` | `e34f3e97b86f8cec153dd6c42bdf25701de45abff07cd14ba4a32c6fb53666d5` |
| `officeimo-canopyx-adapter.min.js` | `925a8b2f7d9bb4cd1579ba64d59565cce9377627c69677f32ecc13e793c2d8d1` |
| `officeimo-csv.js` | `8b978fc0394502f84129373a07011999422fff278a619cf8c1e87a5559644ddd` |
| `officeimo-csv.min.js` | `25d9f693d31d4c2849e7fe7e5116663a136ea9bdd2a58986c1586ecfd3a84932` |

The asset assembler (`Build/Sync-Assets.ps1`, driven by `Build/parts.json`) builds three optional parts from the minified files. The readable files are the same build for reading and debugging; nothing ships them.

- `officeimo` is `officeimo.min.js` (every writer), unmodified. Other engines ship the same file for their own OfficeIMO exports, so the part records its SHA-256 (`CanopyHtmlPart.LibrarySha256`) and a page can load one copy for all of them.
- `office-export` is `officeimo-canopyx-adapter.min.js` and the CanopyX bridge, and requires `officeimo`. It writes XLSX and PDF. An offline page embeds both parts only when its view declares XLSX or PDF. The part skips `officeimo` when the page's OfficeIMO module cache already holds every core module the adapter takes.
- `csv-export` is `officeimo-csv.min.js` and the CanopyX bridge. It writes the built-in CSV download and `toCsv`.

Both bundles register their modules in OfficeIMO's shared module cache under keys hashed from the build, so a page that loads both parts runs each shared module once. The adapter refuses a core from another build.

Base runtime files contain the format descriptors and lazy loaders, without the document engines.

Document-engine changes belong in OfficeIMO. To refresh, take the bundles from one OfficeIMO commit or npm release. Replace all six files together, update the commit and hashes above (`CanopyX.Tests` checks them), preserve the license, run `Build/Sync-Assets.ps1`, and run the export tests (`tests/browser` office and CSV specs, `tests/exports`). Do not patch the copied bundles.

The writer preserves the frozen pivot projection for XLSX and PDF, including hierarchical row and column outlines, totals, numeric formats and repeated print context. CanopyX passes its accepted `prepareExport({ pivot: true })` capture without regrouping or recalculating the values. The export menu uses that pivot capture while the pivot view is active.

OfficeIMO owns PDF width measurement, wrapping and horizontal pagination. XLSX retains the captured width and wrapping policy. OfficeIMO writes the formatting rules as native Excel conditional formatting, fills the standard tones with fixed fill and text colours and appends badge labels to text cells. The bridge selects the text fallback for presentation a document cannot keep (formatting rules in a PDF, badge pills, custom classes and renderers, a rule Excel cannot express); OfficeIMO reports each case and the export passes it on as a warning diagnostic. The adapter keeps the first 64 readable badge labels and reports any it drops. The bridge trims XLSX column widths and document links to the writer limits and reports those changes. The PDF writer refuses captures above 20,000 records and points to the workbook.

OfficeIMO owns CSV quoting, line endings and formula protection. The CanopyX bridge indents a tree's first column by level and additionally protects full-width formula markers (＝ ＋ － ＠) and markers after non-ASCII leading white space, which OfficeIMO's ASCII rule leaves alone.

## Tabular import reader

The optional CanopyX file import entry loads `CanopyX.Html/Assets/officeimo-tabular-import.min.mjs` on demand. This input-only ES module uses the same MIT license above. It has its own [source revision and SHA-256](tabular-import.json), independent of the shared report writers. Refresh it from the exact upstream bundle and update the provenance record together. The isolated npm smoke test checks the installed reader against that hash.
