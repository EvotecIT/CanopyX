  // ---------- flow: reading the flow document (docs/flow.md#the-flow-document) ----------
  // The document is checked once, strictly: unknown properties, bad identifiers, values that do not fit their field and
  // conditions that name unknown fields or depend on each other in a circle are refused, as the C# writer refuses them.
  // The result is the flow's model: its steps, sections and fields, ready for the view (40-flow-view.js).
  const FLOW_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
  // A field type's value kind for the shared checks (forms part): numbers, date-and-time moments, lists, durations or text.
  const FLOW_KINDS = { text: "text", number: "number", date: "text", datetime: "datetime", time: "text", select: "text", toggle: "text", lookup: "text",
    choice: "text", multiChoice: "list", textarea: "text", list: "list", secret: "text", duration: "duration", custom: "text", records: "records", pick: "pick", rating: "number", signature: "signature", file: "file" };
  const FLOW_UNITS = { seconds: 1, minutes: 60, hours: 3600, days: 86400 };
  const flowFail = problem => { throw new Error("CanopyX: " + problem + "."); };
  const flowIs = value => value !== null && typeof value === "object" && !Array.isArray(value);
  const flowEmpty = value => value == null || value === "" || Array.isArray(value) && !value.length;
  const flowScalar = value => typeof value === "string" || typeof value === "boolean" || Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER;
  // Host-connected features (checks, host options, pickers, records, drafts and presets, the preview, the command, task lists,
  // dialogs, deep links, an endpoint, the review page's consent) ship in lazy parts of their own (Build/parts.json). Each
  // registers here what it reads and draws; the shell loads the parts a document names (flowFeatures in 50-flow-shell.js) before reading it. The
  // first names keep the order in which the review page shows what their parts add.
  const FLOW_HOST = { drafts: 0, checks: 0, preview: 0, command: 0, consent: 0 };
  /** Calls a hook of each feature part that has one: finish (after reading the steps), document (the flow-wide keys), built
   *  (a step), review, confirm, proposal, settled. */
  const flowEach = (hook, ...args) => { for (const feature of Object.values(FLOW_HOST)) feature?.[hook]?.(...args); };
  const flowHost = name => FLOW_HOST[name] || flowFail("the flow-" + name + " part did not load");

  function flowKeys(object, allowed, what) {
    if (!flowIs(object)) flowFail(what + " must be an object");
    for (const key of Object.keys(object)) if (!allowed.includes(key)) flowFail(what + " has an unknown property '" + key + "'");
  }
  function flowString(value, max, what, required) {
    if (value === undefined && !required) return undefined;
    if (typeof value !== "string" || !/\S/.test(value) || value.length > max) flowFail(what + " needs visible text of at most " + max + " characters");
    return value;
  }
  function flowName(value, what) {
    if (typeof value !== "string" || !FLOW_NAME.test(value)) flowFail(what + " must be a letter, then up to 63 letters, digits, - or _");
    return value;
  }
  const flowFlag = (value, what) => { if (value !== undefined && typeof value !== "boolean") flowFail(what + " must be true or false"); return value === true; };

  const FLOW_TICKS_PER_SECOND = 10000000n;
  // Keep duration limits at TimeSpan precision, even when seconds as a Number would round distinct values together.
  function flowTicks(text) {
    const match = typeof text === "string" && /^P(?=[0-9T])(?:(\d{1,9})D)?(?:T(?=[0-9])(?:(\d{1,9})H)?(?:(\d{1,9})M)?(?:(\d{1,9})(?:\.(\d{1,7}))?S)?)?$/.exec(text);
    if (!match) return null;
    const seconds = Number(match[1] || 0) * 86400 + Number(match[2] || 0) * 3600 + Number(match[3] || 0) * 60 + Number(match[4] || 0);
    const ticks = BigInt(seconds) * FLOW_TICKS_PER_SECOND + BigInt((match[5] || "").padEnd(7, "0"));
    return ticks <= 9223372036854775807n ? ticks : null;
  }
  const flowSeconds = text => { const ticks = flowTicks(text); return ticks === null ? null : Number(ticks / FLOW_TICKS_PER_SECOND) + Number(ticks % FLOW_TICKS_PER_SECOND) / 1e7; };
  function flowDuration(seconds) {
    if (!seconds) return "PT0S";
    let whole = Math.floor(seconds), part = Math.round((seconds - whole) * 1e7);
    if (part === 1e7) { whole++; part = 0; }
    const days = Math.floor(whole / 86400), hours = Math.floor(whole % 86400 / 3600), minutes = Math.floor(whole % 3600 / 60),
      rest = whole % 60 + (part ? "." + String(part).padStart(7, "0").replace(/0+$/, "") : "");
    return "P" + (days ? days + "D" : "") + (hours || minutes || rest !== "0" ? "T" + (hours ? hours + "H" : "") + (minutes ? minutes + "M" : "") + (rest !== "0" ? rest + "S" : "") : "");
  }

  /** Whether a value fits a field. Held initial values relax only choice, list and records limits. */
  function flowFits(field, value, held) {
    if (value === null) return field.type !== "secret";
    // Options a host loads can change: a value of theirs fits by its shape, and the loaded options decide the rest.
    const listed = item => field.host || field.search ? flowScalar(item) : field.options.some(option => option.value === item);
    switch (field.type) {
      case "number": return Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER;
      case "toggle": return typeof value === "boolean";
      case "date": return typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value + "T00:00:00Z")) && new Date(value + "T00:00:00Z").toISOString().startsWith(value);
      case "time": return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
      case "datetime": return typeof value === "string" && /^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,7})?)?(Z|[+-](0\d|1[0-3]):[0-5]\d|[+-]14:00)$/.test(value) && flowFits({ type: "date" }, value.slice(0, 10)) && Number.isFinite(Date.parse(value.replace(/(\.\d{3})\d+/, "$1")));
      case "select": case "choice": case "lookup": return held ? flowScalar(value) : listed(value);
      case "multiChoice": return Array.isArray(value) && value.every(listed) && new Set(value).size === value.length;
      case "list": return Array.isArray(value) && value.length <= (held ? 10000 : 1000) && value.every(item => typeof item === "string" || held && item === null);
      case "duration": return flowTicks(value) !== null;
      case "rating": return Number.isInteger(value) && value >= 1 && value <= field.scale;
      case "signature": return flowHost("signature").fits(field, value);
      case "file": return flowHost("file").fits(field, value);
      case "secret": return false;
      case "pick": case "records": return flowHost(field.type).fits(field, value, held);
      case "custom": return flowScalar(value) || Array.isArray(value) && value.length <= 1000 && value.every(flowScalar);
      default: return typeof value === "string";
    }
  }

  const FLOW_FIELD_KEYS = ["id", "type", "label", "help", "placeholder", "emptyText", "required", "readOnly", "default", "when", "width", "parameter", "path", "sensitive",
    "validation", "options", "display", "layout", "layoutColumns", "onText", "offText", "rows", "step", "seconds", "keepWhenBlank", "clearable", "reveal", "units", "editor", "source", "dependsOn", "columns", "scale", "mask", "accept", "maxBytes", "multiple"];
  const FLOW_RULE_KEYS = ["min", "max", "minLength", "maxLength", "pattern", "message", "minItems", "maxItems", "item", "itemPattern", "format"];

  function flowField(raw, step, section, model) {
    flowKeys(raw, FLOW_FIELD_KEYS, "A flow field");
    const id = flowName(raw.id, "A field id");
    if (model.fields.has(id)) flowFail("the field id '" + id + "' is used twice");
    if (model.fields.size >= 1000) flowFail("a flow holds at most 1000 fields");
    if (!Object.hasOwn(FLOW_KINDS, raw.type) || (raw.type === "pick") !== (step.type === "pick")) flowFail("field " + id + " has an unknown type");
    const type = raw.type, rules = raw.validation === undefined ? {} : raw.validation, bad = problem => flowFail("field " + id + " " + problem);
    flowKeys(rules, FLOW_RULE_KEYS, "The validation of field " + id);
    const field = { id, type, kind: FLOW_KINDS[type], step, section, label: flowString(raw.label, 200, "Field " + id + "'s label", true),
      help: flowString(raw.help, 1000, "Field " + id + "'s help"), placeholder: flowString(raw.placeholder, 256, "Field " + id + "'s placeholder"),
      emptyText: flowString(raw.emptyText, 200, "Field " + id + "'s empty text"),
      required: flowFlag(raw.required, "required"), readOnly: flowFlag(raw.readOnly, "readOnly"), sensitive: flowFlag(raw.sensitive, "sensitive"),
      width: raw.width ?? "full", parameter: raw.parameter, path: raw.path, display: raw.display, layout: raw.layout ?? "auto", layoutColumns: raw.layoutColumns ?? 2, rows: raw.rows ?? 4, reveal: raw.reveal !== false,
      onText: flowString(raw.onText, 60, "onText"), offText: flowString(raw.offText, 60, "offText"), keepWhenBlank: raw.keepWhenBlank, clearable: raw.clearable === true, host: false, search: false, dependsOn: [], raw };
    if (!["full", "half"].includes(field.width)) bad("has an unknown width");
    if (field.parameter !== undefined && (typeof field.parameter !== "string" || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(field.parameter))) bad("has an invalid parameter name");
    if (field.path !== undefined && (typeof field.path !== "string" || !/^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$/.test(field.path) || field.path.length > 256)) bad("has an invalid path");
    if (raw.keepWhenBlank !== undefined && (type !== "secret" || typeof raw.keepWhenBlank !== "boolean")) bad("can keep a blank value only as a secret");
    if (raw.reveal !== undefined && (type !== "secret" || typeof raw.reveal !== "boolean")) bad("has a reveal setting but is not a secret");
    if (raw.clearable !== undefined && (type !== "secret" || typeof raw.clearable !== "boolean" || raw.clearable && (field.required || raw.keepWhenBlank === false)))
      bad("can be cleared only as an optional secret that keeps a blank value");
    if ((raw.onText !== undefined || raw.offText !== undefined) && type !== "toggle") bad("names on and off texts but is not a toggle");
    if (raw.rows !== undefined && (type !== "textarea" || !Number.isInteger(raw.rows) || raw.rows < 2 || raw.rows > 20)) bad("needs 2 to 20 rows, as a text area only");
    if (raw.display !== undefined && (type !== "choice" || !["cards", "list"].includes(raw.display))) bad("has an unknown display");
    if (raw.layout !== undefined && (type !== "choice" || raw.display === "list" || !["auto", "row", "grid", "stack"].includes(raw.layout))) bad("has an unknown layout");
    if (raw.layoutColumns !== undefined && (raw.layout !== "grid" || !Number.isInteger(raw.layoutColumns) || raw.layoutColumns < 2 || raw.layoutColumns > 6)) bad("needs 2 to 6 layout columns, as a grid layout only");
    if (raw.editor !== undefined ? type !== "custom" || typeof raw.editor !== "string" || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(raw.editor) : type === "custom") bad("needs an editor name as a custom field only");
    if (raw.step !== undefined && type !== "number") bad("has a step but is not a number");
    if (raw.seconds !== undefined && (type !== "datetime" || typeof raw.seconds !== "boolean")) bad("has seconds but is not a date and time");
    if (raw.scale !== undefined && (type !== "rating" || !Number.isInteger(raw.scale) || raw.scale < 2 || raw.scale > 10)) bad("needs a scale of 2 to 10 stars, as a rating only");
    field.scale = raw.scale ?? 5;
    // A text field's format (an IP address, a GUID, …) and its mask hint; FLOW_FORMATS (55-flow-validate.js) checks the answer.
    if (rules.format !== undefined && (type !== "text" || !Object.hasOwn(FLOW_FORMATS, rules.format))) bad("has an unknown format, or a format but is not a text field");
    if (raw.mask !== undefined && (type !== "text" || typeof raw.mask !== "string" || !/\S/.test(raw.mask) || raw.mask.length > 64)) bad("needs a mask of at most 64 characters, as a text field only");
    if (type === "signature" && (raw.parameter !== undefined || raw.default !== undefined)) bad("is a signature, which has no parameter and no default");
    if (type === "file" && (raw.parameter !== undefined || raw.path !== undefined || raw.default !== undefined)) bad("is a file field, which has no parameter, setting path or default");
    if ((raw.accept !== undefined || raw.maxBytes !== undefined || raw.multiple !== undefined) && type !== "file") bad("has accepted types, a size limit or multiple, which file fields take");
    field.format = rules.format ?? null; field.mask = raw.mask ?? null;
    if (raw.placeholder !== undefined && !["text", "number", "select", "lookup", "textarea", "list"].includes(type)) bad("has a placeholder, which text, number, select, lookup, text area and list fields take");
    // Options: the choices of select, choice and multiple choice fields, and a lookup's fixed suggestions. With source "host"
    // the host's options hook supplies them (as the reader reaches the field, and again when a field it depends on changes).
    const choosing = ["select", "choice", "multiChoice", "lookup"].includes(type);
    // source "host" or "search" and dependsOn come with the flow-options part.
    if (raw.source !== undefined && (raw.source !== "document" || !choosing) || raw.dependsOn !== undefined) flowHost("options").field(field, raw, choosing, bad);
    if (raw.options !== undefined && !choosing) bad("has options but does not choose");
    if (choosing && !field.host && !field.search && !(Array.isArray(raw.options) && raw.options.length)) bad("needs options");
    if (raw.options !== undefined && !Array.isArray(raw.options)) bad("needs a list of options");
    field.options = flowOptions(raw.options || [], bad, type);
    // A records field: rows of typed cells, edited as a small table (the flow-records part).
    if ((raw.columns !== undefined) !== (type === "records")) bad("needs columns as a records field only");
    if (type === "records") field.columns = flowHost("records").columns(raw.columns, bad);
    // The shared rule settings, then the rules only lists, multiple choices and durations know.
    const list = type === "list" || type === "multiChoice" || type === "records" || type === "pick" || type === "file";
    if (list && [rules.min, rules.max, rules.minLength, rules.maxLength, rules.pattern].some(value => value !== undefined)) bad("checks items, not lengths or ranges");
    if (!list && [rules.minItems, rules.maxItems].some(value => value !== undefined) || type !== "list" && (rules.item !== undefined || rules.itemPattern !== undefined)) bad("has rules only lists take");
    if ((rules.min !== undefined || rules.max !== undefined) && !["number", "datetime", "duration"].includes(type)) bad("has a range but is not a number, date and time or duration");
    if ([rules.minLength, rules.maxLength, rules.pattern].some(value => value !== undefined) && !["text", "textarea", "secret"].includes(type)) bad("has lengths or a pattern, which text, text area and secret fields take");
    if (rules.minLength > rules.maxLength) bad("needs the shorter length first");
    const count = value => value === undefined || Number.isInteger(value) && value >= 0 && value <= 1000;
    if (!count(rules.minItems) || !count(rules.maxItems) || rules.minItems > rules.maxItems) bad("needs 0 to 1000 items, the fewest first");
    if (rules.item !== undefined && !["email", "host", "ip", "cidr", "url"].includes(rules.item)) bad("has an unknown item rule");
    let itemPattern = null;
    if (rules.itemPattern !== undefined) try { itemPattern = boundedPattern(rules.itemPattern, true, true); } catch (error) { bad("has an invalid or unsafe item pattern"); }
    const durationRange = type === "duration" ? { min: rules.min === undefined ? undefined : flowTicks(rules.min), max: rules.max === undefined ? undefined : flowTicks(rules.max) } : null;
    if (durationRange && (durationRange.min === null || durationRange.max === null)) bad("needs ISO 8601 durations as its range");
    if (type === "number" && ![rules.min, rules.max].every(bound => bound === undefined || Number.isFinite(bound) && Math.abs(bound) <= Number.MAX_SAFE_INTEGER)) bad("needs numbers as its range");
    if (type === "datetime" && ![rules.min, rules.max].every(bound => bound === undefined || flowFits({ type: "datetime" }, bound))) bad("needs ISO 8601 moments as its range");
    const range = durationRange || rules, low = type === "datetime" && typeof range.min === "string" ? Date.parse(range.min) : range.min, high = type === "datetime" && typeof range.max === "string" ? Date.parse(range.max) : range.max;
    if (low !== undefined && high !== undefined && low > high) bad("needs the lower limit first");
    const shared = formRuleSpec({ step: raw.step, placeholder: raw.placeholder }, { required: field.required, min: durationRange ? undefined : rules.min, max: durationRange ? undefined : rules.max,
      minLength: rules.minLength, maxLength: rules.maxLength, pattern: rules.pattern, message: rules.message }, bad);
    field.spec = Object.freeze({ id, pattern: shared.pattern, rules: shared.rules });
    if (durationRange) field.durationRange = { ...durationRange, minText: rules.min, maxText: rules.max };
    field.items = Object.freeze({ min: rules.minItems, max: rules.maxItems, rule: rules.item, pattern: itemPattern });
    // A file field's accepted types, size limit and multiple come with the flow-file part.
    if (type === "file") flowHost("file").field(field, raw, bad);
    // Durations: the units the reader picks from, smallest first.
    const units = raw.units ?? ["minutes", "hours", "days"];
    if (raw.units !== undefined && type !== "duration" || !Array.isArray(units) || !units.length || units.some(unit => !Object.hasOwn(FLOW_UNITS, unit)) || new Set(units).size !== units.length) bad("has invalid duration units");
    field.units = Object.keys(FLOW_UNITS).filter(unit => units.includes(unit));
    if (raw.default !== undefined && (type === "secret" || list && !Array.isArray(raw.default) || !flowFits(field, raw.default))) bad("has a default that does not fit it");
    field.start = raw.default === undefined ? (list ? [] : null) : raw.default;
    model.fields.set(id, field);
    return field;
  }

  /** Reads and checks a flow document; returns the flow's model. */
  function flowRead(doc) {
    flowKeys(doc, ["kind", "version", "id", "title", "description", "mode", "layout", "density", "timeZone", "steps", "initial", "held", "storedSecrets", "storedRecordSecrets", "baseline", "submit", "hideOptionalMarks", "labels",
      "command", "presets", "draft", "deepLinks", "endpoint"], "A flow document");
    if (doc.kind !== "flow" || doc.version !== 1) flowFail("expected flow document version 1");
    const model = { id: flowName(doc.id, "The flow id"), title: flowString(doc.title, 200, "The flow title", true), description: flowString(doc.description, 1000, "The flow description"),
      mode: doc.mode ?? "linear", density: doc.density ?? "normal", local: doc.timeZone === "local", fields: new Map(), steps: [], sections: new Set(), checks: new Map() };
    if (!["linear", "free", "tasks"].includes(model.mode) || !["compact", "normal", "comfortable"].includes(model.density) || doc.timeZone !== undefined && !["utc", "local"].includes(doc.timeZone)) flowFail("unknown flow mode, density or time zone");
    // The layout: a stepper's orientation; a dialog or drawer container and its launch button come with the flow-dialog part.
    if (doc.layout !== undefined) flowKeys(doc.layout, ["orientation", "container", "launch", "launchTone", "hideLaunch", "stickyFooter", "hideSingleStepTitle", "hideStepTitlesWithRail", "hideTitle"], "The flow layout");
    model.hideLaunch = flowFlag(doc.layout?.hideLaunch, "hideLaunch");
    if (model.hideLaunch && !["dialog", "drawer"].includes(doc.layout.container)) flowFail("only a dialog or drawer flow has a launch button to hide");
    model.stickyFooter = doc.layout?.stickyFooter === undefined || flowFlag(doc.layout.stickyFooter, "stickyFooter");
    model.hideSingleStepTitle = flowFlag(doc.layout?.hideSingleStepTitle, "hideSingleStepTitle");
    model.hideStepTitlesWithRail = flowFlag(doc.layout?.hideStepTitlesWithRail, "hideStepTitlesWithRail");
    model.hideTitle = flowFlag(doc.layout?.hideTitle, "hideTitle");
    if (model.hideTitle && doc.layout.container !== undefined && doc.layout.container !== "inline") flowFail("only an inline flow can hide its title; a dialog or drawer is named by it");
    model.hideOptionalMarks = flowFlag(doc.hideOptionalMarks, "hideOptionalMarks");
    if (doc.layout?.launchTone !== undefined && !["dialog", "drawer"].includes(doc.layout.container)) flowFail("only a dialog or drawer flow has a launch tone");
    model.launchTone = flowActionTone(doc.layout?.launchTone, "launch");
    model.orientation = doc.layout?.orientation ?? "auto";
    if (!["auto", "horizontal", "vertical"].includes(model.orientation)) flowFail("the flow layout has an unknown orientation");
    if (!Array.isArray(doc.steps) || !doc.steps.length || doc.steps.length > 64) flowFail("a flow needs 1 to 64 steps");
    for (const [index, raw] of doc.steps.entries()) {
      flowKeys(raw, ["id", "title", "description", "type", "fields", "sections", "when", "optional", "declaration", "changesOnly", "checks", "group", "pick", "confirm", "acknowledge", "preview", "facts"], "A flow step");
      const step = { id: flowName(raw.id, "A step id"), title: flowString(raw.title, 200, "A step title", raw.type !== "review"), description: flowString(raw.description, 1000, "A step description"),
        type: raw.type ?? "form", optional: flowFlag(raw.optional, "optional"), declaration: flowString(raw.declaration, 1000, "The declaration"), changesOnly: raw.changesOnly !== false,
        group: flowString(raw.group, 200, "A step group"), blocks: [], checks: [], raw };
      if (model.steps.some(other => other.id === step.id)) flowFail("the step id '" + step.id + "' is used twice");
      if (!["form", "info", "review", "pick"].includes(step.type)) flowFail("step " + step.id + " has an unknown type");
      // Form and pick steps ask for answers: they validate on Next and count towards a linear flow's progress.
      step.asks = step.type === "form" || step.type === "pick";
      if (step.type === "review" && index !== doc.steps.length - 1) flowFail("the review step must be the last step");
      if (step.type === "review" && (raw.when !== undefined || raw.optional === true || raw.group !== undefined)) flowFail("the review step takes no condition or group and is never optional");
      const reviewKey = ["declaration", "changesOnly", "confirm", "acknowledge", "preview"].find(key => raw[key] !== undefined);
      if (step.type !== "review" && reviewKey) flowFail("only a review step has " + reviewKey);
      if (raw.changesOnly !== undefined && typeof raw.changesOnly !== "boolean") flowFail("changesOnly must be true or false");
      if (step.type !== "form" && (raw.fields !== undefined || raw.sections !== undefined)) flowFail("only a form step has fields and sections");
      if ((raw.pick !== undefined) !== (step.type === "pick")) flowFail("only pick steps require a pick");
      if (raw.fields !== undefined && !Array.isArray(raw.fields) || raw.sections !== undefined && !Array.isArray(raw.sections)) flowFail("fields and sections must be arrays");
      if (raw.fields?.length) step.blocks.push({ section: null, fields: raw.fields.map(field => flowField(field, step, null, model)) });
      if ((raw.sections || []).length > 64) flowFail("step " + step.id + " holds at most 64 sections");
      for (const rawSection of raw.sections || []) {
        flowKeys(rawSection, ["id", "label", "description", "fields", "when", "source", "dependsOn"], "A flow section");
        const section = { id: flowName(rawSection.id, "A section id"), label: flowString(rawSection.label, 200, "A section label", true),
          description: flowString(rawSection.description, 1000, "A section description"), host: false, dependsOn: [], raw: rawSection };
        if (model.sections.has(section.id)) flowFail("the section id '" + section.id + "' is used twice");
        model.sections.add(section.id);
        // A section whose fields the host supplies comes with the flow-options part.
        if (rawSection.source !== undefined || rawSection.dependsOn !== undefined) flowHost("options").section(section, rawSection);
        else if (!Array.isArray(rawSection.fields)) flowFail("section " + section.id + " needs an array of fields");
        step.blocks.push({ section, fields: (rawSection.fields || []).map(field => flowField(field, step, section, model)) });
      }
      if (step.type === "pick") flowHost("pick").read(raw.pick, step, model);
      // The review page shows the host's preview (preview: true says the page needs it); a typed confirmation and an
      // acknowledgement come with the consent part.
      if (step.type === "review") { step.preview = flowFlag(raw.preview, "preview"); if (raw.confirm !== undefined || raw.acknowledge !== undefined) flowHost("consent").read(raw, step); }
      if (raw.checks !== undefined) flowHost("checks").read(raw.checks, step, model);
      model.steps.push(step);
    }
    // Paths name distinct settings: none repeats and none lies inside another, so the patch never writes a setting twice.
    const paths = new Set();
    for (const path of [...model.fields.values()].map(field => field.path).filter(Boolean)) { if (paths.has(path)) flowFail("the path '" + path + "' is used twice"); paths.add(path); }
    for (const path of paths) for (let at = path.indexOf("."); at > 0; at = path.indexOf(".", at + 1)) if (paths.has(path.slice(0, at))) flowFail("the path '" + path + "' lies inside '" + path.slice(0, at) + "'");
    flowConditions(model);
    flowEach("finish", model);
    flowEditMode(doc, model);
    // The flow-wide host settings, each read by its part: the container, the equivalent command, presets and drafts, deep
    // links and an endpoint. The shell loads the part of each key the document uses (flowFeatures in 50-flow-shell.js).
    Object.assign(model, { container: "inline", command: null, presets: [], draft: "none", deepLinks: false, endpoint: null });
    if (doc.storedRecordSecrets !== undefined && !FLOW_HOST.records) flowFail("stored record secrets need a records field");
    flowEach("document", doc, model);
    if (doc.submit !== undefined) flowKeys(doc.submit, ["label", "tone"], "The flow's submit");
    model.submitTone = flowActionTone(doc.submit?.tone, "submit");
    model.submitLabel = flowString(doc.submit?.label, 80, "The submit label");
    model.labels = doc.labels;
    return model;
  }

  function flowActionTone(tone, action) {
    if (tone === undefined) return "primary";
    if (!["primary", "danger", "neutral"].includes(tone)) flowFail("unknown " + action + " tone");
    return tone;
  }

  // Edit mode: the values being edited, the held ones among them, the secrets already stored and the host's revision of them.
  function flowEditMode(doc, model) {
    // held lists exactly the fields whose initial value does not fit but can be held.
    const badMarks = () => flowFail("held lists fields with initial values, once each");
    const marks = doc.held === undefined ? [] : doc.held;
    if (!Array.isArray(marks)) badMarks();
    const held = new Set(marks);
    if (held.size !== marks.length) badMarks();
    if (doc.initial !== undefined) {
      if (!flowIs(doc.initial)) flowFail("initial must be an object of field values");
      for (const [id, value] of Object.entries(doc.initial)) {
        const field = model.fields.get(id), marked = held.delete(id);
        if (!field || field.type === "secret" || field.type === "file" || flowFits(field, value) === marked || marked && !flowFits(field, value, true)) flowFail("initial value does not fit field " + id);
        field.held = marked;
      }
    }
    if (held.size) badMarks();
    model.initial = doc.initial ? { ...doc.initial } : null;
    if (doc.storedSecrets !== undefined && (!Array.isArray(doc.storedSecrets) || doc.storedSecrets.some(id => model.fields.get(id)?.type !== "secret") || new Set(doc.storedSecrets).size !== doc.storedSecrets.length))
      flowFail("storedSecrets lists only secret fields");
    model.stored = new Set(doc.storedSecrets || []);
    if (doc.baseline !== undefined && (typeof doc.baseline !== "string" || !doc.baseline.length || doc.baseline.length > 256)) flowFail("the baseline is 1 to 256 characters");
    model.baseline = doc.baseline ?? null;
    if (!model.initial && (model.stored.size || model.baseline !== null)) model.initial = {};
  }
