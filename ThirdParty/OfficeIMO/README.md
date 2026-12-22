# OfficeIMO browser document writers

These bundles are built from OfficeIMO.JavaScript (`@evotecit/officeimo`), published under the MIT license. `LICENSE` preserves its license and copyright notice.

They come from [EvotecIT/OfficeIMO](https://github.com/EvotecIT/OfficeIMO) commit `0c588a7ddbf60edf7c62da2edd3b7fa1f7c456eb`, folder `Sources/OfficeIMO.JavaScript/bundles`. The adapter accepts visible-row scope in workbook metadata, fills the standard tones by default, appends badge labels to text cells and styles the XLSX header like the PDF heading.

| File | SHA-256 |
| --- | --- |
| `officeimo.js` | `9b5f0d9690d76005ad41e017e85d70f26e831ed48c7e3a03d065bc76b940cbd9` |
| `officeimo.min.js` | `a132d185ac962f6151fef3aa2df1db8ec04e461a84a91d56144a74561885bdcd` |
| `officeimo-canopyx-adapter.js` | `e1c71fa07f50b6ecded72811f4b64f3f1cc1d1a6afcfd1035c4eb6e601b3b47c` |
| `officeimo-canopyx-adapter.min.js` | `67502e50f485485bc0fb004d797fc8dc93b99926791a00683a9d15d46536572d` |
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
