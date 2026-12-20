  // ---------- cell formats part: byte-size and duration number formats, and a grid's named time zone ----------
  // numberText hands a format with a style to NUMBER_STYLES (01-number-format.js). The .NET CanopyGridNumberFormat formats the
  // same text for the static fallback, with invariant digits. Unit names are labels, so label packs translate them.
  const cellUnit = (label, value) => label.includes("{value}") ? label.replace("{value}", value) : value + " " + label;
  const cellTwo = count => count < 10 ? "0" + count : String(count);
  // A size steps by base (1024 or 1000) up to TB; whole bytes show without fraction digits.
  function cellBytes(value, lang, format, labels = DEFAULT_LABELS) {
    const units = [labels.gridSizeBytes, labels.gridSizeKilobytes, labels.gridSizeMegabytes, labels.gridSizeGigabytes, labels.gridSizeTerabytes];
    const step = format.base, digits = format.maximumFractionDigits ?? 3, sign = value < 0 ? "-" : "";
    let size = Math.abs(value), index = 0;
    if (Math.floor(size) < step) return Math.floor(size) ? sign + cellUnit(units[0], numberFormat(lang, 0, 0).format(Math.floor(size))) : cellUnit(units[0], "0");
    while (size >= step && index < 4) { size /= step; index++; }
    // Rounding can reach the next step (1023.96 KB at one digit), which shows as 1.0 MB instead.
    if (index < 4 && Number(size.toFixed(digits)) >= step) { size /= step; index++; }
    return sign + cellUnit(units[index], numberText(size, lang, { minimumFractionDigits: format.minimumFractionDigits ?? 0, maximumFractionDigits: digits }));
  }
  // Under a second, milliseconds (one decimal below 10 ms); under a minute, seconds with one decimal; otherwise the two largest
  // units of whole seconds. Smaller units and decimals are cut off, and minutes or seconds after a larger unit take two digits.
  function cellDuration(value, lang, format, labels = DEFAULT_LABELS) {
    const magnitude = Math.abs(value), ms = format.unit === "milliseconds";
    if (magnitude < (ms ? 60000 : 60)) {
      const small = magnitude > 0 && magnitude < (ms ? 1000 : 1);
      const digits = small && magnitude >= (ms ? 10 : 0.01) ? 0 : 1;
      const precision = 10 ** digits;
      const numerator = precision * (small && !ms ? 1000 : 1);
      const denominator = !small && ms ? 1000 : 1;
      // Compare the nearest display step in the original unit to avoid scaling noise at decimal boundaries.
      let steps = Math.round(magnitude * numerator / denominator);
      if (steps * denominator / numerator > magnitude) steps--;
      const cut = steps / precision;
      return (value < 0 && cut ? "-" : "") + cellUnit(labels[small ? "gridDurationMilliseconds" : "gridDurationSeconds"], numberFormat(lang, 0, digits).format(cut));
    }
    const total = Math.floor(ms ? magnitude / 1000 : magnitude), sign = value < 0 ? "-" : "";
    const whole = numberFormat(lang, 0, 0);
    const days = Math.floor(total / 86400), hours = Math.floor(total % 86400 / 3600), minutes = Math.floor(total % 3600 / 60), seconds = total % 60;
    const pair = (first, firstLabel, second, secondLabel, pad) =>
      cellUnit(firstLabel, whole.format(first)) + " " + cellUnit(secondLabel, pad ? cellTwo(second) : whole.format(second));
    return sign + (days ? pair(days, labels.gridDurationDays, hours, labels.gridDurationHours) :
      hours ? pair(hours, labels.gridDurationHours, minutes, labels.gridDurationMinutes, true) :
      minutes ? pair(minutes, labels.gridDurationMinutes, seconds, labels.gridDurationSeconds, true) : cellUnit(labels.gridDurationSeconds, whole.format(seconds)));
  }
  // date and readerDate are a day, the same one in every time zone; readerDateTime keeps the time and the zone's mark. The reader
  // formats follow the page's language, with the month as a word where it writes one.
  const readerDates = new Map();
  DATE_STYLES.write = (text, utc, format, lang) => {
    if (format === "date") return utc.split(" ")[0];
    const day = format === "readerDate", key = day + "|" + (lang || "");
    if (!readerDates.has(key)) {
      const options = { dateStyle: "medium", timeStyle: day ? undefined : "short", timeZone: "UTC" };
      // A page can name a language the browser doesn't know; the reader's own is the next best.
      try { readerDates.set(key, new Intl.DateTimeFormat(lang || undefined, options)); }
      catch (e) { readerDates.set(key, new Intl.DateTimeFormat(undefined, options)); }
    }
    // A time zone can move the last day of 9999 into a year with five digits, which stays as it is.
    const write = wall => { const time = Date.parse(wall.replace(" ", "T") + "Z"); return isNaN(time) ? wall : readerDates.get(key).format(time); };
    return day ? write(utc) : text.replace(/\d{4,}-\d\d-\d\d \d\d:\d\d/, write);
  };

  /**
   * The wall clock and UTC offset in a named zone, shown as yyyy-MM-dd HH:mm and UTC+1 in the gridZoneTime label.
   */
  function cellZoneClock(name, labels) {
    const clock = new Intl.DateTimeFormat("en-US", { timeZone: name, hourCycle: "h23", era: "short", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit" }), texts = new Map();
    return value => {
      let text = texts.get(value);
      if (text !== undefined) return text;
      const time = Date.parse(value);
      text = null;
      if (!isNaN(time)) {
        const part = Object.fromEntries(clock.formatToParts(time).map(item => [item.type, item.value])), hour = +part.hour % 24;
        // Date.UTC gives years 0–99 a 1900 offset. Setting the full year preserves the original year.
        if (part.era === "AD" && +part.year <= 9999) {
          const wall = new Date(0);
          wall.setUTCFullYear(+part.year, part.month - 1, +part.day);
          wall.setUTCHours(hour, +part.minute, +part.second);
          const offset = Math.round((wall - Math.floor(time / 1000) * 1000) / 60000), size = Math.abs(offset);
          const zone = offset ? "UTC" + (offset < 0 ? "-" : "+") + Math.floor(size / 60) + (size % 60 ? ":" + cellTwo(size % 60) : "") : "UTC";
          text = fill(labels.gridZoneTime, { time: part.year.padStart(4, "0") + "-" + part.month + "-" + part.day + " " + cellTwo(hour) + ":" + part.minute, zone });
        }
      }
      if (texts.size >= 4096) texts.clear();
      texts.set(value, text);
      return text;
    };
  }
