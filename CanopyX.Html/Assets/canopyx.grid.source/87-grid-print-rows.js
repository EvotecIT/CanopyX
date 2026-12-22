  // ---------- rows for the print copy, read at once ----------
  // The browser prints as soon as its beforeprint handlers return, so a waiting grid's rows can't come from the row data part,
  // which reads them in slices, or from DecompressionStream. Compact chunks are parsed and compressed ones inflated here instead.

  let gunzipTable;
  /** The gzip checksum (CRC-32) of bytes. */
  function gunzipChecksum(bytes) {
    gunzipTable ||= Int32Array.from({ length: 256 }, (_, value) => {
      for (let bit = 0; bit < 8; bit++) value = value & 1 ? value >>> 1 ^ 0xEDB88320 : value >>> 1;
      return value;
    });
    let sum = -1;
    for (let index = 0; index < bytes.length; index++) sum = sum >>> 8 ^ gunzipTable[(sum ^ bytes[index]) & 255];
    return ~sum;
  }

  /** Inflates gzip data (RFC 1952) in one step; damaged data throws, as DecompressionStream does. */
  function gunzipNow(bytes) {
    const invalid = () => new Error("CanopyX: invalid compressed row data.");
    const end = bytes.length - 8, trailer = new DataView(bytes.buffer, bytes.byteOffset), size = end < 10 ? 0 : trailer.getUint32(end + 4, true);
    // CanopyX writes the plain ten-byte header. Deflate shrinks data at most about 1,032 times, which bounds the declared size.
    if (end < 10 || bytes[0] !== 31 || bytes[1] !== 139 || bytes[2] !== 8 || bytes[3] || size > end * 1032) throw invalid();
    const out = new Uint8Array(size);
    let from = 10, to = 0, hold = 0, held = 0;
    const need = count => {
      while (held < count) {
        // Zero bits past the end let the last code be looked up; reading further is an error.
        if (from > end + 3) throw invalid();
        hold |= (from < end ? bytes[from] : 0) << held; from++; held += 8;
      }
    };
    const bits = count => { need(count); const value = hold & (1 << count) - 1; hold >>>= count; held -= count; return value; };
    // A table indexed by the next bits gives each code's symbol and length.
    const codes = lengths => {
      const longest = Math.max(...lengths), table = new Uint16Array(1 << longest);
      let code = 0;
      for (let length = 1; length <= longest; length++, code <<= 1) for (let symbol = 0; symbol < lengths.length; symbol++) {
        if (lengths[symbol] !== length) continue;
        let reversed = 0;
        for (let bit = 0; bit < length; bit++) reversed |= (code >> bit & 1) << length - 1 - bit;
        for (; reversed < table.length; reversed += 1 << length) table[reversed] = symbol << 4 | length;
        code++;
      }
      return { table, longest };
    };
    const symbol = ({ table, longest }) => {
      need(longest);
      const entry = table[hold & table.length - 1], length = entry & 15;
      if (!length) throw invalid();
      hold >>>= length; held -= length;
      return entry >> 4;
    };
    // Lengths and distances grow by a power of two every few symbols.
    const steps = (count, group, base) => Array.from({ length: count }, (_, i) => {
      const extra = Math.max(0, (i >> group) - 1), start = base;
      base += 1 << extra;
      return [start, extra];
    });
    const lengths = steps(28, 2, 3), distances = steps(30, 1, 1), order = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
    lengths.push([258, 0]);
    for (let last = 0; !last;) {
      last = bits(1);
      const kind = bits(2);
      if (!kind) {
        // A stored block starts at the next whole byte.
        bits(held & 7);
        const count = bits(16); bits(16);
        from -= held >> 3; hold = held = 0;
        if (from + count > end || to + count > size) throw invalid();
        out.set(bytes.subarray(from, from + count), to);
        from += count; to += count;
        continue;
      }
      if (kind === 3) throw invalid();
      let literal, distance;
      if (kind === 1) {
        literal = codes(Array.from({ length: 288 }, (_, i) => i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8));
        distance = codes(Array(30).fill(5));
      } else {
        const literals = bits(5) + 257, total = literals + bits(5) + 1, sizes = Array(19).fill(0), all = [];
        for (let i = 0, count = bits(4) + 4; i < count; i++) sizes[order[i]] = bits(3);
        const reader = codes(sizes);
        while (all.length < total) {
          const next = symbol(reader);
          if (next < 16) { all.push(next); continue; }
          const value = next === 16 ? all[all.length - 1] : 0;
          for (let repeat = next === 16 ? bits(2) + 3 : next === 17 ? bits(3) + 3 : bits(7) + 11; repeat--;) all.push(value);
        }
        literal = codes(all.slice(0, literals)); distance = codes(all.slice(literals, total));
      }
      for (let next; (next = symbol(literal)) !== 256;) {
        if (next < 256) { if (to === size) throw invalid(); out[to++] = next; continue; }
        const run = lengths[next - 257];
        if (!run) throw invalid();
        const count = run[0] + bits(run[1]), back = distances[symbol(distance)];
        if (!back) throw invalid();
        let copy = to - back[0] - bits(back[1]);
        if (copy < 0 || to + count > size) throw invalid();
        for (const stop = to + count; to < stop;) out[to++] = out[copy++];
      }
    }
    if (to !== size || gunzipChecksum(out) !== trailer.getInt32(end, true)) throw invalid();
    return out;
  }

  function base64Bytes(text) {
    if (Uint8Array.fromBase64) return Uint8Array.fromBase64(text);
    const binary = atob(text), bytes = new Uint8Array(binary.length);
    for (let index = 0; index < bytes.length; index++) bytes[index] = binary.charCodeAt(index);
    return bytes;
  }

  /**
   * The rows of row data whose chunks are in the document or in scripts of its element, validated and repaired against the
   * declared columns as the grid does it; null for files and for released chunks.
   */
  function gridRowDataNow(data, declared, element) {
    if (data?.version !== 1 || data.base !== undefined || !Array.isArray(data.columns)) return null;
    const chunks = Array.isArray(data.chunks) ? data.chunks
      : [...element?.querySelectorAll(':scope>script[type="application/x-canopyx-rows"]') || []].map(script => script.textContent);
    if (chunks.length !== (data.chunks.length ?? data.chunks) || chunks.some(chunk => !chunk)) return null;
    const rows = [], columns = data.columns;
    for (let chunk of chunks) {
      if (typeof chunk === "string") chunk = JSON.parse(data.encoding === "gzip" ? new TextDecoder().decode(gunzipNow(base64Bytes(chunk))) : chunk);
      for (const row of chunk) {
        const key = row[0], cells = {};
        for (let index = 1; index < row.length; index++) if (row[index] != null) {
          const id = columns[index - 1];
          // A column named __proto__ is an own property, as JSON.parse makes it in the object form.
          if (id === "__proto__") Object.defineProperty(cells, id, { value: row[index], enumerable: true, writable: true, configurable: true });
          else cells[id] = row[index];
        }
        rows.push(key !== null && typeof key === "object" ? { ...key, cells } : { id: key, cells });
      }
    }
    return rows.length === data.count ? validateGridRows(rows, declared, undefined, repairGridCell) : null;
  }

  // The rows of a shared dataset: those it has loaded, else those in its definition or its element. Several grids of a page
  // read the same dataset, so its rows are kept until the page has printed.
  function gridDatasetRowsNow(id) {
    // The page clears what it kept after printing, also when no copy could be drawn.
    const slot = DATASETS.get(id), kept = PAGE.printing && gridPrintCopies() && (PAGE.printDatasets ||= new Map());
    if (slot?.entry?.rows) return slot.entry.rows;
    if (kept && kept.has(id)) return kept.get(id);
    const element = [...document.querySelectorAll("div.cx-dataset[data-cx-dataset]")].find(item => item.dataset.cxDataset === id);
    const text = element?.querySelector(":scope>script.cx-config")?.textContent, held = text ? JSON.parse(text) : slot?.definition;
    const rows = Array.isArray(held?.rows) ? validateGridRows(held.rows, held.columns, undefined, repairGridCell) : held?.rowData ? gridRowDataNow(held.rowData, held.columns, element) : null;
    kept && kept.set(id, rows);
    return rows;
  }

  // The rows a grid's document or shared dataset holds; null when they come later (files, an address, a host).
  function gridDocumentRows(view, host) {
    try {
      if (view.source?.url !== undefined || view.source?.kind === "host") return null;
      if (view.source?.dataset !== undefined) return gridDatasetRowsNow(view.source.dataset);
      return view.rowData !== undefined ? gridRowDataNow(view.rowData, view.columns, host) : Array.isArray(view.rows) ? view.rows : null;
    } catch (_) { return null; }
  }
