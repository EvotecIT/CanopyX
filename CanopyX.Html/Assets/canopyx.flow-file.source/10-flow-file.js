  // ---------- the flow-file part: file fields (docs/flow-inputs.md#files) ----------
  // A drop zone around a native file input. Each file is read to base64, and the answer is an array of { name, type, size, data }
  // (empty when nothing is chosen), which the server checks too (CanopyFlowFileValues, CanopyFlowFileRules). A file that is too
  // large or of a type the field does not accept is refused with a message; files never go into drafts or presets.
  const FLOW_PART_LABELS = {
    flowFileChoose: "Choose a file",
    flowFileChooseMany: "Choose files",
    flowFileDrop: "or drop it here",
    flowFileDropMany: "or drop them here",
    flowFileRemove: "Remove {file}",
    flowFileEntry: "{file} ({size})",
    flowFileReading: "Reading {file}…",
    flowFileTooLarge: "{file} is larger than {max}.",
    flowFileNotAccepted: "{file} is not a type this field accepts.",
    flowFileUnreadable: "{file} could not be read."
  };
  Object.assign(FLOW_LABELS, FLOW_PART_LABELS);

  const FLOW_FILE_LIMIT = 67108864, FLOW_FILE_DEFAULT = 4194304, FLOW_FILE_COUNT = 20;
  // An accepted type: an extension (.pem, .tar.gz) or a MIME type, whose subtype may be * (image/*). CanopyFlowFileValues agrees.
  const FLOW_FILE_ACCEPT = /^(?:\.[A-Za-z0-9][A-Za-z0-9._+-]{0,31}|[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}\/(?:\*|[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}))$/;
  const FLOW_FILE_KEYS = ["name", "type", "size", "data"];
  const flowFileName = name => typeof name === "string" && name.length >= 1 && name.length <= 255 && !/[\\/\u0000-\u001f]/.test(name);

  /** Whether a file is one the field accepts: an extension matches the name's end in any case; a MIME type matches exactly or by its * subtype. */
  function flowFileAccepts(field, name, type) {
    if (!field.accept.length) return true;
    const lower = name.toLowerCase(), mime = (type || "").toLowerCase();
    return field.accept.some(item => {
      const rule = item.toLowerCase();
      if (rule.startsWith(".")) return lower.endsWith(rule) && lower.length > rule.length;
      const [kind, subtype] = rule.split("/");
      return subtype === "*" ? mime.startsWith(kind + "/") : mime === rule;
    });
  }

  /** Whether an item has the answer's shape: a file name without a path, the type, the byte length and that many bytes in standard base64. */
  function flowFileShape(item) {
    if (!flowIs(item) || Object.keys(item).length !== 4 || !FLOW_FILE_KEYS.every(key => Object.hasOwn(item, key))) return false;
    const { name, type, size, data } = item;
    if (!flowFileName(name) || typeof type !== "string" || type.length > 255 || /[\u0000-\u001f]/.test(type) || !Number.isSafeInteger(size) || size < 0 || size > FLOW_FILE_LIMIT) return false;
    const padding = (3 - size % 3) % 3;
    return typeof data === "string" && data.length === Math.ceil(size / 3) * 4 && /^[A-Za-z0-9+/]*={0,2}$/.test(data) && data.length - data.replace(/=+$/, "").length === padding;
  }

  /** Why a file cannot be added to the field, or null. */
  function flowFileRefusal(field, file, labels, lang) {
    if (file.size > field.maxBytes) return fill(labels.flowFileTooLarge, { file: file.name, max: flowBytesText(field.maxBytes, labels, lang) });
    return flowFileAccepts(field, file.name, file.type) ? null : fill(labels.flowFileNotAccepted, { file: file.name });
  }

  FLOW_HOST.file = {
    /** Reads accept, maxBytes and multiple; item counts apply only to a field that takes several files, at most 20. */
    field(field, raw, bad) {
      const accept = raw.accept;
      if (accept !== undefined && (!Array.isArray(accept) || !accept.length || accept.length > 20 || accept.some(item => typeof item !== "string" || !FLOW_FILE_ACCEPT.test(item)) ||
          new Set(accept.map(item => item.toLowerCase())).size !== accept.length)) bad("needs 1 to 20 different accepted types: MIME types such as application/pdf or image/png, or extensions such as .pem");
      if (raw.maxBytes !== undefined && !(Number.isInteger(raw.maxBytes) && raw.maxBytes >= 1 && raw.maxBytes <= FLOW_FILE_LIMIT)) bad("needs maxBytes from 1 to 67108864");
      if (raw.multiple !== undefined && typeof raw.multiple !== "boolean") bad("needs multiple as true or false");
      field.accept = accept ? accept.slice() : []; field.maxBytes = raw.maxBytes ?? FLOW_FILE_DEFAULT; field.multiple = raw.multiple === true;
      if (!field.multiple && (field.items.min !== undefined || field.items.max !== undefined)) bad("counts files only when it takes several");
      if (field.items.min > FLOW_FILE_COUNT || field.items.max > FLOW_FILE_COUNT) bad("takes at most 20 files");
    },
    fits: (field, value) => Array.isArray(value) && value.length <= (field.multiple ? FLOW_FILE_COUNT : 1) && value.every(flowFileShape),
    /** Required, the counts, then each file's size and type. */
    problem(view, field, value) {
      const labels = view.labels, rules = field.items;
      if (!value.length) return field.required ? field.spec.rules.message || fill(labels.gridEditRequired, { column: field.label }) : null;
      if (rules.min !== undefined && value.length < rules.min) return field.spec.rules.message || fill(labels.flowItemsMin, { field: field.label, min: rules.min });
      const max = field.multiple ? rules.max ?? FLOW_FILE_COUNT : 1;
      if (value.length > max) return field.spec.rules.message || fill(labels.flowItemsMax, { field: field.label, max });
      for (const item of value) { const refusal = flowFileRefusal(field, item, labels, view.lang); if (refusal) return refusal; }
      return null;
    },
    input: (context, field, view) => flowFileInput(context, field, view),
    display: (view, value) => value.map(item => fill(view.labels.flowFileEntry, { file: item.name, size: flowBytesText(item.size, view.labels, view.lang) })).join(", ")
  };
