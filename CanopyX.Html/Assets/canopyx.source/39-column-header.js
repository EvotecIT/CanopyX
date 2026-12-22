  // ---------- the column header trees and flat grids share ----------
  Object.assign(TreeGrid.prototype, {
    visibleColumns() {
      return this.columns.filter((column) => !column.hidden);
    },

    buildHeader() {
      // Rebuilding the header replaces its buttons; keep keyboard focus on the same column's sort button.
      const active = document.activeElement;
      const focusedColumn = active && this.headRow.contains(active) ? active.closest(".cx-hcell").getAttribute("data-cx-column") : null;
      const focusedResize = active && active.classList.contains("cx-resize");
      const nextCols = this.visibleColumns();
      const layoutChanged = !this.cols || this.cols.length !== nextCols.length || nextCols.some((column, i) => column !== this.cols[i]);
      this.cols = nextCols;
      this.columnIndex = this.cols.map((column) => this.columns.indexOf(column));
      // Visibility changes alter the cell skeleton; width-only changes do not.
      if (layoutChanged) {
        this.layout = (this.layout || 0) + 1;
        this.version++;
      }
      this.grid.setAttribute("aria-colcount", String(this.cols.length));
      this.headRow.textContent = "";
      this.headCells = this.cols.map((column, i) => {
        const cell = h("div", "cx-hcell cx-kind-" + (column.kind || "text"));
        cell.setAttribute("role", "columnheader");
        cell.setAttribute("aria-label", column.title);
        if (column.headerDescription) cell.setAttribute("aria-description", column.headerDescription);
        cell.title = column.headerDescription ?? column.title;
        cell.setAttribute("data-cx-column", column.id);
        cell.setAttribute("aria-colindex", String(i + 1));
        if (column.sortable) {
          const sorted = this.sortState && this.sortState.column === column.id ? this.sortState.direction : null;
          cell.setAttribute("aria-sort", sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : "none");
          const button = h("button", "cx-sort");
          button.type = "button";
          button.title = column.headerDescription ?? column.title;
          setText(button, column.title);
          button.addEventListener("click", (event) => this.queryAware ? this.querySortHeader(column.id, event) : this.sort(column.id, sorted === "asc" ? "desc" : sorted === "desc" ? null : "asc"));
          cell.appendChild(button);
        } else {
          const title = h("span", "cx-htext");
          title.title = column.headerDescription ?? column.title;
          setText(title, column.title);
          cell.appendChild(title);
        }
        const grip = h("span", "cx-resize");
        grip.setAttribute("aria-label", fill(this.labels.resizeColumn, { column: column.title }));
        grip.tabIndex = 0;
        grip.setAttribute("role", "separator");
        grip.setAttribute("aria-orientation", "vertical");
        grip.setAttribute("aria-valuemin", column.minW);
        grip.setAttribute("aria-valuemax", column.maxW);
        grip.addEventListener("keydown", (e) => {
          if (!["ArrowLeft", "ArrowRight", "Home"].includes(e.key)) return;
          e.preventDefault();
          e.stopPropagation();
          // The grip moves the way the arrow points: towards the end of the line widens, right to left too.
          const key = inlineKey(e.key, this.grid);
          column.width = columnWidth(column, key === "Home" ? 40 : column.width + (key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 50 : 10));
          this.applyWidths();
          this.stateChanged();
        });
        grip.addEventListener("pointerdown", (e) => this.startResize(e, column));
        cell.appendChild(grip);
        this.headRow.appendChild(cell);
        return cell;
      });
      this.applyWidths();
      if (focusedColumn) {
        const index = this.cols.findIndex((c) => c.id === focusedColumn);
        const button = index >= 0 ? this.headCells[index].querySelector(focusedResize ? ".cx-resize" : ".cx-sort") : null;
        if (button) {
          button.focus();
        }
      }
    }
  });
