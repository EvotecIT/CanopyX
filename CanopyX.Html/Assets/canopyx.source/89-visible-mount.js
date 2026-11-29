
  // ---------- mounting near the visible area ----------
  // A data-cx-mount="visible" host mounts once it comes within half a viewport of what a reader can see. rootMargin widens only
  // the viewport, not the scroll containers between the host and the viewport (a drawer or dialog body, a scrolling panel).
  // scrollMargin widens each of them and the document's own scrolling, so it replaces rootMargin; the two together would double
  // the page's margin. A browser without scrollMargin watches the host against its nearest scrolling ancestor with half that
  // ancestor's height around it, once that ancestor comes near the viewport. The core entry points keep this state
  // on the page so pending hosts survive a runtime upgrade.
  const VISIBLE_SCROLL_MARGIN = "scrollMargin" in (global.IntersectionObserver?.prototype || {});
  const DEFERRED_HOST = '[data-canopyx-host][data-cx-mount="visible"]:not([data-canopyx-mounted])';
  const STYLESHEET = 'style, link[rel~="stylesheet"]';

  function visibleRoot(state, host) {
    if (!VISIBLE_SCROLL_MARGIN) for (let root = host.parentElement; root && root !== document.documentElement; root = root.parentElement) {
      const style = getComputedStyle(root);
      if (style.display === "contents" || !/^(auto|scroll|overlay)$/.test(style.overflowY)) continue;
      // When body overflow propagates to the viewport, the implicit root already covers it.
      if (root === document.body && (root === document.scrollingElement || getComputedStyle(document.documentElement).overflowY === "visible")) break;
      return root;
    }
    return state;
  }

  const visibleMargin = height => Math.ceil(height / 2) + "px 0px";

  function updateVisibleObserver(state, group) {
    const root = group.root === state ? null : group.root;
    if (root && !group.near) return;
    const margin = visibleMargin(root ? root.clientHeight : global.innerHeight);
    if (group.observer && group.margin === margin) return;
    group.margin = margin;
    group.observer?.disconnect();
    const observer = group.observer = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting && target.isConnected && state.watched.get(target) === group && group.observer === observer) state.mount(target);
      }
    }, VISIBLE_SCROLL_MARGIN ? { scrollMargin: margin } : { root, rootMargin: margin });
    for (const host of group.hosts) observer.observe(host);
  }

  function stopVisibleObserver(group) {
    group.observer?.disconnect();
    group.observer = null;
  }

  function updateVisibleRootGate(state) {
    const viewportGroups = state.roots.has(state) ? 1 : 0;
    if (state.roots.size === viewportGroups) {
      state.rootGate?.disconnect();
      state.rootGate = null;
      return;
    }
    const margin = visibleMargin(global.innerHeight);
    if (state.rootGate && state.rootGateMargin === margin) return;
    state.rootGateMargin = margin;
    state.rootGate?.disconnect();
    const gate = state.rootGate = new IntersectionObserver(entries => {
      if (state.rootGate !== gate) return;
      for (const { target, isIntersecting } of entries) {
        // A positioned fragment can escape the panel's containing block. The viewport still sees it directly.
        const watched = state.watched.get(target);
        if (watched && watched.root !== state && isIntersecting && target.isConnected) state.mount(target);
        const group = state.roots.get(target);
        if (!group || group.near === isIntersecting) continue;
        group.near = isIntersecting;
        if (isIntersecting) updateVisibleObserver(state, group);
        else stopVisibleObserver(group);
      }
    }, { rootMargin: margin });
    for (const [root, group] of state.roots) if (root !== state) {
      group.near = false;
      stopVisibleObserver(group);
      gate.observe(root);
      for (const host of group.hosts) gate.observe(host);
    }
  }

  function refreshVisibleHosts(state, records) {
    const changed = new Set(), hosts = new Set();
    const watching = state.watched.size > 0;
    const trackingStyles = watching && !VISIBLE_SCROLL_MARGIN;
    let stylesChanged = false;
    for (const record of records) {
      if (watching) {
        if (record.type === "attributes") {
          changed.add(record.target);
          if (trackingStyles && (record.target.matches(STYLESHEET) ||
              (record.attributeName === "rel" && record.target.nodeName === "LINK"))) stylesChanged = true;
        }
        for (const node of record.removedNodes) if (node.nodeType === 1) {
          changed.add(node);
          if (trackingStyles && !stylesChanged && (node.matches(STYLESHEET) || node.querySelector(STYLESHEET))) stylesChanged = true;
        }
        if (trackingStyles && record.target.nodeName === "STYLE") stylesChanged = true;
      }
      for (const node of record.addedNodes) if (node.nodeType === 1) {
        if (state.detached) changed.add(node);
        if (trackingStyles && !stylesChanged && (node.matches(STYLESHEET) || node.querySelector(STYLESHEET))) stylesChanged = true;
      }
    }
    for (const node of changed) {
      if (state.watched.has(node) || state.detached?.has(node)) hosts.add(node);
      for (const host of node.querySelectorAll(DEFERRED_HOST)) {
        if (state.watched.has(host) || state.detached?.has(host)) hosts.add(host);
      }
    }
    for (const host of hosts) {
      if (!host.matches(DEFERRED_HOST)) unwatchVisible(state, host);
      else if (!host.isConnected && state.watched.has(host)) {
        // A detached host can return in a later update. Release its observers and retain only a weak registration.
        const detached = state.detached ||= new WeakSet();
        unwatchVisible(state, host);
        detached.add(host);
      } else if (host.isConnected && (state.detached?.has(host) || !VISIBLE_SCROLL_MARGIN)) watchVisible(state, host);
    }
    if (stylesChanged) state.resize();
  }

  function watchVisible(state, host) {
    const root = visibleRoot(state, host);
    const watched = state.watched ||= new Map(), roots = state.roots ||= new Map();
    const previous = watched.get(host);
    if (previous?.root === root) {
      if (!VISIBLE_SCROLL_MARGIN) updateVisibleObserver(state, previous);
      return;
    }
    unwatchVisible(state, host);
    let group = roots.get(root);
    if (!group) {
      group = { root, hosts: new Set() };
      roots.set(root, group);
      if (root === state) updateVisibleObserver(state, group);
      else {
        updateVisibleRootGate(state);
        state.rootGate.observe(root);
      }
    }
    watched.set(host, group);
    group.hosts.add(host);
    group.observer?.observe(host);
    if (root !== state) state.rootGate.observe(host);
    if (watched.size === 1) {
      state.changes ||= new MutationObserver(records => refreshVisibleHosts(state, records));
      state.changes.observe(document, {
        childList: true, subtree: true,
        ...(VISIBLE_SCROLL_MARGIN ? {} : { attributeFilter: ["class", "style", "hidden", "open", "rel", "media", "disabled"] })
      });
      state.resize ||= () => {
        // Viewport changes can also change which fallback ancestors scroll through responsive styles.
        if (!VISIBLE_SCROLL_MARGIN) {
          updateVisibleRootGate(state);
          for (const pending of [...watched.keys()]) watchVisible(state, pending);
        }
        const viewport = roots.get(state);
        if (viewport) updateVisibleObserver(state, viewport);
      };
      global.addEventListener("resize", state.resize);
      if (!VISIBLE_SCROLL_MARGIN) {
        state.stylesLoaded ||= event => {
          if (event.target.matches?.('link[rel~="stylesheet"]')) state.resize();
        };
        state.interactionChanged ||= () => {
          if (state.interactionFrame) return;
          state.interactionFrame = global.requestAnimationFrame(() => {
            state.interactionFrame = 0;
            state.resize();
          });
        };
        document.addEventListener("load", state.stylesLoaded, true);
        for (const event of ["focusin", "focusout", "pointerover", "pointerout"])
          document.addEventListener(event, state.interactionChanged, true);
      }
    }
    if (VISIBLE_SCROLL_MARGIN) return;

    // Layout changes can reveal the real scrolling ancestor. Moving a host of the same size does not notify ResizeObserver.
    const sizes = state.sizes ||= new ResizeObserver(entries => {
      for (const { target } of entries) {
        if (watched.has(target)) watchVisible(state, target);
        const resized = roots.get(target);
        if (resized) updateVisibleObserver(state, resized);
      }
    });
    sizes.observe(host, { box: "border-box" });
    if (root !== state) sizes.observe(root, { box: "border-box" });
  }

  function unwatchVisible(state, host) {
    state.detached?.delete(host);
    const group = state.watched?.get(host);
    if (!group) return;
    state.watched.delete(host);
    group.observer?.unobserve(host);
    group.hosts.delete(host);
    if (group.root !== state && !state.roots.has(host)) state.rootGate?.unobserve(host);
    if (!group.hosts.size) {
      state.roots.delete(group.root);
      if (group.root !== state) {
        const watchedRoot = state.watched.get(group.root);
        if (!watchedRoot || watchedRoot.root === state) state.rootGate?.unobserve(group.root);
        updateVisibleRootGate(state);
        if (!state.watched.has(group.root)) state.sizes?.unobserve(group.root);
      }
    }
    if (!state.roots.has(host)) state.sizes?.unobserve(host);
    if (!state.watched.size) {
      // Keep watching insertions if the page could put back a deferred fragment it removed.
      if (!state.detached) state.changes.disconnect();
      else if (!VISIBLE_SCROLL_MARGIN) state.changes.observe(document, { childList: true, subtree: true });
      global.removeEventListener("resize", state.resize);
      if (state.stylesLoaded) {
        document.removeEventListener("load", state.stylesLoaded, true);
        for (const event of ["focusin", "focusout", "pointerover", "pointerout"])
          document.removeEventListener(event, state.interactionChanged, true);
        global.cancelAnimationFrame(state.interactionFrame);
        state.interactionFrame = 0;
      }
    }
  }
