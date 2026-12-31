  // ---------- flat-grid scaffold, shared cells and accessible header ----------
  // A result this short is shown whole: a host's height bound applies to longer ones.
  const SHORT_LIST = 8;
  Object.assign(DataGrid.prototype, {
    build() {
      const host = this.host, style = host.style, signal = this.lifetime.signal;
      const minimum = style.getPropertyValue("--cx-min-h"), priority = style.getPropertyPriority("--cx-min-h"),rowHeight=style.getPropertyValue("--cx-row-h"),rowPriority=style.getPropertyPriority("--cx-row-h"),maximum=style.maxHeight;
      this.restoreHeight = () => {style.maxHeight=maximum;style.setProperty("--cx-min-h",minimum,priority);style.setProperty("--cx-row-h",rowHeight,rowPriority);};
      style.removeProperty("--cx-min-h");
      host.classList.add("cx-host", "cx-data-grid", "cx-chrome");
      host.classList.toggle("cx-zebra", !!this.view.zebra);
      host.classList.toggle("cx-row-accents", !!this.view.rowAccents);
      watchTheme(host, signal);
      style.setProperty("--cx-row-h", this.rowH + "px");
      this.toolbar = h("div", "cx-toolbar"); this.toolbar.hidden = this.opts.toolbar === false;
      if (this.view.search && this.tools.search !== false) this.buildGridSearch();
      this.buildGridControls();
      this.buildGridChrome();
      watchSharedDensity(this);
      host.setAttribute("data-cx-density", this.density);
      this.buildQuerySummary();
      const grid = this.grid = h("div", "cx-grid"); grid.id = this.id; grid.tabIndex = -1;
      grid.setAttribute("role", "grid"); grid.setAttribute("aria-label", this.view.label);
      if (this.view.autoHeight === false) grid.setAttribute("data-cx-finish-allow", "empty-band");
      if (this.multi) grid.setAttribute("aria-multiselectable", "true");
      this.head = h("div", "cx-head"); this.head.setAttribute("role", "rowgroup");
      this.headRow = h("div", "cx-hrow"); this.headRow.setAttribute("role", "row"); this.headRow.setAttribute("aria-rowindex", "1");
      this.head.appendChild(this.headRow); this.canvas = h("div", "cx-canvas"); this.canvas.setAttribute("role", "rowgroup");
      grid.appendChild(this.head); grid.appendChild(this.canvas);
      this.notice = h("div", "cx-grid-notice"); this.notice.hidden = true;
      this.live = h("div", "cx-live cx-sr-only"); this.live.setAttribute("aria-live", "polite");
      host.append(this.toolbar, this.querySummary);
      this.chooseToolbarMode();
      if (this.groupBar) host.appendChild(this.groupBar);
      host.append(this.notice, grid, this.live);
      this.buildPager();
      this.buildGridStatus();
      this.buildHeader();
      grid.addEventListener("scroll", () => { this.scheduleRender(); this.syncPinnedShadows(); this.stateChanged(); }, { passive: true, signal });
      global.addEventListener("scroll", event => { if (event.target !== grid && event.target.contains?.(host)) this.syncPageHead(); }, { capture: true, passive: true, signal });
      grid.addEventListener("click", event => this.onClick(event), { signal }); grid.addEventListener("pointerover", event => this.cellTip(event), { signal });
      grid.addEventListener("dblclick", event => {
        const element = event.target.closest(".cx-row"), row = element && element._w;
        if (row && !row.status && !event.target.closest("a,button,input,select,textarea,[contenteditable]") && !this.clickAction(element))
          this.activateRow(row, false);
      }, { signal });
      grid.addEventListener("keydown", event => { this.onKey(event); this.revealInPage(); }, { signal });
      if (this.view.dragRows) {
        grid.addEventListener("dragstart", event => this.gridDragStart(event), { signal });
        grid.addEventListener("dragend", () => { GRID_DRAG.item = null; }, { signal });
      }
      this.canvas.addEventListener("focusin", event => {
        const element = event.target.closest(".cx-row");
        if (element && element._w && this.pendingNavigation && this.pendingQuery && element._w._ri !== this.pendingNavigation.index)
          this.pendingNavigation = null;
        if (element && element._w && this.focused !== element._w) {
          this.pendingNavigation = null; this.focused = element._w; this.scheduleRender();
        }
      }, { signal });
      document.addEventListener("focusin", event => {
        if (this.pendingNavigation && this.pendingNavigation.focus && !this.canvas.contains(event.target)) this.pendingNavigation = null;
        if (this.focusOrigin && event.target !== this.focusOrigin) this.focusOrigin = null;
      }, { signal, capture: true });
      document.addEventListener("focusout", event => {
        if (event.target === this.focusOrigin) this.focusOrigin = null;
      }, { signal, capture: true });
      this.canvas.addEventListener("focusout", event => this.settleCell(event.relatedTarget), { signal });
      // The observer refreshes this after container changes; ordinary scrolling needs no extra layout reads.
      this.sized = this.hasGridSize();
      // Keep the first visible paint fitted without changing observed ancestors during resize delivery.
      // Opacity suppresses paint while preserving native focus requested at data readiness.
      grid.style.opacity = "0";
      let resizeFrame;
      signal.addEventListener("abort", () => cancelAnimationFrame(resizeFrame), { once: true });
      this.resizeObserver = new ResizeObserver(entries => {
        const size = entries.find(entry => entry.target === grid);
        if (size) this.fitContentWidth = size.contentRect.width;
        if (size && !size.contentRect.width) grid.style.opacity = "0";
        const resize = () => {
          if (this.destroyed) return;
          this.chooseToolbarMode();
          if (!grid.clientWidth || !grid.checkVisibility()) {
            if (host.clientWidth && host.checkVisibility()) this.updateGridPhone();
            this.sized = false; return;
          }
          // An earlier frame may reveal a hidden host before its positive width is observed.
          // Keep it transparent until fitting can use that measurement instead of the cached zero.
          if (this.fitContentWidth === 0) return;
          if (host.classList.contains("cx-grid-awaiting")) grid.style.setProperty("--cx-empty-head-height", Math.max(this.phone ? 44 : 0, this.head.offsetHeight + grid.offsetHeight - grid.clientHeight) + "px");
          style.setProperty("--cx-min-h", this.minimumGridHeight() + "px");
          this.fitHeight();
          if (!(this.sized = this.hasGridSize())) return;
          this.fitRowActionText?.();
          this.applyWidths();
          this.updateGridPhone();
          this.fitHeight();
          this.viewportHeight = grid.clientHeight - this.head.offsetHeight;
          this.syncPageHead();
          if (this.hiddenScrollTop !== undefined) {
            const top = this.hiddenScrollTop; delete this.hiddenScrollTop; this.setLogicalTop(top);
          }
          if (grid.style.opacity) { this.render(); grid.style.opacity = ""; }
          else this.scheduleRender();
        };
        cancelAnimationFrame(resizeFrame);
        resizeFrame = requestAnimationFrame(resize);
      });
      this.resizeObserver.observe(grid);
      this.resizeObserver.observe(this.head);
      this.resizeObserver.observe(host);
      // The first request starts after a frame or two; until then a table already has its loading height.
      // Boards, paths, stacks and calendars load through their own requests and draw their own states.
      const { source, board, path, stack, calendar } = this.view;
      if ((source.kind !== "inline" || source.url) && !(board || path || stack || calendar)) this.reserveRows(true);
    },

    // Flexible empty states fill the remaining host space. Their assigned height cannot feed the host's minimum.
    minimumGridHeight(rows = true) {
      if (rows && this.toolbar.hidden) return 0;
      const host = getComputedStyle(this.host);
      let count = 0;
      const height = [...this.host.children].reduce((sum, child) => {
        const css = getComputedStyle(child);
        if (css.display === "none" || css.position === "absolute" || css.position === "fixed") return sum;
        count++;
        let block = child === this.grid ? 0 : child.offsetHeight;
        if (child === this.notice && child.classList.contains("cx-state")) {
          block = (child.lastElementChild ? child.lastElementChild.getBoundingClientRect().bottom - child.firstElementChild.getBoundingClientRect().top : 0) +
            parseFloat(css.paddingTop) + parseFloat(css.paddingBottom) + child.offsetHeight - child.clientHeight;
          block = Math.max(block, parseFloat(css.minHeight) || 0);
        }
        return sum + block + parseFloat(css.marginTop) + parseFloat(css.marginBottom);
      }, rows ? this.minimumBodyHeight() + 2 : 0);
      return height + this.host.offsetHeight - this.host.clientHeight + parseFloat(host.paddingTop) + parseFloat(host.paddingBottom)
        + Math.max(0, count - 1) * (parseFloat(host.rowGap) || 0);
    },

    // Only rows of the flat grid count: a calendar or plan, and card tiles, size themselves.
    // A short result has eight matches or fewer; a paged one reserves only the rows of its current page.
    pageRows() { const bounds = this.rowBounds(); return Math.max(0, bounds.last - bounds.first + 1); },
    shortList() { return this.rowCount() <= SHORT_LIST && this.layoutMode !== "cards" && !this.host.classList.contains("cx-calendar"); },

    /**
     * Four plain rows with the header among them; on a phone the header and three rows as measured, at most six plain ones.
     * A short result (SHORT_LIST rows or fewer) keeps the header and every row, so a host bound never cuts one, unless
     * autoHeightRows asks for fewer.
     */
    minimumBodyHeight() {
      const most = this.view.autoHeight === false ? Infinity : this.view.autoHeightRows ?? Infinity, count = Math.max(1, Math.min(most, this.rowCount())), head = this.head.offsetHeight, plain = Math.max(head, this.rowH * Math.min(4, count));
      const measured = this.autoRows && this.rowOffsets && this.rowOffsets.count >= count;
      if (this.shortList()) {
        const rows = Math.max(1, Math.min(most, this.pageRows())), offsets = this.autoRows && this.rowOffsets && this.rowOffsets.count >= rows;
        return Math.max(head, this.rowH * Math.min(4, rows), head + (offsets ? this.rowOffsets.top(rows) : this.rowH * rows));
      }
      if (!this.phone || !this.autoRows || !this.rowOffsets) return plain;
      return Math.max(plain, head + Math.min(this.rowOffsets.top(Math.min(3, count, this.rowOffsets.count)), this.rowH * 6));
    },

    setLogicalTop(top) {
      if (!this.hasGridSize()) { this.hiddenScrollTop = top; return; }
      const result = ROW_SCROLLING.setLogicalTop.call(this, top);
      this.visibleScrollTop = ROW_SCROLLING.logicalTop.call(this);
      return result;
    },

    logicalTop() {
      if (this.hiddenScrollTop !== undefined) return this.hiddenScrollTop;
      // A display:none container reports native scrollTop as zero. Hidden typography/density updates must
      // retain the reader's last visible position rather than turn that temporary zero into a scroll request.
      if (!this.grid.checkVisibility()) return this.visibleScrollTop ?? 0;
      return this.visibleScrollTop = ROW_SCROLLING.logicalTop.call(this);
    },

    hasGridSize() { return !!(this.grid.clientWidth && this.grid.clientHeight && this.grid.checkVisibility()); },

    buildHeader() {
      const fixed = new Set((this.view.preSort || []).map(sort => sort.column));
      const sorts = (this.acceptedQuery?.sort || []).filter(sort => !fixed.has(sort.column));
      const direction = sort => this.labels[sort.direction === "asc" ? "gridSortAscending" : "gridSortDescending"];
      const fixedText = (this.view.preSort || []).map(sort => (this.columns.find(column => column.id === sort.column)?.title || sort.column) + " (" + direction(sort) + ")").join(", ");
      this.sortState = sorts[0] || null; ROW_HELPERS.buildHeader.call(this);
      for (const cell of this.headCells) {
        const column = this.columns.find(column => column.id === cell.getAttribute("data-cx-column"));
        if (column?.className) cell.classList.add(...column.className.split(/ +/));
        if (column?.alignment) cell.style.textAlign = cell.style.justifyContent = column.alignment;
        const button = cell.querySelector(".cx-sort");
        if (fixedText) cell.title += "\n" + fill(this.labels.gridFixedSort, { columns: fixedText });
        if (button) { const label = h("span", "cx-htext"); setText(label, button.textContent); button.replaceChildren(label); }
        const index = sorts.findIndex(sort => sort.column === cell.getAttribute("data-cx-column"));
        if (index >= 0) {
          cell.setAttribute("aria-sort", sorts.length === 1 ? sorts[index].direction === "asc" ? "ascending" : "descending" : "other");
          cell.setAttribute("data-cx-sort", sorts[index].direction); cell.setAttribute("data-cx-sort-priority", String(index + 1));
          button.setAttribute("data-cx-sort-priority", String(index + 1));
          if (sorts.length > 1) { const priority = h("sup", "cx-sort-priority"); setText(priority, String(index + 1)); button.append(" ", priority); }
          button.setAttribute("aria-label", cell.getAttribute("aria-label") + (sorts.length > 1 ? ", " + (index + 1) : "") + ", " + direction(sorts[index]) + (fixedText ? ". " + cell.title : ""));
        }
      }
      this.buildHeaderSelection?.();
      this.buildColumnMenus?.();
    },

    cellOf(row, column) { return row.cells[column.id]; },
    refreshRowState(element, row) { setAttr(element, "aria-selected", row.status || this.view.selection === "none" ? null : String(this.selected.has(row.key))); },

    fillRow(element, row) {
      const kind = row.status ? "status" : "node";
      element._w = row;
      if (element._kind !== kind || element._layout !== this.layout) {
        disposeRowHostCells(element);
        element.textContent = ""; element._kind = kind; element._layout = this.layout; element._attrs = {}; element._cls = null;
        element.setAttribute("role", "row"); element.style.height = this.rowH + "px"; element.style.width = this.rowWidth + "px";
        element._cells = (row.status ? [null] : this.cols).map((column, index) => {
          const cell = this.cell(element, index, column ? column.width : this.rowWidth, column ? column.kind : null);
          if (!column) cell.setAttribute("aria-colspan", String(this.cols.length));
          // Native selection chrome keeps its cell while a host renderer replaces only its owned content.
          const value = column && index === this.cols.length - 1 && compactDisclosure(this) ? cell.appendChild(h("div", "cx-row-value")) : undefined;
          const body = value || cell;
          const keepCell = value || index === 0 && this.view.reporting?.selectionControls;
          const content = column?.render && keepCell ? body.appendChild(h("span", "cx-content")) : body;
          const slot = { cell, value, content, base: cell.className + (column?.className ? " " + column.className : "") + (column?.wrap ? " cx-wrap" : ""), cls: null, title: null, badges: [], mode: "default" };
          slot.textSpan = content.appendChild(h("span", "cx-text")); slot.text = slot.textSpan.appendChild(document.createTextNode("")); return slot;
        });
      }
      setClass(element, "cx-row" + (row.status ? " cx-status cx-" + row.status : this.autoRows ? " cx-auto-row" : ""));
      if (this.autoRows) {
        element.style.height = row.status ? this.rowH + "px" : "auto";
        this.observeDetail(element, !row.status);
        this.measureNeeded = true;
      } else element.style.height = this.rowH + "px";
      setAttr(element, "data-cx-id", row.key || null); setAttr(element, "data-cx-status", row.status || null);
      setAttr(element, "draggable", this.view.dragRows && !row.status ? "true" : null);
      setAttr(element, "aria-busy", row.status === "loading" ? "true" : null); this.refreshRowState(element, row);
      if (row.status) element._cells[0].text.data = row.status === "error" ? fill(this.labels.loadError, {
        error: ((this.pages.get(Math.floor(row._ri / this.pageSize) * this.pageSize) || {}).error || {}).message || ""
      }) : this.labels.loading;
      else for (let i = 0; i < this.cols.length; i++) {
        const slot = element._cells[i];
        if (slot.highlighted) { slot.cls = null; slot.highlighted = false; }
        const column=this.cols[i],cell=row.h.cells[column.id];
        this.paintSlot(slot, row.h, column, this.columnIndex[i], row);
        // After painting: a presenter or renderer draws into a new cell, and an alignment it sets itself stays.
        if (column.alignment && !slot.cell.style.textAlign) slot.cell.style.textAlign = slot.cell.style.justifyContent = column.alignment;
        // A plain cell's text links to its href or the column's template (52-grid-cell-formats-part.js); markup and renderers draw their own.
        if((slot.link||column.linkTemplate||isCellObject(cell)&&cell.href!==undefined) &&
          (!column.render||column.hostRenderer!==false&&slot.mode==="default"))gridCellLink(this,slot,column,row.h.cells);
        // A rich cell shows its sanitised markup instead of its text; a column's presenter or renderer takes precedence.
        const rich=!column.render&&gridPaintRich(this,slot,cell);
        if(!column.render&&!rich&&!slot.text.data&&!(isCellObject(cell)&&cellValue(cell)==null&&cell.text==="")){slot.text.data="—";slot.cell.classList.add("p-missing");slot.missing=true;}
        else if(slot.missing){slot.cell.classList.remove("p-missing");slot.missing=false;}
        if(this.phone||this.desktopHiddenFields||slot.hiddenFields||slot.phonePrimary)this.paintHiddenFields?.(slot,row.h,column,this.columnIndex[i]);
      }
      this.paintGridHighlights(element, row);
      if(row.status)this.paintGridSkeleton(element,row);
    }
  });
