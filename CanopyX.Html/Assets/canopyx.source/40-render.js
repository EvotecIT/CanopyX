
  // ---------- tree grid: DOM scaffold and windowed rendering ----------
  Object.assign(TreeGrid.prototype, {
    build() {
      const host = this.host;
      host.classList.add("cx-host", "cx-zebra");
      watchTheme(host, this.lifetime.signal);
      host.style.setProperty("--cx-row-h", this.rowH + "px");
      this.setTreeColumnPinned(this.view.pinTreeColumn);
      this.toolbar = h("div", "cx-toolbar");
      this.toolbar.hidden = true;
      const grid = this.grid = h("div", "cx-grid");
      grid.id = this.id;
      grid.setAttribute("role", "treegrid");
      // Tree canvases deliberately retain their fixed scrolling viewport when only a few rows are open.
      grid.setAttribute("data-cx-finish-allow", "empty-band");
      grid.setAttribute("aria-label", this.view.label);
      if (this.multi) {
        grid.setAttribute("aria-multiselectable", "true");
      }
      this.head = h("div", "cx-head");
      this.head.setAttribute("role", "rowgroup");
      this.headRow = h("div", "cx-hrow");
      this.headRow.setAttribute("role", "row");
      this.headRow.setAttribute("aria-rowindex", "1");
      this.head.appendChild(this.headRow);
      this.canvas = h("div", "cx-canvas");
      this.canvas.setAttribute("role", "rowgroup");
      grid.appendChild(this.head);
      grid.appendChild(this.canvas);
      this.live = h("div", "cx-live cx-sr-only");
      this.live.setAttribute("aria-live", "polite");
      this.outline = h("div", "cx-outline");
      host.appendChild(this.toolbar);
      host.appendChild(grid);
      host.appendChild(this.live);
      host.appendChild(this.outline);
      this.buildHeader();
      this.onScroll = () => { this.scheduleRender(); this.stateChanged(); };
      this.onPrint = () => { const table = this.outlineElement(); this.outline.replaceChildren(...table ? [table] : []); };
      grid.addEventListener("scroll", this.onScroll, { passive: true });
      grid.addEventListener("click", (e) => this.onClick(e));
      grid.addEventListener("dblclick", (e) => this.onDblClick(e));
      grid.addEventListener("pointerover", (e) => this.cellTip(e));
      grid.addEventListener("keydown", (e) => this.onKey(e));
      // Tabbing into the grid lands on the tab-stop row; adopt it so arrows start there and recycling keeps it.
      this.canvas.addEventListener("focusin", (e) => {
        const rowEl = e.target.closest(".cx-row");
        if (rowEl && rowEl._w && this.focused !== rowEl._w) {
          this.focusRevision = (this.focusRevision || 0) + 1;
          this.focused = rowEl._w;
          this.scheduleRender();
        }
      });
      // A cell scrolled to show a control it clipped starts at its first content again once focus leaves it.
      this.canvas.addEventListener("focusout", (e) => this.settleCell(e.relatedTarget));
      global.addEventListener("beforeprint", this.onPrint);
      // A link followed inside the page, a fragment typed into the address bar, Back and Forward, or a router that
      // announces its own address change with popstate open their row as on load. A host that changes the address
      // itself with replaceState or pushState, which fire neither event, calls readLocation.
      this.onHash = (e) => {
        // Following a fragment fires popstate and then hashchange for the same address: one navigation, read once, so
        // a fragment that fails to open is not tried and announced twice.
        const href = global.location.href;
        const last = this.locationEvent;
        this.locationEvent = last && last.href === href && last.type !== e.type ? null : { href, type: e.type };
        if (this.locationEvent) this.readLocation();
      };
      global.addEventListener("hashchange", this.onHash);
      global.addEventListener("popstate", this.onHash);
      // Detail rows keep their content inside the visible width, which the stylesheet reads from --cx-view-w.
      const viewWidth = () => { if (grid.clientWidth) host.style.setProperty("--cx-view-w", grid.clientWidth + "px"); };
      viewWidth();
      this.resizeObserver = new ResizeObserver(() => {
        viewWidth();
        this.scheduleRender();
      });
      this.resizeObserver.observe(grid);
    },

    rowCount() { return this.rows.length; },
    rowItem(index) { return this.rows[index]; },
    rowTop(index) { return this.tops[index]; },

    rowAt(y) {
      const tops = this.tops;
      let lo = 0;
      let hi = this.rows.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (tops[mid] <= y) {
          lo = mid;
        } else {
          hi = mid - 1;
        }
      }
      return Math.max(0, lo);
    },

    indexOf(w) {
      const i = w ? w._ri : undefined;
      return i !== undefined && this.rows[i] === w ? i : -1;
    },

    /**
     * Renders the rows in the viewport plus a small overscan and the focused row. A row that leaves the window is
     * reused for a row that enters it: its cells survive, content is updated while detached, and it is inserted in
     * visual DOM order. Rows retained in the viewport are not repainted. Positions and attributes change only as needed.
     */
    render() {
      // A detail row that sizes itself is measured once it is in the document. A new height moves the rows below
      // it and can change which rows are in the window, so the pass repeats; heights settle within a pass or two.
      // Returns whether a height changed, so a caller that scrolled to a row can check that it is still in view.
      let measured = false;
      for (let pass = 0; !this.destroyed; pass++) {
        this.renderPass();
        if (!this.measureDetails()) break;
        measured = true;
        if (pass === 3) {
          this.scheduleRender();
          break;
        }
      }
      return measured;
    }
  });
