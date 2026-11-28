  // ---------- cell formats part: byte-size and duration number formats, and a grid's named time zone ----------
  // numberText hands a format with a style to NUMBER_STYLES (01-number-format.js). The .NET CanopyGridNumberFormat formats the
  // same text for the static fallback, with invariant digits. Unit names are labels, so label packs translate them.
  const cellUnit = (label, value) => label.includes("{value}") ? label.replace("{value}", value) : value + " " + label;
  const cellTwo = count => count < 10 ? "0" + count : String(count);
  // A size steps by base (1024 or 1000) up to TB; whole bytes show without fraction digits.
  function cellBytes(value, lang, format, labels = DEFAULT_LABELS) {
    const units = [labels.gridSizeBytes, labels.gridSizeKilobytes, labels.gridSizeMegabytes, labels.gridSizeGigabytes, labels.gridSizeTerabytes];
    const step = format.base === 1000 ? 1000 : 1024, digits = format.maximumFractionDigits ?? 1, sign = value < 0 ? "-" : "";
    let size = Math.abs(value), index = 0;
    if (Math.floor(size) < step) return Math.floor(size) ? sign + cellUnit(units[0], numberFormat(lang, 0, 0).format(Math.floor(size))) : cellUnit(units[0], "0");
    while (size >= step && index < 4) { size /= step; index++; }
    // Rounding can reach the next step (1023.96 KB at one digit), which shows as 1.0 MB instead.
    if (index < 4 && Number(size.toFixed(digits)) >= step) { size /= step; index++; }
    return sign + cellUnit(units[index], numberText(size, lang, { minimumFractionDigits: format.minimumFractionDigits ?? digits, maximumFractionDigits: digits }));
  }
  // The two largest units of whole seconds; smaller units are cut off, and minutes or seconds after a larger unit take two digits.
  function cellDuration(value, lang, format, labels = DEFAULT_LABELS) {
    const total = Math.floor(Math.abs(value) / (format.unit === "milliseconds" ? 1000 : 1)), sign = value < 0 && total ? "-" : "";
    const whole = numberFormat(lang, 0, 0);
    const days = Math.floor(total / 86400), hours = Math.floor(total % 86400 / 3600), minutes = Math.floor(total % 3600 / 60), seconds = total % 60;
    const pair = (first, firstLabel, second, secondLabel, pad) =>
      cellUnit(firstLabel, whole.format(first)) + " " + cellUnit(secondLabel, pad ? cellTwo(second) : whole.format(second));
    return sign + (days ? pair(days, labels.gridDurationDays, hours, labels.gridDurationHours) :
      hours ? pair(hours, labels.gridDurationHours, minutes, labels.gridDurationMinutes, true) :
      minutes ? pair(minutes, labels.gridDurationMinutes, seconds, labels.gridDurationSeconds, true) : cellUnit(labels.gridDurationSeconds, whole.format(seconds)));
  }
  /**
   * Dates in a named zone, read as the calendar reads zones (10-cal-zone.js): the wall clock from Intl parts, then the UTC
   * offset the clock implies, shown as yyyy-MM-dd HH:mm and UTC+1 in the gridZoneTime label.
   */
  function cellZoneClock(name, labels) {
    const clock = new Intl.DateTimeFormat("en-US", { timeZone: name, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit" }), texts = new Map();
    return value => {
      let text = texts.get(value);
      if (text !== undefined) return text;
      const time = Date.parse(value);
      if (isNaN(time)) text = null;
      else {
        const part = Object.fromEntries(clock.formatToParts(time).map(item => [item.type, item.value])), hour = +part.hour % 24;
        const wall = Date.UTC(+part.year, part.month - 1, +part.day, hour, +part.minute, +part.second);
        const offset = Math.round((wall - Math.floor(time / 1000) * 1000) / 60000), size = Math.abs(offset);
        const zone = offset ? "UTC" + (offset < 0 ? "-" : "+") + Math.floor(size / 60) + (size % 60 ? ":" + cellTwo(size % 60) : "") : "UTC";
        text = fill(labels.gridZoneTime, { time: part.year.padStart(4, "0") + "-" + part.month + "-" + part.day + " " + cellTwo(hour) + ":" + part.minute, zone });
      }
      if (texts.size >= 4096) texts.clear();
      texts.set(value, text);
      return text;
    };
  }
