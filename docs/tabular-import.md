# Import a local file into a reporting grid

The optional import panel reads a file in the browser. Preview and validate the records, then load them into a local CanopyX grid. The browser keeps the data on this device.

```javascript
import "@evotecit/canopyx/reporting";
import "@evotecit/canopyx/reporting.css";
import "@evotecit/canopyx/tabular-import.css";
import { mountTabularImport } from "@evotecit/canopyx/tabular-import";

const panel = mountTabularImport(document.querySelector("#report-import"));
```

An application that loads `reporting.js` and its stylesheet separately can use the import module with that runtime. The runtime's optional export, editing and filtering assets must be served beside the runtime as usual. Serve the import module and its companion assets over HTTP(S). The generated examples include `tabular-import.html`.

- Choose comma, semicolon or tab and whether the first record contains headers.
- CSV columns initially stay as text, so numbers used as identifiers, leading zeroes and formula-looking text retain their spelling. Choose **Number** for dot-decimal numbers, **Boolean** for `true` or `false`, or **ISO date or timestamp** for dates in `YYYY-MM-DD` form and timestamps with an explicit UTC offset.
- For an XLSX workbook, select a visible worksheet. The preview retains source row and column coordinates and uses the first populated row for headings when that option is selected. Entirely blank rows are skipped.
- XLSX columns with a single saved type retain their text, number, Boolean or date values. Dates use UTC. For a column with mixed values, choose a compatible type or choose Text to keep every value as text. A formula contributes its saved result, and a missing result, Excel error, or unrepresentable saved date appears in validation.
- Validation checks the whole file, including records beyond the preview. Rename blank or repeated column headings and correct inconsistent field counts or values that do not match the chosen type. A failed import keeps the previously loaded grid available.
- The grid supports numeric values up to 9,007,199,254,740,991 in magnitude. Choose Text to keep larger values visible and export them as text.
- The grid supports local edits, search, filters and selection. Its **Export** menu downloads the filtered or selected records as an editable Excel workbook or a tagged PDF. The built-in PDF writer uses the page's document language and the standard export fonts unless the host supplies other faces.

This workflow accepts UTF-8 CSV and TSV and unencrypted XLSX, up to 8 MiB per file, 20,000 data records, 128 columns and 250,000 fields including headings and worksheet gaps. XLSX also has a 32 MiB expansion limit. The reader loads on first file selection. The staging area and report remain in memory until the page reloads.

The PDF export uses the browser reporting runtime's supported scripts and font glyphs. Supply the panel's `pdfFonts` option for values that the default Archivo faces cannot render.

The returned handle exposes the current grid as `panel.grid` once an import succeeds. Call `panel.destroy()` when removing the panel. It disposes the grid and cancels an active import.
