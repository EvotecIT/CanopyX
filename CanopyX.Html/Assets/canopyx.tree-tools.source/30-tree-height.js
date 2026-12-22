  // ---------- tree tools: auto height ----------
  // A tree whose visible rows fit is exactly as tall as its toolbar, header and rows: a max-height equal to that content
  // height removes the empty body below the last row. Longer trees reach the host's own height and scroll inside it, as
  // before. Growth fits before its new rows paint, so revealing them cannot leave a pending fit that moves a pressed row.
  // Reductions follow once they settle (debounced); content height never depends on the tree's own height, so the observers
  // that call this settle after one pass. view.autoHeight
  // false keeps the host's height.
  const TREE_HEIGHT_DELAY = 60;

  Object.assign(TreeGrid.prototype, {
    watchHeight() {
      // A loading row can have the same height as the first real row; that row must still finish the initial fit.
      if (!this.fitReady || this.view.autoHeight === false || this.total === this.heightTotal &&
          (this.heightFitted || !this.rows.some(row => !row.status))) return;
      // A new width forgets the fitted total (20-tree-fit.js): it can grow the tree as well, so it fits at once too.
      const growing = !(this.total <= this.heightTotal);
      this.heightTotal = this.total;
      clearTimeout(this.heightTimer);
      // Fit the first measurable rows before their first paint. Delaying that initial shrink can move the page
      // between a reader's pointer press and release. Growing later rows must fit here too: the old viewport can scroll
      // to reveal them, then the delayed growth would clamp that scroll and move the row during the press.
      if (!this.heightFitted || growing) { this.fitHeight(); return; }
      this.heightTimer = setTimeout(() => this.destroyed || this.fitHeight(), TREE_HEIGHT_DELAY);
    },

    fitHeight() {
      const grid = this.grid, style = this.host.style;
      // Also when called directly (a density change): autoHeight false, or a fixed Height, keeps the host's height.
      if (this.view.autoHeight === false) return;
      if (!grid.clientWidth) { this.heightTotal = undefined; return; }
      // The host's own max-height, read before the first change, stays a bound; without rows the host's own value returns.
      if (this.heightInline === undefined) {
        // The grid's size containment leaves an auto-height host with no intrinsic row height. Give it the measured height.
        this.heightProperty = this.host.getAttribute("data-cx-height")?.trim().toLowerCase() === "auto" ? "height" : "maxHeight";
        const own = getComputedStyle(this.host).maxHeight;
        this.heightInline = style[this.heightProperty]; this.heightMax = own === "none" || !own ? Infinity : /^-?[\d.]+px$/.test(own) ? parseFloat(own) : own;
        this.lifetime.signal.addEventListener("abort", () => { clearTimeout(this.heightTimer); style[this.heightProperty] = this.heightInline; }, { once: true });
      }
      const content = [...grid.children].reduce((sum, child) => sum + child.offsetHeight, grid.offsetHeight - grid.clientHeight);
      const height = Math.ceil(this.host.offsetHeight - grid.offsetHeight + content), bound = this.heightMax, held = this.heightHeld;
      this.heightHeld = false;
      if (held && height < this.heightContent) return;
      // A width that changes because of this growth is observed by the next frame.
      if (height > this.heightContent) {
        const grew = this.heightGrew = { page: global.innerWidth, width: grid.clientWidth };
        requestAnimationFrame(() => requestAnimationFrame(() => { if (this.heightGrew === grew) this.heightGrew = null; }));
      }
      this.heightContent = height;
      const value = !this.rows.length ? this.heightInline : typeof bound === "number" ? Math.min(bound, height) + "px" : "min(" + height + "px, " + bound + ")";
      if (style[this.heightProperty] !== value) {
        style[this.heightProperty] = value;
        // Fitting expanded rows can clamp the reveal scroll; keep a newly opened editor or menu on its row.
        const anchor = this.interactionPanel && this.rendered.get(this.panelNode);
        if (anchor?.isConnected) this.placeInteractionPanel(anchor);
      }
      // An empty or hidden host must not consume the first fit of actual rows when data or visibility arrives.
      if (this.rows.some(row => !row.status)) this.heightFitted = true;
    }
  });
