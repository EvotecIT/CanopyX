  // ---------- forms: the built-in typed editors ----------
  // The forms part (Build/parts.json) is the one implementation of editors and field checks behind grid editing, the record
  // drawer's edit form, the calendar's event form and flows (docs/flow.md). It installs into FORMS_IMPL; the parts that
  // need it require it and read their helpers from there.
  // An editor is { create(context) } returning { element, getValue(), focus?(), error?(), destroy?() } (docs/editing.md).
  // getValue returns the raw cell value; error returns a message while the input is not a value yet (text in a number
  // field, half a date); the built-in editors use the column's validation message when it has one. The editor consumes the
  // keys it needs by calling preventDefault (an open lookup list takes Enter and Escape); the grid handles Enter, Tab and
  // Escape otherwise.
  const editPad = (number, width = 2) => String(number).padStart(width, "0");

  function editInput(context, type = "text") {
    const input = h("input", "cx-editor");
    input.type = type; input.autocomplete = "off";
    if (typeof context.editor.placeholder === "string") input.placeholder = context.editor.placeholder;
    return input;
  }

  // The group and decimal separators of the page language; numbers are read as people of that language type them, as plain text
  // ("1234.5") or null. editParseNumber is its number, NaN also when a number cannot hold every digit; editNumberError says which.
  const EDIT_NUMBER_LOCALES = new Map();
  function editNumberPlain(text, locale) {
    let format = EDIT_NUMBER_LOCALES.get(locale);
    if (!format) {
      let number;
      try { number = new Intl.NumberFormat(locale || undefined); } catch (error) { number = new Intl.NumberFormat(); }
      const digits = new Map();
      for (let digit = 0; digit < 10; digit++) digits.set(number.formatToParts(digit).find(part => part.type === "integer").value, String(digit));
      format = { parts: number.formatToParts(-1234567.8), digits };
      if (EDIT_NUMBER_LOCALES.size >= 32) EDIT_NUMBER_LOCALES.delete(EDIT_NUMBER_LOCALES.keys().next().value);
      EDIT_NUMBER_LOCALES.set(locale, format);
    }
    const parts = format.parts;
    const group = parts.find(part => part.type === "group")?.value ?? ",", decimal = parts.find(part => part.type === "decimal")?.value ?? ".";
    let source = Array.from(text.trim(), digit => format.digits.get(digit) ?? digit).join("").replace(/[\u061c\u200e\u200f]/g, "").replace(/\u2212/g, "-");
    // Group separators count only before the decimal separator, in groups of three digits ("1.5" is not 15 in German) or of
    // the language's own size after the last three (12,34,567 in India). Any space or apostrophe stands for the language's.
    const pieces = source.split(decimal), whole = pieces[0], spaced = !group.trim();
    if (pieces.length > 2) return null;
    const groups = whole.replace(/^[-+]/, "").split(spaced ? /[\s\u00a0\u202f]/ : /['\u2019]/.test(group) ? /['\u2019]/ : group);
    const sizes = parts.filter(part => part.type === "integer").map(part => part.value.length);
    const grouped = size => groups[0].length > 0 && groups[0].length <= size && groups.every((digits, index) => /^\d+$/.test(digits) &&
      (!index || digits.length === (index === groups.length - 1 ? 3 : size)));
    if (groups.length > 1 && !grouped(3) && !grouped(sizes[sizes.length - 2])) return null;
    source = (/^[-+]/.test(whole) ? whole[0] : "") + groups.join("") + (pieces.length > 1 ? "." + pieces[1] : "");
    return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(source) ? source : null;
  }
  function editParseNumber(text, locale) {
    const plain = editNumberPlain(text, locale);
    return plain !== null && numberKept(plain) ? Number(plain) : NaN;
  }
  function editNumberError(text, context) {
    if (!text.trim() || !Number.isNaN(editParseNumber(text, context.locale))) return null;
    return editNumberPlain(text, context.locale) !== null ? context.labels.numberTooPrecise :
      context.rules?.message || fill(context.labels.gridEditNumber, { column: context.column.title });
  }

  // A moment's date and time parts in the grid's time zone, and a moment back from such parts, as ISO with Z.
  function editMoment(value, local) {
    const date = typeof value === "string" ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return null;
    const get = name => date[(local ? "get" : "getUTC") + name]();
    const seconds = get("Seconds"), milliseconds = get("Milliseconds");
    const time = editPad(get("Hours")) + ":" + editPad(get("Minutes")) +
      (seconds || milliseconds ? ":" + editPad(seconds) + (milliseconds ? "." + editPad(milliseconds, 3) : "") : "");
    return { date: editPad(get("FullYear"), 4) + "-" + editPad(get("Month") + 1) + "-" + editPad(get("Date")), time };
  }
  function editFromParts(date, time, local) {
    const [clock, fraction = ""] = time.split("."), milliseconds = Number(fraction.padEnd(3, "0"));
    const [year, month, day] = date.split("-").map(Number), [hours, minutes, seconds = 0] = clock.split(":").map(Number);
    const moment = gridMomentFromParts(year, month, day, hours, minutes, seconds, local);
    if (!moment || !Number.isInteger(milliseconds) || milliseconds < 0 || milliseconds > 999) return null;
    moment.setUTCMilliseconds(milliseconds);
    return moment.toISOString().replace(".000Z", "Z");
  }

  // Date, time and date-and-time. On a datetime column the input shows the moment in the grid's time zone (local or UTC)
  // and writes it back as ISO with Z: a date keeps the time of day, a time keeps the date. On a text column the value is
  // the input's own text (yyyy-MM-dd, HH:mm or yyyy-MM-ddTHH:mm).
  function editDateEditor(context, withDate, withTime) {
    const local = context.timeZone === "local", moment = context.column.kind === "datetime";
    const input = editInput(context, withDate && withTime ? "datetime-local" : withDate ? "date" : "time");
    const parts = moment ? editMoment(context.value, local) : null;
    // Any precision is valid, and the browser shows seconds and milliseconds only for a value that has them. An editor with
    // seconds always shows them: a step of a second does that, and milliseconds in the value bring them along.
    if (moment && withTime) input.step = context.editor.seconds && !parts?.time.includes(".") ? "1" : "any";
    const start = !moment ? typeof context.value === "string" ? context.value : "" : !parts ? "" :
      withDate && withTime ? parts.date + "T" + parts.time : withDate ? parts.date : parts.time;
    input.value = start;
    // Native inputs sanitize legacy text they cannot represent. Opening such a value does not edit it.
    const displayed = input.value;
    let changed = false;
    input.addEventListener("input", () => { changed = true; });
    const read = () => {
      if (!changed && input.value === displayed || input.value === start) return context.value ?? null;
      if (!input.value) return null;
      if (!moment) return input.value;
      const [date, time] = withDate && withTime ? input.value.split("T") : withDate ? [input.value, parts ? parts.time : "00:00"] :
        [(parts || editMoment(new Date().toISOString(), local)).date, input.value];
      return editFromParts(date, time, local);
    };
    return { element: input, getValue: read,
      error: () => input.validity?.badInput || moment && input.value && read() === null ? context.rules.message || fill(context.labels.gridEditDate, { column: context.column.title }) : null };
  }

  // A step's decimal places include its exponent; native toFixed accepts at most 100 places.
  function editNumberPlaces(value) {
    const [coefficient, exponent = "0"] = String(value).split("e");
    return Math.max(0, (coefficient.split(".")[1] || "").length - Number(exponent));
  }

  // How many steps a value is from the base, or null for a value between two steps. It may be off by a billionth of a step or
  // by the rounding of the numbers themselves: 1000000.19 is a multiple of 0.01. CommitValidation.OnStep is the server's copy.
  function editStepCount(value, base, step) {
    const count = Math.round((value - base) / step), slack = Math.max(Math.abs(value), Math.abs(base)) * Number.EPSILON * 2;
    return Math.abs(value - (base + count * step)) <= Math.max(step * 1e-9, Math.min(slack, step / 4)) ? count : null;
  }

  // A select's choices, however it is drawn. A value outside the list stays choosable, so opening the editor never loses it.
  function editSelectOptions(context) {
    const options = (context.options || []).slice();
    if (context.value != null && !options.some(option => option.value === context.value))
      options.unshift({ value: context.value, label: context.text || String(context.value) });
    return options;
  }
  // The choice without a value, or null where a required select already has one.
  const editSelectNone = context => !context.rules.required || context.value == null ?
    { value: null, label: context.editor.placeholder || context.labels.gridEditNone } : null;

  // Up to this many options a select is the browser's own list. A longer one is a combobox that searches its options, and shows
  // this many at a time under a note with the full count; the reader gets the next ones at the end of the list.
  const LONG_SELECT = 1000, LONG_SELECT_SHOWN = 100;

  /** A select with a long list: the lookup editor's combobox over the select's own choices. */
  function editLongSelect(context, moving) {
    const options = editSelectOptions(context), none = editSelectNone(context);
    let folded;
    const matches = text => {
      const search = foldText(text.trim()), exact = [], rest = [];
      if (!search) return none ? [none, ...options] : options;
      folded ||= options.map(option => foldText(option.label.trim()));
      options.forEach((option, index) => { if (folded[index] === search) exact.push(option); else if (folded[index].includes(search)) rest.push(option); });
      return [...exact, ...rest];
    };
    return editLookupEditor({ ...context, editor: { ...context.editor, placeholder: context.editor.placeholder || context.labels.gridEditNone },
      whole: { current: options.find(option => option.value === context.value) || null, matches } }, moving);
  }

  const EDIT_EDITORS = {
    text: { create(context) {
      const input = editInput(context);
      input.value = context.initial ?? (context.value == null ? "" : String(context.value));
      return { element: input, getValue: () => input.value === "" && context.value == null ? null : input.value };
    } },

    // Locale-aware text entry; Up and Down step by the editor's step within min and max. With a declared step they go to the
    // next value the step check accepts (its multiples counted from min, or from 0), so they never leave an invalid value.
    number: { create(context) {
      const input = editInput(context), step = context.editor.step || 1, rules = context.rules;
      const decimals = Math.max(editNumberPlaces(step), editNumberPlaces(rules.min ?? 0));
      let plain;
      try { plain = new Intl.NumberFormat(context.locale || undefined, { useGrouping: false, maximumSignificantDigits: 21 }); }
      catch (error) { plain = new Intl.NumberFormat(undefined, { useGrouping: false, maximumSignificantDigits: 21 }); }
      input.inputMode = "decimal";
      input.value = context.initial ?? (typeof context.value === "number" ? plain.format(context.value) : "");
      const read = () => input.value.trim() === "" ? null : editParseNumber(input.value, context.locale);
      input.addEventListener("keydown", event => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown" || event.altKey) return;
        if (context.readOnly) { event.preventDefault(); return; }
        const value = read();
        if (!Number.isNaN(value)) {
          const up = event.key === "ArrowUp", base = rules.min ?? 0, from = value ?? 0;
          // How many steps a value is from the base, rounded down (or up); a value on a step counts as that step.
          const steps = (at, down) => editStepCount(at, base, step) ?? Math[down ? "floor" : "ceil"]((at - base) / step);
          let next = !context.editor.step ? from + (up ? step : -step) : base + (steps(from, up) + (up ? 1 : -1)) * step;
          if (typeof rules.max === "number") next = Math.min(context.editor.step ? base + steps(rules.max, true) * step : rules.max, next);
          if (typeof rules.min === "number") next = Math.max(rules.min, next);
          const places = context.editor.step ? decimals : Math.max(decimals, editNumberPlaces(from));
          input.value = plain.format(places <= 100 ? Number(next.toFixed(places)) : next);
        }
        event.preventDefault();
      });
      return { element: input, getValue: read,
        error: () => editNumberError(input.value, context) };
    } },

    datetime: { create: context => editDateEditor(context, true, true) },
    date: { create: context => editDateEditor(context, true, false) },
    time: { create: context => editDateEditor(context, false, true) },

    // A list of the editor's options.
    select: { create(context, moving) {
      if (context.options?.length > LONG_SELECT) return editLongSelect(context, moving);
      const select = h("select", "cx-editor"), options = editSelectOptions(context), none = editSelectNone(context);
      if (none) select.appendChild(new Option(none.label, ""));
      options.forEach((option, index) => {
        const item = new Option(option.label, String(index));
        item.disabled = !!option.disabledReason;
        select.appendChild(item);
      });
      const at = options.findIndex(option => option.value === context.value);
      select.value = at < 0 ? "" : String(at);
      return { element: select, getValue: () => select.value === "" ? null : options[Number(select.value)].value };
    } },

    toggle: { create(context) {
      const box = h("input", "cx-editor cx-editor-toggle");
      box.type = "checkbox"; box.checked = context.value === true;
      return { element: box, getValue: () => box.checked };
    } },

    lookup: { create: editLookupEditor }
  };
