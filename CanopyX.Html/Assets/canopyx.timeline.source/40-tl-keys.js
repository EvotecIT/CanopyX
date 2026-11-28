  // ---------- resource timeline: keys, clicks, selecting resources and units, and dragging across resources ----------
  // The lanes are an ARIA grid: a row per resource the tree shows and a gridcell per unit. Left and Right move by unit (past the
  // span they step to the next one), Up and Down by resource, Home and End to the span's first and last unit, Page Up and Down
  // by span. Enter goes to the first event in the unit, Left and Right then move between the lane's events, Escape returns.
  // Space or a click selects the unit of that resource and reports it as a link change. + and - zoom, 0 resets the zoom.
  Object.assign(DataGrid.prototype, {
    calKeyTimeline(event, target, eventElement) {
      const key = event.key, tree = this.tlTree, axis = this.tlAxis;
      const cell = eventElement ? eventElement.closest(".cx-tl-cell") : target.closest(".cx-tl-cell");
      if (!cell || !tree || !axis) return;
      // + (or =) and - zoom around the focused cell or event, 0 returns to the zoom step's own width (35-tl-zoom.js).
      if (!event.ctrlKey && !event.metaKey && !this.view.plan && (key === "+" || key === "=" || key === "-" || key === "0")) {
        event.preventDefault();
        const anchor = this.tlKeyAnchor(target);
        (key === "0" ? this.tlZoomReset(anchor) : this.tlZoomAt(key === "-" ? 1 / TL_KEY_ZOOM : TL_KEY_ZOOM, anchor, true)).catch(error => this.emit("error", { error }));
        return;
      }
      const unit = Number(cell.dataset.cxUnit), resource = cell.dataset.cxResource, rowIndex = tree.rows.findIndex(row => row.key === resource);
      const item = eventElement || target.closest(".cx-tl-more");
      if (item) {
        if (key === "Escape") { event.preventDefault(); this.tlFocusCell(rowIndex, unit); return; }
        if (key === "ArrowLeft" || key === "ArrowRight") {
          event.preventDefault();
          // Events and "+N more" buttons in time order: an event by its start, a button by its unit's.
          const at = element => element._calEvent ? element._calEvent.start : axis.units[Number(element.dataset.cxUnit)]?.start ?? 0;
          const list = [...this.tlLanes.get(resource)?.querySelectorAll(".cx-cal-ev,.cx-tl-more") || []].sort((a, b) => at(a) - at(b));
          const next = list[list.indexOf(item) + (key === "ArrowLeft" ? -1 : 1)];
          if (next) { item.tabIndex = -1; next.tabIndex = 0; next.focus(); }
        }
        return;
      }
      if (key === "ArrowLeft" || key === "ArrowRight") {
        event.preventDefault();
        const next = unit + (key === "ArrowLeft" ? -1 : 1);
        if (next < 0 || next >= axis.units.length) { this.calendarStep(next < 0 ? -1 : 1).then(() => this.tlFocusCell(rowIndex, next < 0 ? this.tlAxis.units.length - 1 : 0)); return; }
        this.tlFocusCell(rowIndex, next);
      } else if (key === "ArrowUp" || key === "ArrowDown") {
        event.preventDefault();
        let next = rowIndex + (key === "ArrowUp" ? -1 : 1);
        while (tree.rows[next]?.status) next += key === "ArrowUp" ? -1 : 1;
        if (next >= 0 && next < tree.rows.length) this.tlFocusCell(next, unit);
      } else if (key === "Home" || key === "End") { event.preventDefault(); this.tlFocusCell(rowIndex, key === "Home" ? 0 : axis.units.length - 1); }
      else if (key === "PageUp" || key === "PageDown") { event.preventDefault(); this.calendarStep(key === "PageUp" ? -1 : 1).then(() => this.tlFocusCell(rowIndex, unit)); }
      else if (key === " " || key === "Enter") {
        event.preventDefault();
        const inside = cell.querySelector(".cx-cal-ev,.cx-tl-more");
        if (key === "Enter" && inside) { cell.tabIndex = -1; inside.tabIndex = 0; inside.focus(); }
        else this.tlSelectUnit(axis.units[unit], resource);
      }
    },
    /** Focuses the cell of a row and unit, scrolling it into view first so its lane exists. */
    tlFocusCell(rowIndex, unitIndex) {
      const tree = this.tlTree, axis = this.tlAxis, main = this.tlMain, row = tree.rows[rowIndex], unit = axis.units[unitIndex];
      if (!row || !unit) return;
      if (!this.calInValid({ firstDay: unit.first, lastDay: unit.last })) return;
      const top = tree.tops[rowIndex], bottom = tree.tops[rowIndex + 1] ?? top + tree.rowH, head = this.tlHead.offsetHeight;
      if (top < main.scrollTop) main.scrollTop = top;
      else if (bottom > main.scrollTop + main.clientHeight - head) main.scrollTop = bottom - main.clientHeight + head;
      const scrolled = this.tlScrollX();
      if (unit.x < scrolled) this.tlScrollTo(unit.x);
      else if (unit.x + axis.width > scrolled + main.clientWidth) this.tlScrollTo(unit.x + axis.width - main.clientWidth);
      tree.grid.scrollTop = main.scrollTop;
      this.calFocus = { day: unit.first, minutes: null, event: null, resource: row.key, unit: unitIndex };
      this.tlPaintLanes();
      this.calRestoreFocus(true);
    },
    tlSelectUnit(unit, resource) {
      if (this.tlSolo) resource = null;
      if (this.calZoom === "hour") {
        const minutes = this.calZone.parts(unit.start).minutes;
        this.calSelectSlots(unit.first, minutes, minutes + 60, resource);
      } else this.calSelectDays(unit.first, unit.last, resource);
    },
    calTimelineClick(event) {
      const more = event.target.closest(".cx-tl-more");
      if (more) { this.tlOpenMore(more); return true; }
      const lane = event.target.closest(".cx-tl-lane");
      if (!lane?.dataset.cxResource || !this.tlAxis) return false;
      const box = this.tlCanvas.getBoundingClientRect(), x = this.calRtl ? box.right - event.clientX : event.clientX - box.left, axis = this.tlAxis;
      const index = Math.max(0, Math.min(axis.units.length - 1, Math.floor(x / axis.width)));
      const unit = axis.units[index];
      if (!this.calInValid({ firstDay: unit.first, lastDay: unit.last })) return false;
      this.calFocus = { day: axis.units[index].first, minutes: null, event: null, resource: lane.dataset.cxResource, unit: index };
      this.tlSelectUnit(axis.units[index], lane.dataset.cxResource);
      this.calRestoreFocus(true);
      return true;
    },

    /** The drop target under a pointer: the instant, as a day and minutes, and the resource of the row under it. */
    calTimelinePoint(x, y) {
      const axis = this.tlAxis, tree = this.tlTree, box = this.tlCanvas.getBoundingClientRect();
      if (!axis || !tree) return null;
      const time = axis.time(Math.max(0, Math.min(axis.total, this.calRtl ? box.right - x : x - box.left))), offset = y - box.top, tops = tree.tops;
      // A binary search over the row tops: a drag asks this every frame.
      let low = 0, high = tree.rows.length - 1;
      while (low < high) { const mid = (low + high + 1) >> 1; if (tops[mid] <= offset) low = mid; else high = mid - 1; }
      const index = low;
      // Without resources the rows are lanes of packed events: a point names its lane, never a resource.
      const row = tree.rows[index], resource = row && !row.status && !this.tlSolo && !this.tl.children.has(row.key) ? row.key : null;
      const parts = this.calZone.parts(time);
      return { day: parts.day, minutes: parts.minutes + (time % CAL_MINUTE) / CAL_MINUTE, resource, time, row: row?.key ?? null };
    },
    /** The snap of a timeline drag: the calendar's snap at hour zoom, an hour at day zoom, a day beyond. */
    tlSnap() { const snap = this.cal.editable?.snap ?? this.cal.slotMinutes; return this.calZoom === "hour" ? snap : this.calZoom === "day" ? Math.max(60, snap) : 1440; },
    calTimelineGhost(drag) {
      const proposal = drag.proposal, axis = this.tlAxis, lane = this.tlLanes?.get(this.tlSolo ? drag.event.tlRow ?? proposal.row : proposal.resource ?? drag.event.resource ?? drag.event.tlRow);
      const ghost = this.calGhost ||= h("div", "cx-cal-ghost");
      ghost.className = "cx-cal-ghost cx-tl-ghost" + (drag.problem ? " cx-cal-conflict" : "");
      ghost.setAttribute("aria-hidden", "true");
      const first = proposal.allDay ? Math.floor(proposal.start / CAL_DAY) : this.calZone.day(proposal.start), last = Math.max(proposal.start, proposal.end - 1);
      const label = (drag.drop ? drag.event.title + " · " : "") + this.calTimeText({ ...drag.event, start: proposal.start, end: proposal.end, sd: first, ed: proposal.allDay ? Math.floor(last / CAL_DAY) : this.calZone.day(last) });
      // A bar a few pixels wide at day zoom cannot hold its text: the time and any reason sit in a label beside it.
      const text = ghost.querySelector(".cx-tl-ghost-label") || ghost.appendChild(h("span", "cx-tl-ghost-label"));
      if (ghost.firstChild !== text) ghost.replaceChildren(text);
      setText(text, drag.problem ? label + " · " + drag.problem : label); ghost.title = text.textContent;
      if (!lane) { ghost.remove(); return; }
      const span = this.calDisplaySpan(proposal), x1 = axis.x(span.start), x2 = Math.max(x1 + 3, axis.x(span.end));
      ghost.style.insetInlineStart = x1 + "px"; ghost.style.width = (x2 - x1) + "px";
      if (ghost.parentNode !== lane) lane.appendChild(ghost);
    }
  });
