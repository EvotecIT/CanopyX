  // ---------- column fitting shared by flat grids and trees: give way by priority, fill the width ----------
  // Each view measures its own columns (column.need, column.headNeed and this.fitCh, the width of eleven digits) and calls
  // these routines; flat grids mix them into DataGrid (33-grid-column-fit.js), and the tree tools part, which includes this
  // part, mixes them into TreeGrid. Spare width goes to flex columns, then the identity column up to the cap, then it is
  // shared with the widest normal text column. A shortfall first takes slack from long free text (flex columns, then the
  // widest text columns), then from the other columns, then hides optional columns, and only then scrolls with pinned columns.
  function gridPriority(value) {
    return ["essential", "normal", "optional"].includes(value) || Number.isInteger(value) && value >= 0 && value <= MAX_PROTOCOL_INTEGER;
  }
  // Numeric priorities: 0-1 are essential, 10000 and above optional, the numbers between normal.
  function gridRank(column) {
    const value = column.priority;
    return typeof value === "number" ? value : value === "optional" ? 10000 : value === "essential" || value === undefined && column.identity ? 0 : 5000;
  }
  function gridLevel(column) { const rank = gridRank(column); return rank < 2 ? 0 : rank < 10000 ? 1 : 2; }
  function gridOptions(column) { return column.presenter || {}; }

  // Canvas font strings do not carry font-variant-numeric. OpenType tabular substitutions affect digits and numeric
  // punctuation (including date hyphens and spaces). Some engines shape these only within a numeric run, so one native
  // batch per effective font/variant captures numeric and plain advances. Row samples still use canvas, and fonts without
  // different advances keep its ordinary fast path.
  const COLUMN_NUMERIC_CHARS = "0123456789 .,:;+-−/()[]\u00a0\u202f", COLUMN_HAS_NUMERIC = /[0-9\s.,:;+\-−/()\[\]]/, COLUMN_ONLY_NUMERIC = /^[0-9\s.,:;+\-−/()\[\]]+$/;
  function gridNumericVariant(grid) {
    let sample = grid.querySelector(".cx-cell"), owned = !sample;
    if (owned) { sample = document.createElement("span"); sample.className = "cx-cell"; sample.style.display = "none"; grid.appendChild(sample); }
    const variant = getComputedStyle(sample).fontVariantNumeric;
    if (owned) sample.remove();
    return variant;
  }
  // The canvas font a presenter class draws with (weight, size and family), read from a hidden probe inside the grid.
  function gridClassFont(grid, className, chrome) {
    const probe = h("span", className); probe.style.cssText = "position:absolute;visibility:hidden"; grid.appendChild(probe);
    const style = getComputedStyle(probe), font = [style.fontWeight, style.fontSize, style.fontFamily].join(" ");
    if (chrome) { chrome.extra = probe.getBoundingClientRect().width; chrome.spacing = parseFloat(style.letterSpacing) || 0; }
    probe.remove();
    return font;
  }
  function gridMeasureText(context, value, variant = "normal") {
    const text = String(value).slice(0, 512), measured = context.measureText(text).width;
    if (!variant.includes("tabular-nums") || !COLUMN_HAS_NUMERIC.test(text)) return measured;
    const font = context.font;
    let variants = FONT_METRICS.get(font);
    if (!variants) {
      if (FONT_METRICS.size === 32) FONT_METRICS.delete(FONT_METRICS.keys().next().value);
      FONT_METRICS.set(font, variants = new Map());
    }
    if (!variants.has(variant)) {
      const probe = document.createElement("span"), glyphs = [];
      probe.style.cssText = "all:initial;position:absolute;visibility:hidden;display:flex;white-space:pre;padding:0;border:0;max-width:none;";
      probe.style.font = font; probe.style.fontVariantNumeric = variant;
      for (const character of COLUMN_NUMERIC_CHARS) for (const numeric of [true, false]) {
        const glyph = document.createElement("span"); glyph.textContent = (numeric ? "00" + character + "00" : character).repeat(10);
        glyph.style.cssText = "flex:none;white-space:pre;"; probe.appendChild(glyph); glyphs.push(glyph);
      }
      document.body.appendChild(probe);
      // Read every glyph after the single insertion, so the batch requires one layout rather than one per character.
      // Two digits on either side activate contextual punctuation substitutions without single-pair kerning. Repeating
      // also avoids engines' single-character shaping shortcut and reduces fractional layout rounding.
      const zero = glyphs[0].getBoundingClientRect().width / 50, numeric = new Map(), plain = new Map();
      for (let index = 0; index < COLUMN_NUMERIC_CHARS.length; index++) {
        const character = COLUMN_NUMERIC_CHARS[index], canvas = context.measureText(character).width;
        for (let mode = 0; mode < 2; mode++) {
          const delta = glyphs[index * 2 + mode].getBoundingClientRect().width / 10 - (mode ? 0 : 4 * zero) - canvas;
          if (Math.abs(delta) > 0.02) (mode ? plain : numeric).set(character.charCodeAt(0), delta);
        }
      }
      probe.remove();
      variants.set(variant, { numeric: numeric.size ? numeric : null, plain: plain.size ? plain : null, glyphs: new Map() });
    }
    const advances = variants.get(variant), digits = /[0-9]/.test(text) ? advances.numeric : advances.plain;
    if (!digits) return measured;
    // A number made only of digits and separators renders with fixed tabular advances that never kern, but a whole-string
    // canvas measurement kerns proportional pairs such as ",1" (fifteen ones and four commas measured 4.8 px narrower).
    // Such a run is summed from single glyphs, which no engine kerns; text with letters keeps its kerned measurement.
    let width = measured;
    if (COLUMN_ONLY_NUMERIC.test(text)) {
      width = 0;
      for (let index = 0; index < text.length; index++) {
        const code = text.charCodeAt(index);
        let glyph = advances.glyphs.get(code);
        if (glyph === undefined) advances.glyphs.set(code, glyph = context.measureText(text[index]).width);
        width += glyph;
      }
    }
    for (let index = 0; index < text.length; index++) {
      width += digits.get(text.charCodeAt(index)) || 0;
    }
    return width;
  }
  // Text columns drawn as graphics keep their measured width and never take spare width.
  function gridTextual(column) {
    return column.kind === "text" && !["statusStrip", "sparklineBars", "sparklineLine", "boolean", "progress"].includes(gridOptions(column).kind);
  }
  // Declared sizing, before state preparation: the preferred width, the declared width saved views keep, and flex.
  function gridFitColumn(column, identity) {
    prepareWidth(column);
    column.identity = column === identity; column.pref = column.autoWidth ? 0 : column.width; column.basePriority = column.priority; column.declared = column.width;
    column.flexWeight = typeof column.flex === "number" ? column.flex : 0;
    if (column.flexWeight) column.flex = true; else if (typeof column.flex === "number") delete column.flex;
  }

  // Weighted growth shared by explicit tree flex and content-weighted flat grids, redistributing capped shares.
  function gridFitGrow(columns, spare, weight) {
    let target;
    while (spare > .5 && columns.length) {
      const before = spare, total = columns.reduce((sum, column) => sum + weight(column), 0);
      for (const column of columns) {
        const add = Math.min(before * weight(column) / total, column.maxW - column.renderWidth);
        if (add > 0) { column.renderWidth += add; spare -= add; target = column; }
      }
      columns = columns.filter(column => column.maxW - column.renderWidth > .5);
    }
    return { spare, target };
  }

  // Levels a group down from its widest column to one common width, and no column below its floor. Returns the excess left.
  function gridFitLevel(group, excess, size) {
    const floor = new Map(group.map(column => [column, Math.min(column.renderWidth, size(column))]));
    const cut = width => group.reduce((sum, column) => sum + Math.max(0, column.renderWidth - Math.max(width, floor.get(column))), 0);
    let low = 0, high = Math.max(0, ...group.map(column => column.renderWidth));
    for (let step = 0; step < 24; step++) { const middle = (low + high) / 2; if (cut(middle) >= excess) low = middle; else high = middle; }
    excess -= cut(low);
    for (const column of group) column.renderWidth = Math.min(column.renderWidth, Math.max(low, floor.get(column)));
    return excess;
  }

  const COLUMN_FIT = {
    fitManual(column) { column.width = column.renderWidth ?? column.width; column.sized = true; },
    // The base width (content or preferred), the content width (level 2), or the narrowest width before hiding
    // (level 1): essential columns keep their content width.
    fitSize(column, level) {
      // reserve: width a view keeps beside the column's content, such as the tree grid's phone "+N" button.
      const need = (column.need ?? column.width) + (column.reserve || 0);
      // The default identity yields last, only when that can avoid scrolling. Explicit or user-sized widths stay.
      if (level === 0) return column.identity && column.priority === undefined && !column.fixed && !column.sized ?
        Math.max(column.minW, column.headNeed || 0) : column.renderWidth;
      // Dates, numbers and graphics are fixed-format: cut short they would read wrong ("2026-09-21 01:…"), so their values keep
      // their width (an aggregate summary still gives way); optional columns hide, and then the grid scrolls, before a value is cut.
      return Math.round(columnWidth(column, column.fixed || column.sized ? column.width : !level ? Math.max(need, column.pref) : level > 1 || !gridLevel(column) ? need :
        Math.min(need, Math.max(column.headNeed || 0, gridTextual(column) ? this.fitCh || 88 : column.contentNeed ?? need))));
    },
    // Sets renderWidth on the shown columns for a viewport of the given width. A shortfall first takes the preferred width
    // above content (so long values keep their measured width before short columns keep their declared one), then content
    // slack down to the floors (fitShrink); spare width is spread by fitSpare.
    fitWidths(cols, width) {
      // Canvas-triggered loads can omit WebKit's loading event after the document's first font cycle.
      this.watchFonts();
      let total = 0, target;
      for (const column of cols) total += column.renderWidth = this.fitSize(column);
      // The scroll and card layouts (87-view-modes.js) keep every column at its own width and scroll sideways instead.
      if (width && total > width && this.layoutMode && this.layoutMode !== "fit") width = total;
      // The identity column yields its content width (level 0) only when that avoids scrolling.
      for (const level of [2, 1, 0]) if (width && total > width && (level || cols.reduce((sum, column) => sum + column.renderWidth - this.fitSize(column, 0), 0) >= total - width))
        total = width + this.fitShrink(cols, total - width, level);
      if (width && total < width) target = this.fitSpare(cols.filter(column => !column.fixed && !column.sized), width - total);
      total = 0;
      for (const column of cols) total += column.renderWidth = Math.floor(column.renderWidth);
      // Rounding down leaves a pixel per column, and the growing columns may have reached their maximum: the last text column
      // with room takes the rest, so the rows end at the edge (graphic and number columns keep their width).
      if (width > total && !(target?.renderWidth < target?.maxW)) for (const column of cols)
        if (!column.fixed && !column.sized && column.renderWidth < column.maxW && gridTextual(column)) target = column;
      if (target) target.renderWidth += Math.min(width - total, target.maxW - target.renderWidth);
      // When a phone row is one card in its only column (the identity, or what remains when the reader hid it), that column
      // takes the row whatever its maximum width; beside other columns, and in the scroll and card layouts, it keeps its
      // maximum. Trees have no phone card.
      const card = this.phoneLineColumns && (this.layoutMode || "fit") === "fit" && this.host.clientWidth <= 640 && cols.length === 1 && cols.find(column => !column.fixed && !column.sized);
      if (card) card.renderWidth += Math.max(0, width - cols.reduce((sum, column) => sum + column.renderWidth, 0));
      return cols.map(column => column.renderWidth);
    },
    // Takes up to excess pixels down to the widths of a level (fitSize). Long free text gives way first: the flex columns, then
    // the text columns, then all the others, each group levelled down from its widest column to one common width that no
    // column goes below its floor for. Short and fixed-format values (dates, numbers, states, short names) so keep their whole
    // width while the total allows. Returns the excess left.
    fitShrink(cols, excess, level) {
      for (const group of [cols.filter(column => column.flex), cols.filter(gridTextual), cols]) {
        if (excess <= 0.5) break;
        excess = gridFitLevel(group, excess, column => this.fitSize(column, level));
      }
      return excess;
    },
    fitSpare(columns, spare) {
      let target;
      ({ spare, target } = gridFitGrow(columns.filter(column => column.flex && column.flexWeight), spare, column => column.flexWeight));
      const grow = (column, limit) => {
        const add = column ? Math.min(spare, Math.min(limit, column.maxW) - column.renderWidth) : 0;
        if (add > 0) { column.renderWidth += add; spare -= add; target = column; }
      };
      const identity = columns.find(column => column.identity), widest = columns.filter(column => !column.identity &&
        gridTextual(column) && gridLevel(column) === 1).sort((a, b) => b.need - a.need)[0];
      grow(identity, 420);
      if (identity && widest) grow(widest, widest.renderWidth + spare * widest.need / (widest.need + identity.need));
      grow(identity, Infinity); grow(widest, Infinity);
      return target;
    },
    // Hides optional columns (and normal ones on phones) until the floors fit. Essential, pinned and sized columns stay,
    // except on phones: there the identity column (a tree's tree column) keeps its indent and about two dozen characters
    // (indentNeed, set by trees, plus twice fitCh) beside its "+N" button, and pinned columns that are not essential hide,
    // after the others and in the same order, rather than cut it short.
    fitHide(shown, width, phone, size = column => this.fitSize(column, 1), level = !phone) {
      let total = 0, remaining = shown.length;
      const order = (a, b) => gridLevel(b) - gridLevel(a) || gridRank(b) - gridRank(a) || shown.indexOf(b) - shown.indexOf(a), identity = phone && shown.find(column => column.identity);
      const hide = (column, pinned) => !column.fixed && !column.sized && !column.alwaysVisible && (column.pin === "none") !== pinned && !column.identity && gridLevel(column) > level;
      for (const column of this.columns) column.fitHidden = false;
      if (this.layoutMode && this.layoutMode !== "fit") return;
      for (const column of shown) total += size(column);
      for (const column of shown.filter(column => hide(column, false)).sort(order))
        if (total > width && remaining > 1) { column.fitHidden = true; total -= size(column); remaining--; }
      if (identity && !identity.fixed && !identity.sized) total += Math.min(identity.need ?? identity.width, (identity.indentNeed || 0) + 2 * (this.fitCh || 88)) + (identity.reserve || 0) - size(identity);
      if (identity) for (const column of shown.filter(column => hide(column, true)).sort(order))
        if (total > width) { column.fitHidden = true; total -= size(column); }
    }
  };
