  // ---------- responsive child rows: "+N" lists the hidden fields under the record ----------
  // With reporting.responsiveDetails "inline", a record's "+N" control toggles a detail row that lists the fields the width
  // hid, as label and value pairs painted by the columns' own presenters, tones and links. The child row is an ordinary
  // detail row: measured in the projection's offsets, kept while it scrolls out of the rendered window, entered with Enter
  // and left with Escape. Every child row collapses when all columns fit again; a changed set of hidden fields repaints them.
  const FIELDS_HIDDEN = DataGrid.prototype.paintHiddenFields, FIELDS_RENDER = DataGrid.prototype.render,
    FIELDS_FILL = DataGrid.prototype.fillDetail, FIELDS_PAINT = DataGrid.prototype.paintDetailRow, FIELDS_DISPOSE = DataGrid.prototype.disposeDetail;
  Object.assign(DataGrid.prototype, {
    // A view with its own detail rows keeps "+N" on the record drawer.
    inlineFields() { return this.view.reporting?.responsiveDetails === "inline" && !this.detailEnabled(); },
    offersDetailRow(record) { return this.hasDetail(record) || this.inlineFields() && this.inlineFieldColumns(record).length > 0; },
    // The fields "+N" counts: the hidden ones, in column order, without those the phone record line already shows.
    inlineFieldColumns(record) {
      return this.layoutMode === "cards" ? [] : this.hiddenDisclosureColumns(this.phone ? this.phoneLineColumns(record) : []);
    },
    // "+N" keeps its place in cell navigation; in inline mode it toggles the child row and tells whether it is open.
    paintHiddenFields(slot, row, column, index) {
      FIELDS_HIDDEN.call(this, slot, row, column, index);
      const button = slot.hiddenFields;
      if (!button || !this.inlineFields()) return;
      if (!button.cxInline) {
        button.cxInline = true;
        button.onclick = event => {
          event.stopPropagation(); button.focus({ preventScroll: true });
          Promise.resolve().then(() => this.toggleHiddenFields(button.dataset.cxRecord, button)).catch(error => this.emit("error", { error }));
        };
      }
      button.setAttribute("aria-expanded", String(this.isDetailExpanded(row.id)));
    },
    // The control that toggled keeps focus, also after its row repaints.
    toggleHiddenFields(id, button) {
      const held = document.activeElement === button, ready = this.toggleDetail(id);
      if (held) {
        const record = [...this.rendered.keys()].find(row => row.key === id && !row.status);
        (this.rendered.get(record)?._cells?.find(slot => slot.hiddenFields)?.hiddenFields || button).focus({ preventScroll: true });
      }
      return ready;
    },
    fillDetail(entry, id, record) {
      if (!this.inlineFields()) return FIELDS_FILL.call(this, entry, id, record);
      entry.body.classList.add("cx-detail-fields");
      entry.body.addEventListener("click", event => {
        const link = event.target.closest("a.p-link"), column = link?.closest(".cx-detail-field-value")?.dataset.cxColumn;
        if (column && entry.record) gridFollowLink(this, event, entry.record, link, column);
      }, { signal: entry.events.signal });
      entry.body.addEventListener("keydown", event => {
        if (event.key !== "Tab" || event.defaultPrevented) return;
        const controls = [...entry.body.querySelectorAll(DETAIL_FOCUSABLE)].filter(control => control.getClientRects().length);
        const next = controls[controls.indexOf(event.target) + (event.shiftKey ? -1 : 1)];
        if (!next) return;
        event.preventDefault();
        next.focus({ preventScroll: true });
        this.revealInRow(entry.body.parentElement, next);
      }, { signal: entry.events.signal });
      return Promise.resolve();
    },
    paintDetailRow(element, row) {
      FIELDS_PAINT.call(this, element, row);
      const record = this.rowCache.get(row.ordinal);
      if (!this.inlineFields() || !element._detail || !record || record.status) return;
      const entry = element._detail;
      this.paintInlineFields(entry, record.h);
      element._cells[0].childSlots = entry.fieldSlots;
    },
    // One dt/dd pair per hidden field; the slots repaint in place and are rebuilt when the hidden fields change.
    paintInlineFields(entry, record) {
      const columns = this.inlineFieldColumns(record), shape = columns.map(column => column.id).join("\n");
      const primary = this.cols?.[0];
      const label = fill(this.labels.gridHiddenFieldsOf, { record: primary && cellText(record.cells[primary.id], primary, this.fmt) || record.id });
      if (entry.body.getAttribute("aria-label") !== label) entry.body.setAttribute("aria-label", label);
      entry.record = record;
      if (entry.fieldShape !== shape) {
        entry.fieldSlots?.forEach(disposeHostSlot);
        const list = h("dl", "cx-detail-fields-list");
        entry.fieldShape = shape; entry.fieldSlots = [];
        for (const column of columns) {
          const item = h("div", "cx-detail-field"), term = h("dt", "cx-detail-field-title"), base = "cx-detail-field-value" + (column.monospace ? " cx-mono" : "");
          const value = h("dd", base), content = value.appendChild(h("span", "cx-content")), textSpan = content.appendChild(h("span", "cx-text"));
          value.dataset.cxColumn = column.id;
          setText(term, column.title); item.append(term, value); list.appendChild(item);
          entry.fieldSlots.push({ cell: value, content, base, cls: null, title: null, badges: [], mode: "default", textSpan, text: textSpan.appendChild(document.createTextNode("")) });
        }
        entry.body.replaceChildren(list);
      }
      let pendingLink;
      columns.forEach((column, index) => {
        const slot = entry.fieldSlots[index];
        this.paintSlot(slot, record, column, this.columns.indexOf(column), { level: 0, expanded: false });
        if (!column.render || column.hostRenderer !== false && slot.mode === "default")
          pendingLink = gridCellLink(this, slot, column, record.cells) || pendingLink;
        for (const link of slot.cell.querySelectorAll("a.p-link")) link.tabIndex = -1;
        const missing = !column.render && slot.mode === "default" && !slot.text.data;
        if (missing) slot.text.data = "—";
        slot.cell.classList.toggle("p-missing", missing);
      });
      if (pendingLink && pendingLink !== entry.pendingLink) {
        entry.pendingLink = pendingLink;
        entry.ready = pendingLink.then(() => {
          if (entry.body.isConnected && !this.destroyed) this.render();
        });
      }
    },
    disposeDetail(id) {
      this.detailBodies?.get(id)?.fieldSlots?.forEach(disposeHostSlot);
      return FIELDS_DISPOSE.call(this, id);
    },
    render() {
      let refocus = false;
      if (this.rowsAttached && this.detailRecords.size && this.inlineFields() && this.hasGridSize()) {
        const comparePhone = this.layoutMode !== "cards" && this.phone && this.view.compare;
        const columns = comparePhone ? this.hiddenDisclosureColumns([]) : this.inlineFieldColumns();
        const shape = this.phone + ":" + columns.map(column => column.id).join("\n");
        if (!columns.length) refocus = this.collapseInlineFields([...this.detailRecords.values()]);
        else {
          if (shape !== this.inlineFieldShape) this.version++;
          if (comparePhone) {
            const empty = [...this.detailRecords.values()].filter(item => {
              const row = this.rowCache.get(item.ordinal);
              return row?.key === item.detailOf && !this.inlineFieldColumns(row.h).length;
            });
            if (empty.length) refocus = this.collapseInlineFields(empty);
          }
        }
        this.inlineFieldShape = shape;
      }
      const measured = FIELDS_RENDER.call(this);
      if (refocus) this.rendered.get(this.focused)?.focus({ preventScroll: true });
      return measured;
    },
    // A child row closes when its record no longer has hidden fields to disclose.
    collapseInlineFields(items) {
      const focused = items.includes(this.focused) ? this.focused : null;
      const refocus = !!focused && this.canvas.contains(document.activeElement);
      if (focused) this.focused = this.rowCache.get(focused.ordinal) || null;
      for (const { detailOf, ordinal } of items) {
        this.detailRecords.delete(detailOf); this.detailByOrdinal.delete(ordinal); this.disposeDetail(detailOf);
      }
      this.syncDetailOrdinals();
      for (const { detailOf } of items) this.emit("detail", { id: detailOf, expanded: false });
      return refocus;
    }
  });
