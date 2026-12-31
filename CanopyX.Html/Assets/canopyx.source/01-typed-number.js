  // ---------- typed numbers ----------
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
