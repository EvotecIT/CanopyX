  // ---------- cell formats part: cell links (a cell's href and a column's linkTemplate, docs/data-protocol.md, "Cell links") ----------
  // A link presenter, a host renderer, cell markup and a record link take precedence; then the cell's own href, then the
  // column's template. Only http(s), relative and # addresses link; anything else keeps plain text. CanopyLinkAddress in
  // the .NET library applies the same rules, so the static fallback links the same cells.
  function cellSafeHref(value) {
    if (typeof value !== "string" || !value || value.length > 2048 || /[\s\u0000-\u001f\u007f-\u009f\\]/.test(value) || value.startsWith("//")) return null;
    const scheme = /^([^/?#:]*):/.exec(value);
    return !scheme || /^https?$/i.test(scheme[1]) ? value : null;
  }
  // encodeURIComponent leaves !'()* alone; .NET's Uri.EscapeDataString encodes them, and so does this.
  const cellUriPart = value => encodeURIComponent(value).replace(/[!'()*]/g, ch => "%" + ch.charCodeAt(0).toString(16).toUpperCase());
  const CELL_PLACEHOLDER = /\{([^{}]+)\}/g;
  const CELL_TEMPLATES = new WeakMap();
  /** Whether a template names only declared columns (at most 16) and can produce only safe addresses. */
  function cellLinkTemplate(template, columns) {
    const names = [...template.matchAll(CELL_PLACEHOLDER)].map(match => match[1]);
    return names.length <= 16 && names.every(name => columns.some(column => column.id === name)) &&
      !/[{}]/.test(template.replace(CELL_PLACEHOLDER, "")) && !!cellSafeHref(template.replace(CELL_PLACEHOLDER, "x"));
  }
  /** The address a cell links to, or null: the cell's own href, else the column's template filled with the row's raw values. */
  function cellHref(column, cells, columns) {
    const cell = cells[column.id];
    if (isCellObject(cell) && (cell.ref || typeof cell.html === "string")) return null;
    if (isCellObject(cell) && cell.href !== undefined) return cellSafeHref(cell.href);
    const template = column.linkTemplate;
    // A template is checked once per column; one that names an undeclared column or another scheme links nothing.
    if (!template || !(CELL_TEMPLATES.has(column) ? CELL_TEMPLATES : CELL_TEMPLATES.set(column, cellLinkTemplate(template, columns))).get(column)) return null;
    let missing = false;
    const url = template.replace(CELL_PLACEHOLDER, (_, id) => {
      const raw = cellValue(cells[id]);
      const text = raw == null ? "" : String(raw);
      if (text.length > 2048 || !isIdentifier(text)) { missing = true; return ""; }
      return cellUriPart(text);
    });
    return missing ? null : cellSafeHref(url);
  }
  /** Wraps a slot's text in its link, or unwraps it. The link is no Tab stop: cell navigation reaches it, as other cell controls. */
  function cellPaintLink(slot, href, newWindow) {
    if (!href) {
      if (slot.link) { slot.link.replaceWith(slot.textSpan); slot.link = null; }
      return;
    }
    if (!slot.link) {
      slot.link = h("a", "p-link cx-cell-link"); slot.link.tabIndex = -1;
      slot.textSpan.replaceWith(slot.link); slot.link.appendChild(slot.textSpan);
    }
    if (slot.link.getAttribute("href") !== href) slot.link.setAttribute("href", href);
    setAttr(slot.link, "target", newWindow ? "_blank" : null); setAttr(slot.link, "rel", newWindow ? "noopener noreferrer" : null);
  }
