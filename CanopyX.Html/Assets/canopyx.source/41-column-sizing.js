
  // ---------- tree grid: column sizing ----------
  function columnWidth(column, width) {
    return Math.min(column.maxW, Math.max(column.minW, width));
  }
  function prepareWidth(column) {
    column.minW = column.minWidth === undefined ? 40 : column.minWidth;
    column.maxW = column.maxWidth === undefined ? MAX_COLUMN_WIDTH : column.maxWidth;
    if (!Number.isInteger(column.minW) || !Number.isInteger(column.maxW) || column.minW < 40 ||
        column.maxW < column.minW || column.maxW > MAX_COLUMN_WIDTH) throw new Error("CanopyX: invalid bounds.");
    column.width = columnWidth(column, column.width ?? 160);
  }
  Object.assign(TreeGrid.prototype, {
    applyWidths(widths = this.cols.map(column => column.width), valueWidths = widths) {
      let sum = 0;
      this.cols.forEach((column, i) => {
        const width = widths[i];
        this.headCells[i].style.width = width + "px";
        const grip = this.headCells[i].querySelector(".cx-resize");
        grip.setAttribute("aria-valuenow", String(valueWidths[i]));
        grip.setAttribute("aria-valuetext", fill(this.labels.columnWidth, { width: numberFormat(this.lang).format(valueWidths[i]) }));
        sum += width;
      });
      this.rowWidth = sum;
      this.headRow.style.width = this.canvas.style.width = sum + "px";
      // Both the original and pooled painters place grid cells directly under the row.
      // Keep recycled rows in sync without replacing host-owned cell content.
      const resizeRow = (row) => {
        row.style.width = sum + "px";
        if (!row._kind || !row.firstElementChild) return;
        if (row.children.length === 1) row.firstElementChild.style.width = sum + "px";
        else widths.forEach((width, i) => { if (row.children[i]) row.children[i].style.width = width + "px"; });
      };
      this.rendered.forEach(resizeRow);
      this.pool.forEach(resizeRow);
    },

    /** Sets a column's width in CSS pixels, within the limits a user has when dragging its edge. */
    setColumnWidth(columnId, width) {
      const column = this.columns.find((c) => c.id === columnId);
      if (!column || !Number.isFinite(width)) {
        throw new Error("CanopyX: invalid width.");
      }
      // A drag in progress would put its own width back on the next pointer move.
      if (this.cancelResize) this.cancelResize();
      column.width = columnWidth(column, Math.round(width));
      this.applyWidths();
      this.stateChanged();
    },

    /** Keeps the tree column in view while the other columns scroll sideways, or lets it scroll with them. */
    setTreeColumnPinned(pinned) {
      this.host.classList.toggle("cx-pin-tree", !!pinned);
      this.stateChanged();
    },

    startResize(e, column) {
      if (this.destroyed || e.button !== 0) return;
      if (this.cancelResize) this.cancelResize();
      e.preventDefault();
      const x0 = e.clientX;
      const w0 = column.width;
      const pointer = e.pointerId;
      // Right to left, a column's end edge is on its left: dragging it left widens the column.
      const sign = isRtl(this.grid) ? -1 : 1;
      const move = (ev) => {
        if (ev.pointerId !== pointer) return;
        column.width = columnWidth(column, w0 + sign * (ev.clientX - x0));
        this.applyWidths();
      };
      const stop = () => {
        global.removeEventListener("pointermove", move);
        global.removeEventListener("pointerup", end);
        global.removeEventListener("pointercancel", end);
        global.removeEventListener("blur", stop);
        if (this.cancelResize === stop) this.cancelResize = null;
        this.stateChanged();
      };
      const end = (ev) => { if (ev.pointerId === pointer) stop(); };
      this.cancelResize = stop;
      global.addEventListener("pointermove", move);
      global.addEventListener("pointerup", end);
      global.addEventListener("pointercancel", end);
      global.addEventListener("blur", stop);
    }
  });
