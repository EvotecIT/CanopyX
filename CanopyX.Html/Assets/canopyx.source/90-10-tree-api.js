  // ---------- the public API of a tree ----------
  /**
   * Creates a tree grid in a host element.
   * @param {HTMLElement} host The element that receives the grid.
   * @param {{ view: object, source?: object, labels?: Object<string, string>, renderers?: Object<string, Function>, renderDetail?: Function,
   *           onSelect?: Function, onToggle?: Function, onLoad?: Function, isSelectable?: Function, beforeSelect?: Function,
   *           formatLink?: Function, parseLink?: Function, sanitizeHtml?: Function, requestTimeoutMs?: number, retainedNodeLimit?: number, inactiveNodeLimit?: number }} options
   *   `view` is a canopyx/2 view document. `labels` translates the texts the grid writes itself, on top of the view's
   *   own `labels` (names and placeholders as in docs/data-protocol.md). Callbacks are optional; the same events are also dispatched on the host
   *   as canopyx:select, canopyx:toggle, canopyx:load, canopyx:error, and canopyx:ready. canopyx:filter reports
   *   the ids of the active declared filters whenever they change.
   *   isSelectable(node) returning false prevents adding that node; it remains focusable. beforeSelect(node, nodes,
   *   { previous, reason }) is a synchronous veto: false rejects the entire proposal. The cancelable
   *   canopyx:beforeselect event offers the same veto. Clearing selection notifies onSelect with node null and nodes [].
   *   A queryAware source receives { signal, query, revision } with each request and returns revision on pages,
   *   search results, and counts. setQuery, sort, and declared-filter methods return promises on that source.
   *   A new query stages its roots before replacing accepted rows; canopyx:query reports { query, revision }.
   *   renderers maps a column id to a function (node, element, context) that returns true when it drew the cell
   *   itself; context is { column, level, expanded, index }, where index is the column's position in view.columns.
   *   Columns without a renderer are painted by the runtime and reuse their cells while scrolling, and so do the rows
   *   where a renderer returns false without adding children or attributes to the element it was given (then that
   *   element is dropped, with any listener put on it: put listeners on content the renderer adds, or on the grid).
   *   renderDetail(node, element) returns true when it drew the detail row;
   *   element is the body of the row, which stays inside the visible width of the grid.
   *   Html details and the view's icons are markup the host trusts; sanitizeHtml(html, { kind }) ("detail" or "icon") sees
   *   it first and returns a string, TrustedHTML, or a Node (docs/security.md).
   *   With deepLink on the view, formatLink(path, node) returns the URL fragment for a selected row (without "#";
   *   null leaves the URL alone; with nothing selected path is empty and node null) and parseLink(fragment) returns
   *   the id path it names, a promise of it, or null. The two are given together. The grid follows hashchange and
   *   popstate; a host that writes the address itself with history.replaceState or pushState calls readLocation().
   */
  function createTreeGrid(host, options) { return createTree(host, options); }
  /** handle: the API a grid entry point answered with before the tree view part was in (53-tree-shell.js); the tree reports as it. */
  function createTree(host, options, handle) {
    if (!host || !options || !options.view) {
      throw new Error("CanopyX: createTreeGrid needs a host element and a view document.");
    }
    if (options.recordDrawerModal !== undefined && typeof options.recordDrawerModal !== "boolean")
      throw new Error("CanopyX: recordDrawerModal must be a Boolean.");
    const existing = activeGrids.get(host);
    if (existing && existing !== handle) return existing;
    const grid = new TreeGrid(host, options);
    const api = Object.assign({
      element: host,
      view: grid.view,
      // Waits for the grid's plugins too (84-plugins.js), which start once this API exists.
      ready: startPlugins(grid, () => shown),
      expandPath: (ids, o) => grid.expandPath(ids, o),
      // A host predicate replaces the declared filters, so their switches and getActiveFilters stay truthful.
      setFilter: (filter, o) => { if (!grid.queryAware) grid.clearDeclaredFilters(); grid.setFilter(filter, o); },
      setFilterActive: (id, active) => grid.setFilterActive(id, active),
      setActiveFilters: (ids) => grid.setActiveFilters(ids),
      updateActiveFilters: (change) => grid.updateActiveFilters(change),
      getActiveFilters: () => Array.from(grid.activeFilters),
      sort: (columnId, direction) => grid.sort(columnId, direction),
      getQuery: () => grid.getQuery(),
      setQuery: (query, options) => grid.setQuery(query, options),
      setColumnVisible: (columnId, visible) => grid.setColumnVisible(columnId, visible),
      setColumnWidth: (columnId, width) => grid.setColumnWidth(columnId, width),
      setTreeColumnPinned: (pinned) => grid.setTreeColumnPinned(pinned),
      setTimeZone: (zone) => grid.setTimeZone(zone),
      getTimeZone: () => (grid.local ? "local" : "utc"),
      refresh: () => { grid.version++; grid.scheduleRender(); },
      reload: (id, options) => grid.reload(id, options),
      // For a host that changed the address itself (history.replaceState or pushState fire no event).
      readLocation: () => grid.readLocation(),
      getSelected: () => Array.from(grid.selected).map((w) => w.h),
      setSelection: (ids) => grid.setSelection(ids),
      clearSelection: () => grid.setSelection([]),
      selectAll: (options) => grid.selectAll(options),
      focus: () => {
        if (grid.destroyed) return;
        const target = grid.indexOf(grid.focused) >= 0 ? grid.focused : grid.rows[0];
        if (target) grid.setFocus(target, true);
        else grid.grid.focus({ preventScroll: true });
      },
      visibleRows: () => grid.visibleRows(),
      toOutline: () => grid.toOutline(),
      getState: () => grid.getState(),
      setState: (state) => grid.setState(state),
      getLayout: () => grid.getLayout(),
      setLayout: (change) => grid.setLayout(change),
      getMatches: () => grid.getMatches(),
      setSearchHighlight: (enabled) => grid.setSearchHighlight(enabled),
      nextMatch: (options) => grid.nextMatch(options),
      previousMatch: (options) => grid.previousMatch(options),
      search: (query, limit) => grid.search(query, limit || (grid.view.search && grid.view.search.maxResults) || 20),
      loadMore: (id) => {
        const w = id == null ? grid.root : grid.keyMap.get(id);
        return w ? grid.loadMore(w) : Promise.resolve();
      },
      applyCounts: (doc) => grid.applyCounts(doc),
      refreshCounts: (ids) => grid.refreshCounts(ids),
      // The toolbar and action menus come with the tree tools part; until it is installed there are none to close.
      closeMenus: () => grid.closeMenus?.(),
      destroy: () => {
        grid.destroy();
        if (activeGrids.get(host) === shown) activeGrids.delete(host);
        if (host.canopyx === shown) delete host.canopyx;
      }
    }, grid.interactionApi && grid.interactionApi(), linkApi(grid)), shown = handle || api;
    // Exports, named views and column order come with the tree tools part: they work once ready has resolved. Before that the
    // methods that return a promise reject it, and the others throw.
    for (const name of ["prepareExport", "exportAs", "getSavedViews", "saveView", "applySavedView", "removeSavedView", "resetView", "setColumnOrder", "resetColumns", "setColumnPinned", "openDetails", "openRecord"])
      api[name] = (...args) => {
        if (grid[name]) return grid[name](...args);
        const error = new Error("CanopyX: " + name + " needs the tree tools part.");
        if (/^(exportAs|applySavedView|resetView|openDetails|openRecord)$/.test(name)) return Promise.reject(error);
        throw error;
      };
    api.ready = linkReady(grid, api.ready);
    Object.freeze(api);
    activeGrids.set(host, shown);
    host.setAttribute("data-canopyx-mounted", "true");
    host.canopyx = shown;
    recordStart(grid);
    // A tree built while the page prints missed beforeprint. The inline roots are already available.
    if (PAGE.printing && grid.root.inline) {
      try {
        grid.onPrint();
      } catch (error) { grid.emit("error", { error }); }
    }
    return api;
  }
