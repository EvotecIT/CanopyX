import zlib from "node:zlib";

// Reads one entry of a generated workbook and the painted text runs of a generated PDF, without another library.
export function zipEntry(bytes, name) {
  const zip = Buffer.from(bytes), end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  for (let at = zip.readUInt32LE(end + 16), index = 0; index < zip.readUInt16LE(end + 10); index++) {
    const length = zip.readUInt16LE(at + 28), local = zip.readUInt32LE(at + 42);
    if (zip.toString("utf8", at + 46, at + 46 + length) === name) {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28), data = zip.subarray(start, start + zip.readUInt32LE(at + 20));
      return (zip.readUInt16LE(at + 10) === 8 ? zlib.inflateRawSync(data) : data).toString("utf8");
    }
    at += 46 + length + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  throw new Error("Missing workbook entry " + name);
}
function pdfStreams(bytes) {
  return [...Buffer.from(bytes).toString("latin1").matchAll(/stream\r?\n([\s\S]*?)endstream/g)].flatMap(match => {
    try { return [zlib.inflateSync(Buffer.from(match[1], "latin1")).toString("latin1")]; } catch { return []; }
  });
}
// Runs in an embedded font carry two-byte glyph codes, read back through that font's ToUnicode map (each embedded face numbers its
// glyphs itself). Runs in the writer's standard font are WinAnsi bytes.
export function pdfRuns(bytes) {
  const raw = Buffer.from(bytes).toString("latin1"), objects = new Map();
  for (const match of raw.matchAll(/(\d+) 0 obj([\s\S]*?)endobj/g)) objects.set(match[1], match[2]);
  const inflate = body => { const stream = /stream\r?\n([\s\S]*?)endstream/.exec(body || ""); try { return stream ? zlib.inflateSync(Buffer.from(stream[1], "latin1")).toString("latin1") : ""; } catch { return ""; } };
  const fonts = new Map();
  for (const [, name, object] of raw.matchAll(/\/(F\d+) (\d+) 0 R/g)) {
    const unicode = /\/ToUnicode (\d+) 0 R/.exec(objects.get(object) || "");
    if (unicode && !fonts.has(name)) fonts.set(name, pdfGlyphs(inflate(objects.get(unicode[1]))));
  }
  return pdfStreams(bytes).flatMap(content => {
    let glyphs = null;
    return [...content.matchAll(/\/(F\d+) [-\d.]+ Tf|([-\d.]+) [-\d.]+ Tm <([a-f0-9]*)> Tj/g)].flatMap(token => {
      if (token[1]) { glyphs = fonts.get(token[1]) || null; return []; }
      const hex = token[3], text = glyphs ? (hex.match(/.{4}/g) || []).map(unit => glyphs.get(parseInt(unit, 16)) ?? "").join("") : Buffer.from(hex, "hex").toString("latin1");
      return [{ x: Number(token[2]), text }];
    });
  });
}
function pdfGlyphs(content) {
  const glyphs = new Map(), text = hex => String.fromCodePoint(...(hex.match(/.{4}/g) || []).map(unit => parseInt(unit, 16)));
  for (const block of content.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
    for (const [, glyph, unicode] of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) glyphs.set(parseInt(glyph, 16), text(unicode));
  for (const block of content.matchAll(/beginbfrange([\s\S]*?)endbfrange/g))
    for (const [, low, high, start] of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g))
      for (let glyph = parseInt(low, 16); glyph <= parseInt(high, 16); glyph++) glyphs.set(glyph, String.fromCodePoint(parseInt(start, 16) + glyph - parseInt(low, 16)));
  return glyphs;
}
/** The distinct RGB fill colours a PDF sets, as "r g b" strings. */
export function pdfFillColours(bytes) {
  return [...new Set(pdfStreams(bytes).flatMap(content => [...content.matchAll(/([\d.]+) ([\d.]+) ([\d.]+) rg/g)].map(match => match.slice(1, 4).join(" "))))];
}
/** The characters the ToUnicode maps of a PDF's embedded fonts name, as one string. */
export function pdfToUnicode(bytes) {
  const text = hex => String.fromCodePoint(...(hex.match(/.{4}/g) || []).map(unit => parseInt(unit, 16)));
  return pdfStreams(bytes).filter(content => content.includes("begincmap")).map(content => {
    const chars = [...content.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)].flatMap(block => [...block[1].matchAll(/<[0-9A-Fa-f]+>\s*<([0-9A-Fa-f]+)>/g)].map(pair => text(pair[1])));
    const ranges = [...content.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)].flatMap(block => [...block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)]
      .map(([, low, high, start]) => Array.from({ length: parseInt(high, 16) - parseInt(low, 16) + 1 }, (_, index) => String.fromCodePoint(parseInt(start, 16) + index)).join("")));
    return chars.join("") + ranges.join("");
  }).join("");
}
