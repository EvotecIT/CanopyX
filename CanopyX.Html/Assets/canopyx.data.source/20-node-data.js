  // ---------- node data: the compact nodes of a large inline tree (docs/data-protocol.md, "Node data") ----------
  // The nodes come in one application/x-canopyx-nodes script inside the host: { shapes, values, roots }, as JSON or, with
  // encoding gzip, as base64 text of the gzip-compressed JSON. An object is an array of its values followed by the index of
  // its shape (the list of its keys), an array starts with -1, a number is an index into values, and a text is itself.
  // Top-level nodes are expanded in slices of a few milliseconds that yield to the page between them.
  const NODE_SCRIPTS = ':scope>script[type="application/x-canopyx-nodes"]', NODE_SLICE_MS = 8;
  let nodePauses = null;

  function nodeYield() {
    if (globalThis.scheduler?.yield) return scheduler.yield();
    if (!nodePauses) {
      nodePauses = [];
      const channel = new MessageChannel();
      channel.port1.onmessage = () => nodePauses.shift()?.();
      nodePauses.port = channel.port2;
    }
    return new Promise(resolve => { nodePauses.push(resolve); nodePauses.port.postMessage(0); });
  }

  /** Reads a tree's node data into its roots, before the tree shows them. */
  async function readNodeData(grid) {
    const host = grid.host, view = grid.view, data = view.nodeData, destroyed = () => grid.destroyed;
    // A tree destroyed while the part loaded reads nothing.
    if (destroyed()) throw new DOMException("Grid was destroyed.", "AbortError");
    if (view.roots.length) throw new Error("CanopyX: a view carries roots or nodeData, not both.");
    if (!data || typeof data !== "object" || data.version !== 1 || !validStructuralCount(data.count) || ![undefined, "gzip"].includes(data.encoding) ||
        Object.keys(data).some(key => !/^(version|count|encoding)$/.test(key)))
      throw new Error("CanopyX: invalid tree nodeData.");
    const scripts = host.querySelectorAll(NODE_SCRIPTS);
    if (scripts.length !== 1) throw new Error("CanopyX: the tree has " + scripts.length + " node data scripts, not 1.");
    const active = () => { if (destroyed()) throw new DOMException("Grid was destroyed.", "AbortError"); };
    let text = scripts[0].textContent;
    if (data.encoding) { text = await inflateRows(text); active(); }
    const doc = JSON.parse(text);
    text = null;
    const bad = () => new Error("CanopyX: invalid tree node data.");
    if (!doc || typeof doc !== "object" || !Array.isArray(doc.shapes) || !Array.isArray(doc.values) || !Array.isArray(doc.roots) || doc.roots[0] !== -1) throw bad();
    const shapes = doc.shapes, values = doc.values;
    for (const shape of shapes) if (!Array.isArray(shape) || shape.some(key => typeof key !== "string")) throw bad();
    for (const value of values) if (typeof value !== "string" && !(typeof value === "number" && Number.isFinite(value))) throw bad();
    // Expanded with a stack of open arrays and objects rather than recursion, so one large subtree can yield too. Each array
    // or object takes its place in its parent before its contents are filled in, which keeps the keys in their written order.
    const stack = [], holder = [];
    const place = (target, key, value) => {
      // A key named __proto__ is an own property, as JSON.parse makes it in the object form.
      if (key === "__proto__") Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
      else target[key] = value;
    };
    const open = (item, target, key) => {
      if (typeof item === "number") {
        if (!Number.isInteger(item) || item < 0 || item >= values.length) throw bad();
        return place(target, key, values[item]);
      }
      if (item === null || typeof item !== "object") return place(target, key, item);
      if (!Array.isArray(item) || !item.length) throw bad();
      if (item[0] === -1) {
        const list = new Array(item.length - 1);
        place(target, key, list);
        stack.push({ item, out: list, keys: null, next: 1 });
        return;
      }
      const shape = item[item.length - 1];
      if (!Number.isInteger(shape) || shape < 0 || shape >= shapes.length || shapes[shape].length !== item.length - 1) throw bad();
      const object = {};
      place(target, key, object);
      stack.push({ item, out: object, keys: shapes[shape], next: 0 });
    };
    open(doc.roots, holder, 0);
    let work = 0, started = performance.now();
    while (stack.length) {
      const frame = stack[stack.length - 1], index = frame.next++;
      if (frame.keys) {
        if (index < frame.keys.length) open(frame.item[index], frame.out, frame.keys[index]); else stack.pop();
      } else if (index < frame.item.length) open(frame.item[index], frame.out, index - 1);
      else stack.pop();
      if (++work % 4096 === 0 && performance.now() - started > NODE_SLICE_MS) {
        await nodeYield(); active();
        started = performance.now();
      }
    }
    const roots = holder[0];
    let count = 0;
    const nodes = roots.slice();
    while (nodes.length) {
      const node = nodes.pop();
      count++;
      if (node && Array.isArray(node.children)) for (const child of node.children) nodes.push(child);
    }
    if (count !== data.count) throw new Error("CanopyX: node data holds " + count + " nodes, not " + data.count + ".");
    // The descriptor only carried the nodes here: the view now has its roots, so a host can create a tree from it again.
    delete view.nodeData;
    view.roots = grid.root.inlineItems = roots;
  }
