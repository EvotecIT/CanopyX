  // ---------- numbers as people of the page language type them ----------
  // One reading for the number editors (the forms part) and for paste and fill (the cell range part), which each carry this file
  // (Build/parts.json).
  const EDIT_NUMBER_LOCALES = new Map();
  function editNumberLocale(locale) {
    let format = EDIT_NUMBER_LOCALES.get(locale);
    if (!format) {
      let number;
      try { number = new Intl.NumberFormat(locale || undefined); } catch (error) { number = new Intl.NumberFormat(); }
      const digits = new Map();
      for (let digit = 0; digit < 10; digit++) digits.set(number.formatToParts(digit).find(part => part.type === "integer").value, String(digit));
      format = { parts: number.formatToParts(-1234567.8), digits };
      if (EDIT_NUMBER_LOCALES.size >= 32) EDIT_NUMBER_LOCALES.delete(EDIT_NUMBER_LOCALES.keys().next().value);
      EDIT_NUMBER_LOCALES.set(locale, format);
    }
    return format;
  }
  /** Text with the language's digits as 0 to 9, a plain minus sign for every dash and no direction marks. */
  const editNumberDigits = (text, locale) => Array.from(text.trim(), digit => editNumberLocale(locale).digits.get(digit) ?? digit).join("")
    .replace(/[\u061c\u200e\u200f]/g, "").replace(/[\u2010-\u2015\u2212\ufe58\ufe63\uff0d]/g, "-");
  /** A typed number as plain text ("1234.5"), or null for text that is none. */
  function editNumberPlain(text, locale) {
    const parts = editNumberLocale(locale).parts;
    const group = parts.find(part => part.type === "group")?.value ?? ",", decimal = parts.find(part => part.type === "decimal")?.value ?? ".";
    let source = editNumberDigits(text, locale);
    // Group separators count only before the decimal separator, in groups of three digits ("1.5" is not 15 in German) or of
    // the language's own size after the last three (12,34,567 in India). Any space or apostrophe stands for the language's.
    const pieces = source.split(decimal), whole = pieces[0], spaced = !group.trim();
    if (pieces.length > 2) return null;
    const groups = whole.replace(/^[-+]/, "").split(spaced ? /[\s\u00a0\u202f]/ : /['\u2019]/.test(group) ? /['\u2019]/ : group);
    const sizes = parts.filter(part => part.type === "integer").map(part => part.value.length);
    const grouped = size => groups[0].length > 0 && groups[0].length <= size && groups.every((digits, index) => /^\d+$/.test(digits) &&
      (!index || digits.length === (index === groups.length - 1 ? 3 : size)));
    if (groups.length > 1 && !grouped(3) && !grouped(sizes[sizes.length - 2])) return null;
    source = (/^[-+]/.test(whole) ? whole[0] : "") + groups.join("") + (pieces.length > 1 ? "." + pieces[1] : "");
    return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(source) ? source : null;
  }

  // Numbers as whole numbers of one power of ten, by the shortest decimal text of each: what people read, without the binary
  // rounding between 0.1 and its number.
  function editScaled(numbers) {
    const digits = numbers.map(number => {
      const [coefficient, exponent = "0"] = String(number).split("e"), [whole, places = ""] = coefficient.split(".");
      return { whole: BigInt(whole + places), power: Number(exponent) - places.length };
    });
    const power = Math.min(...digits.map(item => item.power));
    return { power, whole: digits.map(item => item.whole * BigInt(10) ** BigInt(item.power - power)) };
  }
