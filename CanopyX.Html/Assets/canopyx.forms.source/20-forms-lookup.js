  // ---------- forms: the lookup editor, a combobox that searches as the reader types ----------
  // context.lookup(text, signal) answers [{ value, label, description }]: the host's editing.lookups function for the column, else the
  // editor's own options, else the values of the lookup column (inline rows, or the data source's facet search). The list
  // is a popover, so the cell's clipping never cuts it; Up and Down move through it, Enter picks and Escape closes it.
  // A long select (10-forms-editors.js) gives whole instead: { current, matches(text) } over choices the page holds already. It
  // works as a select does: it opens on every choice at the current one, Tab takes the marked choice and Escape brings back
  // the one before the search. Its rows are drawn a page at a time, as the reader reaches either end.
  function editLookupEditor(context, moving) {
    const input = editInput(context), popup = h("div", "cx-editor-list"), note = h("div", "cx-editor-note"), list = h("div"), id = context.id + "-list", labels = context.labels;
    const whole = context.whole, hint = input.placeholder;
    input.setAttribute("role", "combobox"); input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-expanded", "false"); input.setAttribute("aria-controls", id);
    list.id = id; list.setAttribute("role", "listbox"); list.setAttribute("aria-label", context.column.title); popup.popover = "manual";
    note.setAttribute("aria-live", "polite");
    popup.append(note, list);
    // Pressing anywhere in the list (an option, its scroll bar, the note) keeps focus in the editor.
    popup.addEventListener("pointerdown", event => event.preventDefault());
    // The rows from (inclusive) and to (exclusive) are drawn; active is an index into all options.
    let options = [], from = 0, to = 0, active = -1, timer = 0, request = null, chosen = null, kept = null;
    const isOpen = () => input.getAttribute("aria-expanded") === "true";
    // The choice in the box. A choice with a blank label is still one, so the hint for no choice leaves with it.
    const choose = item => {
      chosen = kept = item && item.value != null ? item : null;
      input.value = chosen ? chosen.label : "";
      if (whole) input.placeholder = chosen ? "" : hint;
    };
    choose(whole ? whole.current : context.value == null ? null : { value: context.value, label: context.text || String(context.value) });
    if (context.initial !== undefined) { chosen = null; input.value = context.initial; }
    const paint = () => {
      list.querySelector('[aria-selected="true"]')?.setAttribute("aria-selected", "false");
      const option = active >= 0 ? list.children[active - from] : null;
      if (option) { option.setAttribute("aria-selected", "true"); input.setAttribute("aria-activedescendant", option.id); option.scrollIntoView({ block: "nearest" }); }
      else input.removeAttribute("aria-activedescendant");
    };
    const close = () => {
      clearTimeout(timer); request?.abort();
      input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant");
      if (popup.matches(":popover-open")) popup.hidePopover();
    };
    // Under the box, or above it when only that side has the room.
    const place = () => {
      if (!input.isConnected) return;
      if (!popup.matches(":popover-open")) popup.showPopover();
      const box = input.getBoundingClientRect(), below = innerHeight - box.bottom - 2, above = below < popup.offsetHeight && box.top - 2 > below;
      popup.style.left = box.left + "px"; popup.style.minWidth = box.width + "px";
      popup.style.top = above ? "auto" : box.bottom + 2 + "px"; popup.style.bottom = above ? innerHeight - box.top + 2 + "px" : "auto";
    };
    // kept is the choice before a search, which Escape brings back; leaving the box keeps what it holds, also nothing.
    input.addEventListener("blur", () => {
      if (moving?.()) return;
      kept = input.value.trim() ? chosen || typed() || kept : chosen;
      close();
    });
    // A flow layout move detaches the popover. Put it back at the input when the flow restores focus.
    if (moving) input.addEventListener("focus", () => { if (isOpen()) place(); });
    const say = message => { setText(note, message || ""); note.hidden = !message; };
    const rows = (start, end) => options.slice(start, end).map((item, at) => {
      const index = start + at, option = h("div", "cx-editor-option"), more = item.disabledReason || item.description;
      option.id = id + "-" + index; option.setAttribute("role", "option"); option.setAttribute("aria-selected", "false"); setText(option, item.label.trim() ? item.label : "\u00a0");
      if (item.disabledReason) option.setAttribute("aria-disabled", "true");
      if (whole) { option.setAttribute("aria-setsize", String(options.length)); option.setAttribute("aria-posinset", String(index + 1)); }
      if (more) { const about = h("span", "cx-editor-about"); setText(about, more); option.append(about); }
      option.addEventListener("click", () => pick(index));
      return option;
    });
    const show = (items, message, at = items.length ? 0 : -1) => {
      options = items; active = at; from = 0; to = items.length;
      if (whole) {
        // The choice without a value comes on top of the first page and is not counted.
        const lead = whole.lead = items[0]?.value === null ? 1 : 0;
        from = at < lead + LONG_SELECT_SHOWN ? 0 : at - (at - lead) % LONG_SELECT_SHOWN;
        to = Math.min(items.length, (from || lead) + LONG_SELECT_SHOWN);
      }
      list.replaceChildren(...rows(from, to)); list.hidden = !items.length;
      if (whole && items.length) count(); else say(message);
      if (!input.isConnected) return;
      place(); popup.scrollTop = 0;
      input.setAttribute("aria-expanded", "true"); paint(); reach();
    };
    const count = () => {
      const number = value => numberFormat(context.locale).format(value), shown = to - from;
      say(shown < options.length ? fill(labels.gridEditMoreOptions, { count: number(shown - (from ? 0 : whole.lead)), total: number(options.length - whole.lead) }) : "");
    };
    // Draws the page of choices after or before the drawn ones; the rows in view stay where they are.
    const extend = after => {
      if (after) { const end = Math.min(options.length, to + LONG_SELECT_SHOWN); list.append(...rows(to, end)); to = end; }
      else {
        const start = from - LONG_SELECT_SHOWN > whole.lead ? from - LONG_SELECT_SHOWN : 0, height = popup.scrollHeight, top = popup.scrollTop;
        list.prepend(...rows(start, from)); from = start; popup.scrollTop = top + popup.scrollHeight - height;
      }
      count();
    };
    const reach = () => {
      if (!whole || !isOpen()) return;
      const near = 48;
      if (to < options.length && popup.scrollTop + popup.clientHeight >= popup.scrollHeight - near) extend(true);
      if (from > 0 && popup.scrollTop <= near) extend(false);
    };
    popup.addEventListener("scroll", reach);
    const move = step => {
      let next = active + step;
      while (options[next]?.disabledReason) next += step;
      if (!options[next]) return;
      while (next >= to) extend(true);
      while (next < from) extend(false);
      active = next; paint();
    };
    const pick = index => {
      const item = options[index];
      if (context.readOnly || item.disabledReason && item !== kept) return;
      // Taking the choice the box already has changes nothing, as in a select.
      if (whole && (item === chosen || item.value === null && !kept && !input.value)) { kept = chosen; close(); return; }
      settle(item); close();
    };
    const settle = item => {
      choose(item);
      if (chosen) context.remember(chosen); else input.dispatchEvent(new Event("change", { bubbles: true }));
    };
    // The marked row: the first match, or in the full list the choice in the box. An emptied box marks the choice without a value.
    const suggest = text => {
      const items = whole.matches(text), start = text.trim() ? 0 : items.indexOf(chosen || (items[0]?.value === null ? items[0] : kept));
      show(items, labels.gridEditNoMatches, start < 0 ? -1 : items.findIndex((item, index) => index >= start && (!item.disabledReason || item === kept)));
    };
    // all: a long select opens on every choice (a click, Up or Down) until the reader types.
    const search = all => {
      if (context.readOnly) return;
      clearTimeout(timer); request?.abort();
      const text = all === true ? "" : input.value;
      if (whole) { if (all === true) input.select(); suggest(text); return; }
      if (text.length < context.lookupMinLength) { close(); return; }
      show([], labels.gridEditSearching);
      timer = setTimeout(() => {
        const controller = request = new AbortController();
        Promise.resolve().then(() => context.lookup(text, controller.signal)).then(items => {
          if (!controller.signal.aborted) show(items, items.length ? "" : labels.gridEditNoMatches);
        }, error => { if (!controller.signal.aborted && error?.name !== "AbortError") show([], error?.message || String(error)); });
      }, 200);
    };
    input.addEventListener("input", () => { chosen = null; input.placeholder = hint; search(); });
    if (whole) input.addEventListener("click", () => { if (!isOpen()) search(true); });
    input.addEventListener("keydown", event => {
      const open = isOpen();
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (!open) search(!!whole); else move(event.key === "ArrowDown" ? 1 : -1);
        event.preventDefault();
      } else if (event.key === "Enter" && open && active >= 0) { pick(active); event.preventDefault(); }
      else if (event.key === "Tab" && whole && open && active >= 0) pick(active);
      else if (event.key === "Escape" && open) {
        if (whole && (chosen !== kept || input.value !== (kept?.label ?? ""))) settle(kept);
        close(); event.preventDefault(); event.stopPropagation();
      }
    });
    const typed = () => {
      const text = foldText(input.value.trim());
      return options.find(option => foldText(option.label.trim()) === text && (!option.disabledReason || option === kept)) || null;
    };
    const element = h("span", "cx-editor-combo");
    element.append(input, popup);
    if (typeof context.initial === "string") queueMicrotask(search);
    return { element, control: input,
      // A typed label that matches a suggestion is a pick: the field keeps its label as a click would.
      getValue: () => {
        if (!chosen && input.value.trim() && typed()) { chosen = typed(); context.remember(chosen); }
        return chosen?.value ?? null;
      },
      error: () => input.value.trim() && !chosen && !typed() ? fill(labels.gridEditChoice, { column: context.column.title }) : null,
      destroy() { clearTimeout(timer); request?.abort(); close(); popup.remove(); } };
  }
