
  // ---------- public API and auto-mount ----------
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
          // A tree whose creation failed has already freed its host (53-tree-shell.js).
          const current = activeGrids.get(host);
          if (view.type !== "grid" && !matrix && !change && (current ? current === api && host.canopyx === api : PAGE.failedTrees?.has(api))) showError(host, err, api, view);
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
