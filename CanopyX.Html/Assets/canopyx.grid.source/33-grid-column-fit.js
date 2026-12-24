  // ---------- flat-grid column sizing: measure content, then fit with the shared routines (33-column-fit-core.js) ----------
  // A column's need is its header and a bounded sample of formatted values.
  const FIT = {};
  for (const name of ["applyWidths", "newCell", "setColumnWidth", "startResize", "buildHeader", "visibleColumns"]) FIT[name] = DataGrid.prototype[name];
  // Normalizes declared sizing, priority and pins before state preparation (64-grid-column-pins wraps prepareState).
  function gridFitPrepare(grid) {
    const identity = grid.columns.find(column => column.rowHeader) || grid.columns[0];
    for (const column of grid.columns) {
      gridFitColumn(column, identity);
      column.pin ??= column.pinned === undefined ? column.identity ? "left" : "none" : column.pinned || "none";
    }
    grid.columns = ["left", "none", "right"].flatMap(side => grid.columns.filter(column => column.pin === side));
  }

  // Plain text that fitting may cut short, with its full value on hover: not wrapped text (it takes more lines), identifiers,
  // or pills and state dots, which read wrong when cut.
  function gridClippable(column) {
    const options = gridOptions(column);
    // A before and after pair needs both values; its tooltip shows only the current one.
    return gridTextual(column) && !column.wrap && (column.truncate === "middle" || !column.monospace && options.kind !== "identifier") && !["enum", "state"].includes(options.kind) && options.style !== "pill" &&
      !(options.kind === "change" && options.beforeAfter);
  }

  // The disclosure lane adds presentation width without changing the data column's sizing bounds.
  function gridOuterColumnWidth(grid, column, width = column.renderWidth ?? column.width) {
    return width + (column === grid.disclosureColumn ? grid.disclosureReserve : 0);
  }

  Object.assign(DataGrid.prototype, COLUMN_FIT, {
    fitAvailableWidth() {
      const grid = this.grid;
      if (!grid.clientWidth) return 0;
      // Observer content widths retain fractions and already exclude padding, borders and scrollbar gutters.
      // Before first delivery, leave one pixel for clientWidth's rounding; the observer then fills the real space.
      const style = this.fitContentWidth === undefined && getComputedStyle(grid);
      const width = style ? grid.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 1 : this.fitContentWidth;
      return Math.max(0, Math.floor(width));
    },
    // Optional visibility uses the same content floors as fitting, before remaining columns scroll.
    // Optional columns hide while whole values do not fit. On a desktop, when narrowed text still does not fit, normal
    // columns hide next (behind "+N columns", lowest priority and rightmost first) before the grid scrolls; essential,
    // identity, pinned, fixed, reader-sized and always-visible columns stay.
    fitHide(shown, width, phone) {
      COLUMN_FIT.fitHide.call(this, shown, width, phone, column => this.fitSize(column, 1, true));
      if (!phone && (this.layoutMode || "fit") === "fit") {
        // Level 1 does not depend on whether the last pass showed a disclosure, so hiding cannot flip between passes.
        const size = column => this.fitSize(column, 1);
        let total = 0, remaining = 0;
        for (const column of shown) if (!column.fitHidden) { total += size(column); remaining++; }
        const normal = shown.filter(column => !column.fitHidden && !column.identity && gridLevel(column) === 1 && column.pin === "none" &&
          !column.fixed && !column.sized && !column.alwaysVisible).sort((a, b) => gridRank(b) - gridRank(a) || shown.indexOf(b) - shown.indexOf(a));
        for (const column of normal) if (total > width && remaining > 1) { column.fitHidden = true; total -= size(column); remaining--; }
      }
      if (!phone || (this.layoutMode || "fit") !== "fit") return;
      const identity = shown.find(column => column.identity);
      // Columns the host places on the phone card move there even when they fit beside the identity; an authored
      // always-visible column keeps its cell. One row cell stays to hold the card.
      const place = anchor => { for (const column of shown) if (column !== anchor && column.phoneCard && !column.alwaysVisible) column.fitHidden = true; };
      // If the reader hid the declared identity, preserve the shared fitter's last visible column and its scrolling floor;
      // the first visible column that is not placed on the card holds it.
      if (!identity) {
        const visible = shown.filter(column => !column.fitHidden);
        return place(visible.find(column => !column.phoneCard) || visible[0]);
      }
      // Normal context belongs below the identity; authored always-visible and reader sizing stay authoritative.
      for (const column of shown) if (!column.identity && gridLevel(column) > 0 && !column.alwaysVisible && !column.fixed && !column.sized) column.fitHidden = true;
      const peers = shown.filter(column => !column.fitHidden && !column.identity && gridLevel(column) === 0);
      const primary = !identity.fixed && !identity.sized &&
        columnWidth(identity, Math.min(Math.max(identity.contentNeed || 0, identity.pref || 0, identity.headWrapNeed || 0), Math.max(160, width * .65)));
      if (primary && primary + peers.reduce((sum, column) => sum + this.fitSize(column, 2), 0) > width)
        for (const column of peers) if (!column.fixed && !column.sized && !column.alwaysVisible) column.fitHidden = true;
      // Placed columns still count in the check above, so peers that fit only without them stay off the row too.
      place(identity);
    },
    // Readable header/content minima precede preferred reading space. Explicit fixed/reader widths remain authoritative,
    // except that a declared fixed width never cuts its own header short: a short numeric column such as "Step" at 64 px
    // grows to its caption plus the sort and column-menu room. A width the reader dragged stays exactly as dragged.
    fitSize(column, level, whole) {
      if (column.sized) return columnWidth(column, column.width);
      if (column.fixed) return Math.ceil(columnWidth(column, Math.max(column.width, column.headWrapNeed || 0)));
      const need = column.need ?? column.width, content = column.autoSize === "header" ? need : column.contentNeed ?? need;
      // A short header keeps one line in the base width; long text and flex columns give way first, and only then does it wrap.
      const header = Math.max(column.headWrapNeed || 0, level === undefined && column.title.length <= 24 && column.headLineNeed || 0);
      // Disclosed text can give up a modest share before the grid resorts to sideways scrolling.
      // Below the header slack, plain text gives way to about eleven characters (its full value shows on hover) before
      // columns hide or the grid scrolls. Essential columns, wrapped text and fixed-format values keep their floors.
      const narrow = !whole && level !== undefined && level < 2 && gridLevel(column) > 0 && gridClippable(column);
      let width = Math.max(level === undefined ? need : narrow ? Math.min(content, this.fitCh || 88) : content, header, level === undefined ? column.pref || 0 : 0);
      if (level === 0 && this.desktopHiddenFields && gridLevel(column) && gridTextual(column)) width = Math.max(column.minW, header, width * .8);
      if (column === this.desktopDisclosureColumn) width += this.desktopDisclosureWidth;
      if (column.identity && this.host.clientWidth <= 640 && (this.layoutMode || "fit") === "fit") {
        // The identity keeps forty percent before peers move to the context line; small values need no empty allocation.
        const available = this.fitAvailableWidth(), minimum = Math.min(content, available * .4);
        width = Math.max(header, minimum, Math.min(width, Math.max(minimum, available * .5)));
      }
      return Math.ceil(columnWidth(column, width));
    },
    fitShrink(cols, excess, level) {
      // Preferred whitespace yields before content, in proportion. Then the widest columns give way first, so a short label
      // stays whole while a longer text beside it still has more room.
      if (level < 2) return Math.max(0, gridFitLevel(cols, excess, column => this.fitSize(column, level)));
      const slack = cols.map(column => Math.max(0, column.renderWidth - this.fitSize(column, level)));
      const total = slack.reduce((sum, width) => sum + width, 0), ratio = total ? Math.min(1, excess / total) : 0;
      cols.forEach((column, index) => column.renderWidth -= slack[index] * ratio);
      return Math.max(0, excess - total);
    },
    fitSpare(columns, spare) {
      // Authored flex weights win; otherwise measured content shares surplus without favouring the identity.
      const flex = columns.filter(column => column.flexWeight);
      const first = gridFitGrow(flex, spare, column => column.flexWeight);
      return gridFitGrow(columns.filter(gridTextual), first.spare, column => column.contentNeed || column.need).target || first.target;
    },
    visibleColumns() { return FIT.visibleColumns.call(this).filter(column => !column.fitHidden); },
    newCell(index, width, kind) {
      const column = kind && this.cols[index];
      const cell = FIT.newCell.call(this, index, column ? gridOuterColumnWidth(this, column) : width, kind);
      if (column?.rowHeader) cell.setAttribute("role", "rowheader");
      if (column?.monospace) cell.classList.add("cx-mono");
      return cell;
    },
    // Hiding is decided before the header reads its columns; a later change rebuilds once, after this build.
    buildHeader() {
      const active = document.activeElement;
      const focusedColumn = this.headRow.contains(active) && active.closest(".cx-hcell")?.dataset.cxColumn;
      this.fitLayout(); this.fitBuilding = true;
      try { FIT.buildHeader.call(this); } finally { this.fitBuilding = false; }
      this.headCells.forEach((cell, index) => {
        cell.querySelector(".cx-sort,.cx-htext").title = cell.title;
        cell.querySelector(".cx-resize").addEventListener("keydown", event => {
          if (["ArrowLeft", "ArrowRight", "Home"].includes(event.key)) this.fitManual(this.cols[index]);
        }, true);
      });
      if (focusedColumn && !this.cols.some(column => column.id === focusedColumn)) this.grid.focus({ preventScroll: true });
    },
    startResize(event, column) {
      if (!this.destroyed && !event.button) {
        this.fitManual(column);
        global.addEventListener("pointerup", () => this.emit("columnResize", { column: column.id, width: column.width }), { once: true, signal: this.lifetime.signal });
      }
      return FIT.startResize.call(this, event, column);
    },
    setColumnWidth(id, width) {
      const column = this.columns.find(item => item.id === id);
      if (column && Number.isFinite(width)) column.sized = true;
      FIT.setColumnWidth.call(this, id, width); this.emit("columnResize", { column: id, width: column.width });
    },
    applyWidths() {
      this.fitLayout();
      if (this.phone !== undefined) this.updateGridPhone();
      const visible = this.visibleColumns(), cols = this.cols, width = this.fitAvailableWidth();
      if (cols && (visible.length !== cols.length || visible.some((column, index) => column !== cols[index]))) {
        if (!this.fitBuilding) { this.buildHeader(); this.syncColumnControls(); this.render(); return; }
        queueMicrotask(() => this.destroyed || this.applyWidths());
      }
      const reserve = this.compactDisclosureWidth();
      const widths = this.fitWidths(cols, width && Math.max(1, width - reserve));
      // A column fitting cut below its values shows each cut value in full on hover (cellTip).
      cols.forEach((column, index) => { column.fitNarrowed = gridClippable(column) && widths[index] + 1 < (column.contentNeed || 0); });
      this.disclosureColumn = reserve ? cols.at(-1) : null;
      this.disclosureReserve = reserve;
      const outer = reserve ? cols.map((column, index) => gridOuterColumnWidth(this, column, widths[index])) : widths;
      FIT.applyWidths.call(this, outer, widths);
      // Tag and list cells choose their chips by the column's width (36-grid-presenter-cells.js), so a new width repaints the rows.
      if (cols.some(column => ["tags", "list"].includes(gridOptions(column).kind) && column.chipWidth !== (column.chipWidth = column.renderWidth) && this.rendered?.size)) {
        this.version++; this.scheduleRender();
      }
      // A column resize can introduce a classic horizontal scrollbar without changing the observed border box.
      this.fitHeight();
    },
    // Measures once per query and phone layout, then hides what does not fit (fitHide).
    fitLayout() {
      const width = this.fitAvailableWidth(), phone = this.host.clientWidth <= 640, shown = FIT.visibleColumns.call(this).filter(column => !column.responsiveHidden);
      if (!width) return;
      const compact = !phone && shown.some(c => gridLevel(c) > 1);
      this.host.classList.toggle("cx-narrow", compact);
      // Whether rows grow decides if a chip's reason is measured beside or under it, so a change measures again.
      const key = this.pendingQuery ? this.fitKey : this.queryEpoch + ":" + phone + compact + this.gridRowsGrow();
      // A pending query retains the accepted key, while font or density refreshes can invalidate its measurements.
      if (key !== this.fitKey || !this.fitCh || !this.fitFont) {
        // A result without rows keeps the values measured before it, so an empty answer does not rearrange the table.
        const mode = phone + ":" + compact;
        this.fitKept = !this.rowCache.size && this.fitWithoutRows === false && this.fitMode === mode; this.fitMode = mode;
        this.fitKey = key; this.fitFont = null; this.fitWithoutRows = !this.rowCache.size && !this.fitKept;
        for (const column of this.columns) column.need = this.measureGridColumn(column).width;
      }
      this.desktopDisclosureColumn = null;
      // Base widths depend on content, not on the available width, so responsive policies read stable values.
      for (const column of this.columns) { if (!column.fixed && !column.sized) column.width = this.fitSize(column); }
      this.fitHide(shown, width, phone);
      const reserve = this.compactDisclosureWidth(phone);
      if (reserve) this.fitHide(shown, Math.max(1, width - reserve), phone);
      const disclose = () => {
        const hidden = this.columns.filter(column => !column.hidden && (column.fitHidden || column.responsiveHidden));
        this.desktopHiddenFields = !phone && hidden.length > 0;
        if (!this.desktopHiddenFields || compactDisclosure(this)) return 0;
        this.desktopDisclosureColumn = shown.find(column => !column.fitHidden);
        this.fitContext.font = this.fitFont[0];
        const label = "+" + numberFormat(this.lang).format(hidden.length);
        return this.desktopDisclosureWidth = Math.max(disclosureTarget(), Math.ceil(this.fitContext.measureText(label).width)) + 12;
      };
      // The "+N" button sits in the first shown column, so hiding makes room for it too.
      const button = disclose();
      if (button && !reserve) { this.desktopDisclosureColumn = null; this.fitHide(shown, Math.max(1, width - button), phone); disclose(); }
    },
    compactDisclosureWidth(phone = this.host.clientWidth <= 640) {
      if (!compactDisclosure(this) || !this.fitFont || this.layoutMode && this.layoutMode !== "fit") return 0;
      const contextFields = phone && !this.view.compare ? this.phoneLineColumns().length : 0;
      if (this.hiddenViewColumns().length <= contextFields) return 0;
      this.fitContext.font = this.fitFont[0];
      // The fitting pass can hide more fields, so allow for the longest count the view can show.
      const label = "+" + numberFormat(this.lang).format(this.columns.length);
      return Math.max(disclosureTarget(), Math.ceil(this.fitContext.measureText(label).width) + 6) + 6;
    },
    measureGridColumn(column) {
      const context = this.fitContext ||= document.createElement("canvas").getContext("2d"), query = this.acceptedQuery;
      if (!context) throw new Error("CanopyX: no canvas context.");
      if (!this.fitFont) {
        const style = getComputedStyle(this.grid), head = this.headCells?.[0] && getComputedStyle(this.headCells[0]), family = " " + style.fontFamily;
        // The formatting extension also reads the base/cue/header/padding positions in this array.
        this.fitBadge = null;
        this.fitFont = [style.fontWeight + " " + style.fontSize + family, "700 12.5px" + family, (head ? head.fontWeight + " " + head.fontSize : "700 13px") + family,
          parseFloat(head?.paddingInlineStart) || 12];
        // Monospace identifiers and their secondary text are drawn in their own fonts, so they are measured in them.
        this.fitFont.push(gridClassFont(this.grid, "p-mono"), gridClassFont(this.grid, "p-sub"), gridClassFont(this.grid, "p-pill", this.fitPill = {}), gridClassFont(this.grid, "cx-sort-priority"), gridClassFont(this.grid, "cx-cell cx-mono"));
        this.fitNumericVariant = gridNumericVariant(this.grid);
        context.font = this.fitFont[0]; this.fitCh = Math.ceil(gridMeasureText(context, "00000000000", this.fitNumericVariant));
      }
      const [, , headFont, pad, mono, sub, pillFont, priorityFont, monoCell] = this.fitFont, first = column === FIT.visibleColumns.call(this)[0], options = gridOptions(column), kind = options.kind;
      const text = (value, font = this.fitFont[0], numeric = true) => { context.font = font; return gridMeasureText(context, value, numeric ? this.fitNumericVariant : "normal"); };
      // Reorder glyphs keep their native advance and padding. A column menu replaces the trailing padding with the room
      // canopyx.css reserves for its 24 px (phone: 44 px) button, so the menu never covers the caption.
      const move = this.view.reporting?.columnReorder ? Math.max(32, Math.ceil(text("⋮⋮", headFont, false)) + 8) : 0, target = this.host.clientWidth <= 640 ? 44 : 24;
      const sort = query?.sort.findIndex(sort => sort.column === column.id) ?? -1, end = this.tools.columnMenus === false ? pad : target > 24 ? 56 : 32;
      const chrome = pad + end + 8 + move + (sort < 0 ? 0 : 22 + (query.sort.length > 1 ? text(sort + 1, priorityFont, false) + 4 : 0)) +
        (gridColumnFiltered(query, column.id) ? target : 0) + (first && this.selectionControls ? target + 2 : 0);
      const title = text(column.title, headFont, false), head = Math.ceil(Math.max(24, title) + chrome);
      const words = column.title.trim().split(/\s+/);
      let balanced = title;
      for (let split = 1; split < words.length; split++) balanced = Math.min(balanced,
        Math.max(text(words.slice(0, split).join(" "), headFont, false), text(words.slice(split).join(" "), headFont, false)));
      column.headWrapNeed = Math.ceil(Math.max(24, balanced) + chrome);
      // The one-line width always counts a column menu's room, so turning the menus on or off leaves the fitted widths alone.
      column.headLineNeed = Math.ceil(head - end + (target > 24 ? 56 : 32));
      let values = 0, sampled = 0, word = 0;
      // Wrapped text gives way to more lines before the grid scrolls, so its floor is its longest word, not its line.
      // Only text wraps to a word floor: dates, numbers and atomic presenters keep their whole measured width.
      const wraps = column.wrap && gridTextual(column) && !["enum", "state", "identifier", "tags", "list"].includes(kind);
      // Each value's longest word, from a bounded number of words, until the cap is reached.
      const longestWord = value => {
        if (word >= 320) return;
        for (const part of value.split(/\s+/, 64)) if (part.length && (word = Math.max(word, Math.min(320, text(part, column.monospace ? monoCell : undefined, !column.monospace)))) >= 320) return;
      };
      // Presenter-aware estimates of rendered values, without touching the DOM.
      // Wrapping and complete-text columns keep a declared width: they show more lines or a "show more" control instead.
      const none = column.autoSize === "none" || column.pref && (column.wrap || ["longText", "tags", "list", "log"].includes(kind));
      if (!none && column.autoSize !== "header") for (const row of this.rowCache.values()) {
        if (sampled === 200) break;
        const cell = row.h.cells[column.id], value = cellText(cell, column, this.fmt) || "—", series = gridSeries(cell).length;
        const change = options.beforeAfter && isCellObject(cell) && cell.changes?.[0];
        if (change) {
          const spec = { ...column, kind: change.kind || column.kind };
          const before = changeCellText(change.before, spec, this.fmt), after = changeCellText(change.after, spec, this.fmt);
          const pair = Math.min(420, text(before) + text("→") + text(after) + 12);
          values = Math.max(values, pair);
          // A before and after pair stays on one line in a grid cell, so it keeps its whole width as a wrapped column's floor.
          if (wraps) word = Math.max(word, pair);
          sampled++; continue;
        }
        const tone = columnValueTone(column, cell) || gridPresenterTone(options, cellValue(cell), isCellObject(cell) && cell.tone), quiet = options.quietTones?.includes(tone);
        const secondary = (kind === "identifier" || kind === "relativeTime") && (options.secondaryColumn ? cellText(row.h.cells[options.secondaryColumn], this.columns.find(item => item.id === options.secondaryColumn), this.fmt) : isCellObject(cell) && cell.secondary);
        const atomic = kind === "enum" || kind === "state";
        // All enum tones use the same pill font and chrome; state presenters retain dots.
        const pill = (kind === "enum" || options.style === "pill") && !quiet;
        // A monospace column's pill keeps its size and weight and takes the cell's font family.
        const atomicFont = !column.monospace ? pill ? pillFont : undefined : pill ? pillFont.split(" ", 2).join(" ") + monoCell.replace(/^\S+ \S+/, "") : monoCell;
        let atomicWidth = atomic ? text(value, atomicFont, !column.monospace) +
          (pill ? this.fitPill.extra + this.fitPill.spacing * Array.from(value).length + (kind === "state" ? 12 : 0) : quiet && kind === "enum" ? 16 : quiet ? 0 : kind === "state" && tone !== "success" ? 15 : 13) : 0;
        // A state or enum reason shows beside the chip, or under it where rows grow (36-grid-presenter-cells.js); the cap
        // below keeps the column within its declared bounds.
        const reason = atomic && isCellObject(cell) && cell.secondary && Math.min(420, text(cell.secondary, sub));
        if (reason) atomicWidth = this.gridRowsGrow() || this.layoutMode === "cards" ? Math.max(atomicWidth, reason) : atomicWidth + 6 + reason;
        const drawn = atomic ? atomicWidth : kind === "identifier" ? Math.min(420, text(value, options.mono ? mono : column.monospace ? monoCell : undefined, !(options.mono || column.monospace)) + (secondary ? 6 + text(secondary, sub) : 0)) : kind === "statusStrip" ? Math.min(series, 12) * 7 : kind === "sparklineBars" ? Math.min(series, 12) * 6 : kind === "sparklineLine" ? 80 : kind === "boolean" ? 16 : kind === "rating" ? text("★".repeat(options.maximum || 5)) + 2 * (options.maximum || 5) : kind === "relativeTime" ? text("12 min. ago") + (secondary ? 6 + text(secondary, sub) : 0) :
          Math.min(kind === "longText" || kind === "tags" || kind === "list" || column.wrap ? 320 : 420, text(value, column.monospace ? monoCell : undefined, !column.monospace)) +
          (kind === "progress" ? 80 : kind === "tags" || kind === "list" ? 48 : 0);
        values = Math.max(values, drawn);
        // Badges follow the value on its line, so a short label keeps its width beside them.
        if (isCellObject(cell) && cell.badges?.length) {
          if (!this.fitBadge) { const chrome = {}; this.fitBadge = { font: gridClassFont(this.grid, "cx-badge", chrome), extra: chrome.extra }; }
          values = Math.max(values, Math.min(420, cell.badges.reduce((sum, badge) => sum + 6 + this.fitBadge.extra + text(badge.text, this.fitBadge.font), drawn)));
        }
        if (wraps) longestWord(value);
        sampled++;
      }
      // A row checkbox takes its 16 px box, its 6 px margin and the cell's 6 px gap before the value, in every density.
      const cap = columnWidth(column, kind === "enum" || kind === "state" ? column.maxW : 420);
      // The values alone (without the header or aggregates): the floor of a date, number or graphic column.
      const kept = !sampled && this.fitKept && Number.isFinite(column.measuredNeed), measured = kept ? column.measuredNeed : Math.min(cap, Math.ceil(values + (sampled ? 2 * pad + 4 + (first && this.selectionControls ? 28 : 0) : 0)));
      // About two dozen characters keep wrapped text readable; a shorter value keeps its own width.
      const wrapped = Math.min(measured, Math.ceil(Math.max(word, 2 * this.fitCh) + 2 * pad + 4));
      if (!kept) column.contentNeed = none || !sampled ? 0 : wraps ? wrapped : measured;
      column.measuredNeed = measured;
      const need = none ? column.pref || column.width : Math.min(cap, Math.max(column.headWrapNeed, measured));
      return Object.freeze({ width: Math.max(column.minW, need), head: Math.min(head, cap), sampled, scope: "loaded" });
    },
    autoFitColumn(id) {
      const column = this.columns.find(item => item.id === id);
      if (!column || this.destroyed || this.pendingQuery || !this.acceptedQuery || !this.hasGridSize()) throw new Error("CanopyX: auto-fit is unavailable.");
      this.fitFont = null; const result = this.measureGridColumn(column); this.setColumnWidth(id, result.width); return result;
    },
    autoFitColumns() { return Object.freeze(Object.fromEntries(this.columns.map(column => [column.id, this.autoFitColumn(column.id)]))); },
    /** Returns columns to automatic content sizing: user widths are dropped and the layout fills the width again. */
    autoSizeColumns(ids = this.columns.map(column => column.id)) {
      if (!Array.isArray(ids) || ids.some(id => !this.columns.some(column => column.id === id))) throw new Error("CanopyX: name declared columns.");
      for (const column of this.columns) if (ids.includes(column.id)) { column.sized = false; if (column.flexWeight) column.flex = true; }
      this.fitKey = null; this.applyWidths(); this.stateChanged();
    },
    setColumnPriority(id, priority) {
      const column = this.columns.find(item => item.id === id);
      if (!column || !gridPriority(priority)) throw new Error("CanopyX: invalid column priority.");
      column.priority = priority; this.applyWidths(); this.syncColumnControls(); this.stateChanged();
    }
  });
  const FIT_STATE_COLUMN = gridStateColumn, FIT_STATE_COLUMNS = gridStateColumns;
  // Saved views keep user and fixed widths; automatic columns save their declared width, so snapshots do not churn with data.
  gridStateColumn = column => Object.assign(FIT_STATE_COLUMN(column), { width: column.sized || column.fixed ? column.width : column.declared }, column.sized && { sized: true }, column.priority !== undefined && { priority: column.priority });
  gridStateColumns = (grid, input) => {
    const result = FIT_STATE_COLUMNS(grid, input), sources = new Map(input.map(column => [column?.id, column]));
    for (const saved of result) {
      const { sized = sources.get(saved.id)?.flex === false || undefined, priority } = sources.get(saved.id) || saved;
      if (sized !== undefined && typeof sized !== "boolean" || priority !== undefined && !gridPriority(priority)) throw new Error("CanopyX: invalid saved column.");
      Object.assign(saved, sized && { sized }, priority !== undefined && { priority });
    }
    return result;
  };
