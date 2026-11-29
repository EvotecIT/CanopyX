
  // ---------- mounting near the visible area ----------
  // A data-cx-mount="visible" host mounts once it comes within half a viewport of what a reader can see. rootMargin widens only
  // the viewport, not the scroll containers between the host and the viewport (a drawer or dialog body, a scrolling panel).
  // scrollMargin widens each of them and the document's own scrolling, so it replaces rootMargin; the two together would double
  // the page's margin. A browser without scrollMargin watches the host against its nearest scrolling ancestor with half that
  // ancestor's height around it: such a host can mount while the ancestor itself is off screen, but never stays unmounted once a
  // reader can see it. Each state ({ mount } and its observers) belongs to one entry point's automatic mount.
  const VISIBLE_SCROLL_MARGIN = "scrollMargin" in (global.IntersectionObserver?.prototype || {});
  function watchVisible(state, host) {
    let root = host.parentElement;
    while (!VISIBLE_SCROLL_MARGIN && root && root !== document.body && !/auto|scroll|overlay/.test(getComputedStyle(root).overflowY)) root = root.parentElement;
    // The viewport's observer is kept under the state itself.
    if (VISIBLE_SCROLL_MARGIN || !root || root === document.body) root = state;
    const roots = state.roots ||= new WeakMap(), margin = Math.ceil(global.innerHeight / 2) + "px 0px";
    if (!roots.has(root)) roots.set(root, new IntersectionObserver(entries => entries.forEach(entry => entry.isIntersecting && state.mount(entry.target)),
      root !== state ? { root, rootMargin: "50% 0px" } : VISIBLE_SCROLL_MARGIN ? { scrollMargin: margin } : { rootMargin: margin }));
    // Without scrollMargin the scrolling ancestor is picked again whenever the host is laid out anew (a drawer that opens and gets
    // its stylesheet, a panel that is shown), since the one picked while it was hidden may not scroll.
    const watched = state.watched ||= new WeakMap(), previous = watched.get(host), watcher = roots.get(root);
    if (previous === watcher) return;
    previous?.unobserve(host);
    watched.set(host, watcher);
    watcher.observe(host);
    if (!VISIBLE_SCROLL_MARGIN && !previous) (state.sizes ||= new ResizeObserver(entries => entries.forEach(entry => watched.has(entry.target) && watchVisible(state, entry.target)))).observe(host);
  }
  function unwatchVisible(state, host) {
    state.watched?.get(host)?.unobserve(host);
    state.watched?.delete(host);
    state.sizes?.unobserve(host);
  }
