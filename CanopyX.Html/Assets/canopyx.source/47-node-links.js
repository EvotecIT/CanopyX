
  // ---------- tree grid: node and cell links ----------
  // A node's href links the label in the tree column, and a column's link presenter links its cell text to the cell's raw
  // text or to the text of its hrefColumn. Only http(s), relative and #fragment addresses become links; anything else
  // (javascript:, data:, mailto:, //host) stays plain text. The link wraps the cell's text span, so the text node, the
  // badges and a recycled row's slot stay as they are. Links are not Tab stops: the row keeps focus, Enter on the row
  // follows the tree-column link (60-keyboard.js), and cell navigation reaches the links of the other columns. A click
  // follows a link natively, so a #fragment changes the address's hash and a host's in-page panel opens.

  Object.assign(TreeGrid.prototype, {
    paintNodeLink(slot, node, column, index, value) {
      // The node's own href wins in the tree column.
      const own = index === 0 && node.href != null, presenter = column.presenter, source = presenter && presenter.hrefColumn;
      let href = null;
      if (own) {
        href = safeLinkHref(node.href);
      } else if (presenter?.kind === "link") {
        const address = source ? treeCell(node, source, source === this.columns[0].id) : value;
        href = safeLinkHref(cellValue(address));
      }
      const span = slot.textSpan;
      let anchor = slot.linkEl;
      if (!href) {
        if (anchor && span.parentNode === anchor) anchor.replaceWith(span);
        return;
      }
      const blank = (own ? node : presenter).newWindow === true;
      if (!anchor) (anchor = slot.linkEl = h("a", "cx-node-link")).tabIndex = -1;
      if (span.parentNode !== anchor) { span.replaceWith(anchor); anchor.appendChild(span); }
      // A host base URL still applies to relative paths, but a fragment names this document.
      const doc = anchor.ownerDocument;
      if (href.startsWith("#") && doc.baseURI !== doc.URL) href = doc.URL.split("#", 1)[0] + href;
      setAttr(anchor, "href", href);
      setAttr(anchor, "target", blank ? "_blank" : null);
      setAttr(anchor, "rel", blank ? "noopener noreferrer" : null);
    },

    /** The tree-column link of a rendered node row, which Enter on the row follows; null when it has none. */
    rowLink(w) {
      const slot = this.rendered.get(w)?._cells?.[0], anchor = slot && slot.linkEl;
      return anchor && anchor.parentNode === slot.content && slot.textSpan.parentNode === anchor ? anchor : null;
    }
  });
