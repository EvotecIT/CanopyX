  // ---------- groups on paper: the lines of the print copy (87-grid-print-copy.js) ----------
  // Paper shows the groups as the screen does, all of them open because paper can't be expanded: a heading with the group's value,
  // record count and aggregates, its records, a fixed grouping's footer rows and the grand total. Records count towards the print
  // limit; a hosted grid prints the records it has loaded under the headings of all groups.
  Object.assign(DataGrid.prototype, {
    printLines(columns, max) {
      const summary = this.summary, reporting = this.view.reporting, levels = this.groupLevels || [];
      if (!summary) return null;
      const query = this.resultQuery(this.acceptedQuery), { headerTemplate, footerTemplate } = reporting.grouping || {};
      const rows = this.view.source.kind === "inline" && !this.opts.source && query.groupBy?.length ? GRID_ROWS.order(this.view, query) : this.printRows(Infinity).rows;
      const aggregates = column => (reporting.aggregates || []).filter(item => item.column === column.id);
      const totals = (column, values) => { const own = aggregates(column); return own.length ? reportingAggregateParts(this, column, own, values).text : ""; };
      // Aggregates of columns that do not print follow the first cell, so none is lost.
      const texts = (label, values, cells = {}) => {
        const line = columns.map(column => values && totals(column, values) || (Object.hasOwn(cells, column.id) ? cellText(cells[column.id], column, this.fmt) : ""));
        const others = values ? this.columns.filter(column => !columns.includes(column)).map(column => { const text = totals(column, values); return text && column.title + " " + text; }) : [];
        line[0] = [label, line[0], ...others].filter(Boolean).join(" · ");
        return line;
      };
      const lines = [], number = numberFormat(this.lang); let shown = 0, cut = false, missing = false;
      const walk = (groups, level) => {
        for (const group of groups) {
          if (cut) return;
          const { column: id, bucket } = levels[level], column = this.columns.find(item => item.id === id), count = number.format(group.count);
          const value = group.value === null ? this.labels.gridGroupMissing : bucket ? GRID_BUCKETS.label(bucket, group.value, this.lang) : cellText(group.value, column, this.fmt);
          const counted = (reporting.aggregates || []).some(item => item.operation === "count" && group.aggregates[item.id] === group.count);
          const name = headerTemplate ? fill(headerTemplate, { column: column.title, value, count }) : (levels.length > 1 ? column.title + " " : "") + value + (counted ? "" : " (" + count + ")");
          lines.push({ group: texts(name, footerTemplate ? null : group.aggregates, group.cells), level });
          if (group.groups) walk(group.groups, level + 1); else records(group.offset, group.offset + group.count);
          if (footerTemplate && !cut) lines.push({ group: texts(fill(footerTemplate, { column: column.title, value, count }), group.aggregates), level });
        }
      };
      const records = (from, to) => {
        for (let at = from; at < to; at++) {
          const row = rows[at] ?? this.rowCache.get(at)?.h;
          if (!row) { missing = true; return; }
          if (shown === max) { cut = true; return; }
          lines.push(row); shown++;
        }
      };
      if (levels.length) walk(summary.groups, 0); else records(0, summary.matched);
      if (reporting.aggregates?.length) lines.push({ group: texts(this.labels.gridSummary, summary.aggregates), total: true });
      return { lines, shown, total: cut || missing ? summary.matched : shown };
    }
  });
