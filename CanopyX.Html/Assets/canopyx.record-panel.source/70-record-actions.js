  // ---------- record panel: record actions ----------
  // The head's actions menu: copy link (with deep links), copy values (tab-separated) or JSON, export CSV or JSON, print the
  // record alone, then the host's recordActions option and plugins' recordActions ({ label, run({ record, view, api, payload,
  // signal }) }). record.actions switches the built-in ones off. Exports carry every field with its section, empty ones too.
  // A prominent action is also a footer button in its tone: primary (the default), neutral (a secondary button) or danger,
  // which follows the others at the far end of the footer.
  const RECORD_TONES = ["primary", "neutral", "danger"];
  function recordActionsMenu(view, dialog, identity) {
    dialog.querySelector(".cx-record-footer")?.remove();
    const spec = recordSpec(view), switches = spec.actions || {}, labels = view.labels, items = [];
    const failed = error => { recordAnnounce(dialog, error?.message ?? String(error)); view.emit("error", { error }); };
    const add = (label, task, prominent = false, visible = () => true, disabled = false, tone = "primary") => {
      let running = false, button;
      const run = async () => {
        if (running || disabled || !visible()) return;
        running = true; if (button) button.disabled = true;
        try { return await task(); }
        finally { running = false; if (button) button.disabled = disabled; }
      };
      const item = { label, task: run, visible, disabled, tone, primary: typeof prominent === "function" ? prominent : () => prominent === true };
      items.push(item);
      if (prominent) {
        let footer = dialog.querySelector(".cx-record-footer");
        if (!footer) { footer = h("footer", "cx-record-footer"); dialog.appendChild(footer); }
        button = recordButton(label, () => { Promise.resolve().then(run).catch(failed); }, "cx-record-btn cx-record-" + (tone === "neutral" ? "secondary" : tone));
        button.disabled = disabled; item.footer = button;
        footer.insertBefore(button, tone === "danger" ? null : footer.querySelector(".cx-record-danger"));
      }
    };
    if (switches.link !== false && spec.deepLink) add(labels.recordCopyLink, () => recordCopy(view, dialog, recordAddress(view, dialog._cxRecord)));
    if (switches.copy !== false) { add(labels.recordCopyValues, () => recordCopy(view, dialog, recordExport(view, dialog, "text"))); add(labels.recordCopyJson, () => recordCopy(view, dialog, recordExport(view, dialog, "json"))); }
    if (switches.export !== false) { add(labels.recordExportCsv, () => recordDownload(view, dialog, "csv")); add(labels.recordExportJson, () => recordDownload(view, dialog, "json")); }
    if (switches.print !== false) add(labels.recordPrint, () => recordPrint(view, dialog));
    for (const action of [...(Array.isArray(view.opts.recordActions) ? view.opts.recordActions : []), ...view.plugins.flatMap(item => item.recordActions || [])]) {
      if (!action || typeof action.label !== "string" || typeof action.run !== "function" || action.tone !== undefined && !RECORD_TONES.includes(action.tone)) continue;
      const context = () => {
        const record = dialog._cxRecord, entry = record && recordEntry(view, record.id);
        return Object.freeze({ record: record ? JSON.parse(JSON.stringify(record)) : { id: "" }, view: view.view.id, api: view.host.canopyx,
          payload: entry?.state === "ready" ? JSON.parse(JSON.stringify(entry.payload)) : null, signal: view.lifetime.signal });
      };
      const condition = (value, fallback) => {
        if (typeof value !== "function") return value === undefined ? fallback : value === true;
        try { return value(context()) === true; } catch (error) { failed(error); return false; }
      };
      add(action.label, () => action.run(context()), () => condition(action.prominent, false), () => condition(action.visible, true), action.disabled === true, action.tone);
    }
    if (!items.length) return;
    // Share keyboard handling, focus return and nested Escape order with every other menu.
    const menu = h("div", "cx-record-menu"), toggle = h("button", "cx-record-btn cx-record-menu-btn"), list = h("div", "cx-menu"), actions = new Map();
    toggle.type = "button"; toggle.appendChild(recordIcon("more"));
    list.id = dialog.id + "-actions"; list.setAttribute("role", "menu"); list.setAttribute("aria-label", labels.recordActions); list.hidden = true;
    toggle.setAttribute("aria-label", labels.recordActions); toggle.title = labels.recordActions;
    for (const item of items) {
      const button = h("button", "cx-record-btn cx-record-menu-item"); button.type = "button"; setText(button, item.label);
      button.setAttribute("role", "menuitem"); button.disabled = item.disabled; if (item.tone === "danger") button.dataset.tone = "danger";
      button.dataset.itemId = String(actions.size); actions.set(button.dataset.itemId, item.task);
      item.button = button;
    }
    menu.append(toggle, list); identity.after(menu);
    const controller = UI_IMPL.menu(list, { host: view.host, trigger: toggle, label: labels.recordActions, placement: "bottom-end",
      onSelect: item => Promise.resolve().then(actions.get(item.id)).catch(failed) });
    dialog.addEventListener("close", () => controller.destroy(), { once: true });
    // Visibility follows each record paint, loaded details included. Only visible actions stay in the menu, so the
    // shared keyboard model never moves to a hidden one.
    const paint = () => {
      const shown = items.filter(item => item.visible());
      for (const item of items) if (item.footer) item.footer.hidden = !shown.includes(item) || !item.primary();
      list.replaceChildren(...shown.map(item => item.button)); controller.refresh();
      menu.hidden = !shown.length;
      const footer = dialog.querySelector(".cx-record-footer");
      if (footer) footer.hidden = !items.some(item => item.footer && !item.footer.hidden);
      if (menu.hidden) controller.close("hidden", false, true);
    };
    dialog.addEventListener("cx-drawer-paint", paint); paint();
  }
  async function recordCopy(view, dialog, text) {
    if (!global.navigator.clipboard?.writeText) recordFail("the clipboard is not available.");
    await global.navigator.clipboard.writeText(text);
    recordAnnounce(dialog, view.labels.recordCopied);
  }

  // Display text of any value, structured ones flattened: lists joined, objects as name: value, collections and timelines by line.
  function recordFlat(cell, field, fmt) {
    const kind = recordKind(cell), text = (value, spec = field) => recordFlat(value, spec, fmt);
    if (kind === "items") return cell.items.map(item => text(item)).join(", ");
    if (kind === "fields") return cell.fields.map(entry => entry.name + ": " + text(entry.value, { kind: entry.kind || "text" })).join("; ");
    if (kind === "records") return (cell.records.rows || cell.records.roots || []).map(row => cell.records.columns.map(column => text(row.cells?.[column.id] ?? null, column)).filter(Boolean).join(" · ")).join("\n");
    if (kind === "events") return cell.events.map(event => [event.time ? formatValue(event.time, "datetime", fmt) : "", event.kind, event.actor, event.summary].filter(Boolean).join(" · ")).join("\n");
    if (kind === "changes") return cell.changes.map(change => change.name + ": " + text(change.before ?? null) + " → " + text(change.after ?? null)).join("\n");
    return cellText(cell, field.column || field, fmt);
  }
  function recordData(view, dialog) {
    const record = dialog._cxRecord, entry = recordEntry(view, record.id), payload = entry?.state === "ready" ? entry.payload : null;
    const fields = recordFields(view), layout = recordLayout(view, fields), items = [], seen = new Set();
    const walk = (sections, path) => {
      for (const section of sections) {
        const name = path ? path + " / " + section.label : section.label;
        for (const field of section.fields) if (!seen.has(field.id)) { seen.add(field.id); items.push({ section: name, field, cell: recordCell(view, record, payload, field) }); }
        walk(section.sections, name);
      }
    };
    walk(layout.tabs.flatMap(tab => tab.sections), "");
    // Header-only facts and the title field are still fields of the exported record.
    for (const field of fields) if (!seen.has(field.id)) items.push({ section: "", field, cell: recordCell(view, record, payload, field) });
    return { record, items };
  }
  function recordExport(view, dialog, format) {
    const { record, items } = recordData(view, dialog), labels = view.labels, title = recordTitle(dialog);
    if (format === "json") return JSON.stringify({ view: view.view.id, id: record.id, title, fields: items.map(item =>
      ({ id: item.field.id, title: item.field.title, section: item.section, text: recordFlat(item.cell, item.field, view.fmt), value: item.cell === undefined ? null : item.cell })) }, null, 2);
    const rows = items.map(item => [item.section, item.field.title,
      format === "csv" && item.field.kind === "number" && typeof cellValue(item.cell) === "number" ? cellValue(item.cell) : recordFlat(item.cell, item.field, view.fmt)]);
    if (format === "text") return [title, ...rows.map(row => row[1] + "\t" + row[2].replace(/\s*\n\s*/g, "; "))].join("\n");
    // CSV: quoted fields, and text that a spreadsheet would run as a formula starts with an apostrophe.
    // Keep the record CSV's quoted-field shape while sharing the grid's spreadsheet formula protection.
    const quote = value => {
      const escaped = gridExportField(value, ",");
      return escaped.startsWith('"') ? escaped : '"' + escaped + '"';
    };
    return [[labels.recordSection, labels.recordField, labels.recordValue], ...rows].map(row => row.map(quote).join(",")).join("\r\n");
  }
  // Copy details: the record as "Field: value" lines under their sections, every tab included, for a ticket.
  RECORD_IMPL.text = (view, dialog) => {
    const { items } = recordData(view, dialog), lines = [recordTitle(dialog)], subtitle = dialog.querySelector(".cx-drawer-h p");
    if (subtitle && !subtitle.hidden && subtitle.textContent.trim()) lines.push(subtitle.textContent.trim());
    let section = null;
    for (const item of items) {
      if (item.section && item.section !== section) { section = item.section; lines.push("", section); }
      const text = recordFlat(item.cell, item.field, view.fmt).replace(/\s*\n\s*/g, "; ").trim();
      lines.push(item.field.title + ": " + (text || "—"));
    }
    return lines.join("\n");
  };
  function recordDownload(view, dialog, format) {
    const text = recordExport(view, dialog, format), record = dialog._cxRecord;
    const blob = new Blob([format === "csv" ? "﻿" + text : text], { type: format === "csv" ? "text/csv;charset=utf-8" : "application/json" });
    const link = h("a"); link.href = URL.createObjectURL(blob); link.download = (view.view.id + "-" + record.id).replace(/[^\w.-]+/g, "_").slice(0, 100) + "." + format;
    link.hidden = true; document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  // The host's title and subtitle for a record; a value it leaves out or that is too long stays the record's own.
  function recordHeading(view, record) {
    const heading = typeof view.opts.recordHeading === "function" && view.opts.recordHeading(Object.freeze(JSON.parse(JSON.stringify(record)))) || {};
    const text = (value, max) => typeof value === "string" && value.length <= max ? value : undefined;
    return { title: text(heading.title, 512), subtitle: text(heading.subtitle, 2000) };
  }
  function recordPrintSections(ctx, layout, showEmpty, sheet) {
    for (const tab of layout.tabs) {
      const sections = tab.sections.map(section => recordSection(ctx, section, { collapsed: new Map() }, showEmpty)).filter(Boolean);
      if (!sections.length) continue;
      if (layout.tabs.length > 1) { const name = h("h2"); setText(name, tab.label); sheet.appendChild(name); }
      sheet.append(...sections);
    }
  }
  // The record as it is loaded now, for the page a tree with a details pane prints; null when it has nothing to show.
  RECORD_IMPL.paper = (view, record, signal) => {
    const entry = recordEntry(view, record.id), sheet = h("div", "cx-record-print"), heading = h("h2");
    const ctx = recordContext(view, record, { id: view.id + "-paper" }, { signal, print: true, index: null }, entry?.state === "ready" ? entry.payload : null);
    let layout;
    try { layout = recordLayout(view, recordFields(view)); } catch (error) { return null; }
    let named = {};
    try { named = recordHeading(view, record); } catch (error) { view.emit("error", { error }); }
    setText(heading, named.title ?? record.label); sheet.appendChild(heading);
    if (named.subtitle) { const line = h("p", "cx-record-print-sub"); setText(line, named.subtitle); sheet.appendChild(line); }
    const before = sheet.childElementCount;
    const facts = [...layout.header?.facts || [], layout.header?.status].map(id => layout.byId.get(id)).filter(Boolean), summary = h("div", "cx-record-section-b");
    recordFieldsInto(ctx, facts, summary, false); if (summary.firstChild) sheet.appendChild(summary);
    recordPrintSections(ctx, layout, false, sheet);
    return sheet.childElementCount > before ? sheet : null;
  };

  // Print one record: every tab and section expanded, collections as full tables, on a sheet the print stylesheet shows alone.
  // canopyx:recordPrint (cancelable, { id, element, dispose }) lets a host print the sheet its own way and dispose it after.
  let recordPrintDispose;
  async function recordPrint(view, dialog) {
    if (view.destroyed || !dialog.isConnected) return;
    recordPrintDispose?.();
    const record = dialog._cxRecord, entry = recordEntry(view, record.id), payload = entry?.state === "ready" ? entry.payload : null;
    // The sheet's ids differ from the drawer's, which stays in the page while printing.
    const controller = new AbortController(), signal = AbortSignal.any([controller.signal, view.lifetime.signal]);
    const sheetOwner = Object.create(dialog, { id: { value: dialog.id + "-print" } });
    const ctx = recordContext(view, record, sheetOwner, { signal, print: true, index: null }, payload);
    const layout = recordLayout(view, recordFields(view)), showEmpty = RECORD_SHOW_EMPTY || !layout.hideEmpty, sheet = h("div", "cx-host cx-record-print"), heading = h("h1");
    let disposed = false;
    const changed = () => { if (dialog._cxRecord !== record) done(); };
    const done = () => {
      if (disposed) return;
      disposed = true; document.documentElement.classList.remove("cx-record-printing"); sheet.remove(); controller.abort();
      global.removeEventListener("afterprint", done); dialog.removeEventListener("close", done); dialog.removeEventListener("cx-drawer-paint", changed); signal.removeEventListener("abort", done);
      if (recordPrintDispose === done) recordPrintDispose = null;
    };
    recordPrintDispose = done; signal.addEventListener("abort", done, { once: true }); dialog.addEventListener("close", done, { once: true });
    dialog.addEventListener("cx-drawer-paint", changed);
    sheet.setAttribute("data-cx-theme", "light"); setText(heading, recordTitle(dialog)); sheet.appendChild(heading);
    const subtitle = dialog.querySelector(".cx-drawer-h p"); if (subtitle && !subtitle.hidden) { const line = h("p", "cx-record-print-sub"); setText(line, subtitle.textContent); sheet.appendChild(line); }
    const summary = dialog.querySelector(".cx-record-summary"); if (summary && !summary.hidden) sheet.appendChild(summary.cloneNode(true));
    recordPrintSections(ctx, layout, showEmpty, sheet);
    document.body.appendChild(sheet);
    const cancelled = new Promise((resolve, reject) => {
      const abort = () => reject(new DOMException("Record print cancelled.", "AbortError"));
      if (signal.aborted) abort(); else signal.addEventListener("abort", abort, { once: true });
    });
    try { await Promise.race([Promise.all(ctx.pending), cancelled]); }
    catch (error) { done(); if (error.name !== "AbortError") throw error; return; }
    if (signal.aborted) return;
    // A host that prints the sheet itself calls dispose when it is done with it.
    if (!recordEmit(view, "recordPrint", Object.freeze({ id: record.id, element: sheet, dispose: done }))) return;
    if (signal.aborted) return;
    document.documentElement.classList.add("cx-record-printing");
    global.addEventListener("afterprint", done);
    global.print();
  }
