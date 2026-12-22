  // ---------- tree details: the divider ----------
  // A focusable vertical separator between the tree and its details. Its value is the pane's share of the width in percent,
  // so it holds at every window size; the stylesheet keeps at least 280 pixels on each side. Arrow keys move it the way
  // they point (Shift for larger steps), Home and End go to the ends, and a double-click returns to the declared size.
  const DETAILS_MIN = 280;
  function detailsDivider(pane, signal) {
    const element = h("div", "cx-details-divider"), host = pane.host, declared = pane.size;
    element.tabIndex = 0; element.hidden = true;
    element.setAttribute("role", "separator"); element.setAttribute("aria-orientation", "vertical");
    element.setAttribute("aria-label", pane.labels.detailsResize); element.setAttribute("aria-controls", pane.region.id);
    // The content box the two sides share, and the range that leaves room for both.
    const box = () => {
      const style = getComputedStyle(host), rect = host.getBoundingClientRect(), left = rect.left + host.clientLeft + parseFloat(style.paddingLeft);
      const width = host.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight), share = size => Math.min(50, size / width * 100);
      return { left, width, rtl: style.direction === "rtl", min: Math.max(20, share(DETAILS_MIN)), max: Math.min(80, 100 - share(DETAILS_MIN + element.offsetWidth)) };
    };
    const clamp = (value, range) => Math.min(range.max, Math.max(range.min, value));
    const sync = () => {
      host.style.setProperty("--cx-details-size", pane.size + "%");
      if (!host.clientWidth) return;
      const range = box();
      for (const [name, value] of [["valuemin", range.min], ["valuemax", range.max], ["valuenow", clamp(pane.size, range)]]) element.setAttribute("aria-" + name, String(Math.round(value)));
      element.setAttribute("aria-valuetext", Math.round(clamp(pane.size, range)) + "%");
    };
    const resize = (value, save) => { pane.size = Math.round(clamp(value, box()) * 10) / 10; pane.resized(save); };
    let drag = null;
    element.addEventListener("pointerdown", event => {
      if (event.button) return;
      event.preventDefault(); element.focus({ preventScroll: true }); element.setPointerCapture(event.pointerId);
      drag = { x: event.clientX, size: clamp(pane.size, box()) }; host.classList.add("cx-details-resizing");
    });
    element.addEventListener("pointermove", event => {
      if (!drag) return;
      const range = box();
      resize(drag.size + (drag.x - event.clientX) / range.width * 100 * (range.rtl ? -1 : 1), false);
    });
    const finish = () => { if (!drag) return; drag = null; host.classList.remove("cx-details-resizing"); pane.resized(true); };
    for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) element.addEventListener(name, finish);
    element.addEventListener("dblclick", event => { event.preventDefault(); pane.size = declared; pane.resized(true); });
    element.addEventListener("keydown", event => {
      const range = box(), step = event.shiftKey ? 10 : 2, now = clamp(pane.size, range), wider = range.rtl ? "ArrowRight" : "ArrowLeft";
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") resize(now + (event.key === wider ? step : -step), true);
      else if (event.key === "Home") resize(range.min, true);
      else if (event.key === "End") resize(range.max, true);
      else return;
      event.preventDefault(); event.stopPropagation();
    });
    signal.addEventListener("abort", () => host.classList.remove("cx-details-resizing"), { once: true });
    return { element, sync };
  }
