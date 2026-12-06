// A command palette: a trigger shaped like a search field opens a modal dialog that searches the host's items, lists them
// under their groups and opens the one the reader picks. Ctrl+K, or Cmd+K on a Mac, opens the first palette on the page.
// Matching follows tree search: every query word starts a word of the item, case and accents aside. Items whose label
// matches rank above those that match only in their detail, group or keywords; then a label equal to the query, then one that
// starts with it. The UI entry point carries no folding table, so the palette folds with the browser's Unicode normalization.
// A host that ranks its own results marks them order "supplied": they follow the ranked items in the order given. An item
// marked order "last", such as a link to every result, ends its group, moves that group to the end and survives the limit.
const paletteFold = value => String(value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const paletteWords = value => paletteFold(value).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const paletteMatches = (have, asked) => asked.every(word => have.some(own => own.startsWith(word)));
const paletteTiers = { supplied: 4, last: 5 };
const paletteCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
UI_IMPL.palette = (root, options = {}, signal) => {
  const labels = UI_TOOLS.labels(options.labels), part = name => root.querySelector('[data-cx-part="' + name + '"]');
  const trigger = part('trigger'), dialog = part('dialog'), input = dialog?.querySelector('input'), list = part('list'), status = part('status');
  if (!trigger || !dialog || !input || !list) throw new Error('CanopyX: a palette needs its trigger, dialog, field and list.');
  const limit = Number(options.limit ?? root.dataset.limit ?? 50);
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new Error('CanopyX: a palette lists 1 to 500 results.');
  const text = value => value == null ? '' : String(value);
  const check = value => {
    if (!Array.isArray(value)) throw new Error('CanopyX: palette items are an array.');
    const ids = new Set();
    return value.map(item => {
      if (!item || typeof item.id !== 'string' || !item.id || typeof item.label !== 'string' || !item.label.trim())
        throw new Error('CanopyX: a palette item needs an id and a label.');
      if (ids.has(item.id)) throw new Error('CanopyX: two palette items share the id "' + item.id + '".');
      ids.add(item.id);
      return Object.freeze({ ...item, keywords: Object.freeze(Array.isArray(item.keywords) ? item.keywords.map(text) : []) });
    });
  };
  const index = items => items.map(item => ({ item, label: paletteWords(item.label),
    all: paletteWords([item.label, item.detail, item.group, ...item.keywords].map(text).join(' ')) }));
  const read = () => JSON.parse(part('items')?.textContent || '[]');
  let entries = index(check(options.items ?? read())), shown = [], active = -1;
  const overlay = UI_TOOLS.overlay(dialog, { kind: 'palette', trigger, modal: true, initialFocus: () => input }, signal);

  function results(query) {
    const asked = paletteWords(query), phrase = asked.join(' ');
    // Without a query every item matches and ranks alike, even a label with no words, so the items keep their order.
    const rank = entry => {
      if (!paletteMatches(entry.all, asked)) return -1;
      const label = entry.label.join(' ');
      return paletteTiers[entry.item.order]
        || (!paletteMatches(entry.label, asked) ? 3 : asked.length && label === phrase ? 0 : label.startsWith(phrase) ? 1 : 2);
    };
    const hits = entries.map((entry, at) => ({ item: entry.item, at, rank: rank(entry) })).filter(hit => hit.rank >= 0)
      .sort((a, b) => a.rank - b.rank || (a.rank < 4 && asked.length && paletteCollator.compare(a.item.label, b.item.label))
        || a.at - b.at);
    // Items marked last are never cut: the limit drops the other results first.
    let room = limit - hits.filter(hit => hit.rank > 4).length;
    const found = hits.filter(hit => hit.rank > 4 || room-- > 0).map(hit => hit.item);
    // Each group stays together, in the order its best result reached; keys move through the rows in that order. An item
    // marked last moves its group to the end, so it stays the last row.
    const groups = new Map();
    for (const item of found) {
      const name = item.group || '', group = groups.get(name) || [];
      if (item.order === 'last') groups.delete(name);
      groups.set(name, group);
      group.push(item);
    }
    return [...groups.values()].flat();
  }
  function render() {
    shown = results(input.value);
    list.replaceChildren();
    let box = null, group = null, heading = 0;
    shown.forEach((item, i) => {
      if (!box || (item.group || '') !== group) {
        group = item.group || '';
        box = h('div', 'cx-palette-group'); box.setAttribute('role', 'group');
        if (group) {
          const head = h('div', 'cx-palette-heading'); head.id = root.id + '-group-' + ++heading; head.setAttribute('role', 'presentation');
          setText(head, group); box.setAttribute('aria-labelledby', head.id); box.append(head);
        }
        list.append(box);
      }
      const option = h('div', 'cx-palette-option'), main = h('span', 'cx-palette-text'), label = h('span', 'cx-palette-label');
      option.id = root.id + '-option-' + i; option.dataset.index = String(i); option.dataset.cxItem = item.id;
      option.setAttribute('role', 'option'); option.setAttribute('aria-selected', 'false');
      setText(label, item.label); main.append(label);
      if (item.detail) { const detail = h('span', 'cx-palette-detail'); setText(detail, item.detail); main.append(detail); }
      option.append(main);
      if (item.badge) {
        const badge = h('span', 'cx-palette-badge'); setText(badge, item.badge);
        if (item.tone) badge.dataset.tone = item.tone;
        option.append(badge);
      }
      box.append(option);
    });
    if (!shown.length) { const empty = h('div', 'cx-palette-empty'); setText(empty, labels.paletteNoMatches); list.append(empty); }
    if (status) setText(status, shown.length ? fill(labels.paletteResults, { count: shown.length }) : labels.paletteNoMatches);
    setActive(shown.length ? 0 : -1);
  }
  function setActive(i) {
    const options$ = list.querySelectorAll('[role="option"]');
    options$[active]?.setAttribute('aria-selected', 'false');
    active = i;
    const option = options$[i];
    if (!option) { input.removeAttribute('aria-activedescendant'); return; }
    option.setAttribute('aria-selected', 'true'); input.setAttribute('aria-activedescendant', option.id);
    option.scrollIntoView?.({ block: 'nearest' });
  }
  // Only an address a link could open: a fragment, a relative path, or one with the page's own or a web protocol.
  const openable = target => {
    try { const url = new URL(target, location.href); return url.protocol === location.protocol || /^https?:$/.test(url.protocol); }
    catch { return false; }
  };
  function choose(i) {
    const item = shown[i];
    if (!item) return;
    // A host that cancels the event opens the item itself.
    if (!overlay.close('select')) return;
    const go = UI_TOOLS.emit(root, 'palette', 'select', { id: item.id, item }, true);
    if (go && item.target && openable(item.target)) location.assign(item.target);
  }
  function open(query = '') {
    input.value = text(query);
    if (!overlay.opened && !overlay.open({ modal: true })) return false;
    render(); input.select();
    return true;
  }
  input.addEventListener('input', render, { signal });
  input.addEventListener('keydown', event => {
    if (event.isComposing) return;
    const count = shown.length;
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && count) {
      event.preventDefault(); setActive(((active < 0 ? -1 : active) + (event.key === 'ArrowDown' ? 1 : count - 1)) % count);
    } else if (event.key === 'Enter' && active >= 0) { event.preventDefault(); choose(active); }
  }, { signal });
  list.addEventListener('click', event => {
    const option = event.target.closest?.('[role="option"]');
    if (option && list.contains(option)) choose(Number(option.dataset.index));
  }, { signal });
  list.addEventListener('pointermove', event => {
    const option = event.target.closest?.('[role="option"]');
    if (option && Number(option.dataset.index) !== active) setActive(Number(option.dataset.index));
  }, { signal });
  // The dialog fills its box, so a click on the dialog element itself landed on the backdrop.
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) overlay.close('dismiss');
  }, { signal });
  trigger.addEventListener('click', () => open(), { signal });

  if (options.shortcut ?? root.dataset.shortcut !== 'false') {
    const shortcuts = PAGE.paletteShortcuts ??= new Map();
    const key = part('shortcut');
    const advertise = owns => {
      if (owns) trigger.setAttribute('aria-keyshortcuts', 'Control+K Meta+K');
      else trigger.removeAttribute('aria-keyshortcuts');
      if (key) key.hidden = !owns;
    };
    const owner = () => [...shortcuts.keys()].find(palette => palette.isConnected);
    const refresh = () => {
      const current = owner();
      for (const [palette, showShortcut] of shortcuts) showShortcut(palette === current);
    };
    if (key) setText(key, /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘K' : 'Ctrl K');
    shortcuts.set(root, advertise);
    refresh();
    document.addEventListener('keydown', event => {
      if (event.altKey || event.shiftKey || !(event.ctrlKey || event.metaKey) || event.key?.toLowerCase() !== 'k' || owner() !== root) return;
      event.preventDefault();
      if (overlay.opened) overlay.close('shortcut'); else open();
    }, { signal });
    signal.addEventListener('abort', () => {
      shortcuts.delete(root);
      advertise(false);
      refresh();
    }, { once: true });
  }

  return {
    open, close: () => overlay.close('api'),
    setItems(items) { entries = index(check(items)); if (overlay.opened) render(); },
    getState: () => ({ open: overlay.opened, query: input.value, results: shown.map(item => item.id) }),
    focus: () => trigger.focus()
  };
};
