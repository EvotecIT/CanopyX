  // ---------- number formatting ----------
  // Cells, presenters, exports, selection totals and summaries share one cached formatter per language and digit range.
  const numberFormats = new Map();
  function numberFormat(lang, minimum = 0, maximum = 3) {
    const key = (lang || "") + "|" + minimum + "|" + maximum;
    let format = numberFormats.get(key);
    if (!format) {
      const digits = { minimumFractionDigits: minimum, maximumFractionDigits: maximum };
      try {
        format = new Intl.NumberFormat(lang || undefined, digits);
      } catch (e) {
        format = new Intl.NumberFormat(undefined, digits);
      }
      if (numberFormats.size >= 16) numberFormats.delete(numberFormats.keys().next().value);
      numberFormats.set(key, format);
    }
    return format;
  }

  // Cells hold JavaScript numbers, which keep 15 digits and some numbers of up to 17. A typed number that would come back with
  // other digits is refused beside its field, never rounded (docs/editing.md#numbers). numberDigits writes the digits and their
  // power of ten one way, so 12.50, 1.25e1 and 12.5 are the same.
  function numberDigits(text) {
    const parts = /^\s*[-+]?(\d*)\.?(\d*)(?:e([-+]?\d+))?\s*$/i.exec(text);
    if (!parts) return "";
    const digits = (parts[1] + parts[2]).replace(/^0+/, ""), kept = digits.replace(/0+$/, "");
    return kept && kept + "e" + (Number(parts[3] || 0) - parts[2].length + digits.length - kept.length);
  }
  /** Whether a number holds the digits of its plain text (a decimal point, no group separators). */
  const numberKept = text => numberDigits(text) === numberDigits(String(Number(text)));
  /** The number typed in plain text, NaN for text that is none. Throws, with the message for the reader, when digits would be lost. */
  function typedNumber(text, labels) {
    const value = text.trim() ? Number(text) : NaN;
    if (!Number.isNaN(value) && !numberKept(text)) throw Object.assign(new Error(labels.numberTooPrecise), { typedDigits: true });
    return value;
  }

  // Byte-size and duration formats (a format's style), which the grid's cell formats part registers; until then, plain digits.
  const NUMBER_STYLES = {};
  /** A raw number in a declared format: digits in the reader's language, the prefix after any sign, then the suffix. */
  function numberText(value, lang, format, labels) {
    if (NUMBER_STYLES[format?.style]) return NUMBER_STYLES[format.style](value, lang, format, labels);
    // Without a declared format a value under the third decimal (or negative zero) shows as 0, never "-0".
    if (!format) return numberFormat(lang).format(Math.abs(value) < 5e-4 ? 0 : value);
    const minimum = format.minimumFractionDigits ?? 0, maximum = format.maximumFractionDigits ?? 3;
    // Round the binary64 value once. Keep the fixed-point decimal string intact for Intl, and discard a rounded zero's sign.
    // toFixed switches to shortest exponential text at 1e21; these values are integers, so BigInt retains every binary digit.
    const magnitude = Math.abs(value), fixed = magnitude >= 1e21 ? BigInt(magnitude).toString() : magnitude.toFixed(maximum);
    const signed = value < 0 && Number(fixed) !== 0 ? "-" + fixed : fixed;
    const parts = numberFormat(lang, minimum, maximum).formatToParts(signed);
    const at = parts.findIndex(part => !["minusSign", "literal"].includes(part.type));
    return parts.map((part, index) => (index === at && format.prefix || "") + part.value).join("") + (format.suffix || "");
  }
