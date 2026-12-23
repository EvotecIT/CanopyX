  const compactDisclosure = grid => grid.view.reporting?.responsiveDisclosure === "compact";
  const disclosureTarget = () => global.matchMedia("(any-pointer: coarse)").matches ? 44 : 24;
  const gridDisclosureFields = grid => JSON.stringify([
    grid.hiddenViewColumns().map(column => column.id),
    grid.phone ? grid.phoneLineColumns().map(column => column.id) : []
  ]);

  // Phone records retain a contained primary value and a quiet line of up to two priority context fields.
  // The drawer chip counts only what that line does not show.
  DataGrid.prototype.hiddenViewColumns = function () {
    return this.columns.filter(column => !column.hidden && (column.responsiveHidden || column.fitHidden));
  };
  // Columns the host places on the card come first, the lead before the others; the rest follow by priority.
  const phonePlace = column => column.phoneCard === "lead" ? 0 : column.phoneCard === "shown" ? 1 : 2;
  DataGrid.prototype.phoneLineColumns = function () {
    if (this.host.clientWidth > 640 || (this.layoutMode || "fit") !== "fit") return [];
    const hidden = this.hiddenViewColumns().sort((a, b) => phonePlace(a) - phonePlace(b) || gridRank(a) - gridRank(b));
    const compact = this.columns.filter(column => !column.hidden && !column.responsiveHidden && !column.fitHidden).length <= 2;
    return hidden.filter(column => column.phoneCard || gridLevel(column) === 0 || compact).slice(0, 2);
  };
  DataGrid.prototype.hiddenDisclosureColumns = function (fields) {
    return this.phone || this.desktopHiddenFields ? this.hiddenViewColumns().filter(column => !fields.includes(column)) : [];
  };
  DataGrid.prototype.paintHiddenFields = function (slot, row, column) {
    if (this.phone && column.identity) slot.cell.title = cellText(row.cells[column.id], column, this.fmt) || "";
    const first = column === this.cols[0], compact = compactDisclosure(this);
    const disclosure = compact ? column === this.cols.at(-1) : first;
    const fields = this.phone && (first || disclosure) ? this.phoneLineColumns(row) : [];
    const value = slot.value || slot.cell;
    let button = slot.hiddenFields;
    const hidden = disclosure ? this.hiddenDisclosureColumns(fields) : [], count = hidden.length;
    if (!count) { button?.remove(); slot.hiddenFields = null; }
    else {
      if (!button) {
        button = gridButton("", () => Promise.resolve().then(() => this.openDetails(button.dataset.cxRecord)).catch(error => this.emit("error", { error })));
        button.classList.add("cx-hidden-fields");
        if (compact) button.classList.add("cx-compact-disclosure");
        button.tabIndex = -1;
      }
      const label = fill(plural(this.labels.hiddenColumns, count, this.lang), { count: numberFormat(this.lang).format(count) }), titles = hidden.map(item => item.title).join(", ");
      button.dataset.cxRecord = row.id; button.setAttribute("aria-label", label + ": " + titles); button.title = titles;
      // A desktop row shows only the count; the full label and the hidden column names stay in its name and tooltip.
      setText(button, compact || !this.phone ? "+" + numberFormat(this.lang).format(count) : label);
      if (compact && button.parentNode !== slot.cell) slot.cell.appendChild(button);
      slot.hiddenFields = button;
    }
    if (!first || !this.phone) {
      slot.childSlots?.forEach(disposeHostSlot); slot.childSlots = null;
      slot.phoneLine?.remove(); slot.phoneLine = null;
      if (slot.phonePrimary) { slot.phonePrimary.replaceWith(...slot.phonePrimary.childNodes); slot.phonePrimary = null; }
      if (!compact && first && count) slot.cell.appendChild(button);
      return;
    }
    let primary = slot.phonePrimary;
    if (!primary || primary.parentNode !== value) primary = h("span", "cx-phone-primary");
    // Presenters may replace their children while repainting a recycled row. Keep existing slot references intact.
    for (const node of [...value.childNodes]) if (node !== primary && node !== slot.phoneLine && node !== button) primary.appendChild(node);
    if (primary.parentNode !== value) value.prepend(primary);
    slot.phonePrimary = primary;
    if (!fields.length && (compact || !count)) {
      slot.childSlots?.forEach(disposeHostSlot); slot.childSlots = null;
      slot.phoneLine?.remove(); slot.phoneLine = null; return;
    }
    let line = slot.phoneLine;
    if (!line || line.parentNode !== value) { line = h("span", "cx-phone-fields"); value.appendChild(line); }
    slot.phoneLine = line;
    const shape = JSON.stringify(fields.map(item => item.id));
    if (line.dataset.cxFields !== shape) {
      slot.childSlots?.forEach(disposeHostSlot);
      line.replaceChildren(); line.dataset.cxFields = shape; slot.childSlots = [];
      for (const field of fields) {
        const base = "cx-phone-value" + (field.monospace ? " cx-mono" : "");
        // A lead field spans the card and its title is read out but not shown: the value says what it is.
        const lead = field.phoneCard === "lead" && field === fields[0];
        const item = h("span", "cx-phone-field" + (lead ? " cx-phone-field-lead" : "")), label = h("span", lead ? "cx-sr-only" : "cx-phone-field-title"), value = h("span", base);
        setText(label, field.title + ":"); item.append(label, value); line.appendChild(item);
        const content = value.appendChild(h("span", "cx-content")), textSpan = content.appendChild(h("span", "cx-text"));
        slot.childSlots.push({ cell: value, content, base, cls: null, title: null, badges: [], mode: "default", textSpan, text: textSpan.appendChild(document.createTextNode("")) });
      }
    }
    fields.forEach((field, index) => {
      const child = slot.childSlots[index];
      this.paintSlot(child, row, field, this.columns.indexOf(field), { level: 0, expanded: false });
      if (!field.render || field.hostRenderer !== false && child.mode === "default") gridCellLink(this, child, field, row.cells);
      const value = child.cell;
      value.title = cellText(row.cells[field.id], field, this.fmt) || "";
      // Nothing drawn and no text: the title alone would say nothing about this record.
      value.parentNode.hidden = !value.textContent.trim() && !value.querySelector(":not(.cx-content,.cx-text,.cx-presenter-text:empty)");
    });
    // A wrapped context field keeps its disclosure beside the value.
    const end = [...line.children].reverse().find(item => item !== button && !item.hidden) || line;
    if (!compact && count && button.parentNode !== end) end.appendChild(button);
    line.hidden = end === line && (compact || !count);
  };

  // Widths are meaningful after the render passes attach new and recycled rows.
  DataGrid.prototype.syncGridPhoneValues = function () {
    if (!this.phone) return;
    for (const value of this.canvas.querySelectorAll(".cx-phone-value")) {
      if (value.querySelector(".p-pill,.p-state") && value.scrollWidth > value.clientWidth + 1) value.tabIndex = 0;
      else value.removeAttribute("tabindex");
    }
  };
