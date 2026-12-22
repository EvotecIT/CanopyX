  // ---------- large rows: the order of a query's rows ----------
  const LARGE_INTEGER = 15;

  /** Row numbers in the order of ties: as supplied, or by identity (gridIdOrder); null when identities need comparing. */
  async function tieOrder(view, rows, each) {
    const count = rows.length, supplied = view.rowOrder === "supplied";
    const perm = new Uint32Array(count);
    let ordered = true;
    await each(count, LARGE_BLOCK, (from, to) => { for (let i = from; i < to; i++) perm[i] = i; });
    if (!supplied) await each(count - 1, LARGE_BLOCK, (from, to) => { for (let i = from; i < to; i++) if (gridIdOrder(rows[i].id, rows[i + 1].id) > 0) return ordered = false; });
    if (ordered) return perm;
    // Canonical integers come first, as numbers; the other identities follow as texts.
    const numbers = new Float64Array(count), texts = new Array(count);
    let exact = true;
    await each(count, LARGE_BLOCK, (from, to) => {
      for (let i = from; i < to; i++) {
        const id = rows[i].id, integer = gridIntegerId(id);
        if (integer && id.length > LARGE_INTEGER) return exact = false;
        numbers[i] = integer ? Number(id) : NaN; texts[i] = integer ? null : id;
      }
    });
    return exact ? byWords(perm, [await textRanks(texts, false, each), ...await numberWords(numbers, false, each)], each) : null;
  }

  /** The rows in the query's order, exactly as gridOrderRows puts them, or null when a column needs its comparator. */
  async function orderLargeRows(view, rows, query, columns, each) {
    const words = [];
    for (const sort of query.sort) {
      const column = await columnWords(rows, columns.get(sort.column), sort.direction, each);
      if (!column) return null;
      words.unshift(...column);
    }
    let perm = await tieOrder(view, rows, each);
    if (!perm) return null;
    perm = await byWords(perm, words, each);
    const ordered = [];
    await each(perm.length, LARGE_BLOCK, (from, to) => { for (let i = from; i < to; i++) ordered.push(rows[perm[i]]); });
    return ordered;
  }
