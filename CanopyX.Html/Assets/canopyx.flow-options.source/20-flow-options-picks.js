  // ---------- the flow-options part: options the host finds as the reader types (docs/flow.md#searching-for-options) ----------
  Object.assign(FlowView.prototype, {
    /** Asks the host for the options that match a text; a failure reads in the suggestion list. */
    async searchOptions(field, text, signal) {
      const controller = new AbortController();
      signal.addEventListener("abort", () => controller.abort(), { once: true });
      const answer = await this.timed("options", stop => {
        if (typeof this.hooks.options !== "function") throw new Error(this.labels.flowNoHostHook);
        return this.hooks.options(field.id, this.getValues(), { signal: stop, search: text.trim() });
      }, controller);
      if (answer.cancelled) throw new DOMException("", "AbortError");
      try {
        if (answer.failed) flowFail(answer.failed);
        if (!Array.isArray(answer.value)) flowFail("the options hook answers a list of options");
        return flowOptions(answer.value, message => flowFail("the options of " + field.id + " " + message), field.type).filter(option => !option.disabledReason);
      } catch (error) {
        if (!answer.failed) this.report(error, "options");
        throw new Error(fill(this.labels.flowOptionsFailed, { message: answer.failed || error.message }));
      }
    },
    /** Keeps the label of an option the reader picked, for the review page and the next time the field is drawn. */
    rememberOption(field, option) {
      field.options = [...field.options.filter(known => known.value !== option.value), option];
    }
  });

  /** A multiple choice the host searches: one search box, and a chip with Remove for every answer. */
  FLOW_HOST.options.picks = (context, field, view) => {
    const group = h("div", "cx-flow-picks"), list = h("ul", "cx-flow-picks-list"), labels = view.labels;
    const chosen = new Map((context.value || []).map(value => [value, field.options.find(option => option.value === value)?.label ?? String(value)]));
    // Only a pick or a removal changes the answer: an unanswered field the reader only searched in stays unanswered.
    let picked = false;
    const changed = () => { picked = true; paint(); group.dispatchEvent(new Event("change", { bubbles: true })); };
    const editor = context.readOnly ? null : EDIT_EDITORS.lookup.create({ ...context, value: null, text: "",
      lookup: async (text, signal) => (await context.lookup(text, signal)).filter(option => !chosen.has(option.value)),
      remember: option => { view.rememberOption(field, option); chosen.set(option.value, option.label); editor.control.value = ""; changed(); } }, () => view.moving);
    const input = editor?.control;
    const paint = () => {
      list.hidden = !chosen.size;
      list.replaceChildren(...[...chosen].map(([value, label]) => {
        const item = h("li", "cx-flow-pick-chip"), name = h("span");
        setText(name, label); item.append(name);
        if (editor) {
          const remove = h("button", "cx-flow-pick-remove");
          remove.type = "button"; setText(remove, "×"); remove.setAttribute("aria-label", fill(labels.flowRemoveItem, { item: label }));
          remove.addEventListener("click", () => { chosen.delete(value); changed(); input.focus(); });
          item.append(remove);
        }
        return item;
      }));
      // The search box says what is chosen already, since the chips are not part of it.
      if (input) input.setAttribute("aria-description", [...chosen.values()].join(", "));
    };
    group.setAttribute("role", "group"); group.append(list);
    if (editor) {
      input.classList.add("cx-flow-input"); input.setAttribute("aria-label", field.label);
      // Text in the search box is no answer until one is picked: the form hears each keystroke, as for a lookup, so text nobody
      // picked is held as the field's error, but no change, which only the picks make.
      editor.element.addEventListener("change", event => event.stopPropagation());
      input.addEventListener("keydown", event => {
        if (event.key === "Backspace" && !input.value && chosen.size) { event.preventDefault(); chosen.delete([...chosen.keys()].pop()); changed(); }
      });
      group.append(editor.element);
    }
    paint();
    return { element: group, control: group, group: true, describes: input, focus: () => input?.focus(), getValue: () => picked || context.value != null ? [...chosen.keys()] : null,
      error: () => input?.value.trim() ? fill(labels.gridEditChoice, { column: field.label }) : null, destroy: () => editor?.destroy() };
  };
