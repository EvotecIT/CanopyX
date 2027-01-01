  // ---------- flow: the field types flows add to the shared editors (docs/flow.md#fields) ----------
  // Each is an editor as the forms part defines one (docs/editing.md#custom-editors): { element, control, getValue(), error?() },
  // plus group: true when a label names a group of controls rather than one input. Values follow the field type's shape.
  const flowId = (context, suffix) => context.id + "-" + suffix;

  // Choice: native radio buttons, so arrow keys move and the group reads as one; cards show a description, badge and reason.
  function flowChoiceInput(context, field) {
    const cards = field.display ? field.display === "cards" : field.options.length <= 5, group = h("div", "cx-flow-choices" + (cards ? " cx-flow-cards" : " cx-flow-radios"));
    group.setAttribute("role", "radiogroup");
    // A held stored value outside the options stays choosable, as the select editor keeps one, so opening the editor never loses it.
    const value = context.value, options = field.held && !flowFits(field, value) ? [{ value, label: String(value) }, ...field.options] : field.options;
    const inputs = options.map((option, index) => {
      const item = h("label", cards ? "cx-flow-card" : "cx-flow-radio"), input = h("input", "cx-flow-choice-input"), body = h("span", "cx-flow-card-body"), title = h("span", "cx-flow-card-title");
      input.type = "radio"; input.name = context.id; input.value = String(index); input.checked = option.value === context.value;
      input.disabled = !!option.disabledReason || context.readOnly;
      setText(title, option.label);
      if (option.badge) { const badge = h("span", "cx-flow-badge"); setText(badge, option.badge); title.append(" ", badge); }
      body.appendChild(title);
      const notes = [];
      for (const [text, name] of [[option.description, "cx-flow-card-desc"], [option.disabledReason, "cx-flow-card-reason"]]) if (text) {
        const note = h("span", name); note.id = flowId(context, "o" + index + name.slice(-4)); setText(note, text); body.appendChild(note); notes.push(note.id);
      }
      if (notes.length) input.setAttribute("aria-describedby", notes.join(" "));
      item.append(input, body);
      if (cards) { const mark = h("span", "cx-flow-card-check"); mark.setAttribute("aria-hidden", "true"); item.appendChild(mark); }
      if (input.disabled) item.classList.add("cx-flow-disabled");
      group.appendChild(item);
      return input;
    });
    if (cards) flowCardColumns(group, field, options.length, context.signal);
    return { element: group, control: group, group: true, focus: () => (inputs.find(input => input.checked) || inputs.find(input => !input.disabled))?.focus(),
      getValue: () => { const at = inputs.findIndex(input => input.checked); return at < 0 ? null : options[at].value; } };
  }

  /**
   * The columns of a choice field's cards (docs/flow.md#choice-layouts), from the cards that fit side by side at their smallest
   * width: auto balances the rows (four cards as 4 or 2 + 2, never 3 + 1), row puts every card in one row, grid takes its
   * columns and stack one. A host too narrow for two cards stacks them all.
   */
  function flowCardColumns(group, field, count, signal) {
    // Without a ResizeObserver the cards keep the automatic fill of the stylesheet.
    const set = columns => { group.dataset.cxColumns = String(columns); group.style.setProperty("--cx-flow-card-columns", String(columns)); };
    group.dataset.cxLayout = field.layout;
    if (field.layout === "stack") { set(1); return; }
    if (!global.ResizeObserver) return;
    const fit = () => {
      const style = getComputedStyle(group), gap = parseFloat(style.columnGap) || 0, least = parseFloat(style.getPropertyValue("--cx-size-220px")) || 220;
      const room = Math.max(1, Math.floor((group.clientWidth + gap) / (least + gap)));
      const columns = room < 2 ? 1 : field.layout === "row" ? count : field.layout === "grid" ? Math.min(field.layoutColumns, room, count)
        : Math.ceil(count / Math.ceil(count / Math.min(room, count)));
      set(columns);
    };
    const observer = new ResizeObserver(fit);
    observer.observe(group);
    signal?.addEventListener("abort", () => observer.disconnect(), { once: true });
  }

  // From this many options on, a multiple choice can be searched, scrolls in its own area and selects a whole group at once.
  const FLOW_LONG_CHOICE = 13;

  // Multiple choice: check boxes, grouped when the options name groups, with Select all, Clear and a live count. A long list
  // adds a search box; Select all, Clear and a group's own check box then act on the options the search shows.
  function flowMultiInput(context, field, labels) {
    const group = h("div", "cx-flow-multi"), list = h("div", "cx-flow-multi-list"), count = h("span", "cx-flow-count"), chosen = new Set(context.value || []);
    const long = field.options.length >= FLOW_LONG_CHOICE, entries = [], groups = [];
    group.setAttribute("role", "group");
    count.setAttribute("aria-live", "polite");
    let section = null;
    field.options.forEach((option, index) => {
      if (option.group && option.group !== section?.name) {
        const title = h("div", "cx-flow-multi-group");
        section = { name: option.group, title, box: null };
        if (long && !context.readOnly) {
          const label = h("label", "cx-flow-check"), name = h("span");
          section.box = h("input"); section.box.type = "checkbox"; setText(name, option.group);
          label.append(section.box, name); title.appendChild(label);
          // The box is no answer of its own: the form hears of its options once, when the change below has set them.
          section.box.addEventListener("input", event => event.stopPropagation());
        } else setText(title, option.group);
        groups.push(section); list.appendChild(title);
      }
      const item = h("label", "cx-flow-check"), input = h("input"), text = h("span");
      input.type = "checkbox"; input.value = String(index); input.checked = chosen.has(option.value); input.disabled = !!option.disabledReason || context.readOnly;
      setText(text, option.label);
      item.append(input, text);
      if (option.description || option.disabledReason) { const note = h("span", "cx-flow-card-desc"); note.id = flowId(context, "o" + index); setText(note, option.disabledReason || option.description); item.appendChild(note); input.setAttribute("aria-describedby", note.id); }
      list.appendChild(item);
      entries.push({ input, item, section: option.group ? section : null, words: long ? flowPlain([option.label, option.description, option.group].filter(Boolean).join(" ")) : "" });
    });
    const open = entry => !entry.item.hidden && !entry.input.disabled, members = name => entries.filter(entry => entry.section === name);
    const paint = () => {
      setText(count, fill(labels.flowSelectedCount, { count: entries.filter(entry => entry.input.checked).length, total: entries.length }));
      for (const named of groups) if (named.box) {
        const inside = members(named).filter(open), on = inside.filter(entry => entry.input.checked).length;
        named.box.checked = !!inside.length && on === inside.length; named.box.indeterminate = on > 0 && on < inside.length; named.box.disabled = !inside.length;
      }
    };
    const check = (inside, on) => { for (const entry of inside) if (open(entry)) entry.input.checked = on; };
    const tools = h("div", "cx-flow-multi-tools"), buttons = [];
    if (entries.length > 4 && !context.readOnly) for (const on of [true, false]) {
      const button = h("button", "cx-flow-link"); button.type = "button"; setText(button, on ? labels.flowSelectAll : labels.flowSelectNone);
      button.addEventListener("click", () => { check(entries, on); paint(); group.dispatchEvent(new Event("change", { bubbles: true })); });
      buttons.push(button); tools.appendChild(button);
    }
    tools.appendChild(count);
    group.addEventListener("change", event => {
      const named = groups.find(entry => entry.box === event.target);
      if (named) check(members(named), named.box.checked);
      paint();
    });
    if (long) group.append(...flowChoiceSearch(field, labels, entries, groups, list, buttons, paint));
    group.append(list, tools);
    paint();
    return { element: group, control: group, group: true, focus: () => (entries.find(open)?.input || group.querySelector(".cx-flow-multi-search"))?.focus(),
      getValue: () => field.options.filter((option, index) => entries[index].input.checked).map(option => option.value) };
  }

  // Text as the option search compares it: without case or accents.
  const flowPlain = text => foldText(String(text).normalize("NFD").replace(/\p{M}/gu, ""));

  // The search box of a long multiple choice: every word has to be in an option's text or its group. What it hides keeps its answer.
  function flowChoiceSearch(field, labels, entries, groups, list, buttons, paint) {
    const search = h("input", "cx-flow-input cx-flow-multi-search"), none = h("p", "cx-flow-multi-none");
    search.type = "search"; search.autocomplete = "off"; search.spellcheck = false; search.placeholder = labels.flowSearchOptions;
    search.setAttribute("aria-label", fill(labels.flowSearchOptionsOf, { field: field.label }));
    none.setAttribute("role", "status"); none.hidden = true;
    list.classList.add("cx-flow-multi-long");
    const apply = () => {
      const words = flowPlain(search.value).split(/\s+/).filter(Boolean);
      for (const entry of entries) entry.item.hidden = !words.every(word => entry.words.includes(word));
      for (const named of groups) named.title.hidden = !entries.some(entry => entry.section === named && !entry.item.hidden);
      none.hidden = entries.some(entry => !entry.item.hidden);
      setText(none, none.hidden ? "" : fill(labels.flowSearchNoOptions, { search: search.value.trim() }));
      buttons.forEach((button, index) => setText(button, index ? words.length ? labels.flowSelectNoneShown : labels.flowSelectNone : words.length ? labels.flowSelectAllShown : labels.flowSelectAll));
      paint();
    };
    // Typing here is no answer, so the form never hears of it, and Enter searches rather than moving on.
    search.addEventListener("input", event => { event.stopPropagation(); apply(); });
    search.addEventListener("change", event => event.stopPropagation());
    search.addEventListener("keydown", event => {
      if (event.key === "Enter") { event.preventDefault(); event.stopPropagation(); }
      else if (event.key === "Escape" && search.value) { event.preventDefault(); event.stopPropagation(); search.value = ""; apply(); }
    });
    return [search, none];
  }

  // A text area: same checks as text; Enter makes a new line rather than moving on.
  function flowTextAreaInput(context, field) {
    const area = h("textarea", "cx-flow-input cx-flow-textarea");
    area.rows = field.rows; area.value = context.value ?? ""; area.readOnly = context.readOnly;
    if (field.placeholder) area.placeholder = field.placeholder;
    return { element: area, getValue: () => area.value === "" ? null : area.value };
  }

  // A list: one value per row with Add and Remove; lines pasted into a row become rows of their own.
  function flowListInput(context, field, labels) {
    const group = h("div", "cx-flow-list"), rows = h("ul", "cx-flow-list-items"), add = h("button", "cx-flow-btn cx-flow-list-add");
    group.setAttribute("role", "group");
    add.type = "button"; setText(add, "+ " + labels.flowAdd); add.setAttribute("aria-label", fill(labels.flowAddItem, { field: field.label }));
    const renumber = () => [...rows.children].forEach((row, index) => {
      const input = row.firstChild, remove = row.lastChild;
      input.setAttribute("aria-label", fill(labels.flowItemLabel, { field: field.label, index: index + 1 }));
      remove.setAttribute("aria-label", fill(labels.flowRemoveItem, { item: input.value.trim() || fill(labels.flowItemLabel, { field: field.label, index: index + 1 }) }));
    });
    const row = (value, focus) => {
      const item = h("li", "cx-flow-list-item"), input = h("input", "cx-flow-input"), remove = h("button", "cx-flow-icon-btn");
      input.type = "text"; input.value = value; input.autocomplete = "off"; input.readOnly = context.readOnly;
      if (field.placeholder) input.placeholder = field.placeholder;
      remove.type = "button"; setText(remove, "×"); remove.hidden = context.readOnly;
      remove.addEventListener("click", () => {
        const next = item.nextSibling?.firstChild || item.previousSibling?.firstChild;
        item.remove(); if (!rows.children.length) row("", false);
        renumber(); (next || add).focus(); group.dispatchEvent(new Event("change", { bubbles: true }));
      });
      input.addEventListener("keydown", event => { if (event.key === "Enter" && !event.isComposing) { event.preventDefault(); if (!context.readOnly) row("", true); } });
      input.addEventListener("input", renumber);
      input.addEventListener("paste", event => {
        if (context.readOnly) { event.preventDefault(); return; }
        const text = event.clipboardData?.getData("text") || "", lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
        if (lines.length < 2) return;
        event.preventDefault();
        input.value = lines[0];
        let after = item;
        for (const line of lines.slice(1, 1000)) { const added = row(line, false); rows.insertBefore(added, after.nextSibling); after = added; }
        renumber(); group.dispatchEvent(new Event("change", { bubbles: true }));
      });
      item.append(input, remove); rows.appendChild(item);
      if (focus) { renumber(); input.focus(); }
      return item;
    };
    for (const value of context.value?.length ? context.value : [""]) row(value, false);
    add.hidden = context.readOnly;
    add.addEventListener("click", () => row("", true));
    group.append(rows, add);
    renumber();
    return { element: group, control: group, group: true, focus: () => (rows.querySelector("input[aria-invalid]") || rows.querySelector("input"))?.focus(),
      // Marks the rows whose values fail (the group's message says why), rather than every row.
      flag: bad => rows.querySelectorAll("input").forEach(input => { if (bad(input.value.trim())) input.setAttribute("aria-invalid", "true"); else input.removeAttribute("aria-invalid"); }),
      getValue: () => [...rows.querySelectorAll("input")].map(input => input.value.trim()).filter(Boolean) };
  }

  // A secret: masked, with a reveal button. Its value lives in the input only; the view keeps it in a closure, never in state.
  function flowSecretInput(context, field, view, keeps = view.keeps(field)) {
    const labels = view.labels;
    const container = field.section?.label || (view.model.steps.length > 1 ? field.step?.title : null);
    const box = h("div", "cx-flow-secret"), input = h("input", "cx-flow-input");
    const reveal = field.reveal ? h("button", "cx-flow-btn cx-flow-reveal") : null;
    const show = shown => {
      input.type = shown ? "text" : "password";
      if (reveal) {
        reveal.setAttribute("aria-pressed", String(shown));
        const action = shown ? labels.flowSecretHide : labels.flowSecretShow;
        const name = fill(shown ? labels.flowSecretConceal : labels.flowSecretReveal, { action, field: field.label });
        setText(reveal, action);
        reveal.setAttribute("aria-label", container ? fill(labels.flowSecretContext, { name, context: container }) : name);
      }
    };
    show(false);
    input.autocomplete = "new-password"; input.spellcheck = false; input.readOnly = context.readOnly;
    box.appendChild(input);
    if (reveal) {
      reveal.type = "button";
      reveal.addEventListener("click", () => show(input.type === "password"));
      box.appendChild(reveal);
    }
    // A stored secret the reader may clear: the toggle replaces keeping it with removing it, which the submission says.
    const cleared = view.cleared.has(field.id);
    if (view.clears(field) && !context.readOnly) {
      const toggle = h("button", "cx-flow-btn cx-flow-clear-secret"), action = cleared ? labels.flowSecretRestore : labels.flowSecretClear;
      const name = fill(labels.flowSecretConceal, { action, field: field.label });
      toggle.type = "button";
      toggle.setAttribute("aria-pressed", String(cleared));
      toggle.setAttribute("aria-label", container ? fill(labels.flowSecretContext, { name, context: container }) : name);
      setText(toggle, action);
      toggle.addEventListener("click", () => {
        view.clearSecret(field, !cleared);
        const fv = view.fields.get(field.id);
        fv?.mount(null);
        fv?.element.querySelector(".cx-flow-clear-secret")?.focus();
      });
      box.appendChild(toggle);
    }
    if (cleared) { input.disabled = true; if (reveal) reveal.disabled = true; }
    return { element: box, control: input, secret: true, hint: cleared ? labels.flowSecretClearedHint : keeps ? labels.flowSecretHint : null, conceal: () => show(false),
      getValue: () => cleared ? "" : input.value, clear: () => { input.value = ""; } };
  }

  // A duration: a whole number and a unit, or seconds with up to seven decimals, written as ISO 8601 (PT15M, PT1.5S). A starting
  // value shows in the largest unit that divides it (seconds join the units when it needs them) and, left as it is, stays as it came.
  // Seconds keep seven decimals: finer ones, or a fraction on a total too large to tell them apart, would be rounded.
  const flowTickExact = total => Number.isInteger(total) || total < 2 ** 29 && Number(total.toFixed(7)) === total;
  function flowDurationInput(context, field, labels) {
    const group = h("div", "cx-flow-duration"), amount = h("input", "cx-flow-input cx-flow-amount"), unit = h("select", "cx-flow-input cx-flow-unit");
    group.setAttribute("role", "group");
    amount.type = "text"; amount.inputMode = "decimal"; amount.autocomplete = "off"; amount.readOnly = context.readOnly; unit.disabled = context.readOnly;
    unit.setAttribute("aria-label", labels.flowUnit);
    amount.setAttribute("aria-labelledby", context.id + "-label");
    const seconds = context.value == null ? null : flowSeconds(context.value);
    const units = seconds % FLOW_UNITS[field.units[0]] && !field.units.includes("seconds") ? ["seconds", ...field.units] : field.units;
    for (const name of units) unit.add(new Option(labels["flowUnit" + name[0].toUpperCase() + name.slice(1)], name));
    const start = seconds == null ? units[Math.min(1, units.length - 1)] : seconds === 0 ? units[0] : [...units].reverse().find(name => seconds % FLOW_UNITS[name] === 0) || units[0];
    unit.value = start;
    if (seconds != null) amount.value = numberFormat(context.locale, 0, 7).format(seconds / FLOW_UNITS[start]);
    group.append(amount, unit);
    const shown = amount.value + "|" + start, unchanged = () => amount.value + "|" + unit.value === shown;
    const read = () => amount.value.trim() === "" ? null : editParseNumber(amount.value, context.locale);
    return { element: group, control: group, group: true, amount, describes: amount, focus: () => amount.focus(),
      error: () => { if (unchanged()) return null; if (editNumberPlain(amount.value, context.locale) !== null && Number.isNaN(read())) return labels.numberTooPrecise; const value = read(), size = FLOW_UNITS[unit.value], total = value * size; return value !== null && !(value >= 0 && (size === 1 || Number.isInteger(value)) && Number.isSafeInteger(Math.ceil(total)) && flowTickExact(total) && flowTicks(flowDuration(total)) !== null) ? fill(labels.flowDurationInvalid, { field: field.label }) : null; },
      getValue: () => { const value = read(); return unchanged() ? context.value ?? null : value === null ? null : flowDuration(value * FLOW_UNITS[unit.value]); } };
  }
