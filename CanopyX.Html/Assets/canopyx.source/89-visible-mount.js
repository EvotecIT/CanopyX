
  // ---------- mounting near the visible area ----------
  // A data-cx-mount="visible" host mounts once it comes within half a viewport of what a reader can see. rootMargin widens only
  // the viewport, not the scroll containers between the host and the viewport (a drawer or dialog body, a scrolling panel).
  // scrollMargin widens each of them and the document's own scrolling, so it replaces rootMargin; the two together would double
  // the page's margin. A browser without scrollMargin watches the host against its nearest scrolling ancestor with half that
  // ancestor's height around it. This can preload a host while the ancestor itself is off screen. The core entry points
  // keep this state on the page so pending hosts survive a runtime upgrade.
  const VISIBLE_SCROLL_MARGIN = "scrollMargin" in (global.IntersectionObserver?.prototype || {});

  function visibleRoot(state, host) {
    if (!VISIBLE_SCROLL_MARGIN) for (let root = host.parentElement; root && root !== document.body; root = root.parentElement) {
      if (/^(auto|scroll|overlay)$/.test(getComputedStyle(root).overflowY)) return root;
    }
    return state;
  }

  function updateVisibleObserver(state, group) {
    const root = group.root === state ? null : group.root;
    const margin = Math.ceil((root ? root.clientHeight : global.innerHeight) / 2) + "px 0px";
    if (group.margin === margin) return;
    group.margin = margin;
    group.observer?.disconnect();
    const observer = group.observer = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting && target.isConnected && state.watched.get(target) === group && group.observer === observer) state.mount(target);
      }
    }, VISIBLE_SCROLL_MARGIN ? { scrollMargin: margin } : { root, rootMargin: margin });
    for (const host of group.hosts) observer.observe(host);
  }

  function refreshVisibleHosts(state, records) {
    const changed = new Set(), hosts = new Set();
    for (const record of records) {
      if (record.type === "attributes") changed.add(record.target);
      for (const node of record.removedNodes) if (node.nodeType === 1) changed.add(node);
    }
    for (const node of changed) {
      if (state.watched.has(node)) hosts.add(node);
      for (const host of node.querySelectorAll('[data-cx-mount="visible"]')) {
        if (state.watched.has(host)) hosts.add(host);
      }
    }
    for (const host of hosts) {
      if (!host.isConnected) unwatchVisible(state, host);
      else if (!VISIBLE_SCROLL_MARGIN) watchVisible(state, host);
    }
  }

  function watchVisible(state, host) {
    const root = visibleRoot(state, host);
    const watched = state.watched ||= new Map(), roots = state.roots ||= new WeakMap();
    if (watched.get(host)?.root === root) return;
    unwatchVisible(state, host);
    let group = roots.get(root);
    if (!group) {
      group = { root, hosts: new Set() };
      roots.set(root, group);
      updateVisibleObserver(state, group);
    }
    watched.set(host, group);
    group.hosts.add(host);
    group.observer.observe(host);
    if (watched.size === 1) {
      state.changes ||= new MutationObserver(records => refreshVisibleHosts(state, records));
      state.changes.observe(document, {
        childList: true, subtree: true,
        ...(VISIBLE_SCROLL_MARGIN ? {} : { attributeFilter: ["class", "style", "hidden", "open"] })
      });
      state.resize ||= () => {
        // Viewport changes can also change which fallback ancestors scroll through responsive styles.
        if (!VISIBLE_SCROLL_MARGIN) for (const pending of [...watched.keys()]) watchVisible(state, pending);
        const viewport = roots.get(state);
        if (viewport) updateVisibleObserver(state, viewport);
      };
      global.addEventListener("resize", state.resize);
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
    const group = state.watched?.get(host);
    if (!group) return;
    state.watched.delete(host);
    group.observer.unobserve(host);
    group.hosts.delete(host);
    if (!group.hosts.size) {
      state.roots.delete(group.root);
      if (!state.watched.has(group.root) && group.root !== state) state.sizes?.unobserve(group.root);
    }
    if (!state.roots.has(host)) state.sizes?.unobserve(host);
    if (!state.watched.size) {
      state.changes.disconnect();
      global.removeEventListener("resize", state.resize);
    }
  }
