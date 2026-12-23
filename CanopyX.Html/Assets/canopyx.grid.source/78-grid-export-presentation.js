  // Portable presentation compiled when a captured export is read.
  function gridExportRecord(request, row, capture) {
    const matches = new Map(), cells = Object.create(null),
      templateText = capture.cardTextColumns ? Object.create(null) : null;
    for (const rule of capture.rules) {
      const key = rule.target === "cell" ? rule.column : null;
      if (!matches.has(key) && gridMatches(row, rule, capture.columns.find(column => column.id === rule.column), capture.now)) matches.set(key, rule);
    }
    const fmt = formatting(request.locale || capture.locale, request.timeZone === "local", capture.labels);
    for (const column of request.columns) {
      const display = GRID_EXPORT_TEXT_COLUMNS.get(column), presentation = display || column;
      const cell = row.cells[column.id], object = isCellObject(cell), value = cellValue(cell) ?? null, presenter = presentation.presenter;
      let text = cellText(cell, presentation, display?.zone ? { ...fmt, zone: display.zone } : fmt);
      if (capture.cardTextColumns?.has(column.id)) templateText[column.id] = text;
      const missing = presenter && (value === null && (!object || cell.text === undefined) || text === "");
      const diagnostics = [...(column.diagnostics || [])];
      if (object && cell.className) diagnostics.push("custom-class");
      if (object && cell.badges?.length) diagnostics.push("badges");
      if (object && cell.series) diagnostics.push("history-series");
      if (missing) text = "—";
      if (!missing && presenter?.kind === "boolean" && typeof value === "boolean") text = value ? capture.labels.yes : capture.labels.no;
      if (!missing && ["identifier", "state", "enum"].includes(presenter?.kind)) {
        const secondary = presenter.secondaryColumn ? cellText(row.cells[presenter.secondaryColumn],
          capture.columns.find(item => item.id === presenter.secondaryColumn), fmt) : object && cell.secondary;
        if (secondary) text += "\n" + secondary;
      }
      if (!missing && presenter?.kind === "change") {
        const delta = cellValue(row.cells[presenter.deltaColumn]);
        if (typeof delta === "number" && Number.isFinite(delta)) {
          text = (delta === 0 ? "" : delta > 0 ? "↑ " : "↓ ") + numberFormat(request.locale || capture.locale).format(Math.abs(delta)) + " " + text;
          if (delta !== 0) diagnostics.push("partial-tone");
        }
      }
      let link;
      if (!missing && presenter?.kind === "link") {
        const target = cellValue(presenter.hrefColumn ? row.cells[presenter.hrefColumn] : cell);
        if (typeof target === "string" && /^[a-z][a-z\d+.-]*:/i.test(target.trim())) {
          const safe = gridPresenterLink(target);
          if (safe && /^(https?:|mailto:)/i.test(safe)) link = { target: safe, ...(object && cell.title ? { tooltip: cell.title } : {}) };
          else diagnostics.push("unsafe-link");
        } else if (target) diagnostics.push("relative-link");
      }
      const mark = matches.get(column.id), tone = mark?.tone ?? columnValueTone(column,cell) ?? (presenter?.kind === "boolean" && value === true && presenter.inverted ? "danger" :
        presenter ? gridPresenterTone(presenter, value, object ? cell.tone : null) : object ? cell.tone : undefined);
      if (mark?.className) diagnostics.push("custom-class");
      // Badges travel in the capture as labels; the "badges" diagnostic reports that their pill styling has no document form.
      const badges = object && cell.badges?.length ? cell.badges.map(({ text, tone, title }) => ({ text, ...(tone ? { tone } : {}), ...(title ? { title } : {}) })) : null;
      cells[column.id] = { value: display ? text : value, text, ...(tone ? { tone } : {}), ...(badges ? { badges } : {}), ...(link ? { link } : {}), ...(diagnostics.length ? { diagnostics: [...new Set(diagnostics)] } : {}) };
    }
    const mark = matches.get(null), tone = mark?.tone ?? row.tone, diagnostics = row.className || mark?.className ? ["custom-class"] : [];
    return gridFreeze({ id: row.id, cells, ...(templateText ? { templateText } : {}), ...(tone ? { tone } : {}), ...(diagnostics.length ? { diagnostics } : {}) });
  }
