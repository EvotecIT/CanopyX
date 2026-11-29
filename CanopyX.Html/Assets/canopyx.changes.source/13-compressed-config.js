  // CompressChangeList writes an application/json envelope that predates compressed HTML configuration scripts.
  function readChangeConfig(config) {
    const invalid = () => new Error("CanopyX: invalid compressed change list.");
    if (config.protocol !== PROTOCOL || config.type !== "changes" || config.encoding !== "lz4-base64" || typeof config.id !== "string" ||
        Object.keys(config).length !== 6) throw invalid();

    const decoded = decodeConfigBlock(config.data, config.bytes, invalid);
    const view = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(decoded));
    if (view?.protocol !== PROTOCOL || view.type !== "changes" || view.id !== config.id) throw invalid();
    return view;
  }
