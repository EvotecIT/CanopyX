
  // ---------- public API and auto-mount ----------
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
  function createTreeGrid(host, options) {
    if (!host || !options || !options.view) {
      throw new Error("CanopyX: createTreeGrid needs a host element and a view document.");
    }
    if (options.recordDrawerModal !== undefined && typeof options.recordDrawerModal !== "boolean")
      throw new Error("CanopyX: recordDrawerModal must be a Boolean.");
    const existing = activeGrids.get(host);
    if (existing) return existing;
    const grid = new TreeGrid(host, options);
    const api = Object.assign({
      element: host,
      view: grid.view,
      // Waits for the grid's plugins too (84-plugins.js), which start once this API exists.
      ready: startPlugins(grid, () => api),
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
        if (activeGrids.get(host) === api) activeGrids.delete(host);
        if (host.canopyx === api) delete host.canopyx;
      }
    }, grid.interactionApi && grid.interactionApi(), linkApi(grid));
    // Exports, named views and column order come with the tree tools part: they work once ready has resolved. Before that the
    // methods that return a promise reject it, and the others throw.
    for (const name of ["prepareExport", "exportAs", "getSavedViews", "saveView", "applySavedView", "removeSavedView", "resetView", "setColumnOrder", "resetColumns", "setColumnPinned", "openDetails", "openRecord", "getDetails", "setDetails"])
      api[name] = (...args) => {
        if (grid[name]) return grid[name](...args);
        const error = new Error("CanopyX: " + name + " needs the tree tools part.");
        if (/^(exportAs|applySavedView|resetView|openDetails|openRecord)$/.test(name)) return Promise.reject(error);
        throw error;
      };
    api.ready = linkReady(grid, api.ready);
    Object.freeze(api);
    activeGrids.set(host, api);
    host.setAttribute("data-canopyx-mounted", "true");
    host.canopyx = api;
    recordStart(grid);
    // A tree built while the page prints missed beforeprint. The inline roots are already available.
    if (PAGE.printing && grid.root.inline) {
      try {
        grid.onPrint();
      } catch (error) { grid.emit("error", { error }); }
    }
    return api;
  }

  // Options a host registers for a view before its fragment is mounted. A fragment carries only the view document,
  // and the automatic mount runs before host code could call createTreeGrid, so this is how renderers, callbacks,
  // link hooks, or a data source reach a fragment.
  const configured = PAGE.configured ||= new Map();

  /** Registers fragment options and returns a disposer for this registration; a later call replaces the options it names. */
  function configure(viewId, options) {
    requireIdentifier(viewId, "view ID");
    if (!options || typeof options !== "object") {
      throw new Error("CanopyX: configure needs a view id and an options object.");
    }
    if (Array.from(document.querySelectorAll("[data-canopyx-mounted]")).some((host) => host.canopyx && host.canopyx.view.id === viewId)) {
      throw new Error("CanopyX: view '" + viewId + "' is already mounted; configure it before the page has loaded, or mark its fragment data-cx-mount=\"manual\" and call CanopyX.mount.");
    }
    const registration = Object.assign({}, configured.get(viewId), options, { view: undefined });
    configured.set(viewId, registration);
    return () => {
      if (configured.get(viewId) === registration) configured.delete(viewId);
    };
  }

  /** Removes the options registered for future mounts of a view, leaving any current grid intact. */
  function unconfigure(viewId) {
    requireIdentifier(viewId, "view ID");
    return configured.delete(viewId);
  }

  // Views the runtime parsed from the page: nothing else holds them, so a grid keeps their rows instead of copying them.
  const parsedViews = new WeakSet();
  /**
   * Mounts every [data-canopyx-host] element under root (or root itself, when it is one) that has a configuration
   * script. The automatic mount when the page has loaded leaves fragments marked data-cx-mount="manual" to a later call by
   * the host; fragments marked data-cx-mount="visible" wait until they are near the viewport, unless root is the host.
   */
  // A fragment's height travels as data-cx-height: the writer never emits a style attribute, which a strict policy blocks.
  // A nonced rule from the writer sizes the host and marks it with --cx-height-rule; without that rule (no nonce, or a policy
  // that refused it) the height is set through the CSSOM, which needs no 'unsafe-inline', before a deferred mount.
  function hostHeight(host) {
    const height = host.getAttribute("data-cx-height");
    if (height && !host.style.height && !getComputedStyle(host).getPropertyValue("--cx-height-rule")) host.style.height = height;
  }

  function mount(root, automatic, options) {
    const scope = root || document, rows = options?.rows;
    if (rows !== undefined && !root?.matches?.("[data-canopyx-host]:not([data-canopyx-mounted])"))
      throw new Error("CanopyX: mount rows need a single unmounted grid host.");
    rememberPagePdfFonts();
    // A mount inside any beforeprint handler, the runtime's or a host's, builds its views for paper.
    PAGE.printing ||= global.event?.type === "beforeprint";
    const created = [];
    const showError = (host, err, api, view) => {
      if (api) {
        api.destroy();
        if (host.canopyx === api) delete host.canopyx;
      }
      const message = err && err.message ? err.message : String(err);
      // In the view's language when its labels could be read; the labels themselves may be what is wrong.
      let labels = DEFAULT_LABELS;
      for (const attempt of [() => labelsFor(view && view.labels, view && configured.has(view.id) ? configured.get(view.id).labels : null), () => labelsFor(view && view.labels)]) {
        try { labels = attempt(); break; } catch (e) { labels = DEFAULT_LABELS; }
      }
      const notice = document.createElement("div");
      notice.className = "cx-mount-error";
      notice.setAttribute("role", "alert");
      setText(notice, fill(labels.mountError, { error: message }));
      host.classList.add("cx-host");
      host.setAttribute("data-canopyx-mounted", "true");
      host.setAttribute("data-cx-error", message);
      host.appendChild(notice);
      // Tree initialization and link startup report their own rejections.
      if (!api) host.dispatchEvent(new CustomEvent("canopyx:error", { detail: { error: err }, bubbles: true }));
      if (global.console) global.console.error(err);
    };
    const selector = "[data-canopyx-host]:not([data-canopyx-mounted])";
    (scope.matches?.(selector) ? [scope] : scope.querySelectorAll(selector)).forEach((host) => {
      // A mount error listener can synchronously mount another host from this snapshot.
      if (!host.matches(selector)) return;
      const config = host.querySelector("script.cx-config"), mode = host.getAttribute("data-cx-mount");
      hostHeight(host);
      if (!config || (automatic === true && mode === "manual")) {
        return;
      }
      if (mode === "visible" && host !== scope && global.IntersectionObserver) return mountWhenVisible(host);
      if (PAGE.visible) unwatchVisible(PAGE.visible, host);
      host.setAttribute("data-canopyx-mounted", "true");
      let view = null;
      try {
        // A view a flat grid's print copy declined was already read (87-grid-print-copy.js).
        const read = PAGE.printViews?.get(config);
        PAGE.printViews?.delete(config);
        view = read?.text === config.textContent ? read.view : readConfig(config);
        if (view === Object(view)) parsedViews.add(view);
        // Grid entry points also mount flow, matrix and change view documents (docs/flow.md, docs/matrix.md, docs/changes.md); a tree entry point has none.
        const flow = view && view.kind === "flow" && typeof FLOW_API === "object", matrix = view && view.type === "matrix" && typeof MATRIX_API === "object";
        const change = view && typeof CHANGE_VIEW_TYPES === "object" && Object.hasOwn(CHANGE_VIEW_TYPES, view.type) ? CHANGE_VIEW_TYPES[view.type] : null;
        const grid = !flow && !matrix && !change && view?.type === "grid" && typeof createDataGrid === "function";
        const create = flow ? FLOW_API.createFlow : matrix ? MATRIX_API.createMatrix : change || (grid ? createDataGrid : createTreeGrid);
        // Fixed tree height belongs to the fragment host. The same document can still fit its rows inside details.
        if (view?.type === "view" && host.hasAttribute("data-cx-fixed-height")) view.autoHeight = false;
        if (rows !== undefined && !grid) throw new Error("CanopyX: mount rows need a grid entry point and grid document.");
        const settings = Object.assign({}, view && configured.get(view.id), flow ? { flow: view } : { view });
        const api = create(host, settings, rows);
        created.push(api);
        // Until the view has loaded its parts and first rows, the host is busy and its stylesheet draws placeholder rows.
        if (!host.hasAttribute("data-cx-ready")) {
          const done = () => host.removeAttribute("aria-busy");
          host.setAttribute("aria-busy", "true"); api.ready.then(done, done);
        }
        api.ready.catch((err) => {
          // Grid query failures keep their retryable loading/error surface and accepted snapshot.
          if (view.type !== "grid" && !matrix && !change && activeGrids.get(host) === api && host.canopyx === api) showError(host, err, api, view);
        });
      } catch (err) {
        showError(host, err, null, view);
      }
    });
    mountUi(scope);
    return created;
  }

  PAGE.mount = mount;
  global.CanopyX = Object.freeze(Object.assign({
    protocol: PROTOCOL,
    createTreeGrid,
    configure,
    unconfigure,
    mount: (root, options) => PAGE.mount(root, false, options),
    readConfig,
    sources: Object.freeze({ inline: inlineView, sidecar: sidecarSource, remote: remoteSource }),
    // A badge ({ text, tone?, title? }) drawn as the grid draws one, for cells and details a host renderer draws.
    badge: hostBadge,
    // The English texts and their names, for a host that builds its translations from them.
    labels: DEFAULT_LABELS,
    // Export format providers for the Export menus and exportAs of every grid on the page.
    registerExportFormat,
    // Plugins for the grids and trees created afterwards, and the registration lazily loaded parts call (docs/plugins.md).
    use,
    registerPart,
    setPartLoader,
    // The Content Security Policy nonce for the scripts and stylesheets the runtime inserts (docs/security.md).
    setNonce,
    setPdfFonts
  }, typeof GRID_API === "object" ? GRID_API : {}, typeof FLOW_API === "object" ? FLOW_API : {}, typeof MATRIX_API === "object" ? MATRIX_API : {},
    typeof CHANGES_API === "object" ? CHANGES_API : {}, UI_API));

  // A newer entry point may have taken over while the document was still loading. Only the current one mounts it.
  // Fragments are mounted once the document is parsed. A deferred runtime script runs just before that moment, and
  // the host's own deferred scripts, which may call configure, run after it: so wait for DOMContentLoaded whenever it
  // has not been dispatched yet, and mount at once only when the runtime is added to a page that is already loaded.
  // Firefox may expose the navigation entry only after deferred scripts finish. Its document timing is available earlier.
  // Prefer the modern entry when available: Firefox can disable legacy document timing independently.
  const navigation = global.performance?.getEntriesByType?.("navigation")[0] || global.performance?.timing;
  if (document.readyState === "loading" || (document.readyState === "interactive" && navigation?.domContentLoadedEventStart === 0)) {
    document.addEventListener("DOMContentLoaded", () => { if (PAGE.mount === mount) mount(document, true); }, { once: true });
  } else {
    mount(document, true);
  }
})(typeof window !== "undefined" ? window : this);
