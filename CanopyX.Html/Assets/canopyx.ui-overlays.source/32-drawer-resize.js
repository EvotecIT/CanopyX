  // ---------- drawer width ----------
  // A side drawer opened with resize (or data-resizable="true") gets a handle on its inner edge. The reader drags it, or
  // focuses it (a vertical separator) and uses the arrow keys (Shift for larger steps), Home and End; a double-click returns
  // the drawer to its own width. The width is remembered per key (resize.key, data-resize-key or the drawer's id) in
  // localStorage, so a view opens its records at the width its reader chose. Private windows and blocked storage still
  // resize; the width just isn't remembered, and neither is it without a key. Phone layouts, bottom sheets and expanded drawers
  // keep their own width and show no handle. Until the reader resizes it the drawer keeps its authored inline size, and a reset
  // or the controller's destroy puts that size back.
  const UI_DRAWER_MIN = 320, UI_DRAWER_GAP = 48, UI_DRAWER_STEP = 16, UI_DRAWER_PAGE = 64;
  function uiDrawerResize(root, options, labels, signal) {
    const setting = options.resize ?? (root.dataset.resizable === "true" ? {} : null);
    if (!setting || root.dataset.side === "bottom") return null;
    const key = setting.key ?? root.dataset.resizeKey ?? root.id, storageKey = key ? "canopyx:drawer-width:" + key : null;
    const handle = h("div", "cx-drawer-resize");
    handle.dataset.cxPart = "resize"; handle.tabIndex = 0;
    handle.setAttribute("role", "separator"); handle.setAttribute("aria-orientation", "vertical");
    handle.setAttribute("aria-label", setting.label || labels.drawerResize);
    root.appendChild(handle);
    const authored = ["inline-size", "max-inline-size"].map(name => [name, root.style.getPropertyValue(name), root.style.getPropertyPriority(name)]);
    const restore = () => {
      for (const [name, value, priority] of authored) value ? root.style.setProperty(name, value, priority) : root.style.removeProperty(name);
      delete root.dataset.resized;
    };
    let width = remembered(), phone = false, drag = null;
    function remembered() {
      try { const value = storageKey && parseFloat(localStorage.getItem(storageKey)); return value > 0 ? value : null; } catch { return null; }
    }
    function remember() {
      if (!storageKey) return;
      try { if (width == null) localStorage.removeItem(storageKey); else localStorage.setItem(storageKey, String(Math.round(width))); } catch { }
    }
    // The window less the gap is a hard maximum; the minimum gives way to it in a narrow window.
    const bounds = () => {
      const max = Math.max(1, Math.floor(innerWidth - UI_DRAWER_GAP));
      return { min: Math.min(UI_DRAWER_MIN, max), max };
    };
    // The handle sits on the drawer's inner edge (the start edge of an end drawer), and moving it towards the page widens the
    // drawer: 1 when the handle is on the left, so moving left widens it, and -1 when it is on the right.
    const widening = () => {
      const rtl = getComputedStyle(root).direction === "rtl", start = root.dataset.side === "start";
      return start === rtl ? 1 : -1;
    };
    const fixed = () => phone || root.dataset.expanded === "true";
    const apply = () => {
      handle.hidden = fixed();
      const { min, max } = bounds();
      if (fixed() || width == null) restore();
      else {
        root.style.setProperty("inline-size", Math.round(Math.min(max, Math.max(min, width))) + "px");
        root.style.setProperty("max-inline-size", "none"); root.dataset.resized = "true";
      }
      handle.setAttribute("aria-valuemin", String(min)); handle.setAttribute("aria-valuemax", String(max));
      // A closed drawer has no width to report, and measuring each one would lay the page out again for every drawer on it.
      const shown = root.dataset.state === "closed" ? 0 : Math.round(root.getBoundingClientRect().width);
      if (shown) handle.setAttribute("aria-valuenow", String(shown)); else handle.removeAttribute("aria-valuenow");
    };
    const resize = (value, save = true) => {
      const { min, max } = bounds();
      width = Math.min(max, Math.max(min, value)); apply();
      if (save) remember();
    };
    const reset = () => { width = null; apply(); remember(); };
    handle.addEventListener("pointerdown", event => {
      if (event.button !== 0 || fixed()) return;
      event.preventDefault(); handle.setPointerCapture(event.pointerId);
      drag = { x: event.clientX, width: root.getBoundingClientRect().width, direction: widening() };
      root.dataset.resizing = "true";
    }, { signal });
    handle.addEventListener("pointermove", event => {
      if (drag) resize(drag.width + (drag.x - event.clientX) * drag.direction, false);
    }, { signal });
    const finish = () => { if (!drag) return; drag = null; delete root.dataset.resizing; if (width != null) remember(); };
    handle.addEventListener("pointerup", finish, { signal });
    handle.addEventListener("pointercancel", finish, { signal });
    handle.addEventListener("lostpointercapture", finish, { signal });
    handle.addEventListener("dblclick", event => { event.preventDefault(); reset(); }, { signal });
    handle.addEventListener("keydown", event => {
      const current = root.getBoundingClientRect().width, step = event.shiftKey ? UI_DRAWER_PAGE : UI_DRAWER_STEP;
      // Arrow keys move the handle the way they point: left widens an end drawer in a left-to-right page.
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") resize(current + (event.key === "ArrowLeft" ? step : -step) * widening());
      else if (event.key === "Home") resize(bounds().min);
      else if (event.key === "End") resize(bounds().max);
      else return;
      event.preventDefault(); event.stopPropagation();
    }, { signal });
    addEventListener("resize", apply, { signal });
    root.addEventListener("cx-drawer:open", event => { if (event.target === root) apply(); }, { signal });
    // The expand button widens the drawer to the window through its stylesheet, so the reader's width steps aside meanwhile.
    const expansion = new MutationObserver(apply);
    expansion.observe(root, { attributes: true, attributeFilter: ["data-expanded"] });
    signal?.addEventListener("abort", () => {
      expansion.disconnect(); handle.remove(); restore(); delete root.dataset.resizing;
    }, { once: true });
    apply();
    return { layout: value => { phone = value; apply(); } };
  }
