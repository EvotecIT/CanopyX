  const uiOverlayStack = [];
  let uiModalLocks = 0, uiScrollBefore = "";
  function uiLockScroll(lock) {
    if (lock) { if (uiModalLocks++ === 0) { uiScrollBefore = document.documentElement.style.overflow; document.documentElement.style.overflow = "hidden"; } }
    else if (uiModalLocks && --uiModalLocks === 0 && document.documentElement.style.overflow === "hidden") document.documentElement.style.overflow = uiScrollBefore;
  }
  function uiTopOverlay() { return uiOverlayStack.at(-1); }
  // The document sees the outer host of a closed root where it would otherwise see a dialog.
  function uiClosedHost(node) {
    let host;
    for (let root = node.getRootNode(); root.host; root = root.host.getRootNode())
      if (root.mode === "closed") host = root.host;
    return host;
  }
  function uiModalOnPath(path) {
    const modal = path.find(node => node.localName === "dialog" && node.matches(":modal"));
    for (const flow of PAGE.shadowFlowDialogs || []) {
      if (flow.matches(":modal") && path.includes(uiClosedHost(flow)) &&
          uiDeepContains(flow, flow.getRootNode().activeElement) && (!modal || uiDeepContains(modal, flow))) return flow;
    }
    return modal;
  }
  // Modal focus follows the browser's top layer, even across shadow roots. When focus is cleared, use the last focused
  // modal that is still open. Older entries cover a dialog that closes without restoring focus.
  let uiModalHistory = [];
  function uiRememberModal(path) {
    const modal = uiModalOnPath(path);
    if (!modal || uiModalHistory.at(-1)?.deref() === modal) return;
    uiModalHistory = uiModalHistory.filter(ref => {
      const previous = ref.deref();
      return previous !== modal && previous?.matches(":modal");
    });
    uiModalHistory.push(new WeakRef(modal));
  }
  function uiForeignModal(path, top) {
    const modal = uiModalOnPath(path) || path[0] === document.body &&
      uiModalHistory.findLast(ref => ref.deref()?.matches(":modal"))?.deref();
    return modal && !uiDeepContains(modal, top.element);
  }
  function uiOverlayKey(event) {
    const top = uiTopOverlay(), { key } = event;
    if (!top || event.defaultPrevented || event.isComposing || key !== "Escape" && key !== "Tab") return;
    const path = event.composedPath();
    if (uiForeignModal(path, top)) return;
    if (key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); top.close("cancel"); }
    else if (top.modal) {
      const list = UI_TOOLS.focusables(top.element), first = list[0], last = list.at(-1);
      const active = top.element.getRootNode().activeElement;
      const wrap = event.shiftKey ? (active === first || active === top.element) && last : active === last && first;
      if (wrap || !list.length) { event.preventDefault(); (wrap || top.element).focus(); }
    }
  }
  function uiOverlayPointer(event) {
    const top = uiTopOverlay(), path = event.composedPath();
    if (!top || !top.dismissible || uiForeignModal(path, top) || path.includes(top.trigger)) return;
    // A closed root retargets native dialog presses, including its backdrop, to its host.
    if (path[0] === top.element || top.element.matches("dialog:modal") && path[0] === uiClosedHost(top.element)) {
      const { left, right, top: edge, bottom } = top.element.getBoundingClientRect();
      if (!(event.clientX < left || event.clientX > right || event.clientY < edge || event.clientY > bottom)) return;
    } else if (path.includes(top.element)) return;
    top.close("outside", false);
  }
  function uiStackPush(entry) {
    if (!uiOverlayStack.length) {
      document.addEventListener("keydown", uiOverlayKey);
      document.addEventListener("pointerdown", uiOverlayPointer, true);
    }
    uiOverlayStack.push(entry);
  }
  function uiStackRemove(entry) {
    const at = uiOverlayStack.indexOf(entry); if (at >= 0) uiOverlayStack.splice(at, 1);
    if (!uiOverlayStack.length) {
      document.removeEventListener("keydown", uiOverlayKey);
      document.removeEventListener("pointerdown", uiOverlayPointer, true);
    }
  }

  // Close and cancel buttons: a close or cancel button inside an overlay closes the nearest overlay around it, so a dialog nested
  // in a drawer closes alone; a [data-cx-close] that names an overlay by id closes that overlay instead (an id that names no
  // overlay falls back to the nearest one). Every overlay the controller manages registers its element, also one mounted from
  // code without data-cx-* markup. Each overlay listens on its own element, so a host wrapper that stops propagation or a shadow
  // root does not hide the click, and only the innermost overlay on the event's path acts. The overlay that acts marks the click
  // until the task ends, so no other overlay acts on it: not a parent whose listener cannot see it (a closed shadow root), nor
  // one around an overlay a host removed from its close event. The same overlay seeing the click again is a new dispatch. Outside presses and native cancel work as before: an outside
  // press dismisses the top overlay, and a native cancel closes its own overlay only when it is on top. One controller per
  // element is the contract. Registrations are weak: an overlay removed with its host is not kept alive. Nodes are read through
  // the DOM's own accessors, which work for nodes of any frame and which a form's named controls cannot shadow.
  const uiOverlayRoots = new WeakMap(), uiListening = new WeakSet(), uiHandledClicks = new WeakMap();
  const uiGetter = (type, name) => Object.getOwnPropertyDescriptor(type.prototype, name).get;
  const uiNodeType = uiGetter(Node, "nodeType"), uiParentNode = uiGetter(Node, "parentNode"), uiOwnerDocument = uiGetter(Node, "ownerDocument");
  const uiSlotOf = uiGetter(Element, "assignedSlot");
  const uiAttribute = (node, name) => Element.prototype.getAttribute.call(node, name);
  const uiIsElement = node => { try { return uiNodeType.call(node) === 1; } catch { return false; } };
  // A node's parent in the flat tree: its slot, else its parent, else a shadow root's host.
  const uiUp = node => (uiIsElement(node) ? uiSlotOf.call(node) : node.assignedSlot) || uiParentNode.call(node) || (uiNodeType.call(node) === 11 && node.host) || null;
  /** The close or cancel button a click came from, the innermost overlay around it on the path its listener sees, and the overlay it closes. */
  function uiCloseTarget(event) {
    const path = event.composedPath(), at = path.findIndex(node => uiIsElement(node) && Element.prototype.matches.call(node, ":is([data-cx-close],[data-cx-cancel]):not(:disabled)"));
    if (at < 0) return null;
    const button = path[at], around = path.slice(at).filter(node => uiOverlayRoots.has(node));
    const nearest = around[0], name = uiAttribute(button, "data-cx-close");
    // A name is looked up among the overlays around the button first (two may share an id in separate shadow roots), then in
    // the button's root and the button's document. An id that names an element without an overlay in one scope does not hide an
    // overlay of that id in the next.
    const named = name && [around.find(node => uiAttribute(node, "id") === name), Node.prototype.getRootNode.call(button).getElementById?.(name), uiOwnerDocument.call(button).getElementById(name)]
      .find(node => node && uiOverlayRoots.has(node));
    return { nearest, target: named || nearest };
  }
  function uiCloseClick(event, owner) {
    const found = uiCloseTarget(event);
    if (!found || found.nearest !== owner || !found.target) return;
    const marked = uiHandledClicks.get(event);
    if (marked && marked !== owner) return;
    if (!marked) { uiHandledClicks.set(event, owner); setTimeout(() => uiHandledClicks.delete(event)); }
    // The overlay handles the button, so its default action does not run as well: a default-submit button in a
    // <form method="dialog"> would otherwise close the dialog around it (CanopyDialog's cancel actions never submit).
    event.preventDefault();
    // One controller per element is the contract; with several, the open one closes.
    const controllers = uiOverlayRoots.get(found.target);
    (controllers.find(controller => controller.opened) || controllers.at(-1)).close("cancel");
  }
  function uiOverlayRegister(element, controller) {
    uiOverlayRoots.set(element, [...(uiOverlayRoots.get(element) || []), controller]);
    // One click listener per element; it acts only while the element is registered.
    if (!uiListening.has(element)) { uiListening.add(element); element.addEventListener("click", event => uiCloseClick(event, element)); }
  }
  function uiOverlayUnregister(element, controller) {
    const controllers = (uiOverlayRoots.get(element) || []).filter(other => other !== controller);
    if (controllers.length) uiOverlayRoots.set(element, controllers); else uiOverlayRoots.delete(element);
  }

  // A portalled descendant still belongs to its trigger's open surface.
  // Containment that crosses shadow boundaries: an overlay mounted inside a shadow root hosted in another still belongs to it.
  // It follows a slotted node's slot, so a dialog projected into a drawer's shadow root belongs to the drawer.
  const uiDeepContains = (container, node) => { for (let at = node; at; at = uiUp(at)) if (at === container) return true; return false; };
  // The overlay part can load after a host dialog has already taken focus.
  {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    const path = [];
    for (; active; active = uiUp(active)) path.push(active);
    uiRememberModal(path);
  }
  document.addEventListener("focusin", event => uiRememberModal(event.composedPath()), true);
  UI_TOOLS.owns = (container, node) => {
    if (uiDeepContains(container, node)) return true;
    for (const entry of uiOverlayStack) {
      if (!uiDeepContains(entry.element, node)) continue;
      for (let owner = entry; owner; owner = owner.parent)
        if (uiDeepContains(container, owner.element) || owner.trigger && uiDeepContains(container, owner.trigger)) return true;
    }
    return false;
  };

  UI_TOOLS.overlay = (element, options = {}, signal) => {
    const kind = options.kind || "popover", originalParent = element.parentNode, nextSibling = element.nextSibling;
    const triggerOf = () => options.trigger || document.getElementById(element.dataset.cxTrigger || "");
    const decorateTrigger = () => options.decorateTrigger !== false && kind !== "tooltip" &&
      !["row", "gridcell", "rowheader", "treeitem"].includes(triggerOf()?.getAttribute("role"));
    let opened = false, modal = false, returnFocus = null, restoreTheme = null, inerted = [], positionOpen = null, generation = 0, placed = false;
    const nativeCloses = [];
    const styleBefore = { left: element.style.left, top: element.style.top }, hadTabindex = element.getAttribute("tabindex");
    const ariaModalBefore = element.getAttribute("aria-modal");
    const entry = { element, get trigger() { return triggerOf(); }, get modal() { return modal; }, get dismissible() { return options.dismissible !== false; }, close, reposition };
    const unplace = () => { if (placed) { placed = false; Object.assign(element.style, styleBefore); } };
    // A closing surface keeps its place until its exit transition ends; without one it gives the place up at once.
    function release(at) {
      const fades = element.getAnimations?.() || [];
      if (fades.length) Promise.allSettled(fades.map(fade => fade.finished)).then(() => { if (!opened && generation === at) unplace(); });
      else unplace();
    }
    function reposition() {
      if (!positionOpen) return;
      // Let a fixed surface measure its natural size before applying viewport constraints again.
      Object.assign(element.style, styleBefore);
      positionOpen();
    }
    function repositionBranch() {
      entry.reposition();
      const moved = new Set([entry]);
      for (const child of uiOverlayStack) if (moved.has(child.parent)) {
        child.reposition();
        moved.add(child);
      }
    }
    function closeNative(silent = false) {
      // Native close events are queued, so retain the opening that actually closed.
      nativeCloses.push({ generation, silent }); element.close();
    }
    function close(reason = "close", restoreFocus = options.focus !== false, force = false) {
      if (!opened) return true;
      if (!force && !UI_TOOLS.emit(element, kind, reason === "cancel" ? "cancel" : "beforeclose", { reason }, true)) return false;
      // Ownership survives portals; later independent overlays are not children.
      for (const child of uiOverlayStack.slice().reverse()) {
        for (let parent = child.parent; parent; parent = parent.parent) if (parent === entry) { child.close("parent", false, true); break; }
      }
      entry.parent = null;
      opened = false; uiStackRemove(entry);
      if (element.localName === "dialog") {
        if (element.open) closeNative();
        // A host may have called native close immediately before controller close/open.
        else if (reason !== "native") nativeCloses.push({ generation, silent: false });
      } else if (element.matches(":popover-open")) element.hidePopover();
      element.hidden = true; element.dataset.state = "closed";
      if (ariaModalBefore === null) element.removeAttribute("aria-modal"); else element.setAttribute("aria-modal", ariaModalBefore);
      if (modal) uiLockScroll(false);
      for (const [node, value] of inerted) node.inert = value;
      inerted = []; modal = false; restoreTheme?.(); restoreTheme = null;
      if (originalParent && element.parentNode !== originalParent) originalParent.insertBefore(element, nextSibling?.parentNode === originalParent ? nextSibling : null);
      if (entry.trigger && decorateTrigger()) entry.trigger.setAttribute("aria-expanded", "false");
      if (positionOpen) {
        global.removeEventListener("resize", positionOpen);
        document.removeEventListener("scroll", positionOpen, true);
        positionOpen = null;
      }
      if (reason === "destroy") unplace(); else if (placed) release(generation);
      if (restoreFocus) { const target = returnFocus?.isConnected ? returnFocus : triggerOf(); target?.focus({ preventScroll: true }); }
      UI_TOOLS.emit(element, kind, "close", { reason }); return true;
    }
    function open(settings = {}) {
      if (signal?.aborted) return false;
      if (opened) close("reopen", false, true);
      generation++; unplace();
      const trigger = triggerOf(), host = options.host || trigger || originalParent || element;
      // Capture the open context before moving the surface. Focus alone does not make a sibling a child.
      entry.parent = uiOverlayStack.slice().reverse().find(owner => uiDeepContains(owner.element, element) ||
        trigger && uiDeepContains(owner.element, trigger)) || null;
      returnFocus = settings.returnFocus || trigger || document.activeElement;
      modal = settings.modal ?? options.modal ?? false;
      const position = () => UI_TOOLS.position(element, trigger, options.placement || element.dataset.placement, settings.point);
      restoreTheme = UI_TOOLS.theme(host, element, () => { if (opened && options.anchored && trigger) position(); });
      let parentDialog = trigger;
      while (parentDialog && !(parentDialog.localName === "dialog" && parentDialog.open)) parentDialog = uiUp(parentDialog);
      const portal = options.portal || parentDialog || trigger?.closest('main,[role="main"]') || document.body;
      if (element.localName !== "dialog" && element.parentNode !== portal) {
        const dir = element.getAttribute("dir"), value = element.style.getPropertyValue("direction"), priority = element.style.getPropertyPriority("direction");
        const direction = getComputedStyle(element).direction, undoTheme = restoreTheme;
        element.setAttribute("dir", direction); element.style.setProperty("direction", direction, priority);
        restoreTheme = () => {
          const current = element.style.getPropertyValue("direction"), currentPriority = element.style.getPropertyPriority("direction");
          undoTheme();
          if (element.getAttribute("dir") === direction) {
            if (dir === null) element.removeAttribute("dir"); else element.setAttribute("dir", dir);
          }
          // Preserve author changes made while open, including inline priority.
          if (current === direction && currentPriority === priority) {
            if (value) element.style.setProperty("direction", value, priority); else element.style.removeProperty("direction");
          } else if (current) element.style.setProperty("direction", current, currentPriority);
          else element.style.removeProperty("direction");
        };
        portal.appendChild(element);
      }
      element.hidden = false; element.dataset.state = "open";
      if (element.localName === "dialog" && typeof element.showModal === "function") {
        if (modal) element.showModal(); else element.show();
      } else if (typeof element.showPopover === "function") {
        element.setAttribute("popover", "manual"); element.showPopover();
      } else if (modal) {
        for (const child of document.body.children) if (!child.contains(element)) { inerted.push([child, child.inert]); child.inert = true; }
      }
      opened = true; if (modal) uiLockScroll(true); uiStackPush(entry);
      if (modal) element.setAttribute("aria-modal", "true"); else element.removeAttribute("aria-modal");
      if (trigger && decorateTrigger()) trigger.setAttribute("aria-expanded", "true");
      if (options.anchored && trigger) {
        placed = true; position(); global.addEventListener("resize", position); document.addEventListener("scroll", position, true);
        positionOpen = position;
      }
      if (options.focus !== false) {
        const target = typeof options.initialFocus === "function" ? options.initialFocus(element) : options.initialFocus;
        if (!element.hasAttribute("tabindex")) element.tabIndex = -1;
        (target || UI_TOOLS.focusables(element)[0] || element).focus({ preventScroll: true });
      }
      UI_TOOLS.emit(element, kind, "open", {}); return true;
    }
    // Only the overlay's own cancel: one that bubbles from a descendant (a file picker the reader dismissed) is not a request
    // to close.
    const cancel = event => { if (event.target !== element) return; event.preventDefault(); if (uiTopOverlay() === entry) close("cancel"); };
    element.addEventListener("cancel", cancel, { signal });
    const nativeClose = event => {
      if (event.target !== element) return;
      const pending = nativeCloses.shift();
      // A stale close must not dismiss a new opening or retire its host content.
      // The open check also covers native close/open calls outside the controller.
      if (pending?.silent || (pending && pending.generation !== generation) || element.open) { event.stopImmediatePropagation(); return; }
      if (opened) close("native", options.focus !== false, true);
    };
    element.addEventListener("close", nativeClose, true);
    function setModal(value) {
      if (!opened || modal === value) return;
      const active = document.activeElement;
      if (element.localName === "dialog" && element.open) {
        // A native dialog must close before changing modality. This internal transition
        // does not retire its content or notify the host that its drawer was dismissed.
        closeNative(true);
        if (value) element.showModal(); else element.show();
      }
      uiLockScroll(value); modal = value;
      if (value) element.setAttribute("aria-modal", "true"); else element.removeAttribute("aria-modal");
      if (active && element.contains(active)) active.focus({ preventScroll: true });
    }
    const destroy = () => { uiOverlayUnregister(element, controller); close("destroy", false, true); unplace(); element.removeEventListener("cancel", cancel); element.removeEventListener("close", nativeClose, true); if (hadTabindex === null) element.removeAttribute("tabindex"); else element.setAttribute("tabindex", hadTabindex); };
    signal?.addEventListener("abort", destroy, { once: true });
    // An open overlay that now shows another record returns focus to that record's control.
    const setReturnFocus = target => { if (opened && target) returnFocus = target; };
    const controller = { element, open, close, destroy, setModal, setReturnFocus, reposition: repositionBranch, get opened() { return opened; }, get modal() { return modal; } };
    if (kind !== "tooltip") uiOverlayRegister(element, controller);
    return controller;
  };
