  // Declarative presentations are shared by ordinary cells, reporting cells, facets and record details.
  DEFAULT_LABELS = Object.freeze(Object.assign({}, DEFAULT_LABELS, {
    gridExpandCell: "{column}: show complete text", gridCloseCell: "Close complete text"
  }));
  const GRID_PRESENTERS_BUILD = DataGrid.prototype.build;
  function gridPresenter(options, column, columns) {
    const kinds = ["link", "icon", "progress", "boolean", "list", "longText", "enum", "state", "change", "statusStrip", "sparklineBars", "sparklineLine", "sparklineArea", "sparklineColumns", "sparklineWinLoss", "bullet", "identifier", "tags", "missing", "structured", "relativeTime", "log", "rating"];
    const invalid = () => { throw new Error("CanopyX: invalid grid presenter or raw column binding."); };
    if (!options || typeof options !== "object" || Array.isArray(options) || !kinds.includes(options.kind)) invalid();
    // Kind-specific options: relative times read dates, logs text; a state pill, its glyphs, bar slots and log line bounds.
    const only = (name, kind, valid) => options[name] !== undefined && (options.kind !== kind || !valid(options[name])) && invalid();
    if (options.kind === "relativeTime" && column.kind !== "datetime" || options.kind === "log" && column.kind !== "text") invalid();
    only("style", "state", value => value === "dot" || value === "pill"); only("slots", "sparklineBars", value => typeof value === "boolean");
    only("split", "log", value => typeof value === "boolean"); only("lines", "log", value => Number.isInteger(value) && value > 0 && value <= 500);
    only("icons", "state", value => value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length <= 512 &&
      Object.entries(value).every(([key, glyph]) => key.length <= 4096 && typeof glyph === "string" && glyph.trim() && glyph.length <= 32));
    if ((options.kind==="progress" || options.kind==="rating" || options.kind==="change" && !options.beforeAfter) && column.kind!=="number" ||
        options.kind==="rating" && (!Number.isInteger(options.maximum) || options.maximum<2 || options.maximum>10) ||
        ["boolean","list","tags"].includes(options.kind) && column.kind!=="text" || options.kind==="link" && column.kind!=="text" && !options.hrefColumn) invalid();
    if (["sparklineArea","sparklineColumns","sparklineWinLoss","bullet"].includes(options.kind) && column.kind !== "number" ||
        options.kind === "bullet" && (typeof options.target !== "number" || !Number.isFinite(options.target) || Math.abs(options.target) > Number.MAX_SAFE_INTEGER)) invalid();
    for (const name of ["newWindow","inverted","mono","stack","higherIsGood","beforeAfter"]) if (options[name]!==undefined && typeof options[name]!=="boolean") invalid();
    for (const name of ["hrefColumn","deltaColumn","secondaryColumn"]) if (options[name]!==undefined) {
      const target=columns.find(item=>item.id===options[name]);
      if (!target || name==="hrefColumn"&&target.kind!=="text" || name==="deltaColumn"&&target.kind!=="number") invalid();
    }
    if (options.kind==="change"&&!options.beforeAfter&&!options.deltaColumn || options.beforeAfter && (options.kind!=="change" || options.deltaColumn!==undefined) || options.kind==="icon"&&(typeof options.glyph!=="string"||!options.glyph.trim()||options.glyph.length>32)) invalid();
    if (options.maximum!==undefined&&(!Number.isFinite(options.maximum)||options.maximum<=0||options.maximum>Number.MAX_SAFE_INTEGER)) invalid();
    if (["list","tags"].includes(options.kind) && (typeof options.separator!=="string"||!options.separator.length||options.separator.length>16||
        options.limit!==undefined&&(!Number.isInteger(options.limit)||options.limit<1||options.limit>16))) invalid();
    if ((options.minimum===undefined)!==(options.scaleMaximum===undefined)||options.minimum!==undefined&&
        (![options.minimum,options.scaleMaximum].every(value=>Number.isFinite(value)&&Math.abs(value)<=Number.MAX_SAFE_INTEGER)||options.minimum>=options.scaleMaximum)) invalid();
    if (options.kind==="structured"&&(options.display!==undefined&&!["count","chips","first"].includes(options.display)||options.limit!==undefined&&(!Number.isInteger(options.limit)||options.limit<1||options.limit>16)||
        options.countText!==undefined&&(typeof options.countText!=="string"||!options.countText.includes("{count}")||options.countText.length>256))) invalid();
    if (options.mark!==undefined&&!['last','worst'].includes(options.mark)) invalid();
    if (options.quietTones!==undefined&&(!Array.isArray(options.quietTones)||options.quietTones.length>16||options.quietTones.some(tone=>typeof tone!=="string"||!/^[a-z][a-z0-9-]{0,31}$/.test(tone)))) invalid();
    if (options.quietStyle!==undefined&&!["muted","plain"].includes(options.quietStyle)) invalid();
    if (options.tones!==undefined&&(!options.tones||typeof options.tones!=="object"||Array.isArray(options.tones)||Object.keys(options.tones).length>512||
        Object.entries(options.tones).some(([key,value])=>key.length>4096||typeof value!=="string"))) invalid();
    if (options.thresholds!==undefined&&(!Array.isArray(options.thresholds)||options.thresholds.length>32||options.thresholds.some((point,index)=>
        !point||!Number.isFinite(point.upperBound)||Math.abs(point.upperBound)>Number.MAX_SAFE_INTEGER||
        typeof point.tone!=="string"||index>0&&options.thresholds[index-1].upperBound>=point.upperBound))) invalid();
  }
  function gridSeries(cell) { return isCellObject(cell)&&cell.series||[]; }
  // Worst-first ranking of tones, shared by the history presenters and reporting group summaries.
  const GRID_TONE_RANK={none:0,neutral:0,success:1,info:2,warning:3,danger:4}, GRID_HISTORY_KINDS=["statusStrip","sparklineBars","sparklineLine"];
  function gridPresenterTone(options,raw,fallback) {
    if (options.tones&&Object.hasOwn(options.tones,String(raw))) return options.tones[String(raw)];
    return options.thresholds?.find(item=>typeof raw==="number"&&raw<=item.upperBound)?.tone || fallback || "neutral";
  }
  function gridPresenterLink(raw) {
    if (typeof raw!=="string"||raw.length>8192||/[\u0000-\u001f\u007f]/.test(raw)||!raw.trim()) return null;
    const value=raw.trim();
    try { const url=new URL(value,document.baseURI);
      if (["http:","https:","mailto:"].includes(url.protocol)) return url.href;
      if (url.protocol==="file:"&&!/^[a-z][a-z\d+.-]*:|^[\\/]{2}|\\/i.test(value)) return url.href;
    } catch (_) { /* Invalid destinations retain plain text. */ }
    return null;
  }
  DataGrid.prototype.build = function () {
    for (const column of this.columns) {
      const options=column.presenter || (column.wrap?{kind:"longText"}:null);
      if (options&&!column.render) { column.render=gridCellRenderer(this,column,options,{link:true}); column.hostRenderer=false; }
    }
    return GRID_PRESENTERS_BUILD.call(this);
  };
