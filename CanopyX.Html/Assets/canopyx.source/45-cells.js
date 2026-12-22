
  // ---------- tree grid: row and cell painting ----------
  // A row element keeps a skeleton of cells for the current column layout. Recycling it for another node only updates
  // text nodes, classes, attributes, and badges that differ, instead of rebuilding every cell; rebuilding was what made
  // scrolling drop frames under CPU pressure in the D21 spike. The skeleton is rebuilt only when the row changes kind
  // (node, detail, status) or the columns change. A column the host draws itself (options.renderers) gives its renderer
  // a fresh element on every paint (46-host-cells.js); rows the renderer leaves to the default keep the reused cell.
  function setAttr(element, name, value) {
    const cache = element._attrs || (element._attrs = {});
    if (cache[name] === value) {
      return;
    }
    cache[name] = value;
    if (value === null) {
      element.removeAttribute(name);
    } else {
      element.setAttribute(name, value);
    }
  }

  function setClass(element, value) {
    if (element._cls !== value) {
      element.className = value;
      element._cls = value;
      element._alt = false;
    }
  }

  Object.assign(TreeGrid.prototype, {
    // A column tooltip, read on hover over a node row's cell: "auto" shows the cell's full value while it is cut off, a
    // column id that column's text. A grid column that fitting narrowed below its values acts as "auto". The cell's own title wins; an
    // automatic one (a numeric rule's label, the other time zone) follows on a second line. paintSlot clears what this
    // wrote when the slot shows another row.
    cellTip(event) {
      const cell = event.target.closest?.(".cx-cell"), row = cell?.parentNode._kind === "node" && cell.parentNode._w;
      const column = row && !row.status && this.cols[[...cell.parentNode.children].indexOf(cell)], tip = column?.tooltip ?? (column?.fitNarrowed || column?.truncate === "middle" ? "auto" : undefined);
      const source = tip === "auto" ? column : this.columns.find(item => item.id === tip);
      if (!source) return;
      if (cell._cxTip == null) {
        const value = this.cellOf(row.h, column, this.columns.indexOf(column));
        const automatic = isCellObject(value) && value.title ? null : columnNumericTone(column, cellValue(value))?.label || otherZone(value, column, this.fmt);
        if (cell.title && cell.title !== automatic) return;
        cell._cxTip = cell.title;
      }
      const shown = tip !== "auto" || [cell, ...cell.querySelectorAll("*")].some(item => item.scrollWidth > item.clientWidth || item.scrollHeight > item.clientHeight);
      const text = shown && cellText(this.cellOf(row.h, source, this.columns.indexOf(source)), source, this.fmt);
      const title = own => [...new Set([text, own])].filter(Boolean).join("\n");
      cell.title = title(cell._cxTip);
      // Wrapped text and relative times carry a title of their own, which the browser shows before the cell's.
      if (tip !== "auto") for (const item of cell.querySelectorAll(".cx-wrapped-text,.p-when"))
        item.title = title(item._cxTip ??= item.title || cell._cxTip);
    },

    paintSlot(slot, node, column, index, w) {
      const value = this.cellOf(node, column, index);
      if (slot.cell._cxTip != null) { slot.cell._cxTip = null; slot.cell.removeAttribute("title"); slot.title = null; }
      // "host" when the renderer drew the cell, "decorated" when it changed the element and left the text to the default.
      const hosted = column.render ? this.paintHostSlot(slot, node, column, index, w) : null;
      if (hosted === "host") {
        return;
      }
      const decorated = hosted === "decorated";
      if (slot.linkEl || node.href != null && index === 0 || column.presenter?.kind === "link") {
        this.paintNodeLink?.(slot, node, column, index, value);
      }
      const text = cellText(value, column, this.fmt);
      if (slot.text.data !== text) {
        slot.text.data = text;
      }
      const object = isCellObject(value);
      const rule = columnNumericTone(column, cellValue(value));
      const tone = toneOf(columnValueTone(column, value) || (object ? value.tone : null));
      const cls = slot.base + tone.cls;
      if (slot.cls !== cls) {
        if (decorated) {
          // A fallback tone augments a decorator's fresh cell instead of replacing its host classes.
          if (tone.cls) slot.cell.className += tone.cls;
        } else {
          slot.cell.className = cls;
        }
        slot.cls = cls;
      }
      toneColors(slot.cell, tone);
      // A host renderer that falls back to the default text keeps the tooltip it may have set itself.
      const title = object && value.title ? value.title : decorated ? null : rule?.label || otherZone(value, column, this.fmt);
      setAttr(slot.cell, "aria-description", rule?.label || null);
      if (slot.title !== title) {
        if (title) {
          slot.cell.title = title;
        } else {
          slot.cell.removeAttribute("title");
        }
        slot.title = title;
      }
      this.paintBadges(slot, (index === 0 && node.badges) || null, object && value.badges ? value.badges : null);
    },

    /** Reuses badge elements: updates the ones that exist, adds missing ones, removes extras. */
    paintBadges(slot, first, second) {
      const count = (first ? first.length : 0) + (second ? second.length : 0);
      for (let k = 0; k < count; k++) {
        const badge = first && k < first.length ? first[k] : second[k - (first ? first.length : 0)];
        let span = slot.badges[k];
        if (!span) {
          span = slot.content.appendChild(h("span"));
          span._text = span.appendChild(document.createTextNode(""));
          slot.badges.push(span);
        }
        const tone = toneOf(badge.tone || "neutral");
        if (span._cls !== tone.cls) {
          applyTone(span, "cx-badge", tone);
          span._cls = tone.cls;
        }
        if (span._text.data !== badge.text) {
          span._text.data = badge.text;
        }
        const title = badge.title || null;
        if (span._title !== title) {
          if (title) {
            span.title = title;
          } else {
            span.removeAttribute("title");
          }
          span._title = title;
        }
      }
      while (slot.badges.length > count) {
        slot.badges.pop().remove();
      }
    },

    /** Shows dates in the reader's own time zone ("local") or in UTC ("utc"); the tooltip gives the other one. */
    setTimeZone(zone) {
      if (zone !== "local" && zone !== "utc") {
        throw new Error("CanopyX: the time zone is 'local' or 'utc'.");
      }
      if (this.local === (zone === "local")) {
        return;
      }
      this.local = zone === "local";
      this.fmt = formatting(this.lang, this.local, this.labels);
      this.version++;
      this.scheduleRender();
      this.stateChanged();
    },

    cell(rowEl, index, width, kind) {
      const cell = this.newCell(index, width, kind);
      rowEl.appendChild(cell);
      return cell;
    },

    /** A grid cell that is not in a row yet. */
    newCell(index, width, kind) {
      const cell = h("div", "cx-cell" + (kind ? " cx-kind-" + kind : ""));
      cell.setAttribute("role", "gridcell");
      cell.setAttribute("aria-colindex", String(index + 1));
      cell.style.width = width + "px";
      return cell;
    }
  });
