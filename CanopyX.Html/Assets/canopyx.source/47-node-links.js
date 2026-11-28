
  // ---------- tree grid: node and cell links ----------
  // A node's href links the label in the tree column, and a column's link presenter links its cell text to the cell's raw
  // text or to the text of its hrefColumn. Only http(s), relative and #fragment addresses become links; anything else
  // (javascript:, data:, mailto:, //host) stays plain text. The link wraps the cell's text span, so the text node, the
  // badges and a recycled row's slot stay as they are. Links are not Tab stops: the row keeps focus, Enter on the row
  // follows the tree-column link (60-keyboard.js), and cell navigation reaches the links of the other columns. A click
  // follows a link natively, so a #fragment changes the address's hash and a host's in-page panel opens.

  /** The address of a tree link, or null when it is not an http(s), relative or fragment address. */
  function treeLinkHref(raw) {
    return typeof raw === "string" && raw && raw.length <= 2048 && !/[\u0000- \u007f\\]/.test(raw) &&
      /^(?!\/\/)(?:https?:|[^:]*[/?#]|[^:]*$)/i.test(raw) ? raw : null;
  }

  const TREE_LINK_PAINT = TreeGrid.prototype.paintSlot;
  Object.assign(TreeGrid.prototype, {
    paintSlot(slot, node, column, index, w) {
      TREE_LINK_PAINT.call(this, slot, node, column, index, w);
      // A host renderer draws its own cell, links included. The node's own href wins in the tree column.
      if (column.render) return;
      const own = index === 0 && node.href != null, presenter = column.presenter, source = presenter && presenter.hrefColumn;
      const href = own ? treeLinkHref(node.href) : presenter && presenter.kind === "link" ?
        treeLinkHref(cellValue(source ? node.cells && Object.hasOwn(node.cells, source) ? node.cells[source] : null : this.cellOf(node, column, index))) : null;
      const span = slot.textSpan, blank = (own ? node : presenter || {}).newWindow === true;
      let anchor = slot.linkEl;
      if (!href) {
        if (anchor && span.parentNode === anchor) anchor.replaceWith(span);
        return;
      }
      if (!anchor) (anchor = slot.linkEl = h("a", "cx-node-link")).tabIndex = -1;
      if (span.parentNode !== anchor) { span.replaceWith(anchor); anchor.appendChild(span); }
      setAttr(anchor, "href", href);
      setAttr(anchor, "target", blank ? "_blank" : null);
      setAttr(anchor, "rel", blank ? "noopener noreferrer" : null);
    },

    /** The tree-column link of a rendered node row, which Enter on the row follows; null when it has none. */
    rowLink(w) {
      const slot = this.rendered.get(w)?._cells?.[0], anchor = slot && slot.linkEl;
      return anchor && slot.textSpan.parentNode === anchor ? anchor : null;
    }
  });
