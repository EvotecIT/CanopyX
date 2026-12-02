import { readImportFile } from "./canopyx-tabular-import-file.mjs";
import { draftColumns, validateImport } from "./canopyx-tabular-import-rows.mjs";
import { choices, element, renderPreview } from "./canopyx-tabular-import-preview.mjs";

const delimiters = Object.freeze([[",", "Comma"], [";", "Semicolon"], ["\t", "Tab"]]);
let sequence = 0;

/** Mount an opt-in, browser-local file import panel and its own editable CanopyX report. */
export function mountTabularImport(host, options = {}) {
  const canopy = globalThis.CanopyX;
  if (!host || host.ownerDocument !== globalThis.document || typeof canopy?.createDataGrid !== "function")
    throw new TypeError("CanopyX: tabular import needs a browser host and the reporting runtime.");
  const { label = "Imported records", pdfFonts, theme } = options;
  if (typeof label !== "string" || !label.trim()) throw new TypeError("CanopyX: an imported grid needs a label.");
  const id = "tabular-import-" + ++sequence;
  const lifetime = new AbortController();
  let pending, file, draft, mapping, grid, gridElement, destroyed = false;

  const input = element("input", { type: "file", accept: ".csv,.tsv,.xlsx", class: "cx-input" });
  const delimiter = element("select", { class: "cx-select", "aria-label": "Delimiter" }, ...choices(delimiters, ","));
  const delimiterField = element("label", {}, "Delimiter", delimiter);
  const sheet = element("select", { class: "cx-select", "aria-label": "Worksheet" });
  const sheetField = element("label", { hidden: "" }, "Worksheet", sheet);
  const headings = element("input", { type: "checkbox", checked: "", class: "cx-check" });
  const load = element("button", { type: "button", class: "cx-button", "data-primary": "" }, "Validate and load");
  const cancel = element("button", { type: "button", class: "cx-button" }, "Cancel");
  const status = element("p", { role: "status", class: "cx-tabular-status" },
    "Choose a CSV, TSV or XLSX file (up to 8 MiB). Files stay on this device.");
  const errors = element("div", { role: "alert", class: "cx-tabular-errors" });
  const preview = element("div");
  const previewHint = element("p", { class: "cx-tabular-hint", hidden: "" }, "Scroll to see more columns.");
  const report = element("section", { class: "cx-tabular-report", tabindex: "-1", "aria-label": label });
  const reportHeading = element("h2");
  const panel = element("section", { class: "cx-host cx-tabular-import", "aria-label": "Import a data file" },
    element("div", { class: "cx-tabular-fields" },
      element("label", {}, "Data file", input), delimiterField, sheetField,
      element("label", { class: "cx-tabular-check" }, headings, "First record contains headers")),
    status, errors, preview, previewHint, element("div", { class: "cx-tabular-actions" }, load, cancel), report);
  if (theme === "light" || theme === "dark") panel.dataset.cxTheme = theme;
  host.append(panel);
  function updatePreviewHint() {
    const region = preview.firstElementChild;
    previewHint.hidden = !region || region.scrollWidth <= region.clientWidth;
  }
  const size = new ResizeObserver(updatePreviewHint);
  size.observe(preview);

  function controls() {
    load.hidden = mapping === undefined;
    load.disabled = !!pending;
    cancel.hidden = !pending;
    preview.inert = !!pending;
    headings.disabled = !!pending || !draft;
  }
  const statusText = text => { status.textContent = text; };
  function clearDraft() {
    draft = mapping = undefined;
    preview.replaceChildren();
    updatePreviewHint();
    errors.replaceChildren();
  }
  function showPreview() {
    mapping = draftColumns(draft, headings.checked);
    renderPreview(preview, draft, mapping, headings.checked);
    updatePreviewHint();
    errors.replaceChildren();
    statusText("Review the column names and types, then validate the file.");
    controls();
  }
  function run(action) {
    pending?.abort();
    const controller = new AbortController();
    pending = controller;
    controls();
    const signal = AbortSignal.any([controller.signal, lifetime.signal]);
    return action(signal).catch(error => {
      if (!signal.aborted) {
        statusText("The file could not be loaded.");
        errors.replaceChildren(element("p", {}, error?.message || String(error)));
      }
    }).finally(() => {
      if (pending === controller) {
        pending = undefined;
        // A CSV read can recover when the delimiter changes. An unopened workbook needs the file picker.
        if (!draft && sheetField.hidden && (signal.aborted || delimiterField.hidden)) {
          input.value = "";
          file = undefined;
        }
        controls();
      }
    });
  }
  function read() {
    if (!file) return;
    const selected = file, separator = delimiter.value, selectedSheet = sheet.value;
    clearDraft();
    statusText("Reading " + selected.name + "…");
    return run(async signal => {
      const readDraft = await readImportFile(selected, {
        delimiter: separator, sheet: selectedSheet, signal,
        showSheets(sheets, active) {
          sheet.replaceChildren(...choices(sheets.map(item => [item.id, item.name]), active));
          sheetField.hidden = false;
        }
      });
      signal.throwIfAborted();
      draft = readDraft;
      showPreview();
    });
  }
  async function publish(columns, rows, name, signal) {
    signal.throwIfAborted();
    const next = element("div", { class: "cx-tabular-grid", "data-canopyx-host": "", hidden: "" });
    report.append(next);
    let candidate;
    const discard = () => {
      candidate?.destroy();
      next.remove();
    };
    signal.addEventListener("abort", discard, { once: true });
    try {
      candidate = canopy.createDataGrid(next, {
        view: { protocol: "canopyx/2", type: "grid", id, label, source: { kind: "inline" }, columns, rows,
          timeZone: "utc", pageSize: 100, selection: "multiple", search: true, reporting: { selectionControls: true },
          exportFormats: ["xlsx", "pdf"], exportFileName: "imported-records" },
        pdfTagged: true, pdfFonts, theme
      });
      await candidate.ready;
      signal.throwIfAborted();
    } catch (error) {
      discard();
      throw error;
    } finally {
      signal.removeEventListener("abort", discard);
    }
    grid?.destroy();
    gridElement?.remove();
    grid = candidate;
    gridElement = next;
    reportHeading.textContent = name;
    report.prepend(reportHeading);
    next.hidden = false;
    if (panel.contains(document.activeElement)) report.focus();
  }

  input.addEventListener("change", () => {
    const selected = input.files[0];
    if (!selected) return;
    const previousWasTsv = /\.tsv$/i.test(file?.name ?? "");
    file = selected;
    sheet.replaceChildren();
    sheetField.hidden = true;
    delimiterField.hidden = /\.xlsx$/i.test(selected.name);
    if (/\.tsv$/i.test(selected.name)) delimiter.value = "\t";
    else if (previousWasTsv && delimiter.value === "\t") delimiter.value = ",";
    void read();
  });
  delimiter.addEventListener("change", () => { void read(); });
  sheet.addEventListener("change", () => { void read(); });
  headings.addEventListener("change", () => { if (draft && !pending) showPreview(); });
  load.addEventListener("click", () => {
    if (!draft || !mapping || pending) return;
    const firstRecord = headings.checked, source = draft, schema = mapping.map(column => ({ ...column }));
    const sourceName = sheetField.hidden ? file.name : file.name + " · " + sheet.selectedOptions[0].textContent;
    statusText("Validating records…");
    errors.replaceChildren();
    void run(async signal => {
      const result = await validateImport(source, schema, firstRecord, signal);
      if (result.issueCount) {
        const guidance = source.issueCount ? "Correct the worksheet cells and choose the workbook again."
          : "Fix the column mapping or choose a corrected file.";
        errors.replaceChildren(element("p", {}, guidance),
          element("ul", {}, ...result.issues.map(message => element("li", {}, message))));
        statusText("Validation found " + result.issueCount + (result.issueCount === 1 ? " issue." : " issues."));
        return;
      }
      await publish(result.columns, result.rows, sourceName, signal);
      statusText("Loaded " + result.rows.length + (result.rows.length === 1 ? " record." : " records."));
    });
  });
  cancel.addEventListener("click", () => {
    pending?.abort();
    statusText("Import cancelled.");
  });
  controls();
  return Object.freeze({
    get grid() { return grid; },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      lifetime.abort();
      size.disconnect();
      grid?.destroy();
      grid = file = draft = mapping = undefined;
      panel.remove();
    }
  });
}
