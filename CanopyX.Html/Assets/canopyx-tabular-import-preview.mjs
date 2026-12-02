import { columnTypes, displayValue } from "./canopyx-tabular-import-rows.mjs";

export function element(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  node.append(...children);
  return node;
}

export function choices(entries, selected) {
  return entries.map(([value, name]) => {
    const option = element("option", { value }, name);
    option.selected = value === selected;
    return option;
  });
}

export function renderPreview(host, draft, mapping, headings) {
  const first = headings ? 1 : 0;
  const samples = draft.rows.slice(first, first + 8);
  const count = draft.rows.length - first;
  const headers = mapping.map((column, index) => {
    const number = index + 1;
    const name = element("input", { class: "cx-input", "aria-label": "Column " + number + " name", maxlength: "256" });
    name.value = column.title;
    name.addEventListener("input", () => { column.title = name.value; });
    const types = Object.entries(columnTypes);
    if (column.mixed) types.unshift(["", "Choose a type"]);
    const type = element("select", { class: "cx-select", "aria-label": "Column " + number + " type" },
      ...choices(types, column.type));
    type.addEventListener("change", () => { column.type = type.value; });
    return element("th", { scope: "col" }, name, type);
  });
  const body = samples.map(row => element("tr", {},
    element("th", { scope: "row" }, String(row.at)),
    ...mapping.map((_, column) => {
      const value = displayValue(row.values[column]);
      return element("td", {}, value.length > 128 ? value.slice(0, 128) + "…" : value);
    })));
  const recordCount = count > samples.length ? "first " + samples.length + " of " + count : String(count);
  const table = element("table", {},
    element("caption", {}, "Preview · " + recordCount + (count === 1 ? " data record" : " data records")),
    element("thead", {}, element("tr", {}, element("th", { scope: "col" }, "Record"), ...headers)),
    element("tbody", {}, ...body));
  const region = element("div", {
    class: "cx-tabular-preview", role: "region", "aria-label": "Column mapping and record preview", tabindex: "0"
  }, table);
  region.addEventListener("keydown", event => {
    if (event.target !== region || region.scrollWidth <= region.clientWidth) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    region.scrollBy({ left: (event.key === "ArrowRight" ? 1 : -1) * region.clientWidth / 2 });
  });
  host.replaceChildren(region);
}
