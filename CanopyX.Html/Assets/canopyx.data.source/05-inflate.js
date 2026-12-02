  // ---------- gzip blocks: base64 text of gzip-compressed JSON, inflated with DecompressionStream ----------
  async function inflateRows(text) {
    if (typeof DecompressionStream !== "function") throw new Error("CanopyX: this browser cannot read compressed data.");
    let bytes;
    if (Uint8Array.fromBase64) bytes = Uint8Array.fromBase64(text);
    else {
      const binary = atob(text);
      bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    }
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
  }
