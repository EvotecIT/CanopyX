
  // ---------- links part: deep links ----------
  // Loaded by the core (86-links.js) for a view with deepLink, which never runs these without it.
  // With deepLink on the view, the selected row is written to the URL fragment, and a fragment expands its row on load
  // and whenever it changes. By default the fragment is "cx.<view id>=<id path>" next to any other "&" parameters. A
  // host with a scheme of its own, such as "#record/42", supplies formatLink and parseLink and owns the whole fragment.
  Object.assign(TreeGrid.prototype, {
    deepLinkName() {
      return "cx." + encodeURIComponent(this.view.id);
    },

    hashParams() {
      return (global.location.hash || "").replace(/^#/, "").split("&").filter(Boolean);
    },

    /** The part of the current fragment that is this view's link: the whole fragment with a host scheme. */
    currentLink() {
      if (this.opts.parseLink) {
        return (global.location.hash || "").replace(/^#/, "");
      }
      const prefix = this.deepLinkName() + "=";
      const param = this.hashParams().find((p) => p.startsWith(prefix));
      return param ? param.slice(prefix.length) : null;
    },

    /**
     * Expands and selects the row the fragment names. A fragment this grid wrote or already opened is left alone,
     * and a newer fragment cancels the one that is still being opened.
     */
    openDeepLink() {
      const link = this.view.deepLink ? this.currentLink() : null;
      if (link !== this.link && this.linkOpening) this.linkOpening.abort();
      if (link == null || link === this.link) {
        if (link == null) this.link = null;
        // The same fragment may still be opening; whoever asks again waits for it.
        return link != null && this.linkTask && this.linkTask.link === link ? this.linkTask.promise : Promise.resolve();
      }
      this.link = link;
      if (this.linkOpening) this.linkOpening.abort();
      const current = this.linkOpening = new AbortController();
      const promise = this.openLink(link, current);
      this.linkTask = { link, promise };
      promise.then(() => {
        if (this.linkTask && this.linkTask.promise === promise) this.linkTask = null;
      });
      return promise;
    },

    /** Opens the row of one fragment; never rejects, a failure is announced. */
    async openLink(link, current) {
      const navigation = navigationScope(this, current.signal, true);
      const cancelled = navigation.cancelled;
      // The URL changes before its hashchange task runs; stale async lookups must already stop selecting.
      navigation.cancelled = () => cancelled() || this.currentLink() !== link;
      try {
        const ids = this.opts.parseLink ? await navigation.wait(this.opts.parseLink(link)) : link.split("/").filter(Boolean).map(decodeURIComponent);
        // A host's parseLink returns null for a fragment that does not name a row of this view.
        if (Array.isArray(ids) && ids.length && !navigation.cancelled() &&
            !await this.navigatePath(ids, { select: true, focus: false }, navigation) && !navigation.cancelled()) {
          this.link = null;
        }
      } catch (e) {
        if (!navigation.cancelled()) {
          // The same fragment can be tried again once whatever failed is back.
          this.link = null;
          this.announce(e && e.message ? e.message : String(e));
        }
      } finally {
        const cancelled = navigation.cancelled();
        navigation.dispose();
        if (this.linkOpening === current) {
          if (cancelled && this.link === link) this.link = null;
          this.linkOpening = null;
        }
        current.abort();
      }
    },

    /** Restored: the selection remembered from an earlier visit. It leaves an address that names another row for openDeepLink. */
    writeDeepLink(w, revision = this.selectionRevision, restored = false) {
      if (!this.view.deepLink) {
        return;
      }
      const named = restored && this.currentLink();
      const yields = link => named && new URL("#" + link, global.location.href).hash.slice(1) !== named;
      let hash;
      if (this.opts.formatLink) {
        // The host decides what a selection looks like in the URL; null leaves the URL as it is. With nothing
        // selected it gets an empty path and no node. A failing host callback must not break selection.
        let link = null;
        try {
          link = this.opts.formatLink(w ? this.pathOf(w) : [], w ? w.h : null);
        } catch (e) {
          if (global.console) global.console.error(e);
        }
        if (link == null || this.destroyed || revision !== this.selectionRevision) {
          return;
        }
        link = String(link).replace(/^#/, "");
        if (yields(link)) return;
        hash = "#" + link;
      } else {
        const prefix = this.deepLinkName() + "=";
        const params = this.hashParams().filter((p) => !p.startsWith(prefix));
        const link = w ? this.pathOf(w).map(encodeURIComponent).join("/") : "";
        if (yields(link)) return;
        if (w) params.push(prefix + link);
        hash = "#" + params.join("&");
      }
      try {
        // A bare "#fragment" resolves against the document's base URL, and a host page can carry a <base href> that
        // points somewhere else: the address would leave the page. The page's own address is the base here.
        global.history.replaceState(global.history.state, "", global.location.href.replace(/#.*$/, "") + hash);
      } catch (e) {
        global.location.hash = hash;
      }
      // Read back, because the browser may have encoded what was written.
      this.link = this.currentLink();
      this.locationEvent = null;
    }
  });
