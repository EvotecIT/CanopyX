  // ---------- changes: the change list's actions, its bar's tools and its exports ----------
  const CHANGE_LINK = /^(?:#|\/(?!\/)|\.{1,2}\/|https?:\/\/|mailto:)/i;
  /** The address a link action opens, or null when it has none or it is not one CanopyX opens (only #, relative, http(s) and mailto). */
  function changeHref(value) {
    if (typeof value !== "string") return null;
    const href = value.trim();
    // Backslashes and control characters are refused: browsers read "/\host" and "/<tab>/host" as another site.
    return CHANGE_LINK.test(href) && !/[\\\u0000-\u001f\u007f]/.test(href) ? href : null;
  }
  /** Writes a file the reader saves; false when the browser has no way to. */
  function changeDownload(name, type, text) {
    if (typeof Blob !== "function" || !global.URL || typeof URL.createObjectURL !== "function") return false;
    const url = URL.createObjectURL(new Blob([text], { type })), link = h("a");
    link.href = url; link.download = name; link.hidden = true;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }
  /** A CSV field: quoted when it holds a comma, quote or line break, and kept from being read as a spreadsheet formula. */
  function changeCsvField(value) {
    let text = value == null ? "" : String(value);
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
    return /[",\r\n]/.test(text) ? "\"" + text.replace(/"/g, "\"\"") + "\"" : text;
  }
  function changeIso(time) { return time == null ? null : new Date(time).toISOString(); }
  /** An item's diff as export data: its unified text when the hunks are known or the texts are short enough to compare here. */
  function changeExportDiff(diff) {
    if (!diff) return null;
    let hunks = diff.hunks;
    const canCompare = diff.left && diff.left.length <= DIFF_CLIENT_LINES && diff.right.length <= DIFF_CLIENT_LINES;
    if (diff.content === "text" && !hunks.length && canCompare) hunks = diffHunks(diff.left, diff.right, diff.context);
    const unified = diff.content === "text" && (diff.unified !== null || hunks.length || canCompare) ? diffUnified(diff, hunks) : null;
    return { content: diff.content, message: diff.message, unified, truncated: diff.truncated };
  }
  function changeExportVersion(version) { return version ? { size: version.size, hash: version.hash, time: changeIso(version.time) } : null; }
  function changeExportItem(item) {
    return { id: item.id, kind: item.kind, kindLabel: item.kindLabel, path: item.path, previousPath: item.previousPath, secondary: item.secondary,
      before: changeExportVersion(item.before), after: changeExportVersion(item.after), flags: item.flags.map(flag => ({ id: flag.id, label: flag.label, reason: flag.reason, tone: flag.tone })),
      facts: item.facts.map(fact => ({ label: fact.label, before: fact.before, after: fact.after, note: fact.note })), values: { ...item.values }, diff: changeExportDiff(item.diff) };
  }
  function changeCsv(items) {
    const keys = [...new Set(items.flatMap(item => Object.keys(item.values)))].sort();
    const head = ["kind", "kindLabel", "path", "previousPath", "secondary", "sizeBefore", "sizeAfter", "hashBefore", "hashAfter", "timeBefore", "timeAfter", "flags", "facts"].concat(keys.map(key => "values." + key));
    const rows = [head].concat(items.map(item => [item.kind, item.kindLabel, item.path, item.previousPath, item.secondary, item.before?.size, item.after?.size, item.before?.hash, item.after?.hash,
      changeIso(item.before?.time), changeIso(item.after?.time), item.flags.map(flag => flag.label + ": " + flag.reason).join(" | "),
      item.facts.map(fact => fact.label + ": " + (fact.before ?? "") + (fact.before != null && fact.after != null ? " → " : "") + (fact.after ?? "") + (fact.note ? " (" + fact.note + ")" : "")).join(" | ")].concat(keys.map(key => item.values[key]))));
    return rows.map(row => row.map(changeCsvField).join(",")).join("\r\n") + "\r\n";
  }

  Object.assign(ChangeListView.prototype, {
    /** Whether the action is offered on this target, and the link address if it has one. */
    actionOffer(action, item, doc = this.doc) {
      if (item && item.actions.length && !item.actions.includes(action.id)) return null;
      const values = item ? item.values : doc.values;
      const value = key => item && key === "path" ? item.path : item && key === "previousPath" ? item.previousPath : values[key] ?? null;
      if (action.copy !== null && value(action.copy) === null) return null;
      const href = action.link === null ? null : changeHref(value(action.link));
      if (action.link !== null && href === null) return null;
      if (action.reveal === "diff" && !item.diff) return null;
      return { href };
    },
    actionControl(action, item) {
      const offer = this.actionOffer(action, item);
      if (!offer) return null;
      const { href } = offer;
      const control = h(href ? "a" : "button", "cx-btn cx-chg-action" + (action.icon === "none" || !item ? " cx-chg-textaction" : "")); control.dataset.size = "sm";
      if (!href) control.type = "button";
      control._action = action; control._item = item; control._href = href;
      control.setAttribute("data-cx-action", action.id);
      if (action.icon !== "none") control.appendChild(changeIcon(action.icon));
      if (action.icon === "none" || !item) control.appendChild(document.createTextNode(action.label));
      else { control.setAttribute("aria-label", action.label); control.setAttribute("data-cx-tip", action.label); }
      this.paintActionControl(control, this.actionState(action, item));
      return control;
    },
    /** The bar's tools: its actions and its exports. */
    tools() {
      const tools = h("div", "cx-chg-tools");
      tools.setAttribute("role", "group"); tools.setAttribute("aria-label", fill(this.labels.changeActions, { name: this.doc.label }));
      for (const action of this.doc.toolbar) { const control = this.actionControl(action, null); if (control) tools.appendChild(control); }
      for (const format of this.doc.exports) {
        const button = h("button", "cx-btn cx-chg-action cx-chg-textaction cx-chg-export"); button.type = "button"; button.dataset.size = "sm"; button._export = format;
        button.append(changeIcon("download"), document.createTextNode(format === "csv" ? this.labels.changeExportCsv : this.labels.changeExportJson));
        tools.appendChild(button);
      }
      return tools.childNodes.length ? tools : null;
    },
    detailOf(action, item, extra) {
      return Object.assign({ list: this.doc.id, action: action.id, item: item ? item.id : null, kind: item ? item.kind : null, path: item ? item.path : null,
        previousPath: item ? item.previousPath : null, values: { ...(item ? item.values : this.doc.values) }, copied: null }, extra);
    },
    /** Opens an item and brings its details or its diff into view. */
    reveal(id, what) {
      this.toggle(id, true);
      const box = this.findChangeItem(id)?.querySelector(":scope > .cx-chg-detail");
      if (!box) return;
      const target = what === "diff" ? box.querySelector(".cx-chg-diff .cx-diff-scroll") || box : box;
      if (target === box) box.tabIndex = -1;
      target.scrollIntoView?.({ block: "nearest" }); target.focus({ preventScroll: true });
    },
    /** Downloads the items the filters keep, in the order the list shows them, as CSV or JSON, and tells the host. */
    exportItems(format) {
      const items = this.folders(this.visible()).flatMap(group => group[2]), name = (this.doc.id.replace(/[^\w.-]+/g, "-") || "changes") + "." + format;
      const text = format === "csv" ? "﻿" + changeCsv(items)
        : JSON.stringify({ list: this.doc.id, label: this.doc.label, exported: new Date().toISOString(), filters: { kinds: [...this.kinds], flaggedOnly: this.flaggedOnly }, items: items.map(changeExportItem) }, null, 2);
      const saved = changeDownload(name, format === "csv" ? "text/csv;charset=utf-8" : "application/json", text);
      this.emit("changeExport", { list: this.doc.id, format, count: items.length, saved }, "onExport");
      return saved;
    }
  });
