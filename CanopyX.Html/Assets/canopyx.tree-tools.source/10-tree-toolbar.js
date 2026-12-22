  // ---------- tree tools: the flat grid's toolbar on a tree ----------
  // The tree runtimes load this part for every tree; it holds the flat grid's toolbar menus, Columns menu and column fitting
  // (the shared source parts listed in Build/tree-tools-parts.json) and these tree parts, which mix them into TreeGrid; the
  // Export menu body comes with the export part (50-tree-export.js). The toolbar reads, left to right: search, the filter switches, Columns, Views, then Export and the
  // more menu at the right edge, as on a flat grid.

  // The menus' texts are labels of every tree runtime (canopyx.source/02-tree-tool-labels.js on the tree runtimes, the flat
  // grid's labels on the grid runtimes), so the tree's labels, translated ones included, are complete here.
  Object.assign(TreeGrid.prototype, TOOLBAR_PANELS, COLUMNS_MENU, {
    /** Builds this tree's menus, then starts column fitting and auto height. Runs once per tree, after the part installs. */
    installTools() {
      this.checkTreeLayout();
      const bar = this.toolbar, tools = this.tools, labels = this.labels;
      this.host.classList.add("cx-chrome", "cx-tree-tools");
      this.exportScopes = [["visible", "gridVisibleRows"], ["selected", "gridSelectedRows"], ["all", "gridAllRows"]];
      // The search box takes the flat grid's look, with its icon.
      this.toolbar.querySelector(".cx-search")?.prepend(gridIcon("search"));
      this.startMenus();
      this.lifetime.signal.addEventListener("abort", () => { this.disposeControls(); this.host.classList.remove("cx-chrome", "cx-tree-tools", "cx-phone"); }, { once: true });
      if (tools.columns !== false && this.menuColumns().some(column => column !== this.columns[0]))
        this.controlPanel(labels.columns, "cx-grid-columns", panel => this.renderGridColumns(panel));
      // Plugin toolbar items ({ label, run }, run like the host actions of the more menu) follow Columns, before Views, as on a
      // flat grid (the phone layout moves Views, never them).
      for (const item of pluginItems(this, "toolbarItems")) bar.appendChild(this.treeAction(item));
      // The Views menu needs the remembered state the view's stateKey turns on; the API keeps views for the page without it.
      this.prepareSavedViews();
      if (tools.views !== false && this.stateKey()) {
        this.buildSavedViews();
        bar.querySelector(".cx-grid-views .cx-grid-panel").appendChild(gridButton(labels.gridResetView, () => this.resetView().catch(() => {})));
      }
      bar.appendChild(this.spacer = h("span", "cx-spacer"));
      if (tools.export !== false) this.exportControl = this.controlPanel(labels.gridExport, "cx-grid-export", panel => this.renderGridExport(panel));
      if (tools.more !== false) this.buildMoreMenu();
      // A toolbar left with only its spacer has nothing to show.
      if (bar.childElementCount === 1) bar.replaceChildren();
      this.syncToolbar();
      this.startFit();
      if (this.view.details !== undefined) return this.startDetails();
    },

    // Host actions ({ label, run({ nodes, signal, api }) }, run with the selected nodes), then the plugins' menu items, and Print.
    buildMoreMenu() {
      const overflow = this.overflow = this.controlPanel(this.labels.gridMore, "cx-grid-overflow"), summary = overflow.details.firstChild;
      summary.replaceChildren(gridIcon("more")); summary.classList.add("icon"); summary.setAttribute("aria-label", this.labels.gridMore);
      for (const action of [...this.opts.actions || [], ...pluginItems(this, "menuItems")]) overflow.panel.appendChild(this.treeAction(action));
      // Record details opens the focused (or else a selected) row's drawer (48-tree-details.js), the keyboard's way to the
      // "+N" fields on phones; a tree with one column has no other fields to show.
      if (this.columns.length > 1) overflow.panel.appendChild(Object.assign(gridButton(this.labels.gridDetails, () =>
        this.openDetails((this.focused || this.rows.find(w => this.selected.has(w)))?.key).catch(error => this.emit("error", { error }))), { className: "cx-button cx-grid-details" }));
      overflow.panel.appendChild(Object.assign(gridButton(this.labels.gridPrint, () => global.print()), { className: "cx-button cx-grid-print" }));
    },

    treeSelection() { return Array.from(this.selected, w => w.h); },

    treeAction(action) {
      if (!action || typeof action.label !== "string" || typeof action.run !== "function") throw new Error("CanopyX: actions need a label and handler.");
      return gridButton(action.label, () => Promise.resolve().then(() =>
        action.run({ nodes: this.treeSelection(), signal: this.dataLifetime.signal, api: this.host.canopyx })).catch(error => this.emit("error", { error })));
    },

    // The interactive runtime's actions menu closes with the toolbar menus (an editor keeps its own rules).
    closeMenusOutside(node) {
      TOOLBAR_PANELS.closeMenusOutside.call(this, node);
      const panel = this.interactionPanel;
      // The menu is portalled; the initiating row remains its anchor for focus handoff.
      if (panel?.getAttribute("role") === "menu" && !panel.contains(node) && !this.rendered.get(this.panelNode)?.contains(node)) this.closeInteractionPanel(false);
    },

    // The list of columns keeps the accessible name the tree's former column chooser had.
    renderGridColumns(panel) {
      COLUMNS_MENU.renderGridColumns.call(this, panel);
      this.columnList.setAttribute("role", "group"); this.columnList.setAttribute("aria-label", this.labels.visibleColumns);
    },
    // The tree column stays first and shown: its row has no handle and its checkbox stays checked. A tree column left out of
    // the menu (columnsMenu: false) has no row.
    syncColumnControls() {
      COLUMNS_MENU.syncColumnControls.call(this, false); // The tree column always stays visible.
      const row = this.columnList?.firstChild;
      if (row?.dataset.cxColumn === this.columns[0].id) { row.querySelector(".cx-grid-column-handle").hidden = true; row.querySelector("input").disabled = true; }
    },

    // At 640 pixels and below the toolbar takes the phone layout: Views and Export move into the more menu on a phone; a
    // narrow tree on a wider screen keeps Export, and Views while the toolbar has room (57-toolbar-panels.js). Rows are painted
    // again only when the "+N" button of the hidden fields (48-tree-details.js) comes or goes, so host cells keep their state.
    syncPhone() {
      const width = this.host.clientWidth, phone = width <= 640;
      if (phone === this.phone) { if (phone) this.placeMenus(true, width); return; }
      if (this.hiddenFieldCount()) this.version++;
      this.phone = phone; this.host.classList.toggle("cx-phone", phone); this.placeMenus(phone, width);
    }
  });
  // An actions menu that opens closes the other CanopyX menus, as a toolbar menu does.
  const OPEN_PANEL = TreeGrid.prototype.openInteractionPanel;
  if (OPEN_PANEL) TreeGrid.prototype.openInteractionPanel = function (...args) {
    const panel = OPEN_PANEL.apply(this, args);
    if (panel?.getAttribute("role") === "menu") announceMenu(panel);
    return panel;
  };
