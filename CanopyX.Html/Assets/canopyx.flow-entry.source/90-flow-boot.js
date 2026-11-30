  // ---------- the flow entry point's API and automatic mount ----------
  // Fragments carry only the flow document, and the automatic mount runs before host code could call createFlow, so hosts
  // register hooks and callbacks for a flow id with configure, as they do for grids (docs/flow.md#javascript-api).
  const configured = new Map();
  const flowId = value => typeof value === "string" && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(value);

  /** Registers fragment options for a flow id and returns a disposer for this registration. */
  function configure(id, options) {
    if (!flowId(id) || !options || typeof options !== "object") throw new Error("CanopyX: configure needs a flow id and an options object.");
    if ([...document.querySelectorAll("[data-canopyx-mounted]")].some(host => host.canopyx?.view?.id === id))
      throw new Error("CanopyX: flow '" + id + "' is already mounted; configure it before the page has loaded, or mark its fragment data-cx-mount=\"manual\" and call CanopyX.mount.");
    const registration = Object.assign({}, configured.get(id), options, { flow: undefined });
    configured.set(id, registration);
    return () => { if (configured.get(id) === registration) configured.delete(id); };
  }

  /** Removes the options registered for future mounts of a flow. */
  function unconfigure(id) {
    if (!flowId(id)) throw new Error("CanopyX: unconfigure needs a flow id.");
    return configured.delete(id);
  }

  /** Registers a plugin's editors for the flows created from now on (docs/plugins.md); returns a disposer. */
  function use(value) {
    const item = Object.freeze({ ...value });
    if (!value || !partName(item.name) || Object.hasOwn(PARTS, item.name) || item.editors !== undefined && Object(item.editors) !== item.editors ||
        Object.values(item.editors || {}).some(editor => !editor || typeof editor.create !== "function"))
      throw new Error("CanopyX: invalid plugin '" + item.name + "'.");
    if (PLUGINS.has(item.name)) throw new Error("CanopyX: plugin '" + item.name + "' is already registered.");
    PLUGINS.set(item.name, item);
    return () => { if (PLUGINS.get(item.name) === item) PLUGINS.delete(item.name); };
  }

  /** Mounts every flow fragment under root (or root itself); the automatic mount leaves data-cx-mount="manual" to the host. */
  function mount(root, automatic, printing, options) {
    if (options?.rows !== undefined) throw new Error("CanopyX: mount rows need a grid entry point and grid document.");
    const scope = root || document, created = [], selector = "[data-canopyx-host]:not([data-canopyx-mounted])";
    (scope.matches?.(selector) ? [scope] : scope.querySelectorAll(selector)).forEach(host => {
      // A mount error listener can synchronously mount another host from this snapshot.
      if (!host.matches(selector)) return;
      const config = host.querySelector("script.cx-config"), mode = host.getAttribute("data-cx-mount"), height = host.getAttribute("data-cx-height");
      // The writer carries a fragment's height as data-cx-height, never a style attribute; without its nonced rule
      // (--cx-height-rule) the height is set through the CSSOM, which a strict policy allows.
      if (height && !host.style.height && !getComputedStyle(host).getPropertyValue("--cx-height-rule")) host.style.height = height;
      if (!config || automatic === true && mode === "manual") return;
      if (mode === "visible" && host !== scope && global.IntersectionObserver) return mountWhenVisible(host);
      if (PAGE.visible) unwatchVisible(PAGE.visible, host);
      host.setAttribute("data-canopyx-mounted", "true");
      try {
        const flow = readConfig(config);
        if (!flow || flow.kind !== "flow") throw new Error("CanopyX: the flow entry point mounts flow documents only.");
        created.push(createFlow(host, Object.assign({}, configured.get(flow.id), { flow })));
      } catch (error) {
        const notice = h("div", "cx-mount-error");
        notice.setAttribute("role", "alert");
        setText(notice, error.message || String(error));
        host.classList.add("cx-host");
        host.setAttribute("data-cx-error", notice.textContent);
        host.appendChild(notice);
        host.dispatchEvent(new CustomEvent("canopyx:error", { detail: { error }, bubbles: true }));
        if (global.console) global.console.error(error);
      }
    });
    return created;
  }

  // The UI factories ride along, so a page with menus, selects or toasts beside its flows needs no data view entry point.
  PAGE.mount = mount;
  global.CanopyX = Object.freeze(Object.assign({ createFlow, configure, unconfigure, mount: (root, options) => PAGE.mount(root, false, false, options), readConfig, use, registerPart, setPartLoader, setNonce, setPdfFonts }, UI_API));

  // As the other entry points: wait for DOMContentLoaded unless the page has already been parsed.
  const navigation = global.performance?.getEntriesByType?.("navigation")[0] || global.performance?.timing;
  if (document.readyState === "loading" || (document.readyState === "interactive" && navigation?.domContentLoadedEventStart === 0)) {
    document.addEventListener("DOMContentLoaded", () => { mount(document, true); mountUi(document); });
  } else {
    mount(document, true);
    mountUi(document);
  }
})(typeof window !== "undefined" ? window : this);
