  // ---------- auto height: when every row fits, the grid is exactly as tall as its chrome, header and rows ----------
  // The host's own height stays the bound. A max-height equal to the content height removes the empty body below the
  // last row; longer results reach the bound and scroll inside it as before. Content height never depends on the
  // grid's own height, so the observer that calls this settles after one pass.
  const AUTO_HEIGHT_ROWS = 50, HEIGHT_RENDER = DataGrid.prototype.render;
  DataGrid.prototype.render = function () {
    const measured = HEIGHT_RENDER.call(this);
    if (!this.sized) return measured;
    const changed = this.total !== this.fitTotal;
    // The first rows can change height inside a fixed viewport, even if the total stays the same.
    // A short result reserves all its rows, so the minimum follows its measured rows and any change of length.
    const short = this.shortList(), wasShort = this.fitShort;
    this.fitShort = short;
    if ((measured || changed) && (this.phone && this.autoRows || (short || wasShort) && (changed || this.autoRows)) && !this.toolbar.hidden &&
        !this.grid.hidden && !this.host.classList.contains("cx-grid-awaiting")) {
      const style = this.host.style, minimum = this.minimumGridHeight() + "px";
      if (style.getPropertyValue("--cx-min-h") !== minimum) style.setProperty("--cx-min-h", minimum);
    }
    if (changed) {
      this.fitTotal = this.total; this.fitHeight();
      // Rows the new height brought into view are measured before the first paint, so the page doesn't grow twice.
      for (let pass = 0; pass < 3 && this.fitGrew && this.autoRows; pass++) { HEIGHT_RENDER.call(this); this.fitTotal = this.total; this.fitHeight(); }
    }
    return measured;
  };
  DataGrid.prototype.fitHeight = function () {
    // A later query keeps the height of the rows it will replace; the first one has none, so its placeholder is fitted.
    if (this.view.autoHeight === false || this.pendingQuery && (this.snapshot || !this.host.classList.contains("cx-grid-awaiting")) || !this.grid.clientWidth || !this.host.checkVisibility()) return;
    // The host's own max-height, read before the first change, stays a bound for empty and populated results.
    // Preserve relative inline bounds; remeasure stylesheet bounds whenever the host refits.
    const grid = this.grid, style = this.host.style;
    const empty = !this.toolbar.hidden && this.host.classList.contains("cx-grid-awaiting");
    // Only a real horizontal scrollbar consumes block space. Overlay scrollbars contribute zero, without a guessed gutter.
    // Width overflow can disappear before the occupied gutter is released during a column reset.
    const content = [...grid.children].reduce((sum, child) => {
      // The notice keeps the grid header-only, even if the first page has already sized the virtual canvas.
      if (empty && child === this.canvas) return sum;
      const position = getComputedStyle(child).position;
      return position === "absolute" || position === "fixed" ? sum : sum + child.getBoundingClientRect().height;
    }, grid.offsetHeight - grid.clientHeight);
    if (this.fitInline === undefined) {
      // Alternate views restore the authored bound when they take ownership of the host.
      this.fitInline = style.maxHeight;
      global.addEventListener("resize", () => this.fitHeight(), { signal: this.lifetime.signal });
    }
    if (/var\(/i.test(this.fitInline) && !this.fitBoundObserver) {
      const observer = this.fitBoundObserver = new MutationObserver(records => {
        if (records.some(record => record.target !== this.host || record.attributeName === "class") || this.fitStyle !== style.cssText) this.fitHeight();
      });
      this.lifetime.signal.addEventListener("abort", () => observer.disconnect(), { once: true });
    }
    if (this.fitBoundObserver && this.fitBoundParent !== this.host.parentElement) {
      this.fitBoundObserver.disconnect();
      // Observe only the authored bound's inheritance chain, never the document subtree.
      for (let parent = this.host; parent; parent = parent.parentElement)
        this.fitBoundObserver.observe(parent, { attributes: true, attributeFilter: ["style", "class"] });
      this.fitBoundParent = this.host.parentElement;
    }
    const fitted = style.maxHeight;
    style.maxHeight = this.fitInline;
    const resolved = getComputedStyle(this.host).maxHeight;
    this.fitMax = resolved === "none" || /^(initial|inherit|unset|revert(-layer)?)$/.test(this.fitInline) ? resolved : this.fitInline || resolved;
    style.maxHeight = fitted;
    // Reuse the minimum's flow measurement without reserving rows in the empty state.
    const height = Math.ceil(Math.max(empty ? 0 : this.host.getBoundingClientRect().height - grid.getBoundingClientRect().height, this.minimumGridHeight(false)) + content), bound = this.fitMax;
    const value = this.rowCount() || empty ? bound === "none" ? height + "px" : "min(" + height + "px, " + bound + ")" : this.fitInline;
    // A grouped grid draws headings too, and none of the rows in a collapsed group.
    const limit = this.view.autoHeightRows ?? AUTO_HEIGHT_ROWS, grouped = this.rowProjection, long = (grouped ? grouped.rowCount() : this.pageRows()) > limit;
    // Only release a minimum that empty fitting owned; populated alternate views keep their own sizing.
    if (empty || this.fitEmpty) style.setProperty("--cx-min-h", empty ? value : this.minimumGridHeight() + "px");
    // A short result reserves exactly what it measured, scrollbar included, so the host bound never cuts a row.
    else if (this.rowCount() && this.shortList()) style.setProperty("--cx-min-h", (long ? this.minimumGridHeight() : height) + "px");
    this.fitEmpty = empty;
    // The grid's size containment hides its rows from a host with height: auto, which would end at its minimum. The grid
    // states their height itself, up to autoHeightRows rows: the rows it draws follow its height, so a long list scrolls
    // inside instead of drawing every row. A host with a height of its own still decides.
    const rows = long ? (grouped ? grouped.rowTop(limit) : this.rowTop(this.pageOffset + limit)) - this.canvas.getBoundingClientRect().height : 0;
    const intrinsic = this.rowCount() && !empty ? Math.ceil(content + rows - (grid.offsetHeight - grid.clientHeight)) + "px" : "";
    this.fitGrew = !!intrinsic && grid.style.containIntrinsicBlockSize !== intrinsic;
    if (grid.style.containIntrinsicBlockSize !== intrinsic) grid.style.containIntrinsicBlockSize = intrinsic;
    if (style.maxHeight !== value) style.maxHeight = value;
    this.fitStyle = style.cssText;
  };
