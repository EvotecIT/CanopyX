
  // ---------- mounting near the visible area ----------
  // A data-cx-mount="visible" host mounts once it comes within half a viewport of what a reader can see. rootMargin widens only
  // the viewport, not the scroll containers between the host and the viewport (a drawer or dialog body, a scrolling panel).
  // scrollMargin widens each of them and the document's own scrolling, so it replaces rootMargin; the two together would double
  // the page's margin. A browser without scrollMargin watches the host against its nearest scrolling ancestor with half that
  // ancestor's height around it, once that ancestor comes near the viewport. The core entry points keep this state
  // on the page so pending hosts survive a runtime upgrade.
  const VISIBLE_SCROLL_MARGIN = "scrollMargin" in (global.IntersectionObserver?.prototype || {});
  const DEFERRED_HOST = '[data-canopyx-host][data-cx-mount="visible"]:not([data-canopyx-mounted])';

  /** The closest ancestor that scrolls vertically, or null when the element scrolls with the page. */
  function scrollRoot(host, styles) {
    const up = element => element.parentElement || element.getRootNode().host;
    for (let root = up(host); root && root !== document.documentElement; root = up(root)) {
      let style = styles?.get(root);
      if (!style) {
        style = getComputedStyle(root);
        styles?.set(root, style);
      }
      if (style.display === "contents" || !/^(auto|scroll|overlay)$/.test(style.overflowY)) continue;
      // When body overflow propagates to the viewport, the implicit root already covers it.
      if (root === document.body && (root === document.scrollingElement || getComputedStyle(document.documentElement).overflowY === "visible")) break;
      return root;
    }
    return null;
  }

  const visibleRoot = (state, host, styles) => !VISIBLE_SCROLL_MARGIN && scrollRoot(host, styles) || state;

  const visibleMargin = height => Math.ceil(height / 2) + "px 0px";

  // A tab that opens over several waiting views would build them all in one long task. The first builds at once and the others
  // follow one per task, so the page paints and answers input between them. A queued view remembers which observers see it (its
  // group's, the root gate) and keeps waiting once none of them does. One that moves to another group starts over.
  function mountInTurn(state, host, observer) {
    const queue = state.queue ||= new Map();
    if (!queue.has(host)) queue.set(host, new Set());
    queue.get(host).add(observer);
    if (state.turn) return;
    const next = () => {
      state.turn = 0;
      for (const waiting of queue.keys()) {
        // Hidden since it was queued: the observers report that with the next frame and take it out, unless it shows again first.
        if (waiting.isConnected && waiting.checkVisibility?.() === false) continue;
        queue.delete(waiting);
        if (!waiting.isConnected || !state.watched.has(waiting) || !waiting.matches(DEFERRED_HOST)) continue;
        // The turn lasts until the next task, also for views the observer reports after this one, and a failing view keeps it moving.
        state.turn = setTimeout(next);
        state.mount(waiting);
        return;
      }
      if (queue.size) state.turn = global.requestAnimationFrame(next);
    };
    next();
  }

  function leaveTurn(state, host, observer) {
    const seen = state.queue?.get(host);
    if (seen?.delete(observer) && !seen.size) state.queue.delete(host);
  }

  function updateVisibleObserver(state, group) {
    const root = group.root === state ? null : group.root;
    if (root && !group.near) return;
    const margin = visibleMargin(root ? root.clientHeight : global.innerHeight);
    if (group.observer && group.margin === margin) return;
    group.margin = margin;
    // What the replaced observer saw no longer counts: the new one reports every host again.
    stopVisibleObserver(state, group);
    const observer = group.observer = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (group.observer !== observer || state.watched.get(target) !== group) continue;
        if (!isIntersecting) leaveTurn(state, target, group);
        else if (target.isConnected) mountInTurn(state, target, group);
      }
    }, VISIBLE_SCROLL_MARGIN ? { scrollMargin: margin } : { root, rootMargin: margin });
    for (const host of group.hosts) observer.observe(host);
  }

  function stopVisibleObserver(state, group) {
    for (const host of group.hosts) leaveTurn(state, host, group);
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
    for (const host of [...state.queue?.keys() || []]) leaveTurn(state, host, state);
    const gate = state.rootGate = new IntersectionObserver(entries => {
      if (state.rootGate !== gate) return;
      for (const { target, isIntersecting } of entries) {
        // A positioned fragment can escape the panel's containing block. The viewport still sees it directly.
        const watched = state.watched.get(target);
        if (watched && watched.root !== state) {
          if (!isIntersecting) leaveTurn(state, target, state);
          else if (target.isConnected) mountInTurn(state, target, state);
        }
        const group = state.roots.get(target);
        if (!group || group.near === isIntersecting) continue;
        group.near = isIntersecting;
        if (isIntersecting) updateVisibleObserver(state, group);
        else stopVisibleObserver(state, group);
      }
    }, { rootMargin: margin });
    for (const [root, group] of state.roots) if (root !== state) {
      group.near = false;
      stopVisibleObserver(state, group);
      gate.observe(root);
      for (const host of group.hosts) gate.observe(host);
    }
  }

  function refreshVisibleHosts(state, records) {
    const changed = new Set(), hosts = new Set();
    const watching = state.watched.size > 0;
    for (const record of records) {
      if (watching) for (const node of record.removedNodes) if (node.nodeType === 1) changed.add(node);
      if (state.detachedCount) for (const node of record.addedNodes) if (node.nodeType === 1) changed.add(node);
    }
    for (const node of changed) {
      if (state.watched.has(node) || state.detached?.has(node)) hosts.add(node);
      for (const host of node.querySelectorAll(DEFERRED_HOST)) {
        if (state.watched.has(host) || state.detached?.has(host)) hosts.add(host);
      }
    }
    for (const host of hosts) {
      if (!host.matches(DEFERRED_HOST)) unwatchVisible(state, host);
      else if (!host.isConnected && state.watched.has(host)) unwatchVisible(state, host, true);
      else if (host.isConnected && (state.detached?.has(host) || !VISIBLE_SCROLL_MARGIN)) watchVisible(state, host);
    }
    // A selector can change overflow in another subtree. Coalesce those layout reads with interaction updates.
    if (!VISIBLE_SCROLL_MARGIN && state.watched.size) state.scheduleRefresh();
  }

  function releaseDetachedHost(state) {
    state.detachedCount--;
    if (!state.detachedCount && !state.watched.size) state.changes.disconnect();
  }

  function rememberDetachedHost(state, host) {
    // Keep observation of insertions while a host can return, without retaining the detached host itself.
    (state.detached ||= new WeakSet()).add(host);
    state.detachedCount = (state.detachedCount || 0) + 1;
    if (global.FinalizationRegistry) {
      (state.detachFinalizer ||= new FinalizationRegistry(() => releaseDetachedHost(state))).register(host, undefined, host);
    }
  }

  function watchVisible(state, host, styles) {
    const root = visibleRoot(state, host, styles);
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
      state.changes.observe(document, { childList: true, subtree: true, attributes: !VISIBLE_SCROLL_MARGIN });
      state.resize ||= () => {
        // Viewport changes can also change which fallback ancestors scroll through responsive styles.
        if (!VISIBLE_SCROLL_MARGIN) {
          updateVisibleRootGate(state);
          const styles = new Map();
          for (const pending of [...watched.keys()]) watchVisible(state, pending, styles);
        }
        const viewport = roots.get(state);
        if (viewport) updateVisibleObserver(state, viewport);
      };
      global.addEventListener("resize", state.resize);
      if (!VISIBLE_SCROLL_MARGIN) {
        state.scheduleRefresh ||= () => {
          if (state.refreshFrame) return;
          state.refreshFrame = global.requestAnimationFrame(() => {
            state.refreshFrame = 0;
            state.resize();
          });
        };
        state.stylesLoaded ||= event => {
          if (event.target.matches?.('link[rel~="stylesheet"]')) state.scheduleRefresh();
        };
        document.addEventListener("load", state.stylesLoaded, true);
        for (const event of ["focusin", "focusout", "pointerover", "pointerout"])
          document.addEventListener(event, state.scheduleRefresh, true);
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

  function unwatchVisible(state, host, detaching = false) {
    if (detaching) rememberDetachedHost(state, host);
    else if (state.detached?.delete(host)) {
      state.detachFinalizer?.unregister(host);
      releaseDetachedHost(state);
    }
    const group = state.watched?.get(host);
    if (!group) return;
    state.watched.delete(host);
    state.queue?.delete(host);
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
      if (!state.detachedCount) state.changes.disconnect();
      else if (!VISIBLE_SCROLL_MARGIN) state.changes.observe(document, { childList: true, subtree: true });
      global.removeEventListener("resize", state.resize);
      if (state.stylesLoaded) {
        document.removeEventListener("load", state.stylesLoaded, true);
        for (const event of ["focusin", "focusout", "pointerover", "pointerout"])
          document.removeEventListener(event, state.scheduleRefresh, true);
        global.cancelAnimationFrame(state.refreshFrame);
        state.refreshFrame = 0;
      }
    }
  }

  // A view built while the page prints (a fragment mounted for printing, or a host mounting one) missed beforeprint, so it
  // reads PAGE.printing and draws its print copy as it is built. mount sets it too, for a host whose own handler runs before
  // this one. A server import has no window.
  global.addEventListener?.("beforeprint", () => { PAGE.printing = true; });
  global.addEventListener?.("afterprint", () => { PAGE.printing = false; });

  // Keep pending fragments and their print handler on the page across entry-point upgrades.
  function mountWhenVisible(host) {
    if (!PAGE.visible) {
      PAGE.visible = { mount: host => PAGE.mount(host) };
      // A flat grid draws its print copy without mounting (87-grid-print-copy.js); other views mount and draw theirs.
      global.addEventListener("beforeprint", () => document.querySelectorAll(DEFERRED_HOST).forEach(host => PAGE.printCopy?.(host) || PAGE.mount(host)));
    }
    watchVisible(PAGE.visible, host);
  }
