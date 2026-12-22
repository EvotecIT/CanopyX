  // ---------- trees on the grid entry points: createTreeGrid and the lazy tree view part ----------
  // A page of flat grids never runs the tree, so the grid entry points load it (canopyx-tree-view.js, Build/parts.json) with
  // the first tree of the page. When the page already carries the part, as single-file pages with a tree do, createTreeGrid
  // creates the tree at once, as the tree entry points do. Otherwise it answers with a handle that has the same methods: calls
  // wait for the part, reads answer as an empty tree does, and ready settles with the tree's own.
  // TREE.View is the complete class once the part is in; waiting holds the extensions of parts that loaded before it.
  const TREE = { View: null, waiting: [] };
  /** Runs apply(TreeGrid) once the tree class is in, for a part that extends trees. */
  function forTree(apply) { if (TREE.View) apply(TREE.View); else TREE.waiting.push(apply); }
  const TREE_VIEW = definePart(DataGrid, "tree-view", "tree view", () => ({ TREE, TREE_BASE: TreeGrid, checkDocument, requireIdentifier, PAGE, sourceFor, validStructuralCount, labelsFor, formatting, viewPlugins, hostRenderers, prepareWidth,
    validateColumnValues, watchSharedDensity, loadPart, snapshotRevision, validateSearchResult, h, hostHtml, numberFormat, fill, sortKey,
    compareKeys, requireFlags, watchTheme, setAttr, disposeRowHostCells, setClass, INDENT, quietControls, safeLinkHref, cellValue, setText,
    cellText, HostCellContext, isCellObject, detailCell, disposeHostSlot, inlineKey, TYPEAHEAD_MS, watchFlyout, trimSeparators, definePart,
    setBreakableText, columnWidth, foldText, EXPORT_FORMATS, exportFormat, MAX_PROTOCOL_INTEGER, pluginItems, applyTone, toneOf,
    badgeElement, RECORD_IMPL, svgIcon, gridExportField, columnNumericTone, columnValueTone, overlayTheme, UI_IMPL, UI_TOOLS, FONT_METRICS,
    pagePdfFonts, checkPdfFonts, PDF_FACES, readStateColumn, readModeState, SHARED_PARTS, activeGrids, startPlugins, linkApi, linkReady,
    recordStart }));
  /** Whether the tree class is in; installs it from the code the page carries, without waiting. */
  function treeReady() {
    if (!TREE.View && hasPartCode("tree-view")) {
      PART_CODE.get("tree-view").install(TREE_VIEW.context());
      TREE_VIEW.ready = Promise.resolve();
    }
    return !!TREE.View;
  }
  const TREE_CALLS = ["expandPath", "setFilter", "setFilterActive", "setActiveFilters", "updateActiveFilters", "sort", "setQuery", "setColumnVisible",
    "setColumnWidth", "setTreeColumnPinned", "setTimeZone", "refresh", "reload", "readLocation", "setSelection", "clearSelection", "selectAll", "focus",
    "setState", "setLayout", "setSearchHighlight", "nextMatch", "previousMatch", "search", "loadMore", "applyCounts", "refreshCounts", "setChecked",
    "setCheckIntents", "requestEdit", "requestDrop", "requestAction", "exportAs", "applySavedView", "resetView", "openDetails", "openRecord"].concat(LINK_METHODS);
  // What each read answers before the tree is in, and the methods that need the tree tools and throw until ready.
  const TREE_READS = { getActiveFilters: [], getSelected: [], visibleRows: [], getCheckIntents: [], getExternalFilters: [], getHighlight: [], getCheckState: null, getState: null,
    toOutline: "", getQuery: { version: 1, sort: null, filters: [] }, getLayout: { mode: "fit", active: "fit", density: "default", modes: ["fit"] },
    getMatches: { enabled: false, total: 0, current: 0, complete: true }, beginEdit: false, openActions: false, closeMenus: undefined, cancelInteraction: false };
  const TREE_TOOL_CALLS = ["prepareExport", "getSavedViews", "saveView", "removeSavedView", "setColumnOrder", "resetColumns", "setColumnPinned"];

  function createTreeGrid(host, options) {
    if (treeReady()) return TREE.create(host, options);
    if (!host || !options || !options.view) throw new Error("CanopyX: createTreeGrid needs a host element and a view document.");
    const existing = activeGrids.get(host);
    if (existing) return existing;
    let api = null, destroyed = false, cancel;
    const handle = { element: host };
    // Destroying the handle settles ready and the waiting calls at once; the shared load goes on for other trees.
    const created = Promise.race([new Promise((_, reject) => { cancel = reject; }), loadPart(TREE_VIEW).then(() => {
      if (!destroyed) api = TREE.create(host, options, handle);
    })]);
    created.catch(error => {
      if (!destroyed) host.dispatchEvent(new CustomEvent("canopyx:error", { detail: { error }, bubbles: true }));
    });
    Object.defineProperty(handle, "view", { enumerable: true, get: () => api ? api.view : options.view });
    handle.ready = created.then(() => api.ready);
    handle.ready.catch(() => {});
    for (const name of TREE_CALLS) handle[name] = (...args) => {
      if (api) return api[name](...args);
      const result = created.then(() => api[name](...args));
      result.catch(() => {});
      return result;
    };
    for (const [name, value] of Object.entries(TREE_READS)) handle[name] = (...args) => api ? api[name](...args) : structuredClone(value);
    for (const name of TREE_TOOL_CALLS) handle[name] = (...args) => {
      if (!api) throw new Error("CanopyX: " + name + " needs the tree tools part.");
      return api[name](...args);
    };
    handle.getTimeZone = () => api ? api.getTimeZone() : options.view.timeZone === "local" ? "local" : "utc";
    handle.destroy = () => {
      if (destroyed) return;
      destroyed = true;
      if (api) { api.destroy(); return; }
      cancel(new DOMException("Grid was destroyed.", "AbortError"));
      if (activeGrids.get(host) === handle) activeGrids.delete(host);
      if (host.canopyx === handle) delete host.canopyx;
      host.removeAttribute("data-canopyx-mounted");
    };
    Object.freeze(handle);
    activeGrids.set(host, handle);
    host.setAttribute("data-canopyx-mounted", "true");
    host.canopyx = handle;
    return handle;
  }
