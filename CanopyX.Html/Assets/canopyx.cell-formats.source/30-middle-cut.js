  // ---------- cell formats part: long names cut in the middle (truncate: "middle", docs/authoring.md) ----------
  // The cell keeps its whole text, cut at its end as any other; an empty element after it shows the last characters. So the
  // text reads, searches and copies whole, and only its picture is cut.
  // Only text standing directly in the cell: a value stacked over a second line keeps its end cut as before.
  const CUT_TEXT = ":scope > :is(.cx-cell-link,.cx-text,.p-mono,.cx-presenter-text)";
  /** Shows the end of every text that doesn't fit its cell, in the rows on screen. */
  function cutMiddle(grid) {
    const columns = grid.cols?.flatMap((column, index) => column.truncate === "middle" && !column.wrap ? [index] : []);
    if (!columns?.length || !grid.rendered) return;
    const found = [];
    for (const element of grid.rendered.values()) if (element._kind === "node") for (const index of columns) {
      const cell = element._cells[index]?.cell, text = !grid.phone && cell?.querySelector(CUT_TEXT), tail = cell?.querySelector(".cx-tail");
      cell?.classList.toggle("cx-cut", !!text);
      if (!text) { tail?.remove(); continue; }
      found.push({ cell, text, tail: tail?.previousSibling === text ? tail : (tail?.remove(), null) });
    }
    // Every size is read before anything is written, so the rows are laid out once.
    for (const item of found) {
      item.whole = item.text.scrollWidth;
      // A focused name stands whole over its neighbours; the room it has is still its cell's.
      item.room = item.tail && getComputedStyle(item.text).position === "absolute" ? item.cell.clientWidth : item.text.clientWidth + (item.tail?.offsetWidth || 0);
      // The row clips what goes past it, so a focused name grows to the side with more room and stops there.
      const row = item.cell.parentElement.getBoundingClientRect(), box = item.cell.getBoundingClientRect(), sides = [row.right - box.left, box.right - row.left];
      [item.after, item.before] = getComputedStyle(item.cell).direction === "rtl" ? sides.reverse() : sides;
      item.size = box.width;
    }
    for (const { cell, text, tail, whole, room, after, before, size } of found) {
      // A name longer than either side spans the whole row, and only a name longer than the row ends with an ellipsis.
      const span = whole > after && whole > before, rear = !span && whole > after, style = cell.style;
      style.setProperty("--cx-cut-at", span ? size - before + "px auto" : rear ? "auto 0" : "0 auto");
      style.setProperty("--cx-cut-room", (span ? after + before - size : rear ? before : after) + "px");
      if (whole <= room + 1) { tail?.remove(); continue; }
      // The end starts at a separator, so its pieces stand whole (".checkout.example", not "eckout.example"): it reaches back
      // up to half as far again for the piece it starts in, else on to the next piece; a name with no separator is cut by letters.
      // It counts code points, so an emoji is never split, and scans one letter at a time, so a long name costs no more than its length.
      const letters = [...text.textContent], n = letters.length, count = Math.max(4, n * room / whole / 2 | 0), cut = i => /[./\\:@_\s-]/.test(letters[i]);
      let start = n - count, i = start;
      while (i > 0 && i >= start - count / 2 && !cut(i)) i--;
      if (i > 0 && cut(i)) start = i; else { i = start; while (++i < n - 3 && !cut(i)); if (i < n - 3) start = i; }
      const shown = letters.slice(start).join("");
      const end = tail || h("span", "cx-tail");
      if (!tail) { end.setAttribute("aria-hidden", "true"); text.after(end); }
      setAttr(end, "data-cx-tail", shown);
    }
  }
