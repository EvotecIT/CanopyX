  // ---------- calendar: iCalendar export (RFC 5545) ----------
  // Each record is one VEVENT: a series keeps its RRULE and EXDATE instead of being expanded, and an overriding record carries
  // RECURRENCE-ID. Timed events are written in UTC; a series is written in its zone's wall time (TZID with a VTIMEZONE built
  // from the zone's offsets) so it keeps its local time across DST in the reader's calendar. All-day events are dates, the end
  // exclusive. Text values are escaped (backslash, semicolon, comma, line breaks) and lines are folded at 75 octets without
  // splitting a character. The Export menu offers "iCalendar (.ics)" on calendar grids with the menu's scopes; the API also
  // exports the records of the visible range.
  const CAL_ENCODER = new TextEncoder();
  const CAL_ICS_ZONE_YEARS = 100;

  function calIcsText(value) {
    return String(value ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n|\r|\n/g, "\\n");
  }
  /** Folds one content line: CRLF plus a space before each 75-octet piece after the first, on character boundaries. */
  function calIcsFold(line) {
    const out = [];
    let current = "", size = 0;
    for (const char of line) {
      const bytes = CAL_ENCODER.encode(char).length;
      if (size + bytes > (out.length ? 74 : 75)) { out.push(current); current = ""; size = 0; }
      current += char; size += bytes;
    }
    out.push(current);
    return out.join("\r\n ");
  }
  function calIcsUtc(time) { return new Date(time).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, ""); }
  function calIcsDate(day) { return calDayText(day).replace(/-/g, ""); }
  function calIcsWall(zone, time) { const p = zone.parts(time), s = Math.floor((time % CAL_MINUTE + CAL_MINUTE) % CAL_MINUTE / 1000); return calIcsDate(p.day) + "T" + String(p.h).padStart(2, "0") + String(p.mi).padStart(2, "0") + String(s).padStart(2, "0"); }
  /** Named-zone export uses the calendar's minute-precision zone owner. */
  function calIcsMinuteOffset(ms) {
    if (ms % CAL_MINUTE !== 0) throw new Error("CanopyX: named-zone iCalendar export needs whole-minute time zone offsets throughout its calendar-year span. Use a supported date range or prepare a separate UTC series.");
    return ms;
  }
  /** A TZID wall time must read back to the same instant, at the writer's existing whole-second precision. */
  function calIcsZonedWall(zone, time) {
    const whole = Math.floor(time / 1000) * 1000;
    calIcsMinuteOffset(zone.offset(whole));
    const parts = zone.parts(whole), remainder = (whole % CAL_MINUTE + CAL_MINUTE) % CAL_MINUTE;
    if (zone.instant(parts.day, parts.minutes) + remainder !== whole)
      throw new Error("CanopyX: named-zone iCalendar export cannot preserve an instant in the second occurrence of a repeated wall time. Use an unambiguous series time or prepare separate UTC events.");
    return calIcsWall(zone, whole);
  }
  function calIcsOffset(ms) { const sign = ms < 0 ? "-" : "+", minutes = Math.abs(calIcsMinuteOffset(ms)) / CAL_MINUTE; return sign + String(Math.floor(minutes / 60)).padStart(2, "0") + String(minutes % 60).padStart(2, "0"); }
  /** The browser's canonical IANA name; this also recognizes its UTC aliases. */
  function calIcsZoneName(zone) {
    const name = zone.name === "local" ? Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" : zone.name;
    const resolved = name === "utc" ? "UTC" : new Intl.DateTimeFormat("en-US", { timeZone: name }).resolvedOptions().timeZone;
    // Some Intl engines preserve IANA's primary UTC identifier.
    return resolved === "Etc/UTC" ? "UTC" : resolved;
  }

  /** A finite zoned series' final year, certified before its actual transition table is written. */
  function calIcsLastYear(base) {
    const rule = base.rule, zone = base.seriesZone;
    if (rule.count === null && rule.until === null)
      throw new Error("CanopyX: iCalendar export of a timed series in a named time zone needs COUNT or UNTIL ending within 100 calendar years. Add either limit to its recurrence rule.");
    const firstYear = new Date(base.start).getUTCFullYear(), bound = Date.UTC(firstYear + CAL_ICS_ZONE_YEARS, 0, 1), duration = Math.max(0, base.end - base.start);
    let end;
    if (rule.until) end = (rule.until.time ?? (rule.until.minutes === undefined ? zone.instant(rule.until.day + 1, 0) - 1 : zone.instant(rule.until.day, rule.until.minutes))) + duration;
    else {
      const starts = calExpand(rule, base.start, 0, zone, -Infinity, bound, new Set(), new Set(), rule.count);
      if (starts.length !== rule.count) throw new Error("CanopyX: zoned iCalendar recurrence export needs a COUNT or UNTIL ending within 100 calendar years.");
      end = starts[starts.length - 1] + duration;
    }
    if (!Number.isFinite(end) || end > bound) throw new Error("CanopyX: zoned iCalendar recurrence export needs a COUNT or UNTIL ending within 100 calendar years.");
    return new Date(Math.max(base.start, base.end, end - 1)).getUTCFullYear();
  }

  /** Actual transitions across all finite series' years in one zone. */
  function calVTimezone(zone, name, year, lastYear) {
    if (lastYear - year >= CAL_ICS_ZONE_YEARS) throw new Error("CanopyX: zoned iCalendar recurrence export is limited to 100 calendar years per time zone.");
    const start = Date.UTC(year, 0, 1), finish = Date.UTC(lastYear + 1, 0, 1), changes = [];
    let previous = calIcsMinuteOffset(zone.offset(start));
    const initial = previous;
    for (let time = start + CAL_DAY; time <= finish; time += CAL_DAY) {
      const offset = calIcsMinuteOffset(zone.offset(time));
      if (offset === previous) continue;
      let low = time - CAL_DAY, high = time;
      while (high - low > CAL_MINUTE) { const mid = low + Math.max(CAL_MINUTE, Math.floor((high - low) / 2 / CAL_MINUTE) * CAL_MINUTE); if (calIcsMinuteOffset(zone.offset(mid)) === previous) low = mid; else high = mid; }
      changes.push({ at: high, from: previous, to: offset }); previous = offset;
    }
    const lines = ["BEGIN:VTIMEZONE", "TZID:" + calIcsText(name)];
    lines.push("BEGIN:STANDARD", "DTSTART:" + calIcsWall(zone, start),
      "TZOFFSETFROM:" + calIcsOffset(initial), "TZOFFSETTO:" + calIcsOffset(initial), "END:STANDARD");
    for (const change of changes) {
      const local = change.at + change.from, date = new Date(local), d = date.getUTCDate(), month = date.getUTCMonth() + 1, kind = change.to > change.from ? "DAYLIGHT" : "STANDARD";
      lines.push("BEGIN:" + kind, "DTSTART:" + calIcsDate(calDayNumber(date.getUTCFullYear(), month, d)) + "T" + String(date.getUTCHours()).padStart(2, "0") + String(date.getUTCMinutes()).padStart(2, "0") + "00");
      lines.push("TZOFFSETFROM:" + calIcsOffset(change.from), "TZOFFSETTO:" + calIcsOffset(change.to), "END:" + kind);
    }
    lines.push("END:VTIMEZONE");
    return lines;
  }

  /** An RRULE written back from its parsed form; a floating UNTIL becomes UTC, as a zoned DTSTART requires. */
  function calIcsRule(rule, zone, allDay) {
    const parts = ["FREQ=" + rule.freq];
    if (rule.interval !== 1) parts.push("INTERVAL=" + rule.interval);
    if (rule.count !== null) parts.push("COUNT=" + rule.count);
    if (rule.until) parts.push("UNTIL=" + (allDay ? calIcsDate(rule.until.day ?? Math.floor(rule.until.time / CAL_DAY)) :
      calIcsUtc(rule.until.time ?? (rule.until.minutes === undefined ? zone.instant(rule.until.day + 1, 0) - 1000 : zone.instant(rule.until.day, rule.until.minutes)))));
    if (rule.byMonth) parts.push("BYMONTH=" + rule.byMonth.join(","));
    if (rule.byMonthDay) parts.push("BYMONTHDAY=" + rule.byMonthDay.join(","));
    if (rule.byDay) parts.push("BYDAY=" + rule.byDay.map(item => (item.n || "") + CAL_WEEKDAYS[item.dow]).join(","));
    if (rule.byHour) parts.push("BYHOUR=" + rule.byHour.join(","));
    if (rule.byMinute) parts.push("BYMINUTE=" + rule.byMinute.join(","));
    if (rule.bySecond) parts.push("BYSECOND=" + rule.bySecond.join(","));
    if (rule.bySetPos) parts.push("BYSETPOS=" + rule.bySetPos.join(","));
    if (rule.wkst !== 1) parts.push("WKST=" + CAL_WEEKDAYS[rule.wkst]);
    return parts.join(";");
  }

  /** A date excluded from a timed series denotes every occurrence starting on that civil date. */
  function calIcsTimedExclusions(base) {
    const values = new Set(base.excluded), zone = base.seriesZone;
    for (const day of base.excludedDays) {
      const from = zone.start(day), to = zone.start(day + 1);
      for (const time of calExpand(base.rule, base.start, 0, zone, from, to, values, new Set(), CAL_ICS_LIMITS.exdates - values.size + 1)) values.add(time);
      if (values.size > CAL_ICS_LIMITS.exdates) throw new Error("CanopyX: iCalendar export supports at most " + CAL_ICS_LIMITS.exdates + " exceptions per event.");
    }
    return values;
  }

  /** The iCalendar text of calendar records (row objects with raw cells). */
  function calIcs(view, rows) {
    const stamp = calIcsUtc(Date.now()), names = new Map(), zones = new Map(), events = [];
    const masters = new Map();
    for (const row of rows) { const base = calBase(view, row); if (base?.rule && !base.series) masters.set(base.identity, base); }
    for (const row of rows) {
      const base = calBase(view, row);
      if (!base) continue;
      const zone = base.seriesZone;
      const lines = ["BEGIN:VEVENT", "UID:" + calIcsText(view.view.id + "-" + base.identity + "@canopyx"), "DTSTAMP:" + stamp];
      let name;
      if (base.rule && !base.allDay) {
        name = names.get(zone.name);
        if (name === undefined) { name = calIcsZoneName(zone); names.set(zone.name, name); }
      }
      const zoned = base.rule && !base.allDay && name !== "UTC";
      if (zoned) {
        const first = new Date(base.start).getUTCFullYear(), last = calIcsLastYear(base), prior = zones.get(name);
        zones.set(name, { zone, name, first: Math.min(first, prior?.first ?? first), last: Math.max(last, prior?.last ?? last) });
      }
      const tz = zoned ? ";TZID=" + calIcsText(name) : "";
      const time = value => base.allDay ? ";VALUE=DATE:" + calIcsDate(Math.floor(value / CAL_DAY)) : zoned ? tz + ":" + calIcsZonedWall(zone, value) : ":" + calIcsUtc(value);
      lines.push("DTSTART" + time(base.start));
      if (base.end > base.start) lines.push("DTEND" + time(base.end));
      if (base.series && Number.isFinite(base.recurrenceId)) {
        lines.push("UID:" + calIcsText(view.view.id + "-" + base.seriesIdentity + "@canopyx"));
        lines.splice(1, 1);
        // The original occurrence has the master's value type, independent of its replacement's DTSTART.
        const original = masters.get(base.seriesIdentity);
        lines.push("RECURRENCE-ID" + (original?.allDay ? ";VALUE=DATE:" + calIcsDate(Math.floor(base.recurrenceId / CAL_DAY)) : ":" + calIcsUtc(base.recurrenceId)));
      }
      lines.push("SUMMARY:" + calIcsText(base.title));
      const fields = base.external ? row.fields : null;
      const detail = fields ? fields.description || "" : view.cal.description ? cellText(row.cells[view.cal.description.id], view.cal.description, view.fmt) : "";
      const description = [detail, base.subtitle, view.calStatusText({ row })].filter(Boolean).join("\n");
      if (description) lines.push("DESCRIPTION:" + calIcsText(description));
      const location = fields ? fields.location : base.resource ? (view.calResourceName ? view.calResourceName(base.resource) : base.resource) : "";
      if (location) lines.push("LOCATION:" + calIcsText(location));
      if (base.rule) {
        lines.push("RRULE:" + calIcsRule(base.rule, zone, base.allDay));
        if (base.allDay) {
          const days = new Set([...base.excludedDays, ...[...base.excluded].map(value => Math.floor(value / CAL_DAY))]);
          for (const day of days) lines.push("EXDATE;VALUE=DATE:" + calIcsDate(day));
        } else {
          for (const value of calIcsTimedExclusions(base)) lines.push("EXDATE" + time(value));
        }
      }
      if (base.background) lines.push("TRANSP:TRANSPARENT");
      lines.push("END:VEVENT");
      events.push(lines);
    }
    const all = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//CanopyX//Calendar//EN", "CALSCALE:GREGORIAN"];
    if (view.view.label) all.push("X-WR-CALNAME:" + calIcsText(view.view.label));
    for (const item of zones.values()) all.push(...calVTimezone(item.zone, item.name, item.first, item.last));
    for (const lines of events) all.push(...lines);
    all.push("END:VCALENDAR");
    return all.map(calIcsFold).join("\r\n") + "\r\n";
  }

  Object.assign(DataGrid.prototype, {
    /** Writes the Export menu's iCalendar file: the records of the menu's scope, from the export capture (calExportFormat). */
    async calIcsWrite(capture, context) {
      this.calIcsExportColumns(capture.request.columns.map(column => column.id));
      const rows = [];
      for await (const record of capture.rows({ signal: context.signal })) {
        const cells = {};
        for (const [id, cell] of Object.entries(record.cells)) cells[id] = cell && typeof cell === "object" && "value" in cell ? cell.value : cell;
        rows.push({ id: record.id, cells });
        context.progress(rows.length);
      }
      this.calVersion++;
      return new Blob([calIcs(this, rows)], { type: "text/calendar;charset=utf-8" });
    },
    /**
     * Exports iCalendar text (exportCalendar): scope "visible" (the default) takes the records of the occurrences shown, "filtered", "selected" and
     * "all" the records of the grid's export scopes. Resolves with { blob, fileName, text }; download: true saves the file.
     */
    async calIcsExport(options = {}) {
      const scope = options.scope || "visible";
      const fileName = (options.fileName || this.exportFileName() || this.view.id.replace(/[^A-Za-z0-9_-]/g, "_")) + ".ics";
      if (!["visible", "filtered", "selected", "all"].includes(scope)) throw new Error("CanopyX: calendar export scopes are visible, filtered, selected and all.");
      let text;
      if (scope === "visible") {
        const answer = this.calAnswer;
        if (!answer || answer.signal.aborted || answer.epoch !== this.calEpoch || answer.query !== this.acceptedQuery || answer.source !== this.source || this.pendingQuery)
          throw new Error("CanopyX: visible iCalendar export needs the current calendar answer; wait for the range to finish loading.");
        this.calIcsExportColumns();
        const seen = new Set(), rows = [];
        for (const event of this.calEvents) {
          if (!seen.has(event.base.identity)) { seen.add(event.base.identity); rows.push(event.row); }
          // An override of a series' occurrence travels with its series.
          if (event.base.series && !seen.has(event.base.seriesIdentity)) {
            const inline = this.view.source.kind === "inline" && !this.opts.source;
            const matches = row => row.id === event.base.series && (row.external || null) === (event.row.external || null);
            const fallback = inline ? this.calRowsCache?.rows?.find(matches) : null;
            const series = answer.rows.find(matches) || (fallback ? this.calScopeRows([fallback])[0] : null);
            if (!series) throw new Error("CanopyX: visible iCalendar export needs the recurring master in the current calendar answer.");
            seen.add(event.base.seriesIdentity); rows.push(series);
          }
        }
        text = calIcs(this, rows);
      } else {
        const blob = await this.exportAs("ics", { scope, values: "raw", download: false });
        text = await blob.blob.text();
      }
      const blob = new Blob([text], { type: "text/calendar;charset=utf-8" });
      if (options.download) {
        const link = h("a"); link.href = URL.createObjectURL(blob); link.download = fileName; document.body.appendChild(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(link.href), 0);
      }
      return { blob, fileName, text };
    }
  });
