  // ---------- resource timeline: "+N more" in a lane deeper than timeline.stack ----------
  // With timeline.stack, a lane that needs more sub-rows shows one fewer of events and puts a "+N more" button in its last sub-row
  // in each unit that hidden events cover. The button opens the calendar's list of the resource's events in that unit, as "+N more"
  // does in the month. Buttons share the lane's keyboard order with its events: Enter from the cell reaches the first event or
  // button, Left and Right move between them, Enter or Space opens the list and Escape returns to the cell.
  Object.assign(DataGrid.prototype, {
    tlPaintMore(id, name, hidden, cells, top, height) {
      if (!cells.length) return;
      const axis = this.tlAxis, counts = new Map(), first = Number(cells[0].dataset.cxUnit), last = Number(cells[cells.length - 1].dataset.cxUnit);
      for (const event of hidden) {
        const stop = Math.max(event.tlEnd, event.tlStart + 1);
        if (stop <= axis.from || event.tlStart >= axis.to) continue;
        const start = Math.max(event.tlStart, axis.from), end = Math.min(stop, axis.to) - 1;
        for (let unit = Math.max(first, axis.unitOf(start)), to = Math.min(last, axis.unitOf(end)); unit <= to; unit++) counts.set(unit, (counts.get(unit) || 0) + 1);
      }
      const format = numberFormat(this.lang);
      for (const [unit, count] of counts) {
        const cell = cells[unit - first], button = h("button", "cx-tl-more"), number = format.format(count);
        if (!cell) continue;
        button.type = "button"; button.tabIndex = -1; button.dataset.cxUnit = String(unit); button.dataset.cxResource = id;
        setText(button, fill(this.calLabels.calendarMore, { count: number }));
        button.setAttribute("aria-label", calCount(this, this.calLabels.calendarLaneMore, count, { resource: name, date: this.tlUnitLabel(axis.units[unit]) }));
        button.title = button.getAttribute("aria-label");
        button.style.top = top + "px"; button.style.height = height + "px";
        cell.appendChild(button);
      }
    },
    /** Opens the list of a resource's events in the unit of a "+N more" button. */
    tlOpenMore(button) {
      const axis = this.tlAxis, unit = axis?.units[Number(button.dataset.cxUnit)], resource = button.dataset.cxResource;
      if (!unit || !this.tlIndex) return;
      const events = (this.tlIndex.byResource.get(resource) || []).filter(event => event.tlStart < unit.end && Math.max(event.tlEnd, event.tlStart + 1) > unit.start);
      this.calOpenMore(unit.first, events, button);
      const title = this.calMore?.querySelector(".cx-cal-more-h");
      if (title) setText(title, fill(this.calLabels.calendarLaneEvents, { resource: this.calResourceName(resource), date: this.tlUnitLabel(unit) }));
    }
  });
