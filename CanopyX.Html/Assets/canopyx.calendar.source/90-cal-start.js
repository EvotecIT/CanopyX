  // ---------- calendar: starting it, the visible range, navigation and its place in the grid state ----------
  // The calendar replaces the grid's table in the host and keeps everything else: the toolbar (search, filters, saved views,
  // export), the query line with its chips, the record drawer, facets, live data and editing all work on the same records.
  // The table stays built but hidden, so a host can still use every grid method. The calendar follows the accepted query
  // (canopyx:query) and live changes (canopyx:rowsChanged), and keeps its view, date, zoom and collapsed resources in the
  // grid state, so saved views and the remembered state bring them back.
  Object.assign(DataGrid.prototype, {
    startCalendar() {
      if (this.cal) return;
      this.cal = calSettings(this);
      this.calVersion = 1; this.calEpoch = 0; this.calRuleErrors = new Set(); this.calEvents = []; this.calRanges = [];
      this.calLabels = calLabelsFor(this.labels);
      this.calZone = calZone(this.cal.zoneName); this.calFmt = calFormats(this.lang, this.calZone);
      // Series expand in one fixed zone for every reader: the calendar's IANA timeZone, else UTC (docs/calendar.md#recurrence).
      this.calSeriesZone = calZone(this.cal.zoneFixed && this.cal.zoneName !== "local" ? this.cal.zoneName : "utc");
      this.calMinSegment = Math.max(15, this.cal.slotMinutes * 0.75);
      this.calView = this.cal.view; this.calZoom = this.cal.zoom;
      this.calDate = this.calClampDay(this.cal.date ?? this.calZone.day(Date.now()));
      this.calCollapsed = new Set();
      this.defaultState.calendar = { view: this.cal.view, date: null, zoom: this.cal.zoom };
      const signal = this.lifetime.signal, host = this.host;
      host.classList.add("cx-calendar");
      // Only the grid toolbar controls the definition asks for; none at all for calendar chrome only.
      if (this.cal.toolbar === false) host.classList.add("cx-cal-bare");
      if (this.cal.toolbar !== true) {
        for (const item of CAL_TOOLBAR) if (!this.cal.toolbar?.has?.(item)) host.classList.add("cx-cal-no-" + item);
        // Without More, Views and Export stay in the toolbar on phones too instead of moving into a hidden menu.
        if (this.cal.toolbar && !this.cal.toolbar.has("more") && this.overflow) { this.placeMenus?.(false); this.overflow.details.remove(); this.overflow = null; }
      }
      host.setAttribute("data-cx-event-style", this.cal.eventStyle);
      const root = this.calRoot = h("div", "cx-cal");
      root.setAttribute("role", "region"); root.setAttribute("aria-label", this.view.label);
      this.calNoticeElement = h("div", "cx-cal-notice"); this.calNoticeElement.hidden = true; this.calNoticeElement.setAttribute("role", "status");
      this.calBody = h("div", "cx-cal-body");
      this.calLive = h("div", "cx-live cx-sr-only"); this.calLive.setAttribute("aria-live", "polite");
      root.append(...[this.calBuildBar(), this.calBuildLegend(), this.calNoticeElement, this.calBody, this.calLive].filter(Boolean));
      this.grid.before(root);
      // Right to left follows the page (dir="rtl" on the host or above it): logical CSS sides, mirrored arrow keys and pointer x.
      this.calRtl = getComputedStyle(host).direction === "rtl"; host.classList.toggle("cx-cal-rtl", this.calRtl);
      this.calPhone = host.clientWidth > 0 && host.clientWidth <= 640;
      if (this.calPhone && !this.initialState?.calendar) this.calView = this.cal.phone || (this.cal.views.includes("agenda") ? "agenda" : this.calView);
      this.calDate = this.calViewDay(this.calDate, this.calView);
      this.calBody.addEventListener("keydown", event => this.calKey(event), { signal });
      this.calBody.addEventListener("click", event => this.calClick(event), { signal });
      this.calBody.addEventListener("focusin", event => this.calFocusIn(event), { signal });
      this.calBody.addEventListener("pointerover", event => this.calHoverOver(event), { signal });
      this.calBody.addEventListener("pointerout", event => this.calHoverOut(event), { signal });
      for (const type of ["pointerdown", "keydown", "wheel"]) this.calBody.addEventListener(type, () => this.calHideHover(), { signal, passive: true });
      this.calMenuStart();
      // A new query starts the view afresh (the agenda scrolls to today); the same query run again (saving local values re-runs
      // it) keeps the view's place, its focus and scroll.
      host.addEventListener("canopyx:query", () => {
        const shape = gridResultShape(this.acceptedQuery ? this.resultQuery(this.acceptedQuery) : {}), same = this.calQueryShape === shape;
        this.calQueryShape = shape; this.calCache?.clear(); this.calJsonCache?.clear(); this.calReload(same ? { keep: true } : {});
      }, { signal });
      host.addEventListener("canopyx:rowsChanged", () => { this.calCache?.clear(); this.calVersion++; this.calReload({ keep: true }); }, { signal });
      host.addEventListener("canopyx:commit", () => { this.calCache?.clear(); this.calVersion++; this.calReload({ keep: true }); }, { signal });
      host.addEventListener("canopyx:cellValueChanged", () => { this.calVersion++; this.calReload({ keep: true }); }, { signal });
      if (this.cal.editable || this.cal.create || this.cal.drop) {
        host.setAttribute("data-cx-calendar-editable", "true");
        this.calEditStart?.();
        this.calBody.addEventListener("pointerdown", event => this.calDragStart(event), { signal });
        this.calBody.addEventListener("pointermove", event => this.calDragMove(event), { signal });
        this.calBody.addEventListener("pointerup", event => this.calDragEnd(event, false), { signal });
        this.calBody.addEventListener("pointercancel", event => this.calDragEnd(event, true), { signal });
        this.calBody.addEventListener("lostpointercapture", event => { if (this.calDrag?.id === event.pointerId && !this.calDrag.started) this.calDrag = null; }, { signal });
      }
      let resizeFrame = 0;
      const resize = () => {
        resizeFrame = 0;
        if (this.destroyed || !root.clientWidth) return;
        // Month repaint replaces day controls. Keep a held target until its release can deliver the click.
        if (root.querySelector(":active")) { resizeFrame = requestAnimationFrame(resize); return; }
        this.updateGridPhone(); this.calFitLegend();
        // Compared with the size of the last paint: the first observation after mount is not a resize, and repainting then
        // would close a "+N more" list or menu the reader has already opened.
        const [width, height] = this.calPaintedSize || [0, 0];
        const phone = host.clientWidth <= 640, changed = phone !== this.calPhone || Math.abs(root.clientWidth - width) > 1 || Math.abs(this.calBody.clientHeight - height) > 1;
        // A change too small to act on keeps the baseline, so small steps still add up to a repaint.
        if (changed) this.calPaintedSize = [root.clientWidth, this.calBody.clientHeight];
        const switched = phone !== this.calPhone;
        if (switched) { this.calPhone = phone; host.classList.toggle("cx-cal-phone", phone); this.calSyncBar(false); }
        if (!changed || !this.calRange) return;
        // Only the month (its rows and "+N more" follow the height) and a phone switch rebuild; other views follow by CSS.
        if (switched || this.calView === "month" || this.calTimeWindow || this.view.plan && this.calView === "timeline" && Math.abs((this.planFitWidth||0)-this.tlMain.clientWidth)>1) this.calPaint({ keep: true, resize: true });
        else if (this.calView === "timeline") this.tlPaintLanes?.();
        else {
          if (this.calScroller?.isConnected) this.calGrid.querySelector(".cx-cal-thead").style.paddingInlineEnd = Math.max(0, this.calScroller.offsetWidth - this.calScroller.clientWidth) + "px";
          this.calLabelContent();
        }
      };
      const observer = new ResizeObserver(() => { if (!resizeFrame) resizeFrame = requestAnimationFrame(resize); });
      observer.observe(root);
      // Host renderers can update retained content. Coalesce reads and ignore our own aria-label writes.
      const labels = this.calLabelObserver = new MutationObserver(records => {
        if (!this.destroyed && !this.calLabelFrame && records.some(record => record.attributeName !== "aria-label")) this.calLabelFrame = requestAnimationFrame(() => {
          this.calLabelFrame = 0;
          if (!this.destroyed && root.isConnected) this.calLabelContent();
        });
      });
      labels.observe(root, { subtree: true, childList: true, characterData: true, attributes: true });
      host.classList.toggle("cx-cal-phone", this.calPhone);
      const timer = setInterval(() => { if (!this.destroyed && this.cal.now) this.calTick?.(); }, 60000);
      // Print: the month shows every event, the time grid every hour, and the timeline writes its static copy.
      const print = on => { if (this.destroyed || !this.calRange) return; this.calPrinting = on; host.classList.toggle("cx-cal-printing", on); this.tlPrint?.(on); if (this.calView !== "timeline") this.calPaint({ keep: true, resize: true }); };
      global.addEventListener("beforeprint", () => print(true), { signal }); global.addEventListener("afterprint", () => print(false), { signal });
      signal.addEventListener("abort", () => {
        observer.disconnect(); labels.disconnect(); this.calLabelObserver = null;
        cancelAnimationFrame(resizeFrame); cancelAnimationFrame(this.calLabelFrame); this.calLabelFrame = 0;
        clearInterval(timer); clearTimeout(this.calAnnounceTimer); this.calPrevLifetime?.abort();
        this.calCancelGesture?.(); this.calDragEnd?.(null, true); this.calStopMoving?.(); if (this.calDropDrag) this.calDropClear?.();
        this.calDisposeEventRenderers();
        this.calCloseMore(false);
        this.calMenuBinding?.(); this.calMenuBinding = null;
        this.calRowsCache = this.calAnswer = null;
        this.calEvents = this.calAllEvents = [];
        this.calDayBuckets = null;
        this.calCache?.clear(); this.calJsonCache?.clear();
        this.calGrid?.replaceChildren();
        root.remove(); host.classList.remove("cx-calendar", "cx-cal-phone", "cx-cal-bare", "cx-cal-rtl", ...CAL_TOOLBAR.map(item => "cx-cal-no-" + item)); this.calHideHover(); this.calCloseDetails(false); this.calCloseCreate?.(false); this.calCloseAsk?.(null); this.calCloseOccurrence?.(false); host.removeAttribute("data-cx-event-style"); host.removeAttribute("data-cx-calendar-ready");
      }, { once: true });
      calWrapHighlight();
      // The Export menu offers iCalendar on this grid only, as a format a plugin given to one grid would.
      const plugin = { name: "calendar-export", exportFormats: [this.calExportFormat()] };
      this.plugins = [...this.plugins, plugin]; this.opts = { ...this.opts, plugins: [...this.opts.plugins || [], plugin] };
      this.calRange = this.calRangeOf(this.calView, this.calDate);
      this.calSyncBar(false);
      if (PAGE.printing) print(true);
      if (this.cal.resources || this.calView === "timeline") return this.calLoadTimeline();
    },

    /** The first and last day a view shows for a date. */
    calRangeOf(view, date) {
      const cal = this.cal;
      if (view === "month" || view === "mini") {
        // The mini month and a fixedWeeks month always show six weeks, so they keep their height from month to month.
        const month = calMonthStart(date), end = calAddMonths(month, 1) - 1, first = calWeekStart(month, cal.firstDay);
        return { firstDay: first, lastDay: view === "mini" || cal.fixedWeeks ? first + 41 : calWeekStart(end, cal.firstDay) + 6, month };
      }
      if (view === "months") { const month = calMonthStart(date); return { firstDay: month, lastDay: calAddMonths(month, cal.months) - 1, month }; }
      if (view === "week" || view === "weekList") { const first = calWeekStart(date, cal.firstDay); return { firstDay: first, lastDay: first + 6 }; }
      if (view === "day" || view === "dayList") return { firstDay: date, lastDay: date };
      if (view === "days") {
        let last = date;
        for (let shown = 0; shown < this.calDaysCount(); last++) if (!cal.hidden.has(calDow(last))) shown++;
        return { firstDay: date, lastDay: last - 1 };
      }
      if (view === "agenda") {
        // The agenda lists a day, a week, a month (the default) or a year.
        const span = cal.agendaSpan;
        if (span === "day") return { firstDay: date, lastDay: date };
        if (span === "week") { const first = calWeekStart(date, cal.firstDay); return { firstDay: first, lastDay: first + 6 }; }
        if (span === "year") { const parts = calDayParts(date); return { firstDay: calDayNumber(parts.y, 1, 1), lastDay: calDayNumber(parts.y + 1, 1, 1) - 1 }; }
        const month = calMonthStart(date); return { firstDay: month, lastDay: calAddMonths(month, 1) - 1, month };
      }
      if (view === "year") { const parts = calDayParts(date); return { firstDay: calDayNumber(parts.y, 1, 1), lastDay: calDayNumber(parts.y + 1, 1, 1) - 1 }; }
      return this.calTimelineRange(date);
    },
    /** The days of a range the view shows: hidden weekdays left out. */
    calShownDays(first, last) {
      const days = [];
      for (let day = first; day <= last; day++) if (!this.cal.hidden.has(calDow(day))) days.push(day);
      return days;
    },
    /** A visible day at or after (direction 1) or before (-1) a day. */
    calShownDay(day, direction) {
      for (let i = 0; i < 7 && this.cal.hidden.has(calDow(day)); i++) day += direction || 1;
      return day;
    },

    /** The date a view starts from: inside the valid range and, in the views of single days, a shown weekday. */
    calViewDay(day, view) {
      day = this.calClampDay(day);
      if (view !== "day" && view !== "days" && view !== "dayList" && !(view === "agenda" && this.cal.agendaSpan === "day")) return day;
      // With no shown day in the valid range the day itself stays, and its view is empty.
      return [1, -1].map(direction => this.calShownDay(day, direction)).find(next => this.calClampDay(next) === next) ?? day;
    },

    calendarStep(direction) {
      if (direction !== 1 && direction !== -1) throw new Error("CanopyX: calendarStep takes 1 or -1.");
      const next = this.calStepDate(direction);
      // A period with no day of the valid range is not shown: the step stays where it is.
      if (!this.calInValid(this.calRangeOf(this.calView, next))) return Promise.resolve(this.getCalendar());
      return this.calGo(next, this.calView);
    },
    /** Whether a range shows a day of the valid range (always, without one). */
    calInValid(range) { const valid = this.cal.validRange; return !valid || range.lastDay >= valid.first && range.firstDay <= valid.last; },
    /** A day moved into the valid range. */
    calClampDay(day) { const valid = this.cal.validRange; return valid ? Math.min(Math.max(day, valid.first), valid.last) : day; },
    /** The date one period before (-1) or after (1) the current one, in the current view. */
    calStepDate(direction) {
      const date = this.calDate, view = this.calView;
      let next;
      const span = view === "agenda" ? this.cal.agendaSpan : null;
      if (view === "month" || view === "mini" || span === "month") next = calAddMonths(date, direction);
      else if (view === "months") next = calAddMonths(date, this.cal.months * direction);
      else if (view === "year" || span === "year") next = calAddMonths(date, 12 * direction);
      else if (view === "week" || view === "weekList" || span === "week") next = date + 7 * direction;
      else if (view === "day" || view === "dayList" || span === "day") next = this.calShownDay(date + direction, direction);
      else if (view === "days") { const range = this.calRangeOf("days", date); next = direction > 0 ? range.lastDay + 1 : this.calStepBack(date); }
      else next = this.calTimelineStep(date, direction);
      return next;
    },
    calStepBack(date) {
      let day = date;
      for (let shown = 0; shown < this.calDaysCount();) { day--; if (!this.cal.hidden.has(calDow(day))) shown++; }
      return day;
    },
    calendarToday() { return this.calGo(this.calClampDay(this.calZone.day(Date.now())), this.calView, true); },
    setCalendarDate(date) {
      const day = typeof date === "number" ? date : calParseDay(String(date).slice(0, 10));
      if (!Number.isFinite(day)) throw new Error("CanopyX: a calendar date is yyyy-MM-dd.");
      return this.calGo(this.calClampDay(day), this.calView, true);
    },
    setCalendarView(view) {
      if (!this.cal.views.includes(view)) throw new Error("CanopyX: the calendar has no view '" + view + "'.");
      return this.calGo(this.calFocus?.day ?? this.calDate, view, true);
    },
    setCalendarZoom(zoom) {
      if (!this.cal.zooms.includes(zoom)) throw new Error("CanopyX: the calendar has no zoom '" + zoom + "'.");
      this.tlUnitWidth = null;
      this.calZoom = zoom;
      return this.calGo(this.calDate, this.calView, true);
    },
    /** Moves to a date and view. A timeline zoom captures focus just before painting its new range. */
    async calGo(date, view, focus, timelineZoom = null) {
      if (!timelineZoom) this.tlCancelZoom?.();
      date = this.calViewDay(date, view);
      if (typeof focus === "number") focus = this.calClampDay(focus);
      const changed = view !== this.calView || date !== this.calDate, shift = date - this.calDate;
      // Stepping keeps the focused day's place in the period (the same weekday a week later); a jump focuses the date itself.
      const day = typeof focus === "number" ? focus : !focus && this.calFocus && view === this.calView ? this.calFocus.day + shift : date;
      this.calView = view; this.calDate = date;
      if (!timelineZoom) this.calFocus = { day, minutes: this.calFocus?.minutes ?? null, event: null, resource: this.calFocus?.resource ?? null };
      if (view === "timeline") await this.calLoadTimeline();
      await this.calReload({ announce: changed && !timelineZoom, keep: true, timelineZoom });
      if (changed && !timelineZoom) this.stateChanged();
      return this.getCalendar();
    },

    getCalendar() {
      calNeed(this);
      const range = this.calRange || this.calRangeOf(this.calView, this.calDate);
      return gridFreeze({ view: this.calView, date: calDayText(this.calDate), zoom: this.calZoom, from: calDayText(range.firstDay), to: calDayText(range.lastDay),
        timeZone: this.calZone.name, events: this.calEvents.length, collapsed: [...this.calCollapsed] });
    },
    calSnapshot() { return this.getCalendar(); },
    /** The occurrences shown, as plain copies: id, record id, start and end (ISO), all-day, title and resource. */
    getCalendarEvents() {
      return gridFreeze(this.calEvents.map(event => gridFreeze({ id: event.id, record: event.key, start: calIso(event.start), end: calIso(event.end), allDay: event.allDay,
        title: event.title, resource: event.resource, resourceIds: this.calEventResources(event), recurring: event.recurring, background: event.background, source: event.base.source, external: event.base.external,
        url: event.url || null, color: event.color || null, backgroundColor: event.fill || null, textColor: event.ink || null })));
    },

    /**
     * Applies a saved calendar state: { view, date, zoom, collapsed }. A part that no longer fits the definition (a view or zoom it
     * stopped offering, a malformed date or list) falls back to the definition's own, so an old remembered state never fails.
     */
    calApplyState(input) {
      const state = input && typeof input === "object" && !Array.isArray(input) ? input : {};
      const view = this.cal.views.includes(state.view) ? state.view : this.cal.view, zoom = this.cal.zooms.includes(state.zoom) ? state.zoom : this.cal.zoom;
      const saved = typeof state.date === "string" ? calParseDay(state.date) : NaN, date = this.calClampDay(Number.isFinite(saved) ? saved : this.cal.date ?? this.calZone.day(Date.now()));
      const collapsed = Array.isArray(state.collapsed) && state.collapsed.length <= 10000 ? state.collapsed.filter(id => typeof id === "string") : [];
      this.tlUnitWidth = null;
      this.calZoom = zoom; this.calCollapsed = new Set(collapsed);
      this.calApplyCollapsed?.();
      return this.calGo(date, view, true);
    }
  });

  // The calendar's view, date, zoom and collapsed resources travel with the grid state.
  const CAL_STATE = { get: DataGrid.prototype.getState, apply: DataGrid.prototype.applyStatePresentation, zone: DataGrid.prototype.setTimeZone };
  Object.assign(DataGrid.prototype, {
    getState() {
      const state = CAL_STATE.get.call(this);
      if (this.cal) state.calendar = { view: this.calView, date: calDayText(this.calDate), zoom: this.calZoom, ...this.calCollapsed.size ? { collapsed: [...this.calCollapsed] } : {} };
      return state;
    },
    applyStatePresentation(state) {
      const applied = CAL_STATE.apply.call(this, state);
      if (!this.cal || state.calendar === undefined) return applied;
      const calendar = this.calApplyState(state.calendar);
      return Promise.all([applied, calendar]).then(([result]) => result);
    },
    setTimeZone(zone) {
      const result = CAL_STATE.zone.call(this, zone);
      const name = this.zone || (this.local ? "local" : "utc");
      if (this.cal && !this.cal.zoneFixed && this.calZone.name !== name) {
        this.calZone = calZone(name); this.calFmt = calFormats(this.lang, this.calZone); this.calVersion++;
        this.calReload({ keep: true });
      }
      return result;
    }
  });

  /** The calendar methods need a calendar: a grid without one says so instead of failing deep inside. */
  function calNeed(grid) { if (!grid.cal) throw new Error("CanopyX: this grid has no calendar."); }
  for (const name of ["setCalendarView", "setCalendarDate", "setCalendarZoom", "calendarStep", "calendarToday", "getCalendarEvents", "exportCalendar", "openCalendarEvent", "clearCalendarSelection", "setCalendarSource", "resetCalendar"]) {
    const method = DataGrid.prototype[name];
    if (method) DataGrid.prototype[name] = function (...args) { calNeed(this); return method.apply(this, args); };
  }
  /** Keeps link highlights painted on calendar events: setHighlight and clearHighlight repaint the marks once they ran. */
  function calWrapHighlight() {
    for (const name of ["setHighlight", "clearHighlight"]) {
      const current = DataGrid.prototype[name];
      if (current._calendar) continue;
      const wrapped = function (...args) {
        const result = current.apply(this, args);
        if (this.cal) Promise.resolve(result).then(() => { calWrapHighlight(); this.calMarkHighlights(); }, () => {});
        return result;
      };
      wrapped._calendar = true; wrapped.linkStub = current.linkStub;
      DataGrid.prototype[name] = wrapped;
    }
  }
