  // The marked parts (counts by default, or a page range) are bold in the text colour; the rest of the label stays muted.
  function gridCountLabel(element,label,values,marks=/(\{count\}|\{selected\})/){
    element.replaceChildren(...label.split(marks).map((part,index)=>{
      if(index%2===0)return document.createTextNode(fill(part,values));
      const bold=h("b");setText(bold,fill(part,values));return bold;
    }));
  }
  // ---------- search input and the accepted query's visible conditions ----------
  DEFAULT_LABELS = Object.freeze(Object.assign({}, DEFAULT_LABELS, {
    gridRegexSearch: "Search pattern",
    gridResultCount: "{count} of {total} rows", gridClearQuery: "Clear search and filters",
    gridRemoveSearch: "Clear search: {search}", gridGroupedFilters: "Grouped filters ({count} conditions)",
    gridRemoveGroup: "Clear grouped filters", gridRemoveCondition: "Remove condition: {condition}"
  }));

  Object.assign(DataGrid.prototype, {
    buildGridSearch() {
      const search = h("div", "cx-search"), input = this.searchInput = h("input", "cx-search-input"), signal = this.lifetime.signal;
      input.type = "search"; input.placeholder = this.labels.searchPlaceholder; input.setAttribute("aria-label", this.labels.searchPlaceholder);
      const update = () => {
        clearTimeout(this.searchTimer); this.searchTimer = null;
        if (this.destroyed || this.searchComposing) return;
        if (this.queryForChange().search === input.value) { input.setCustomValidity(""); return; }
        this.setQuery(gridQueryStart(this.queryForChange(), { search: input.value })).then(() => input.setCustomValidity(""))
          .catch(error => { if (!this.destroyed && this.queryForChange().searchMode === "regex") { input.setCustomValidity(error.message); input.reportValidity(); } });
      };
      GRID_REPORTING.search?.(this, update);
      const schedule = () => {
        clearTimeout(this.searchTimer); this.searchTimer = null;
        if (this.searchComposing) return;
        if (this.searchDelayMs === 0) update(); else this.searchTimer = setTimeout(update, this.searchDelayMs);
      };
      input.addEventListener("compositionstart", () => { this.searchComposing = true; clearTimeout(this.searchTimer); this.searchTimer = null; }, { signal });
      input.addEventListener("compositionend", () => { this.searchComposing = false; schedule(); }, { signal });
      input.addEventListener("input", event => { if (!event.isComposing) schedule(); }, { signal });
      input.addEventListener("keydown", event => {
        if (event.key === "Enter" && !this.searchComposing && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); update(); }
      }, { signal });
      const shortcut = h("kbd"); setText(shortcut, "/"); search.append(gridIcon("search"), input, shortcut); this.toolbar.appendChild(search);
      this.host.addEventListener("keydown", event => {
        if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.target.closest("input,textarea,select,[contenteditable]")) {
          if (this.focusGridSearch()) event.preventDefault();
        }
      }, { signal });
    },

    buildQuerySummary() {
      this.querySummary = h("div", "cx-grid-query-summary");
      this.resultCount = h("span", "cx-grid-result-count"); this.resultCount.setAttribute("role", "status");
      this.queryChips = h("div", "cx-grid-query-chips");
      this.querySummary.append(this.resultCount, this.queryChips); this.querySummary.hidden = true;
      // Without the count control the line keeps its query chips; the detached count still updates harmlessly.
      if (this.tools.count === false) this.resultCount.remove();
    },

    conditionCaption(filter) {
      const column = this.columns.find(item => item.id === filter.column), name = GRID_FILTER_LABELS[filter.operator] || filter.operator;
      // Labels stand in for whole values only; part of a value, as "contains" takes, isn't a category.
      const labels = /^(eq|ne|in|notIn)$/.test(filter.operator) && column.valueLabels || {};
      return this.filterCaption?.(filter) || column.title + " " + (this.labels[name] || name) +
        (filter.values.length ? " " + filter.values.map(value => typeof value === "string" && Object.hasOwn(labels, value) ? labels[value] : value).join(", ") : "");
    },

    syncQuerySummary() {
      if (!this.acceptedQuery || !this.querySummary) return;
      // A query flow passes the summary focus it saw before its notice could hide the focused control.
      const saved = this.querySummaryFocus; this.querySummaryFocus = null;
      const query = this.acceptedQuery, active = document.activeElement, inside = this.queryChips.contains(active);
      const focused = inside || saved != null, key = inside ? active.getAttribute("data-cx-condition") : saved;
      const numbers = numberFormat(this.lang);
      this.querySummary.hidden = !query.search && !gridFilterCount(query) && !this.activeViewPreset?.scope?.length;
      this.syncGridChrome();
      const total = this.resultTotal();
      gridCountLabel(this.resultCount, this.snapshot.matched === null ? this.labels.gridUnknownCount : total === null ?
        this.labels.gridMatchedCount : this.view.noun ? this.labels.gridResultNoun : this.labels.gridResultCount, { count: numbers.format(this.snapshot.matched), total: numbers.format(total), noun: this.view.noun || this.labels.gridRows });
      this.queryChips.textContent = "";
      this.renderViewScope?.();
      const apply = patch => {
        this.setQuery(gridQueryStart(this.queryForChange(true), patch)).catch(() => {});
      };
      const chip = (text, label, id, run) => {
        const button = gridButton("", () => { button.focus({ preventScroll: true }); run(); }); button.classList.add("cx-grid-chip");
        filterChipContent(button, text);
        button.title = text;
        button.setAttribute("aria-label", label); button.setAttribute("data-cx-condition", id); this.queryChips.appendChild(button);
      };
      if (query.search) chip(query.search, fill(this.labels.gridRemoveSearch, { search: query.search }), "search", () => {
        if (this.searchInput) this.searchInput.value = ""; apply({ search: "" });
      });
      query.filters.forEach((filter, index) => {
        const condition = this.conditionCaption(filter);
        chip(condition, fill(this.labels.gridRemoveCondition, { condition }), "filter-" + index, () => {
          const filters = this.queryForChange().filters.slice(), at = filters.findIndex(item => JSON.stringify(item) === JSON.stringify(filter));
          if (at >= 0) { filters.splice(at, 1); apply({ filters }); }
        });
      });
      if (query.filterGroup) {
        const count = group => group.filters.length + group.groups.reduce((total, child) => total + count(child), 0);
        chip(fill(this.labels.gridGroupedFilters, { count: numbers.format(count(query.filterGroup)) }), this.labels.gridRemoveGroup, "group", () => {
          if (JSON.stringify(this.queryForChange().filterGroup) === JSON.stringify(query.filterGroup)) apply({ filterGroup: undefined });
        });
      }
      (query.tupleFilters || []).forEach((tuple, index) => {
        const condition = tuple.columns.map(field => this.columns.find(column => column.id === field.column).title).join(", ") +
          (tuple.exclude ? " ∉ " : " ∈ ") + JSON.stringify(tuple.values);
        chip(condition, fill(this.labels.gridRemoveCondition, { condition }), "tuple-" + index, () => {
          const tuples = (this.queryForChange().tupleFilters || []).slice(), at = tuples.findIndex(item => JSON.stringify(item) === JSON.stringify(tuple));
          if (at >= 0) { tuples.splice(at, 1); apply({ tupleFilters: tuples }); }
        });
      });
      if (query.search || query.filters.length || query.filterGroup || query.tupleFilters?.length) {
        const clear = gridButton(this.labels.gridClearAll, () => {
          clear.focus({ preventScroll: true });
          if (this.searchInput) this.searchInput.value = ""; apply({ search: "", filters: [], filterGroup: undefined, tupleFilters: undefined });
        });
        clear.classList.add("cx-link"); clear.setAttribute("aria-label", this.labels.gridClearAll + ", " + this.labels.gridClearQuery);
        clear.setAttribute("data-cx-condition", "clear"); clear.hidden = !!this.gridNoMatchesShown; this.queryChips.appendChild(clear);
      }
      if (focused) {
        const shown = [...this.queryChips.children].filter(button => !button.hidden);
        const target = shown.find(button => button.getAttribute("data-cx-condition") === key);
        const fallback = target || shown[shown.length - 1];
        if (fallback) fallback.focus({ preventScroll: true });
        else if (!this.focusGridSearch()) this.grid.focus({ preventScroll: true });
      }
      // Header menus are rebuilt before this summary changes the header's position. Anchor to its final layout.
      this.gridPopover?.position();
    }
  });
