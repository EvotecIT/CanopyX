/* CanopyX flow entry: forms and guided flows. */
/*
 * CanopyX flow entry point: mounts flow documents (docs/flow.md) and carries the UI factories (docs/ui-primitives.md), without
 * grid or tree code. The forms, flow and UI parts load beside it on first use. Assembled by Build/Sync-Assets.ps1 from this folder and a few shared core parts; edit the parts.
 */
(function (global, modulePartBase) {
  "use strict";

  // One runtime per page: a second copy keeps the first, unless it comes from the same build and contains the entry point
  // already loaded. Then it takes over: it shares that runtime's page state (PAGE: parts, UI components and overlays, nonce,
  // registrations, sidecar documents) and replaces the CanopyX global with its larger API (docs/architecture.md#upgrading-the-entry-point).
  const ENTRY = __CX_ENTRY__, PAGE_KEY = Symbol.for("canopyx.page"), previousPage = global[PAGE_KEY];
  if (global.CanopyX && !(previousPage?.build === ENTRY.build && ENTRY.covers.includes(previousPage.kind))) {
    return;
  }
  const PAGE = previousPage?.build === ENTRY.build ? previousPage : {};
  PAGE.kind = ENTRY.kind; PAGE.build = ENTRY.build;
  Object.defineProperty(global, PAGE_KEY, { value: PAGE, configurable: true });

  /** Creates an element with an optional class name. */
  function h(tag, className) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    return element;
  }

  /** Sets text safely; every host string goes through textContent, never innerHTML. */
  function setText(element, value) {
    element.textContent = value == null ? "" : String(value);
  }

  // Plugins of this page: the flow entry point reads their editors (docs/plugins.md, docs/flow.md#fields).
  const PLUGINS = new Map();
