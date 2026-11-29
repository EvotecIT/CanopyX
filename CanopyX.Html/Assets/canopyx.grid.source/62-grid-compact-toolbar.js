  // The first accepted result and the first usable width choose an auto toolbar for this mounted source.
  Object.assign(DataGrid.prototype, {
    chooseToolbarMode() {
      if (this.opts.toolbar === false || this.compactToolbar || this.fullToolbarChosen) return;
      const mode = this.view.toolbarMode;
      if (mode !== "compact" && mode !== "auto") return;
      if (mode === "auto") {
        const width = this.host.clientWidth;
        if (this.snapshot && this.autoToolbarMatched === undefined) this.autoToolbarMatched = this.snapshot.matched;
        const matched = this.autoToolbarMatched;
        if (matched === undefined || !width || !this.host.checkVisibility()) { this.toolbar.hidden = true; return; }
        this.toolbar.hidden = false;
        if (matched === null || matched > 10 || width > 640) { this.fullToolbarChosen = true; return; }
      }
      const menu = this.compactToolbar = this.controlPanel(this.labels.gridTools, "cx-grid-compact-tools", () => this.syncPrintAvailability());
      const { details, panel } = menu, summary = details.firstChild;
      summary.replaceChildren(gridIcon("more"), document.createTextNode(this.labels.gridTools));
      panel.dataset.placement = "bottom-end";
      const handset = global.matchMedia("(max-width: 640px)");
      const place = () => {
        details.classList.toggle("cx-tools-anchored", !handset.matches);
        this.controlFlyouts.forEach(flyout => flyout.position());
      };
      place();
      handset.addEventListener("change", place, { signal: this.lifetime.signal });
      panel.addEventListener("cx-popover:open", event => {
        if (event.target === panel && menu.focusSearch) {
          menu.focusSearch = false;
          this.searchInput?.focus({ preventScroll: true });
        }
      }, { signal: this.lifetime.signal });
      details.addEventListener("toggle", () => { if (!details.open) menu.focusSearch = false; }, { signal: this.lifetime.signal });
      const collect = () => {
        for (const item of [...this.toolbar.children]) {
          if (item === details || item === this.selectionBar || item === this.spacer || item === this.toolbarSeparator ||
              item.classList.contains("cx-toolbar-slot")) continue;
          if (item === this.overflow?.details) { panel.append(...this.overflow.panel.children); item.remove(); }
          else panel.appendChild(item);
        }
        // The legacy More control can carry Views and Export from a prior responsive pass.
        this.overflow = null;
      };
      collect();
      // Optional parts can build their controls after the toolbar has mounted.
      const observer = new MutationObserver(collect);
      observer.observe(this.toolbar, { childList: true });
      this.lifetime.signal.addEventListener("abort", () => observer.disconnect(), { once: true });
    },

    focusGridSearch() {
      if (!this.searchInput || this.toolbar.hidden) return false;
      const menu = this.compactToolbar;
      if (menu && menu.panel.dataset.state !== "open") {
        menu.focusSearch = true;
        menu.details.open = true;
      } else this.searchInput.focus({ preventScroll: true });
      return true;
    }
  });
