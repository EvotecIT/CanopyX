  Object.assign(DataGrid.prototype, {
    buildGridChrome() {
      const signal = this.lifetime.signal;
      this.noun = this.view.noun || this.labels.gridRows;
      if (this.searchInput && this.view.noun) {
        this.searchInput.placeholder = fill(this.labels.gridSearchNoun, { noun: this.noun });
        this.searchInput.setAttribute("aria-label", this.searchInput.placeholder);
      }
      this.spacer = h("span", "cx-spacer");
      this.selectionBar = h("div", "cx-selbar"); this.selectionBar.hidden = true;
      this.selectedCount = h("span"); this.selectedCount.setAttribute("role", "status"); this.selectionBar.appendChild(this.selectedCount);
      const act = action => Promise.resolve().then(action).catch(error => this.emit("error", {error}));
      this.selectionBar.appendChild(gridDecorateButton(gridButton(this.labels.gridCopy, () => act(() => this.copy({scope:"selected"}))), "copy", true));
      if (typeof this.opts.onChart === "function") this.selectionBar.appendChild(gridDecorateButton(gridButton(this.labels.gridChart, () => act(() =>
        this.runGridHook(signal => this.opts.onChart({query:this.getQuery(),selection:this.selectionDescriptor(),signal}), this.dataLifetime.signal))), "chart", true));
      for (const action of this.selectionActions()) this.selectionBar.appendChild(this.selectionAction(action, act));
      const clear = gridDecorateButton(gridButton("", () => this.setSelection([])), "close", true);
      clear.classList.add("icon"); clear.setAttribute("aria-label", this.labels.gridClearSelection); this.selectionBar.appendChild(clear);
      this.toolbarSeparator = h("span", "cx-sep");
      const overflow = this.overflow = this.controlPanel(this.labels.gridMore, "cx-grid-overflow");
      const summary = overflow.details.firstChild; summary.replaceChildren(gridIcon("more"));
      summary.classList.add("icon"); summary.setAttribute("aria-label", this.labels.gridMore);
      for (const action of [...this.opts.actions || [], ...pluginItems(this, "menuItems")]) overflow.panel.appendChild(this.gridAction(action, act));
      const recordDetails = this.toolbar.querySelector(".cx-grid-details");
      if (recordDetails) { recordDetails.prepend(gridIcon("columns")); recordDetails.classList.add("cx-btn", "ghost"); }
      overflow.panel.append(recordDetails, this.toolbar.querySelector(".cx-grid-print"));
      overflow.details.addEventListener("toggle", () => { if (overflow.details.open) this.syncPrintAvailability(); }, { signal });
      (this.toolbar.querySelector(".cx-grid-export") || overflow.details).before(this.spacer, this.selectionBar, this.toolbarSeparator);
      // Plugin toolbar items ({ label, run }, run as host actions run) follow Columns; Views (built later, and moved by the
      // phone layout) goes after them.
      for (const item of pluginItems(this, "toolbarItems")) this.spacer.before(this.gridAction(item, act));
      if (this.tools.more === false) { overflow.details.remove(); this.overflow = null; }
      this.host.addEventListener("canopyx:select", () => this.syncGridChrome(), { signal });
      this.syncGridChrome();
      signal.addEventListener("abort",()=>{this.headerSelectionFlyout?.dispose();this.headerMenusLifetime?.abort();this.closeGridPopover(false);},{once:true});
    },
    syncGridChrome() {
      this.syncPrintAvailability();
      if (!this.selectionBar) return;
      const count = this.querySelection ? this.querySelection.matched === null ? null : Math.max(0,this.querySelection.matched - this.selectionExcluded.size) : this.selected.size;
      const selected = count === null || count > 0;
      this.selectionBar.hidden = !selected; this.toolbarSeparator.hidden = !selected;
      this.host.classList.toggle("cx-has-selection", selected);
      gridCountLabel(this.selectedCount,count===null?this.labels.gridSelectionQueryUnknown:this.labels.gridSelectionCount,{count:numberFormat(this.lang).format(count),excluded:String(this.selectionExcluded?.size||0)});
      // The selection bar shares the toolbar and its count changes its width, so a narrow toolbar checks again whether
      // Views still fits once the bar and its count are up to date.
      if (this.menuLayout === "narrow") { this.menuBand = -1; this.placeMenus(true); }
      const filterSummary = this.toolbar.querySelector(".cx-grid-filters > summary"), active = gridFilterCount(this.acceptedQuery);
      if (filterSummary) {
        filterSummary.classList.toggle("active", !!active); filterSummary.querySelector(".badge")?.remove();
        if (active) { const badge = h("span", "badge"); setText(badge,String(active)); filterSummary.appendChild(badge); }
      }
      this.syncSelectionBusy();
      this.syncGridStatus?.();
    },
    // The selection bar acts on the accepted result, so its buttons wait while a query is pending.
    syncSelectionBusy() {
      for (const button of this.selectionBar?.querySelectorAll("button") || []) button.disabled = !!this.pendingQuery || !this.acceptedQuery;
    },
    // Whether rows grow to their content at the host's current width; column measuring reads it before updateGridPhone applies it.
    gridRowsGrow(width = this.host.clientWidth) {
      const mode = this.layoutMode || "fit";
      return mode !== "cards" && (this.authoredAutoRows || mode === "fit" && (width <= 640 || compactDisclosure(this) && disclosureTarget() === 44));
    },
    updateGridPhone() {
      const width = this.host.clientWidth, phone = width <= 640, autoRows = this.gridRowsGrow(width);
      this.host.classList.toggle("cx-phone", phone);
      if (phone === this.phone && autoRows === this.autoRows) { if (phone) this.placeMenus(true, width); return; }
      const anchor = this.gridRowAnchor();
      const changedRows = autoRows !== this.autoRows;
      const leavingPhoneRows = this.phone && this.autoRows && !phone;
      this.phone = phone;this.autoRows = autoRows;
      if (changedRows) { this.rowOffsets = null;this.rowHeights?.clear(); this.rowGuess = null; }
      // Release the measured phone floor as soon as a visible, populated grid returns to desktop.
      if (leavingPhoneRows && this.grid.clientWidth && !this.toolbar.hidden && !this.host.classList.contains("cx-grid-awaiting"))
        this.host.style.setProperty("--cx-min-h", this.minimumGridHeight() + "px");
      this.rowWidthShape = null;
      if (!this.autoRows && !this.rowProjection) {
        const bounds = this.rowBounds(); this.total = Math.max(0, bounds.last - bounds.first + 1) * this.rowH;
        this.syncScrollRange(this.rowTop(anchor.index) + Math.min(anchor.offset, this.rowH - 1));
      }
      this.version++;this.scheduleRender();
      this.placeMenus(phone, width);
      this.syncPinnedShadows();
    },
    syncPinnedShadows() {
      const grid=this.grid,overflow=grid.scrollWidth>grid.clientWidth+1,pins=overflow&&(this.pinnedLeftWidth||this.pinnedRightWidth);
      // By inline side, as pins are: in right to left "left" is the start at the right, and scrollLeft runs from 0 to negative.
      const scrolled=Math.abs(grid.scrollLeft),start=overflow&&scrolled>0,end=overflow&&scrolled+grid.clientWidth<grid.scrollWidth-1;
      this.host.classList.toggle("cx-scroll-x",overflow);
      this.host.classList.toggle("cx-scroll-left", !!pins&&start);
      this.host.classList.toggle("cx-scroll-right", !!pins&&end);
      // Without a pinned column on that side, the edge fades so a cut-off column reads as more to scroll, not a broken cell.
      this.host.classList.toggle("cx-fade-start",start&&!this.pinnedLeftWidth);
      this.host.classList.toggle("cx-fade-end",end&&!this.pinnedRightWidth);
      if(overflow)this.host.style.setProperty("--cx-scrollbar-inline",Math.max(0,grid.offsetWidth-grid.clientWidth-2*grid.clientLeft)+"px");
    },
    // The part of the page the grid can be seen in: inside whatever clips it, and below a bar the page keeps at the top when it
    // states that height in --cx-sticky-top.
    pageWindow() {
      const host=this.host;
      if(!this.pageClips){
        this.pageClips=[];
        // Other content that grows, shrinks, shows, hides or leaves moves the grid without a scroll event. A box with a height
        // of its own (the page or a scrolling panel) keeps its size then, so what it holds is watched too.
        const moved=new ResizeObserver(()=>this.syncPageHead());this.lifetime.signal.addEventListener("abort",()=>moved.disconnect(),{once:true});
        for(let at=host.parentElement;at&&at!==document.documentElement;at=at.parentElement){
          const clips=at!==document.body&&getComputedStyle(at).overflowY!=="visible";if(clips)this.pageClips.push(at);
          for(const box of clips||at===document.body?[at,...at.children]:[at])moved.observe(box);
        }
      }
      const boxes=this.pageClips.map(at=>{const top=at.getBoundingClientRect().top+at.clientTop;return [top,top+at.clientHeight];});
      return [Math.max(parseFloat(getComputedStyle(host).getPropertyValue("--cx-sticky-top"))||0,...boxes.map(box=>box[0])),Math.min(global.innerHeight,...boxes.map(box=>box[1]))];
    },
    // Focus moves without scrolling the page, so a key that reaches a row outside the window brings it in, clear of the header.
    revealInPage() {
      const row=document.activeElement?.closest(".cx-row");if(!row||!this.grid.contains(row))return;
      const [top,bottom]=this.pageWindow(),box=row.getBoundingClientRect(),first=top+this.head.offsetHeight;
      const by=box.top<first?box.top-first:box.bottom>bottom?Math.min(box.bottom-bottom,box.top-first):0;
      if(by)(this.pageClips.find(at=>at.scrollHeight>at.clientHeight&&/auto|scroll/.test(getComputedStyle(at).overflowY))||document.scrollingElement).scrollBy({top:by,behavior:"instant"});
    },
    // A grid as tall as its rows has nothing to scroll inside, so its header follows the page's scrolling.
    syncPageHead() {
      const grid=this.grid,edge=this.pageWindow()[0];let top=0;
      // The stickyHeader option fixes the header to the window itself; it only needs to hear that the grid may have moved.
      if(this.view.stickyHeader&&this.view.autoHeight!==false){this.pageHeader?.schedule();return;}
      if(grid.clientHeight&&grid.scrollHeight<=grid.clientHeight+1){
        top=Math.max(0,Math.min(Math.round(edge-grid.getBoundingClientRect().top-grid.clientTop),grid.clientHeight-this.head.offsetHeight-(this.footerRoot?.offsetHeight||0)-this.rowH));
      }
      if(top===(this.pageHeadTop||0))return;
      this.pageHeadTop=top;this.head.style.top=top?top+"px":"";
    },
    selectionDescriptor() {
      return this.getSelectionDescriptor?.() || gridFreeze({ kind: "ids", revision: this.snapshot?.revision ?? null, ids: [...this.selected] });
    },
    selectionActions() {
      const actions = this.opts.selectionActions ?? [];
      if (!Array.isArray(actions) || !actions.every(action => action && typeof action.label === "string" && action.label &&
          typeof action.run === "function" && (action.icon === undefined || Object.hasOwn(GRID_ICONS, action.icon))))
        throw new Error("CanopyX: selection actions need a label, a handler and an optional grid icon name.");
      return actions;
    },
    // A host button of the selection bar. The selection and query are captured on the click, before the rows resolve.
    selectionAction(action, act) {
      const button = gridDecorateButton(gridButton("", () => {
        const selection = this.selectionDescriptor(), query = this.getQuery(), lifetime = this.dataLifetime.signal;
        act(() => this.runGridHook(async signal => {
          const rows = await this.selectedRecords(selection, signal);
          // A hook that was cancelled or timed out while the rows resolved has already settled; its action never runs.
          if (signal.aborted) throw new DOMException("Grid cancelled.", "AbortError");
          return action.run({ rows, selection, query, signal, api: this.host.canopyx });
        }, lifetime));
      }), action.icon, true);
      const label = button.appendChild(h("span", "cx-selaction-label")); setText(label, action.label);
      button.classList.add("cx-selaction");
      // On a phone an action with an icon shows the icon alone and keeps its label as its name.
      if (action.icon) { button.classList.add("cx-has-icon"); button.title = action.label; button.setAttribute("aria-label", action.label); }
      return button;
    },
    // Rows of a selection as { key, values } by column ID, or null when the grid cannot list them itself: an explicit
    // selection with a record that is neither loaded nor in the inline rows, or a query selection over a host source.
    async selectedRecords(selection, signal) {
      const record = row => gridFreeze({ key: row.id, values: Object.fromEntries(this.columns.map(column => [column.id, cellValue(row.cells?.[column.id])])) });
      const local = !this.opts.source && this.view.source.kind === "inline" && !this.cursor;
      // Compact row data fills view.rows as it decodes; the data part's source settles decoded once every row is there.
      if (local) await this.source.decoded;
      if (selection.kind === "ids") {
        const found = new Map([...this.rowCache.values()].map(row => [row.key, row.h]));
        if (local) for (const row of this.view.rows) if (!found.has(row.id)) found.set(row.id, row);
        const rows = selection.ids.map(id => found.get(id));
        return rows.every(Boolean) ? Object.freeze(rows.map(record)) : null;
      }
      if (!local) return null;
      // A result longer than one page is read page by page. Rows that change while a page is read (a live update or an
      // inserted row) would repeat or skip records, so after every page the action stops instead of running with them.
      const excluded = new Set(selection.excludedIds), rows = [], limit = 10000, base = this.view.rows, count = base.length,
        revision = this.snapshot?.revision;
      for (let offset = 0; ; offset += limit) {
        const page = await this.requestPage(gridQuery(this.view, { ...selection.query, offset, limit }), signal);
        if (this.view.rows !== base || base.length !== count || this.snapshot?.revision !== revision)
          throw new DOMException("CanopyX: the rows changed while the selection was read.", "AbortError");
        for (const row of page.items) if (!excluded.has(row.id)) rows.push(record(row));
        if (page.items.length < limit) return Object.freeze(rows);
      }
    },
    // The reporting runtime adds content entries (render) to these handler entries.
    gridAction(action, act) {
      if (!action || typeof action.label !== "string" || typeof action.run !== "function") throw new Error("CanopyX: actions need a label and handler.");
      return gridButton(action.label, () => act(() => this.runGridHook(signal => action.run({query:this.getQuery(),signal,api:this.host.canopyx}), this.dataLifetime.signal)));
    }
  });
