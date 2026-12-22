  // ---------- record panel: property sheets ----------
  // A collection with display "sheet" (CanopyPropertySheet.ToRecords, docs/property-sheet.md) is a list of settings: its rows
  // under their section headings, each setting's name and description beside its value, and the default, source and details
  // below the value. The columns and facts name the lines, so a sheet needs no texts of its own.
  function recordSheet(ctx, field, list, element) {
    const column = id => list.columns.find(item => item.id === id), section = column("section"), setting = column("setting"), value = column("value");
    if (!setting || !value) recordFail("a sheet has the columns setting and value.");
    if (list.total > list.rows.length) recordFail("a sheet carries all its rows.");
    const holder = h("div", "cx-record-sheet"), lines = ["default", "source", "details"].map(column).filter(Boolean), description = column("description");
    const spec = item => ({ kind: "text", ...item }), filled = (row, item) => item && !recordEmpty(row.cells?.[item.id], spec(item), ctx.fmt);
    const add = (content, id, title, paintLine) => {
      const line = h("div", "cx-record-sheet-line cx-record-sheet-" + id), caption = h("span", "cx-record-sheet-caption"), text = h("div");
      setText(caption, title); paintLine(text); line.append(caption, text); content.appendChild(line);
    };
    const paint = (row, item, target) => {
      const cell = row.cells[item.id], href = isCellObject(cell) && !recordKind(cell) && cell.href && safeLinkHref(cell.href);
      if (!href) { recordValue(ctx, spec(item), cell, target, 1); return; }
      const link = h("a", "cx-record-sheet-link"); link.href = href; setBreakableText(link, cellText(cell, spec(item), ctx.fmt) || href);
      if (cell.title) link.title = cell.title;
      target.appendChild(link); for (const badge of cell.badges || []) target.appendChild(badgeElement(badge));
    };
    let group = null, body = null;
    for (const row of list.rows) {
      // Two sections may share a label, so the section's own value tells them apart.
      const id = section ? cellValue(row.cells?.section) : null;
      if (!body || id !== group) {
        const name = section ? cellText(row.cells?.section, spec(section), ctx.fmt) : "";
        group = id;
        if (name) { const heading = h("div", "cx-record-sheet-h"); heading.setAttribute("role", "heading"); heading.setAttribute("aria-level", "4"); setText(heading, name); holder.appendChild(heading); }
        body = h("dl", "cx-dl cx-record-sheet-b"); holder.appendChild(body);
      }
      const term = h("dt"), label = h("span", "cx-record-sheet-name"), content = h("dd"), main = h("div", "cx-record-sheet-value");
      setBreakableText(label, cellText(row.cells?.setting, spec(setting), ctx.fmt) || row.id); term.appendChild(label);
      if (filled(row, description)) { const text = h("span", "cx-record-sheet-text"); setBreakableText(text, cellText(row.cells.description, spec(description), ctx.fmt)); term.appendChild(text); }
      if (filled(row, value)) paint(row, value, main); else setText(main, "—");
      content.appendChild(main);
      for (const item of lines) if (filled(row, item)) {
        // Further facts read as lines of their own, each under its name.
        const facts = recordKind(row.cells[item.id]) === "fields" ? row.cells[item.id].fields : null;
        if (facts) for (const fact of facts) add(content, item.id, fact.name, text => recordValue(ctx, { id: item.id, title: fact.name, kind: fact.kind || "text" }, fact.value, text, 2));
        else add(content, item.id, item.title, text => paint(row, item, text));
      }
      body.append(term, content);
    }
    element.appendChild(holder);
  }
