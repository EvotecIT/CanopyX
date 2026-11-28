  // ---------- resource timeline: continuous zoom and panning (docs/resource-timeline.md#zoom-and-pan) ----------
  // The zoom steps (hour to quarter) are the axis's tick scales. Between them the axis zooms continuously by widening or narrowing
  // its units; past a step's narrowest or widest unit it moves to the next offered step, which brings that step's span and labels.
  // The instant zoomed around (under the pointer, in the focused cell or event, else at the centre) keeps its place on screen.
  // + and - zoom from the keyboard and 0 returns to the step's own width; timeline.wheelZoom adds Ctrl or Command with the wheel
  // and trackpad pinches (wheel events with ctrlKey, Safari's gesture events), which otherwise stay the browser's page zoom.
  // Shift with the wheel pans sideways; timeline.pan adds dragging empty lane space. The plan view keeps its fitted axis.
  const TL_ORDER = ["hour", "day", "week", "month", "quarter"];
  // The nominal length of each step's unit, for comparing scales across steps (a month as an average Gregorian month).
  const TL_NOMINAL = { hour: CAL_HOUR, day: CAL_DAY, week: 7 * CAL_DAY, month: 30.436875 * CAL_DAY, quarter: 91.310625 * CAL_DAY };
  // The narrowest and widest unit of each step. A step's widest unit is about the next finer step's narrowest times its units
  // per unit (a 672 pixel day is 28 pixels an hour), so the scale stays continuous where the step changes.
  const TL_UNIT_MIN = { hour: 28, day: 22, week: 46, month: 56, quarter: 75 }, TL_UNIT_MAX = { hour: 480, day: 672, week: 154, month: 200, quarter: 168 };
  const TL_KEY_ZOOM = 1.25, TL_PAN_START = 6;

  Object.assign(DataGrid.prototype, {
    tlNavStart() {
      const main = this.tlMain, signal = this.lifetime.signal;
      this.tlRoot.addEventListener("wheel", event => this.tlWheel(event), { passive: false, signal });
      // Before the calendar's keys, which would read Enter on an otherwise empty cell as "create here".
      this.tlCanvas.addEventListener("keydown", event => {
        const more = event.target.closest?.(".cx-tl-more");
        if (!more || event.defaultPrevented || event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault(); this.tlOpenMore(more);
      }, { signal });
      if (this.view.plan) return;
      if (this.cal.timeline.wheelZoom) {
        let scale = 1;
        main.addEventListener("gesturestart", event => { scale = 1; event.preventDefault(); }, { signal });
        main.addEventListener("gesturechange", event => {
          if (this.calView !== "timeline") return;
          event.preventDefault();
          if (!(event.scale > 0)) return;
          this.tlZoomAt(event.scale / scale, this.tlPointerAnchor(event.clientX)); scale = event.scale;
        }, { signal });
      }
      if (!this.cal.timeline.pan) return;
      this.tlRoot.classList.add("cx-tl-pan");
      main.addEventListener("pointerdown", event => this.tlPanStart(event), { signal });
      main.addEventListener("pointermove", event => this.tlPanMove(event), { signal });
      for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, event => this.tlPanEnd(event), { signal, capture: true });
      main.addEventListener("lostpointercapture", event => this.tlPanEnd(event), { signal });
    },
    tlWheel(event) {
      if (this.calView !== "timeline" || !this.tlAxis || event.defaultPrevented) return;
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.tlMain.clientWidth : 1;
      if ((event.ctrlKey || event.metaKey) && this.cal.timeline.wheelZoom && !this.view.plan) {
        event.preventDefault();
        const delta = Math.max(-300, Math.min(300, (event.deltaY || event.deltaX) * unit));
        if (delta) this.tlZoomAt(Math.exp(-delta * 0.0025), this.tlPointerAnchor(event.clientX));
        return;
      }
      if (event.ctrlKey || event.metaKey) return;
      // The lanes scroll horizontally natively. Over the tree, route either form of Shift-wheel to the lanes.
      if (!event.shiftKey || event.deltaX && this.tlMain.contains(event.target)) return;
      const delta = event.deltaX || event.deltaY;
      if (!delta) return;
      event.preventDefault();
      this.tlScrollTo(Math.max(0, this.tlScrollX() + delta * unit));
    },
    /** The instant under a pointer and its distance from the lanes' start edge. */
    tlPointerAnchor(clientX) {
      const box = this.tlMain.getBoundingClientRect(), width = this.tlMain.clientWidth;
      const offset = Math.max(0, Math.min(width, this.calRtl ? box.right - clientX : clientX - box.left));
      return { time: this.tlAxis.time(this.tlScrollX() + offset), offset };
    },
    /** What the keyboard zooms around: the focused event's start, the middle of the focused cell's unit, else the centre. */
    tlKeyAnchor(target) {
      const axis = this.tlAxis, scrolled = this.tlScrollX(), width = this.tlMain.clientWidth, element = target?.closest?.(".cx-cal-ev"), cell = target?.closest?.(".cx-tl-cell");
      let time = element?._calEvent ? Math.max(axis.from, Math.min(axis.to, element._calEvent.tlStart ?? element._calEvent.start)) : null;
      if (time == null && cell) { const unit = axis.units[Number(cell.dataset.cxUnit)]; if (unit) time = unit.start + (unit.end - unit.start) / 2; }
      const offset = time == null ? width / 2 : Math.max(0, Math.min(width, axis.x(time) - scrolled));
      return { time: time ?? axis.time(scrolled + offset), offset };
    },

    /** Zooms by a factor around an anchor; zooms asked for before the last one painted add up into one. */
    tlZoomAt(factor, anchor, keyboard = false, reset = false) {
      if (this.view.plan || !this.tlAxis || !(factor > 0)) return Promise.resolve(false);
      const queued = this.tlZoomJob;
      if (queued) {
        queued.factor = reset ? 1 : queued.factor * factor; queued.reset ||= reset;
        queued.anchor = anchor; queued.keyboard ||= keyboard;
        return queued.done;
      }
      const job = this.tlZoomJob = { factor, anchor, keyboard, reset, revision: this.tlZoomRevision };
      job.done = (this.tlZoomBusy || Promise.resolve()).then(() => new Promise(resolve => requestAnimationFrame(resolve)))
        .then(() => {
          if (this.tlZoomJob !== job) return false;
          this.tlZoomJob = null;
          return this.tlApplyZoom(job);
        });
      this.tlZoomBusy = job.done.catch(error => this.emit("error", { error }));
      return job.done;
    },
    /** Explicit calendar navigation supersedes queued and in-flight gestures. */
    tlCancelZoom() {
      this.tlZoomJob = null;
      this.tlZoomRevision = (this.tlZoomRevision ?? 0) + 1;
    },
    /** The narrowest unit a step may have here: its own minimum, or what fills the lanes with the units of its span. */
    tlUnitFloor(zoom, day) {
      const span = this.cal.span ? this.calRange : tlSpan(zoom, day, this.cal.firstDay);
      const count = zoom === this.tlAxis.zoom && day >= this.calRange.firstDay && day <= this.calRange.lastDay ? this.tlAxis.units.length : tlUnits(zoom, span, this.calZone, this.cal.firstDay).length;
      return Math.max(TL_UNIT_MIN[zoom], this.tlMain.clientWidth / Math.max(1, count));
    },
    /** Clamps a nominal pixel scale to the author's viewport spans and the offered steps. */
    tlBoundScale(scale, zooms, view) {
      const limits = this.cal.timeline, finest = zooms[0], coarsest = zooms[zooms.length - 1];
      const nominal = Math.max(TL_UNIT_MIN[coarsest] / TL_NOMINAL[coarsest], Math.min(TL_UNIT_MAX[finest] / TL_NOMINAL[finest], scale));
      return Math.max(limits.maxSpan ? view / limits.maxSpan : 0, Math.min(limits.minSpan ? view / limits.minSpan : Infinity, nominal));
    },
    /** Explicit span bounds take priority when a step's usual tick widths cannot accommodate them. */
    tlBoundWidth(zoom, scale, view, floor) {
      const { minSpan, maxSpan } = this.cal.timeline, nominal = TL_NOMINAL[zoom];
      const width = Math.max(floor, Math.min(TL_UNIT_MAX[zoom], scale * nominal));
      return Math.max(TL_MIN_TICK_PX, maxSpan ? view * nominal / maxSpan : 0, Math.min(minSpan ? view * nominal / minSpan : Infinity, width));
    },
    /** Applies the span limits at the explicit step's default width, when configured. */
    tlDefaultWidth() {
      const { minSpan, maxSpan } = this.cal.timeline;
      if ((!minSpan && !maxSpan) || this.view.plan) return undefined;
      const zoom = this.calZoom, nominal = TL_NOMINAL[zoom];
      const view = Math.max(1, this.tlMain.clientWidth);
      const scale = this.tlBoundScale(TL_ZOOMS[zoom].width / nominal, TL_ORDER.filter(step => this.cal.zooms.includes(step)), view);
      return this.tlBoundWidth(zoom, scale, view, TL_UNIT_MIN[zoom]);
    },
    async tlApplyZoom({ factor, anchor, keyboard, reset, revision }) {
      const axis = this.tlAxis;
      if (this.destroyed || !axis || this.calView !== "timeline" || axis.zoom !== this.calZoom) return false;
      const zooms = TL_ORDER.filter(zoom => this.cal.zooms.includes(zoom)), view = Math.max(1, this.tlMain.clientWidth);
      const day = this.calClampDay(this.calZone.day(Math.min(anchor.time, axis.to - 1)));
      // Pixels per millisecond, bounded by the author's shortest and longest span and by the finest and coarsest steps.
      const previousScale = axis.width / TL_NOMINAL[axis.zoom];
      const scale = this.tlBoundScale((reset ? TL_ZOOMS[axis.zoom].width / TL_NOMINAL[axis.zoom] : previousScale) * factor, zooms, view);
      let at = zooms.indexOf(axis.zoom);
      if (at < 0) return false;
      // Zooming out moves to coarser steps while the units would be too narrow, zooming in to finer ones while too wide.
      if (factor < 1) while (at < zooms.length - 1 && scale * TL_NOMINAL[zooms[at]] < this.tlUnitFloor(zooms[at], day)) at++;
      if (factor > 1) while (at > 0 && scale * TL_NOMINAL[zooms[at]] > TL_UNIT_MAX[zooms[at]]) at--;
      const zoom = zooms[at], floor = factor < 1 ? this.tlUnitFloor(zoom, day) : TL_UNIT_MIN[zoom];
      const cap = zoom === axis.zoom ? TL_MAX_AXIS_PX / axis.units.length : Infinity;
      const width = Math.min(cap, this.tlBoundWidth(zoom, scale, view, floor)), nextScale = width / TL_NOMINAL[zoom];
      const reversed = !reset && (factor < 1 && (nextScale > previousScale || this.cal.span && axis.total <= view) || factor > 1 && nextScale < previousScale);
      if (reversed || zoom === axis.zoom && Math.abs(width - axis.width) < 0.01) { if (keyboard) this.tlAnnounceZoom(); return false; }
      const previousWidth = this.tlUnitWidth;
      let focus;
      this.tlUnitWidth = { zoom, width };
      if (zoom !== axis.zoom) {
        const previousDate = this.calDate, previousRange = this.calRange;
        this.calZoom = zoom;
        await this.calGo(this.cal.span ? this.calDate : day, "timeline", false, () => { focus = this.tlZoomFocus(); });
        if (this.destroyed || revision !== this.tlZoomRevision || this.calView !== "timeline") return false;
        if (focus === undefined) {
          // The new period could not load. Keep the old axis and let the next gesture try again.
          this.calDate = previousDate; this.calRange = previousRange; this.calZoom = axis.zoom; this.tlUnitWidth = previousWidth;
          this.calSyncBar(false);
          if (this.tlAxis !== axis) this.calPaint({ keep: true });
          return false;
        }
        this.stateChanged();
      } else {
        focus = this.tlZoomFocus();
        this.tlPaintAxis();
      }
      // After the new step's range has painted (and the reload restored its scroll), the anchor goes back under the pointer.
      this.tlScrollTo(Math.max(0, this.tlAxis.x(anchor.time) - anchor.offset));
      this.tlPaintLanes();
      const current = document.activeElement;
      if (focus && (current === document.body || this.tlCanvas.contains(current))) {
        const unit = this.tlAxis.unitOf(focus.time);
        this.calFocus = { ...focus.state, unit, day: this.tlAxis.units[unit].first };
        this.calRestoreFocus(true, true);
      }
      this.tlAnnounceZoom();
      return true;
    },
    tlZoomFocus() {
      const active = document.activeElement;
      return this.tlCanvas.contains(active) ? { state: this.calFocus, time: this.tlKeyAnchor(active).time } : null;
    },
    /** Returns to the current step's own unit width. */
    tlZoomReset(anchor) { return this.tlZoomAt(1, anchor, true, true); },
    /** Announces the step and the time now across the lanes. */
    tlAnnounceZoom() {
      const axis = this.tlAxis, scrolled = this.tlScrollX(), from = axis.time(scrolled), to = axis.time(scrolled + this.tlMain.clientWidth), fmt = this.calFmt, zone = this.calZone;
      const first = zone.day(from), last = zone.day(Math.max(from, to - 1));
      const range = first === last ? fmt.longDay(first) + " " + fill(this.calLabels.calendarTimeRange, { start: fmt.time(from), end: fmt.time(to) }) : fmt.dayRange(first, last);
      this.calAnnounce(fill(this.calLabels.calendarZoomed, { zoom: this.calLabels["calendarZoom" + axis.zoom[0].toUpperCase() + axis.zoom.slice(1)], range }));
    },

    /** A press on empty lane space with a mouse or pen may become a pan; touch already scrolls the lanes natively. */
    tlPanStart(event) {
      if (event.button !== 0 || event.pointerType === "touch" || this.calView !== "timeline" || !this.tlAxis || this.calDrag || this.calCreateDrag) return;
      const target = event.target;
      if (!this.tlCanvas.contains(target) || target.closest(".cx-cal-ev,.cx-tl-more,.cx-cal-ghost,button,a,input,select,textarea")) return;
      this.tlPan = { id: event.pointerId, x: event.clientX, y: event.clientY, left: this.tlScrollX(), top: this.tlMain.scrollTop, started: false };
    },
    tlPanMove(event) {
      const pan = this.tlPan;
      if (!pan || event.pointerId !== pan.id) return;
      if (!(event.buttons & 1)) { this.tlPanEnd(event); return; }
      const dx = event.clientX - pan.x, dy = event.clientY - pan.y;
      if (!pan.started) {
        if (Math.hypot(dx, dy) < TL_PAN_START) return;
        pan.started = true; this.tlRoot.classList.add("cx-tl-panning");
        this.tlMain.setPointerCapture?.(event.pointerId);
        document.getSelection()?.removeAllRanges();
      }
      event.preventDefault();
      this.tlScrollTo(Math.max(0, pan.left - (this.calRtl ? -dx : dx)));
      this.tlMain.scrollTop = Math.max(0, pan.top - dy);
    },
    tlPanEnd(event) {
      const pan = this.tlPan;
      if (!pan || event.pointerId !== pan.id) return;
      this.tlPan = null;
      if (!pan.started) return;
      this.tlRoot.classList.remove("cx-tl-panning");
      this.tlMain.releasePointerCapture?.(event.pointerId);
      // The release ends a pan, not a click that selects the unit under it.
      this.calSuppressClick = true; setTimeout(() => { this.calSuppressClick = false; }, 0);
    }
  });
