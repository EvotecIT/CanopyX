  // ---------- tree details: the pane beside the tree ----------
  // A view with details ({ label, size, open }) shows the selected row's record panel beside the tree (docs/tree-details.md).
  // The pane is a docked record drawer: the same body, head, actions and links, painted by the record panel part, in a region
  // that stays while the rows change. Moving with the keyboard selects and shows the row once the reader pauses, and the
  // focus stays on the row. In a host up to 640 pixels wide the pane steps aside, and a tapped row opens the drawer as a
  // sheet over the tree. Everything here is set on the one tree that declares details, never on the shared prototype.
  const DETAILS_LABELS = { detailsLabel: "Details", detailsEmpty: "Select a row to see its details.", detailsNone: "There are no details to show.",
    detailsResize: "Resize details", detailsShow: "Show details", detailsHide: "Hide details" };
  const DETAILS_NARROW = 640, DETAILS_FOLLOW = 120, DETAILS_ANNOUNCE = 400;
  const DETAILS_ICON = '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M14.5 4.5v15"/>';
  const detailsSize = value => Number.isFinite(value) && value >= 20 && value <= 80;

  function readDetails(value) {
    if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some(key => !["label", "size", "open"].includes(key)) ||
        value.label !== undefined && (typeof value.label !== "string" || !value.label.trim() || value.label.length > 256) ||
        value.size !== undefined && !detailsSize(value.size) || value.open !== undefined && typeof value.open !== "boolean")
      throw new Error("CanopyX: invalid details options.");
    return { label: value.label, size: value.size ?? 45, open: value.open !== false };
  }

  TREE_DETAILS.start = view => {
    const spec = readDetails(view.view.details), host = view.host, labels = { ...DETAILS_LABELS, ...view.labels }, signal = view.lifetime.signal;
    const pane = { view, host, labels, open: spec.open, size: spec.size, wide: false, docked: false };
    const region = pane.region = h("section", "cx-details"), note = h("p", "cx-details-note"), live = h("div", "cx-sr-only");
    region.id = view.id + "-details"; region.hidden = true;
    region.setAttribute("role", "region"); region.setAttribute("aria-label", spec.label || labels.detailsLabel);
    live.setAttribute("aria-live", "polite"); setText(note, labels.detailsEmpty);
    region.append(note, live);
    const divider = pane.divider = detailsDivider(pane, signal);
    host.insertBefore(region, view.live); host.insertBefore(divider.element, region);

    // The methods this tree replaces, as they were: the tree's own, or a runtime's that wrapped them.
    const base = {};
    for (const name of ["onKey", "activate", "rowActivated", "onClick", "render", "fitHeight", "selectionChanged", "showDetails", "getState", "readState", "applyStatePresentation", "applyStatePosition", "declaredState"]) base[name] = view[name];

    let current = null, shell = null, sheet = null, followTimer = 0, liveTimer = 0, suspended = false, keyed = false, refused = false;
    const same = () => shell && current && shell._cxRecord === current.h && shell._cxCells === current.h.cells;

    // ---------- the docked record ----------
    function retire(replaced) {
      if (!shell) return;
      const old = shell; shell = null; old._replaced = replaced; old.open = false;
      RECORD_IMPL.cancel(view, old._cxRecord.id);
      old._cxPaints.abort(); old.dispatchEvent(new Event("close")); old.remove();
    }
    function build(node, options) {
      retire(true);
      const element = shell = h("div", "cx-drawer cx-details-record"), head = h("div", "cx-drawer-h"), title = h("h4"), body = h("div", "cx-drawer-body"), identity = h("div");
      // What the record panel reads of a drawer. The pane stays open when a record in it opens another view.
      Object.assign(element, { id: region.id + "-record", open: true, close() {}, _cxPane: true, _cxOverlay: { close() {} }, _cxRecord: node, _cxPaints: new AbortController() });
      head.dataset.cxPart = "header"; title.dataset.cxPart = "title"; body.dataset.cxPart = "body";
      title.id = region.id + "-title"; title.tabIndex = -1; title.setAttribute("aria-level", "2"); identity.appendChild(title);
      head.append(identity, ...drawerCopyButton(view, element));
      if (pane.toggle) {
        const hide = gridDecorateButton(gridButton("", () => { setOpen(false); pane.toggle.focus(); }), "close", true);
        hide.classList.add("icon", "cx-details-close"); hide.setAttribute("aria-label", labels.detailsHide); hide.title = labels.detailsHide; head.appendChild(hide);
      }
      element.append(head, body);
      element._cxPaint = record => {
        element._cxPaints.abort(); element._cxPaints = new AbortController();
        element._cxRecord = record; element._cxCells = record.cells;
        setText(title, record.label); element.setAttribute("data-cx-record", record.id); element.setAttribute("data-cx-view", view.view.id);
        view.paintDrawerBody(record, body, element, { index: null, signal: element._cxPaints.signal });
        if (!body.querySelector("[data-cx-field],.cx-record-custom,.cx-record-note")) {
          const none = h("p", "cx-details-note"); setText(none, labels.detailsNone); body.appendChild(none);
        }
        element.dispatchEvent(new CustomEvent("cx-drawer-paint", { detail: { id: record.id, index: null } }));
      };
      RECORD_IMPL.decorate(view, element, { head, identity, title, body, options });
      region.insertBefore(element, live);
    }
    // Shows the current row. A selection repaints the record in place and keeps the reader's tab; a link, a breadcrumb or
    // Record details starts a new one with its own trail.
    function show(options) {
      clearTimeout(liveTimer);
      if (!pane.docked || suspended) return;
      if (!current) {
        const focused = shell?.contains(document.activeElement);
        retire(false); note.hidden = false;
        if (focused) focusTree();
        return;
      }
      const node = current.h, before = shell?._cxRecord, focused = shell?.contains(document.activeElement);
      note.hidden = true;
      if (before && before.id !== node.id) RECORD_IMPL.cancel(view, before.id);
      // The row was replaced by newer data, so its loaded details are read again too.
      if (before && before.id === node.id && before !== node) { RECORD_IMPL.cancel(view, node.id); RECORD_IMPL.invalidate(view, node.id); }
      // The same record keeps its trail, tab, scroll position and focus.
      if (before?.id === node.id && !options) { RECORD_IMPL.repaint(view, shell, node); return; }
      if (!shell || options || shell._cxPanel?.stack.length) build(node, options || {});
      shell._cxPaint(node); shell.querySelector(".cx-drawer-body").scrollTop = 0;
      // A control in the pane that selected another row went away with its record.
      if (focused && !options && !shell.contains(document.activeElement)) focusDrawerTitle(shell.querySelector("h4"));
      if (view.initializing || options) return;
      const shown = shell;
      RECORD_IMPL.settled(view, node.id).then(() => {
        if (shell !== shown || shown._cxRecord.id !== node.id) return;
        clearTimeout(liveTimer);
        liveTimer = setTimeout(() => { if (shell === shown && shown._cxRecord.id === node.id) { setText(live, ""); setText(live, fill(labels.recordShowing, { record: shown.querySelector("h4").textContent })); } }, DETAILS_ANNOUNCE);
      }, () => {});
    }
    const focusTree = () => { if (current && view.indexOf(current) >= 0) view.setFocus(current, true); else view.grid.focus({ preventScroll: true }); };
    const setCurrent = w => {
      if (w?.h?.detail) w = w.parent;
      current = w && !w.status && w !== view.root ? w : null;
      if (current ? !same() : shell || note.hidden) show();
    };

    // ---------- docking ----------
    function layout() {
      const width = host.clientWidth;
      if (!width || view.destroyed) return;
      const wide = pane.wide = width > DETAILS_NARROW, docked = pane.open && wide;
      if (pane.toggle) { pane.toggle.hidden = !wide; pane.toggle.setAttribute("aria-expanded", String(pane.open)); pane.toggle.title = labels[pane.open ? "detailsHide" : "detailsShow"]; pane.toggle.setAttribute("aria-label", pane.toggle.title); }
      if (docked !== pane.docked) {
        const active = document.activeElement, focused = region.contains(active) || divider.element === active;
        pane.docked = docked; region.hidden = divider.element.hidden = !docked; host.classList.toggle("cx-details-docked", docked);
        // A docked pane keeps the host's own height; the tree alone is as tall as its rows (30-tree-height.js).
        if (docked && view.heightProperty === "maxHeight") host.style.maxHeight = view.heightInline;
        view.heightTotal = undefined; view.heightFitted = false; view.fitHeight();
        if (docked) { if (sheet?.open) sheet._cxOverlay.close("replace", false, true); show(); }
        else {
          retire(false);
          if (focused) focusTree();
        }
      }
      if (docked) divider.sync();
    }
    function setOpen(open) {
      if (open === pane.open) return;
      pane.open = open; layout(); view.stateChanged();
    }
    pane.resized = save => { divider.sync(); if (save) view.stateChanged(); };

    // ---------- the tree ----------
    view.selectionChanged = function (w, ...rest) {
      clearTimeout(followTimer);
      const result = base.selectionChanged.call(view, w, ...rest);
      if (view.destroyed) return result;
      // With several rows a deselected row stays in the pane while it has the focus.
      const focused = view.multi && view.focused, held = focused && !focused.status && !focused._invalidated && view.keyMap.get(focused.key) === focused;
      setCurrent(w && view.selected.has(w) ? w : held ? focused : [...view.selected].pop() || null);
      return result;
    };
    // Keyboard movement: the row the reader stops on, not every row on the way. A tree with several selected rows shows
    // the focused one and leaves the selection alone.
    const follow = () => {
      const w = view.focused;
      if (view.destroyed || !pane.docked || !w || w.status || w.h.detail || w._invalidated) return;
      if (view.multi) setCurrent(w); else if (!view.selected.has(w)) view.select(w); else setCurrent(w);
    };
    view.onKey = e => {
      const before = view.focused;
      keyed = true;
      try { base.onKey.call(view, e); } finally { keyed = false; }
      const w = view.focused;
      if (view.destroyed || !w || w.status) return;
      if (w !== before) { clearTimeout(followTimer); followTimer = setTimeout(follow, DETAILS_FOLLOW); }
    };
    // Enter on a row with nothing to open below, and Space, open the sheet of a narrow host once the row was activated: not
    // when the host kept the activation, and not for keys a header or a control answered.
    view.rowActivated = (w, keyboard) => { const go = base.rowActivated.call(view, w, keyboard); refused = !go; return go; };
    view.activate = (w, enter) => {
      const key = keyed;
      refused = false;
      base.activate.call(view, w, enter);
      if (key && !refused && !view.destroyed && !pane.wide && !w.status && !w.h.detail && view.selected.has(w) && (enter ? !view.expandable(w) && !view.rowLink(w) : !view.multi)) openSheet(w);
    };
    view.onClick = e => {
      // A click decides what is selected: a pause after an earlier key no longer does.
      clearTimeout(followTimer);
      base.onClick.call(view, e);
      if (view.destroyed || pane.wide || e.ctrlKey || e.metaKey || e.shiftKey || e.target.closest(".cx-exp") || hostControl(e.target)) return;
      const w = view.rowFromEvent(e);
      if (w && !w.status && !w.h.detail && view.selected.has(w)) openSheet(w);
    };
    // Reloaded rows are new objects under the same id, and refreshed cells replace the old ones.
    view.render = function (...args) {
      const result = base.render.apply(view, args);
      if (current && view.keyMap.get(current.key) !== current) {
        const next = view.keyMap.get(current.key);
        if (next || current._invalidated) current = next || null;
      }
      if (pane.docked && (current ? !same() : shell)) show();
      return result;
    };
    view.fitHeight = function () {
      if (!pane.docked || host.getAttribute("data-cx-height")?.trim().toLowerCase() === "auto") base.fitHeight.call(view);
    };

    // ---------- opening details ----------
    // The drawer in a narrow host: a sheet with a Back button. Closing it returns the focus to the row it shows.
    function openSheet(w) {
      Promise.resolve().then(() => view.openDetails(w.key, { returnFocus: h("span") })).catch(error => view.emit("error", { error }));
    }
    const selectQuietly = w => { if (!view.multi && !view.selected.has(w)) view.select(w); };
    view.showDetails = (id, options = {}) => {
      if (pane.wide && typeof view.opts.onDetails !== "function") {
        const w = view.keyMap.get(id);
        if (!w || view.destroyed) throw new Error("CanopyX: open the details of a loaded node.");
        // One paint: opening the pane and selecting the row wait for the options, which hold the trail of the link that opened it.
        suspended = true;
        try { setOpen(true); selectQuietly(w); } finally { suspended = false; }
        if (view.destroyed) return null;
        current = w; layout();
        if (pane.docked) {
          show(options);
          if (!options.landing) focusDrawerTitle(shell.querySelector("h4"));
          return shell;
        }
      }
      const dialog = base.showDetails.call(view, id, options);
      if (typeof dialog?.querySelector !== "function") return dialog;
      sheet = dialog;
      const identity = dialog.querySelector(".cx-drawer-h > div");
      if (!pane.wide && !identity.querySelector(".cx-record-back")) {
        const back = h("button", "cx-record-btn cx-record-back cx-details-back"), text = h("span");
        back.type = "button"; setText(text, labels.recordBack); back.append(gridIcon("previous"), text);
        back.setAttribute("aria-label", fill(labels.recordBackTo, { record: view.view.label }));
        back.addEventListener("click", () => dialog._cxOverlay.close()); identity.prepend(back);
      }
      // Previous and next in the sheet move the selection along.
      dialog.addEventListener("cx-drawer-paint", event => {
        const w = view.keyMap.get(event.detail.id);
        if (w) selectQuietly(w);
      });
      const shown = view.keyMap.get(id);
      if (shown) selectQuietly(shown);
      return dialog;
    };
    view.getDetails = () => ({ open: pane.open, size: pane.size });
    view.setDetails = change => {
      if (!change || typeof change !== "object" || change.open !== undefined && typeof change.open !== "boolean" || change.size !== undefined && !detailsSize(change.size))
        throw new Error("CanopyX: details take open and a size from 20 to 80.");
      if (change.size !== undefined && change.size !== pane.size) { pane.size = change.size; pane.resized(true); }
      if (change.open !== undefined) setOpen(change.open);
    };

    // ---------- saved state and print ----------
    view.getState = () => ({ ...base.getState.call(view), details: view.getDetails() });
    view.declaredState = () => ({ ...base.declaredState.call(view), details: { open: spec.open, size: spec.size } });
    view.readState = state => {
      const result = base.readState.call(view, state), saved = state?.details;
      if (!result || saved === undefined) return result;
      if (!saved || typeof saved.open !== "boolean" || !detailsSize(saved.size)) return null;
      return Object.assign(result, { details: { open: saved.open, size: saved.size } });
    };
    view.applyStatePresentation = state => {
      if (state.details) view.setDetails(state.details);
      return base.applyStatePresentation.call(view, state);
    };
    // The selection comes back before the focus. With several rows the pane shows the focused one, and only that one loads.
    view.applyStatePosition = (state, ...rest) => {
      const waited = suspended;
      suspended = true;
      try { base.applyStatePosition.call(view, state, ...rest); } finally { suspended = waited; }
      if (view.destroyed) return;
      const w = view.focused;
      setCurrent(view.multi && w && w.key === state.focus?.[state.focus.length - 1] ? w : current);
    };
    // Paper has the outline, then the details of the selected row.
    global.removeEventListener("beforeprint", view.onPrint);
    const outline = view.onPrint, prints = { controller: null };
    view.onPrint = () => {
      outline.call(view); prints.controller?.abort(); prints.controller = new AbortController();
      if (!current || !pane.open) return;
      const paper = RECORD_IMPL.paper(view, current.h, prints.controller.signal);
      if (paper) view.outline.appendChild(paper);
    };
    global.addEventListener("beforeprint", view.onPrint);

    region.addEventListener("keydown", event => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault(); focusTree();
    });
    if (view.spacer?.isConnected && !view.toolbar.hidden) {
      const toggle = pane.toggle = gridButton("", () => setOpen(!pane.open));
      toggle.classList.add("cx-btn", "ghost", "icon", "cx-details-toggle"); toggle.appendChild(gridIcon("", DETAILS_ICON));
      toggle.setAttribute("aria-controls", region.id); view.spacer.after(toggle);
    }
    const observer = new ResizeObserver(layout);
    signal.addEventListener("abort", () => {
      observer.disconnect(); clearTimeout(followTimer); clearTimeout(liveTimer); prints.controller?.abort(); retire(true);
      region.remove(); divider.element.remove(); host.classList.remove("cx-details-docked"); host.style.removeProperty("--cx-details-size");
    }, { once: true });
    setCurrent([...view.selected].pop() || null);
    layout(); observer.observe(host);
    Promise.resolve(view.ready).then(() => { if (shell) RECORD_IMPL.linkShown(view, shell); }, () => {});
  };
