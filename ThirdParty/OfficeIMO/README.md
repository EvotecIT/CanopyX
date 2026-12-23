# OfficeIMO browser document writers

These bundles are built from OfficeIMO.JavaScript (`@evotecit/officeimo`), published under the MIT license. `LICENSE` preserves its license and copyright notice.

They come from [EvotecIT/OfficeIMO](https://github.com/EvotecIT/OfficeIMO) commit `48a0a6ffc559011ea142fa9364b4b931220d1502`, folder `Sources/OfficeIMO.JavaScript/bundles`. The adapter accepts visible-row scope in workbook metadata, fills the standard tones by default, appends badge labels to text cells and styles the XLSX header like the PDF heading.

| File | SHA-256 |
| --- | --- |
| `officeimo.js` | `f1961dc2f740d12805e2f044a7be037d376820106ca96dc3e287d69eef4c00bd` |
| `officeimo.min.js` | `3239e0c8af70180c5aed5c0b32544890b361602bdac9243720d34acd67f45c90` |
| `officeimo-canopyx-adapter.js` | `d20bed6dc65b826ef3dcd14a0db4a4d1c71651a8ff53414e210b2c32be853035` |
| `officeimo-canopyx-adapter.min.js` | `5b18ec7192ce376e36a615f1e2e6f3a71a18387b75ae930f2223abbda9b00606` |
| `officeimo-csv.js` | `d7942cd07169311734581794d1c144cc71fc705b9054f6906c969cb3d9c83a26` |
| `officeimo-csv.min.js` | `16f029179cd36d12f538d4ba9f17c31ea6586c336490d0d71e889d73b58607f5` |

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
