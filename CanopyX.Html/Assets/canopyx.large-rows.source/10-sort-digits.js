  // ---------- large rows: sort keys as 16-bit digits (docs/large-data.md) ----------
  // Ordering a million rows with a comparator spends most of its time calling it. This part gives every sort column a
  // number per row instead, and orders the rows by the 16-bit digits of those numbers, from the least significant one up:
  // a few passes over typed arrays, whose steps yield to the page. The order is exactly gridKeyCompare's.
  //   a column of few distinct values  the rank of each value, which gridKeyCompare itself works out
  //   numbers and dates                the bits of the number, arranged so that they compare as unsigned integers
  //   other texts                      the rank of each text (20-text-ranks.js)
  // each(count, block, step) runs step(from, to) over blocks of 0..count and pauses between them; a step that returns
  // false ends the loop.
  const LARGE_BLOCK = 4096, LARGE_VALUES = 4096, LARGE_LAST = 0xffffffff;

  /** Orders perm (row numbers) by one digit of each row's word; rows with equal digits keep their order. */
  async function byDigit(perm, words, shift, each) {
    const count = perm.length, starts = new Uint32Array(65536);
    if (!count) return perm;
    await each(count, LARGE_BLOCK, (from, to) => { for (let i = from; i < to; i++) starts[words[perm[i]] >>> shift & 65535]++; });
    // A digit every row shares orders nothing.
    if (starts[words[perm[0]] >>> shift & 65535] === count) return perm;
    for (let digit = 0, start = 0; digit < 65536; digit++) { const size = starts[digit]; starts[digit] = start; start += size; }
    const next = new Uint32Array(count);
    await each(count, LARGE_BLOCK, (from, to) => { for (let i = from; i < to; i++) { const row = perm[i]; next[starts[words[row] >>> shift & 65535]++] = row; } });
    return next;
  }
  async function byWords(perm, words, each) {
    for (const word of words) perm = await byDigit(await byDigit(perm, word, 0, each), word, 16, each);
    return perm;
  }

  /** The low and high words of numbers, ordered like the numbers; NaN stands for an empty cell, which is last in either direction. */
  async function numberWords(numbers, descending, each) {
    const low = new Uint32Array(numbers.length), high = new Uint32Array(numbers.length), float = new Float64Array(1), bits = new Uint32Array(float.buffer);
    float[0] = 1;
    const top = bits[1] ? 1 : 0;
    await each(numbers.length, LARGE_BLOCK, (from, to) => {
      for (let i = from; i < to; i++) {
        const number = numbers[i];
        if (number !== number) { low[i] = high[i] = LARGE_LAST; continue; }
        // Adding zero turns a negative zero into zero, which compares as equal.
        float[0] = (descending ? -number : number) + 0;
        const negative = bits[top] >>> 31;
        low[i] = negative ? ~bits[1 - top] : bits[1 - top];
        high[i] = negative ? ~bits[top] : bits[top] ^ 0x80000000;
      }
    });
    return [low, high];
  }

  // The time of a date as the C# writer writes it, "2026-01-02T03:04:05Z" with or without three decimals, or NaN for
  // any other text, which gridScalar then checks and parses. Days after the 28th are left to it too.
  function plainTime(text) {
    const size = text.length;
    if (size !== 20 && size !== 24 || text.charCodeAt(size - 1) !== 90 || text.charCodeAt(4) !== 45 || text.charCodeAt(7) !== 45 ||
        text.charCodeAt(10) !== 84 || text.charCodeAt(13) !== 58 || text.charCodeAt(16) !== 58 || size === 24 && text.charCodeAt(19) !== 46) return NaN;
    let valid = true;
    const pair = at => {
      const tens = text.charCodeAt(at) - 48, ones = text.charCodeAt(at + 1) - 48;
      if (tens < 0 || tens > 9 || ones < 0 || ones > 9) valid = false;
      return tens * 10 + ones;
    };
    const century = pair(0), month = pair(5), day = pair(8), hour = pair(11), minute = pair(14), second = pair(17);
    let year = century * 100 + pair(2), millisecond = 0;
    if (size === 24) { const last = text.charCodeAt(22) - 48; if (last < 0 || last > 9) valid = false; millisecond = pair(20) * 10 + last; }
    if (!valid || month < 1 || month > 12 || day < 1 || day > 28 || hour > 23 || minute > 59 || second > 59) return NaN;
    // Days since 1970 in the proleptic Gregorian calendar, counted in years that start in March.
    if (month < 3) year--;
    const days = 365 * year + Math.floor(year / 4) - Math.floor(year / 100) + Math.floor(year / 400) + Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 719469;
    return (((days * 24 + hour) * 60 + minute) * 60 + second) * 1000 + millisecond;
  }

  /** The words that order rows by a column, least significant first, or null when only a comparison orders its values. */
  async function columnWords(rows, column, direction, each) {
    const id = column.id, count = rows.length, descending = direction === "desc", ordered = !!column.valueOrder?.length;
    if (column.kind !== "text" && !ordered) {
      const numbers = new Float64Array(count), dates = column.kind === "datetime";
      let plain = true;
      await each(count, LARGE_BLOCK / 2, (from, to) => {
        for (let i = from; i < to; i++) {
          const cell = rows[i].cells[id];
          let key = dates && typeof cell === "string" ? plainTime(cell) : NaN;
          if (key !== key) {
            key = gridSortScalar(cell, column);
            if (key === null) key = NaN; else if (typeof key !== "number") return plain = false;
          }
          numbers[i] = key;
        }
      });
      return plain ? numberWords(numbers, descending, each) : null;
    }
    const keys = [], codes = new Uint32Array(count);
    let seen = new Map(), texts = false, others = false, numeric = false;
    await each(count, LARGE_BLOCK, (from, to) => {
      for (let i = from; i < to; i++) {
        let key = gridSortScalar(rows[i].cells[id], column);
        if (key !== null) {
          if (typeof key === "number") numeric = true;
          else if (typeof key === "string") texts = true;
          else if (ordered) others = true;
          else { key = String(key); texts = true; }
        }
        keys.push(key);
        if (!seen) continue;
        let code = seen.get(key);
        if (code === undefined) {
          if (seen.size === LARGE_VALUES) { seen = null; continue; }
          seen.set(key, code = seen.size);
        }
        codes[i] = code;
      }
    });
    if (seen) {
      const values = [...seen.keys()], ranks = new Uint32Array(values.length);
      const sorted = values.map((_, code) => code).sort((a, b) => gridKeyCompare(values[a], values[b], column, direction));
      for (let i = 1; i < sorted.length; i++) ranks[sorted[i]] = ranks[sorted[i - 1]] + (gridKeyCompare(values[sorted[i - 1]], values[sorted[i]], column, direction) ? 1 : 0);
      await each(count, LARGE_BLOCK, (from, to) => { for (let i = from; i < to; i++) codes[i] = ranks[codes[i]]; });
      return [codes];
    }
    if (ordered || others || numeric && texts) return null;
    if (numeric) return numberWords(Float64Array.from(keys, key => key === null ? NaN : key), descending, each);
    return [await textRanks(keys, descending, each)];
  }
