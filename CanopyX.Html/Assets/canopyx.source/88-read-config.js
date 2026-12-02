  // A single synchronous LZ4 block decoder for HTML configurations and the legacy changes envelope.
  function decodeConfigBlock(data, size, invalid) {
    if (!Number.isInteger(size) || size < 1 || size > 256 * 1024 * 1024 ||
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
        return decoded;
      }

      const offset = byte() | (byte() << 8), match = length(token & 15) + 4;
      if (offset === 0 || offset > output || size - output < 12 || match > size - output - 5) throw invalid();
      // LZ4 permits a match to overlap bytes written by this very match.
      for (let end = output + match; output < end; output++) decoded[output] = decoded[output - offset];
    }

    throw invalid();
  }

  // Read the configuration without mounting the view or reading its row chunks.
  function readConfig(script) {
    const encoding = script.getAttribute("data-cx-encoding");
    if (encoding === null && script.type !== "application/octet-stream") return JSON.parse(script.textContent);
    if (encoding !== "lz4-base64" || script.type !== "application/octet-stream")
      throw new Error("CanopyX: unsupported view configuration encoding.");
    const invalid = () => new Error("CanopyX: invalid compressed view configuration.");
    const size = script.getAttribute("data-cx-bytes"), checksum = script.getAttribute("data-cx-checksum");
    if (!/^[1-9][0-9]{0,8}$/.test(size ?? "") || !/^[0-9a-f]{8}$/.test(checksum ?? "")) throw invalid();
    const bytes = decodeConfigBlock(script.textContent, Number(size), invalid);
    let hash = 2166136261;
    for (let index = 0; index < bytes.length; index++) hash = Math.imul(hash ^ bytes[index], 16777619);
    if ((hash >>> 0) !== parseInt(checksum, 16)) throw invalid();
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  }
