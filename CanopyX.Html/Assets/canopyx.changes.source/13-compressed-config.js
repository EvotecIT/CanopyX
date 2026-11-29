  // An HTML writer can embed a changes document as a base64 LZ4 block
  // (https://github.com/lz4/lz4/blob/dev/doc/lz4_Block_format.md).
  // Decode only at mount, synchronously like ordinary JSON, including beforeprint mounts.
  function readChangeConfig(config) {
    const invalid = () => new Error("CanopyX: invalid compressed change list.");
    const size = config.bytes, data = config.data;
    if (config.protocol !== PROTOCOL || config.type !== "changes" || config.encoding !== "lz4-base64" || typeof config.id !== "string" ||
        Object.keys(config).length !== 6 || !Number.isInteger(size) || size < 1 || size > 64 * 1024 * 1024 ||
        typeof data !== "string" || !data.length || data.length >= size || data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw invalid();

    const block = atob(data);
    const decoded = new Uint8Array(size);
    let input = 0, output = 0;
    const byte = () => {
      if (input >= block.length) throw invalid();
      return block.charCodeAt(input++);
    };
    const length = short => {
      if (short !== 15) return short;
      let total = short, extra;
      do { extra = byte(); total += extra; } while (extra === 255);
      return total;
    };
    while (input < block.length) {
      const token = byte(), literals = length(token >> 4);
      if (literals > block.length - input || literals > size - output) throw invalid();
      for (let end = input + literals; input < end;) decoded[output++] = byte();
      if (input === block.length) {
        if (output !== size || literals < 5) throw invalid();
        const view = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(decoded));
        if (view?.protocol !== PROTOCOL || view.type !== "changes" || view.id !== config.id) throw invalid();
        return view;
      }

      const offset = byte() | (byte() << 8), match = length(token & 15) + 4;
      if (offset === 0 || offset > output || size - output < 12 || match > size - output - 5) throw invalid();
      // LZ4 permits a match to overlap bytes written by this very match.
      for (let end = output + match; output < end; output++) decoded[output] = decoded[output - offset];
    }

    throw invalid();
  }
