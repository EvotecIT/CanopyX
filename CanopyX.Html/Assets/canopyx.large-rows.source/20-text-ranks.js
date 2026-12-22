  // ---------- large rows: ranks of texts ----------
  // Texts order by UTF-16 code unit. As many leading units as fit go into one number, in a base as small as the units in
  // use allow; the texts are ordered by it, and those that still tie go round again with their next units. What is left
  // after that (a few texts, or texts that share a very long start) is ordered by comparing.
  const TEXT_WINDOW = 11, TEXT_FEW = 2048, TEXT_ROUNDS = 16;

  /** The rank of every text among them, equal texts sharing one; null has the last rank in either direction. */
  async function textRanks(texts, descending, each) {
    const count = texts.length, ranks = new Uint32Array(count).fill(LARGE_LAST);
    // A column already in order, in either direction, takes one look.
    let previous = null, up = true, down = true, size = 0;
    await each(count, LARGE_BLOCK, (from, to) => {
      for (let i = from; i < to; i++) {
        const text = texts[i];
        if (text === null) continue;
        size++;
        if (previous !== null) { if (text < previous) up = false; else if (text > previous) down = false; }
        previous = text;
      }
    });
    if (up || down) {
      let rank = 0;
      previous = null;
      await each(count, LARGE_BLOCK, (from, to) => {
        for (let i = from; i < to; i++) {
          const text = texts[i];
          if (text === null) continue;
          if (previous !== null && text !== previous) rank++;
          previous = text;
          // Counting down from below the last rank keeps descending ranks under it.
          ranks[i] = up !== descending ? rank : LARGE_LAST - 1 - rank;
        }
      });
      return ranks;
    }

    // Rows whose texts still tie share a group, numbered from 1 in their order; a row whose place is final has 0. Texts are only read in
    // row order, which is how they lie in memory; everything read in sorted order is a typed array.
    const order = new Uint32Array(size), first = new Uint8Array(size), groups = new Uint32Array(count), low = new Uint32Array(count), high = new Uint32Array(count);
    let active = new Uint32Array(size), places = new Uint32Array(size), at = 0;
    await each(count, LARGE_BLOCK, (from, to) => { for (let i = from; i < to; i++) if (texts[i] !== null) { active[at] = i; places[at] = at++; groups[i] = 1; } });
    first[0] = 1;
    for (let round = 0, offset = 0; active.length > TEXT_FEW && round < TEXT_ROUNDS; round++) {
      const used = new Uint32Array(65536), ended = new Uint8Array(count);
      await each(count, LARGE_BLOCK, (from, to) => {
        for (let i = from; i < to; i++) {
          if (!groups[i]) continue;
          const text = texts[i], end = Math.min(text.length, offset + TEXT_WINDOW);
          for (let unit = offset; unit < end; unit++) used[text.charCodeAt(unit)] = 1;
        }
      });
      // The end of a text is 0, so a text comes before the longer ones it starts.
      let base = 1;
      for (let unit = 0; unit < 65536; unit++) if (used[unit]) used[unit] = base++;
      let units = 1;
      while (units < TEXT_WINDOW && base ** (units + 1) <= Number.MAX_SAFE_INTEGER) units++;
      const reach = offset + units;
      await each(count, LARGE_BLOCK, (from, to) => {
        for (let i = from; i < to; i++) {
          if (!groups[i]) continue;
          const text = texts[i], length = text.length;
          let key = 0;
          for (let unit = offset; unit < reach; unit++) key = key * base + (unit < length ? used[text.charCodeAt(unit)] : 0);
          low[i] = key >>> 0; high[i] = key / 4294967296 >>> 0;
          if (length < reach) ended[i] = 1;
        }
      });
      offset = reach;
      const sorted = await byWords(active, [low, high, groups], each), total = sorted.length, starts = new Uint8Array(total + 1);
      starts[0] = starts[total] = 1;
      await each(total, LARGE_BLOCK, (from, to) => {
        for (let i = from; i < to; i++) {
          const row = sorted[i], before = sorted[i - 1];
          order[places[i]] = row;
          if (i && (groups[row] !== groups[before] || low[row] !== low[before] || high[row] !== high[before])) starts[i] = first[places[i]] = 1;
        }
      });
      // Texts that tie and go on are the next round's; ones that tie and have ended are equal.
      let kept = 0, group = 0;
      await each(total, LARGE_BLOCK, (from, to) => {
        for (let i = from; i < to; i++) {
          const row = sorted[i];
          if (starts[i]) group++;
          if (starts[i] && starts[i + 1] || ended[row]) groups[row] = 0;
          else { groups[row] = group; sorted[kept] = row; places[kept++] = places[i]; }
        }
      });
      active = sorted.subarray(0, kept);
    }
    // Each group left holds neighbouring places; it is ordered in itself.
    let from = 0;
    while (from < active.length) {
      let to = from + 1;
      while (to < active.length && groups[active[to]] === groups[active[from]]) to++;
      const start = from, rows = Array.from(active.subarray(from, to)).sort((a, b) => texts[a] < texts[b] ? -1 : texts[a] > texts[b] ? 1 : 0);
      await each(1, 1, () => rows.forEach((row, i) => { order[places[start + i]] = row; if (i && texts[row] !== texts[rows[i - 1]]) first[places[start + i]] = 1; }));
      from = to;
    }
    let rank = -1;
    await each(size, LARGE_BLOCK, (from, to) => { for (let i = from; i < to; i++) { rank += first[i]; ranks[order[i]] = descending ? LARGE_LAST - 1 - rank : rank; } });
    return ranks;
  }
