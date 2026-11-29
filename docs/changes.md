# Change views

Three views answer "did it really change, and what changed?" for any host that watches files or settings: a **text diff**, a
**change list** of files or items, and a **propagation view** of how one change reached its replicas. CanopyX draws them; the
host computes the facts (hashes, flags, states) and carries out every action.

- [Quick start](#quick-start)
- [The text diff](#the-text-diff)
- [The change list](#the-change-list)
- [The propagation view](#the-propagation-view)
- [Static output, print and email](#static-output-print-and-email)
- [Keyboard and screen readers](#keyboard-and-screen-readers)
- [Labels, themes and right to left](#labels-themes-and-right-to-left)
- [API](#api)
- [Packaging and size](#packaging-and-size)
- [Limits](#limits)

## Quick start

```csharp
var list = new CanopyChangeList("share-changes", "Changes on the deployment share");
list.Action("copy-unc", "Copy the network path", CanopyActionIcons.Copy, copy: "unc")
    .Action("acknowledge", "Acknowledge", CanopyActionIcons.Check);
var item = list.Add("payload", CanopyChangeKind.Added, "Scripts/Logon/agent.exe");
item.After = new CanopyChangeVersion { Size = 1_248_256, Hash = sha256, Time = seen };
item.Flag("unsigned", "Unsigned", "The file has no embedded signature.", Tone.Danger);
item.Values["unc"] = @"\\fs01\deploy\Scripts\Logon\agent.exe";

var script = list.Add("logon", CanopyChangeKind.Modified, "Scripts/Logon/map-drives.ps1");
script.Diff = CanopyTextDiff.FromTexts("logon-diff", "map-drives.ps1", before, after, compare: true);

var propagation = new CanopyPropagation("p", "Propagation") { Start = seen, AsOf = now, Title = "File server" };
propagation.Witness("fs01", "FS01", CanopyPropagationState.Converged).FirstSeen = seen;

string html = list.ToHtmlFragment() + propagation.ToHtmlFragment();     // with a data-grid or reporting entry point on the page
string mail = CanopyStaticHtml.RenderChanges(list);                       // script-free, for email and print
```

In JavaScript, `createDiff(host, { view })`, `createChangeList(host, { view })` and `createPropagation(host, { view })` take
the same documents. The grid and reporting entry points carry these functions; the views themselves load with the lazy
`changes` part on first use. Classic scripts reach them as `CanopyX.createDiff` and so on.

```js
import { createChangeList, createDiff } from "@evotecit/canopyx/grid";
import "@evotecit/canopyx/grid.css";
import "@evotecit/canopyx/changes.js";
import "@evotecit/canopyx/changes.css";

// The host serves serialized canopyx/2 view documents at these endpoints.
async function loadView(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`View request failed: ${response.status}`);
  return response.json();
}
const [changeListDocument, diffDocument] = await Promise.all([
  loadView("/api/views/changes"), loadView("/api/views/diff")
]);
const list = createChangeList(document.getElementById("changes"), { view: changeListDocument });
const diff = createDiff(document.getElementById("diff"), { view: diffDocument });
```

`ChangeViewsExample` in `CanopyX.Examples` writes
`changes.html` (and its dark page), `changes-diff-large.html` (a 20,000-line file), `changes-static.html`
and `changes-report.html` (a compressed list and class-based print output under a strict policy).

### Embedding a large change list

For reports with many diffs, set `CompressChangeList` on `CanopyHtmlOptions` for `ToHtml`, `Save` or `ToHtmlFragment`.
For a list inside a tab or drawer, add `MountWhenVisible` to postpone reading and decoding its document until the list is near
the viewport or the container opens. `CanopyX.mount(host)` mounts it directly.

```csharp
string fragment = list.ToHtmlFragment(new CanopyHtmlOptions {
    CompressChangeList = true,
    MountWhenVisible = true,
    Nonce = nonce
});
```

The complete list stays in the HTML. LZ4 decoding is synchronous and uses the browser's typed arrays, so the same mount path works
for single-file reports, under CSP and without `DecompressionStream`. Hosts assembling the JSON script themselves can call
`ToEmbeddedJson()`. Use `ToJson()` for API responses and for `createChangeList`. See
[the embedded format](data-protocol.md#compressed-change-lists) for the wire contract.

## The text diff

A diff shows one file: its path (`previousPath → path` for a move), the lines added and removed, and the lines themselves, inline
or side by side (side by side when the diff is 900 pixels wide or more, unless the document or the reader chooses). Lines carry
both numbers; inside a removed line and the added line that takes its place, the words that changed are marked (`del` and `ins`).
Unchanged runs longer than the context (3 lines by default) fold into a row that opens in place ("Show 18 more lines"), and the
lines before, between and after the hunks fold the same way when the diff has its texts.

**Hunks or texts.** Prefer hunks the host computed:

```json
{ "protocol": "canopyx/2", "type": "diff", "id": "logon", "label": "map-drives.ps1", "path": "Scripts/Logon/map-drives.ps1",
  "hunks": [{ "before": 5, "after": 5, "lines": [" Sales = 1", "-Support = 2", "+Support = 3", "+Legal = 4"] }] }
```

Each hunk names its first line on each side and lists its lines as a unified diff writes them (`" "`, `"-"`, `"+"`). In C#,
`Lines(...)` builds hunks from numbered lines (a host's own comparison), and `Compare()` computes them from `BeforeText` and
`AfterText`. A diff that carries only the texts is compared in the browser when each has at most 5,000 lines
(`ClientCompareLines`); longer texts say they are too long to compare there. Both sides use the same comparison: the common
start and end are set aside, the middle is compared with Myers' algorithm, removed lines come before added ones within a change,
and a middle that needs more than 2,000 edits is one replacement. `tests/fixtures/diff-cases.json` holds the cases both must agree on.

| Property | Meaning |
| --- | --- |
| `path`, `previousPath` | The file and, for a move or rename, where it was. |
| `content` | `binary`, `unavailable` or `identical` instead of text: no lines, the `message` (or a default text) instead. |
| `message` | Why there are no lines, or a note shown first. |
| `beforeTitle`, `afterTitle` | The side-by-side column titles, such as "Before · DC01, 10:31". "Before" and "After" by default. |
| `before`, `after` | The whole texts: both or neither. With hunks they must match them; they let folded regions open. |
| `hunks` | The hunks in order; the unchanged lines between them are as many on both sides. |
| `context` | Unchanged lines around a change, 0 to 20; 3 by default. |
| `layout` | `inline` or `split`; side by side when there is room, by default. |
| `notes` | Up to 16 notes the lines cannot show (`{ text, tone }`), such as changed line endings. |
| `truncated` | The host left changes out; the diff says so. |
| `unified` | The host's copy-ready unified diff. Otherwise Copy writes one from the hunks (`--- a/…`, `+++ b/…`, `@@ -12,7 +12,8 @@`). |

The rows are windowed: only those in view (and an overscan) are elements, so a diff of 200,000 lines scrolls as one of 20.
Lines do not wrap; long lines scroll sideways. The scroll area is at most `--cx-diff-max-height` tall (70vh by default), or fills
a host given a height.

## The change list

A change list shows files or items with what happened to them: **Added**, **Removed**, **Modified** and **Renamed** badges (an
item's `kindLabel` can say more, such as "Owner changed"), grouped under their folders. Each row shows the name (or the whole path
when the list is not grouped), the earlier path of a renamed item, its risk flags, a quiet line with its secondary text and time,
its size and short hash before and after (the whole hash is the tooltip; a click copies it), and its actions.

The bar above lists each kind that occurs with its count; pressing kinds filters to them. **Flagged only** keeps the items with a
flag. Opening an item shows its flags with their reasons, its versions and facts side by side (values that changed are bold) and
its diff, which mounts the first time.

| Property | Meaning |
| --- | --- |
| `items` | Up to 10,000: `id`, `kind`, `path`, `previousPath` (required when renamed), `kindLabel`, `secondary`, `before` and `after` (`{ size, hash, time }`), `facts` (`{ label, before?, after?, tone?, note? }`; an added item shows only after values and a removed one only before values, and `note` is quiet text under the values), `flags` (`{ id, label, reason, tone? }`; warning by default), `diff` (a diff without its envelope), `actions` and `values`. |
| `actions` | Up to 8: `id`, `label`, `icon` (copy, diff, check, open, download, compare, flag), `disabled` (false by default) and at most one of `copy`, `link`, `reveal` and `reason` (see below). An item offers the actions it names, or all of them, and only those it has a value, an address or a diff for. |
| `toolbar` | Up to 8 actions of the list's bar: host actions, those that ask for a reason, and copy and link actions on the list's own `values`. |
| `values` | Up to 16 values of the list, for the bar's copy and link actions, such as the address of the object that changed. |
| `exports` | `csv`, `json` or both: buttons in the bar that download the items the filters keep, in the order the list shows them. |
| `groupByFolder` | Group by folder (default); false lists whole paths. |
| `flaggedOnly`, `expandFlagged` | Open on the flagged items; open the flagged items' details. |
| `hashLength` | Characters of a hash shown, 4 to 64; 8 by default. |
| `pageSize` | Items shown before "Show more", 10 to 1,000; 200 by default. |
| `timeZone` | `utc` (default, marked "UTC") or `local`. |

CanopyX never acts on an item. An action is one of these:

- **A host action** raises `canopyx:changeAction` (cancelable) with the list, action and item ids, the kind, paths and values (the
  list's values and a null item for a bar action). The host claims it by cancelling the event or by passing `onAction`. An action
  nobody claims says so in the list ("This page cannot carry out “Acknowledge” itself") and offers **Copy request**, the event's
  detail as JSON, so a read-only page (a report, an email's link) never drops the reader's request silently.
- **`reason: true`** makes a host action ask for a reason first: a field with the action's own button and Cancel opens under the
  item (or the bar); confirming without a reason says "Enter a reason first." Ctrl+Enter or Command+Enter confirms, and Escape cancels. The event
  carries `reason`. Governed changes, such as acknowledging or marking a change as expected, need one.
- **`copy`** writes `path`, `previousPath` or a value to the clipboard (the Clipboard API, or a selected text area where it is
  unavailable) and raises the event with `copied` true or false.
- **`link`** opens `path` or a value as a link (`#…`, `/…`, `./…`, `../…`, `http(s)://…` and `mailto:` addresses without backslashes or control characters; any other address leaves
  the action out), and raises the event with `href`.
- **`reveal`** (`details` or `diff`) opens the item and brings its details or its diff into view, focused, and raises the event with
  `reveal`.

### Waiting for a host action

Return a promise from `onAction(detail, event)` to keep the action busy while the host saves. Resolving the promise completes the
action. Reject with an error or a string, or resolve with `{ ok: false, message: "…" }` to refuse. A missing or empty message uses
the list's translated failure message. The list displays the message as text and announces it. For a reason action, the field
keeps all the reader's text and can be edited and confirmed again. The field is read-only while the request runs. On success
the panel closes and focus returns to the action unless focus has moved to another control.

A `canopyx:changeAction` listener can call `event.detail.waitUntil(promise)` during dispatch. The first registered promise
claims the action and decides the outcome. CanopyX cancels the event before calling `onAction`. A listener can also call
`preventDefault()` to signal its claim immediately to later listeners. Cancelling without a promise is a synchronous claim.
`onAction` still runs after the event and can check `event.defaultPrevented` before starting work. A listener's claim owns the
outcome if both handle the action. If a listener retires the action or detaches the list during dispatch, the callback is
skipped. When no listener claims it, a normal synchronous return from `onAction` still claims it.
Copy, link and reveal events notify the host after the built-in action starts and have no `waitUntil`.

```js
host.addEventListener("canopyx:changeAction", event => {
  if (event.defaultPrevented || event.detail.action !== "expected") return;
  event.preventDefault();
  event.detail.waitUntil(saveExpectedChange(event.detail));
});
```

A busy action stays in the tab order and ignores repeat activation for that action and target. Other actions and items can
still be used. Use `api.setActionState(actionId, itemId, "busy")` or `"disabled"` for work the host manages itself. Pass
`null` as the item id for a bar action and `null` as the state to clear the override. This returns false if the target does
not offer the action. Await `api.ready` for a synchronous result. A document action can start disabled with `disabled: true`
(`CanopyChangeAction.Disabled` in C#). Clearing a host override keeps that document default and any action still waiting on
its promise.

Filtering, paging and redraws preserve action state. `update(view)` also preserves it for the same list id and items that
still offer the same action id and behavior. An in-flight request keeps the details sent at activation. Changing the list id,
removing the target or changing the action's kind or
configuration drops that state. Destroying the view drops all of it. Later results for retired actions are ignored, even if
the id returns or a new list mounts in the same element. A result received while the list is detached clears its pending
panel without moving focus or announcing. A filtered-out item or a list in a closed drawer settles quietly and shows a refusal
when the reader returns. These changes affect the browser UI. Any host request continues under the host's control.

### Opening the host's own reason UI

For an action with `reason: true`, listen for the cancelable `canopyx:beforeChangeAction` event. It carries the same target
and values before the reason is collected. Call `preventDefault()` synchronously to take over, then open the host UI and
manage its focus. The list leaves its reason field and its unclaimed notice closed and skips the normal action request. A host
action without a reason requirement can open host UI from its ordinary action handler.

### Exports

The exports write `<id>.csv` (UTF-8 with a byte-order mark: kind, label, paths, secondary text, sizes, hashes, times, flags with their
reasons, facts and one column per value key; text that a spreadsheet would read as a formula starts with `'`) and `<id>.json` (the
list, the filters in effect and each item with its versions, flags, facts, values and its diff as unified text when it has one),
then raise `canopyx:changeExport` with the format and count.

## The propagation view

The propagation view shows how a change reached its replicas (servers, domain controllers): the overall state and a summary, a
count of each state, then a row per replica with its state, when the change was first seen there and how long after the change,
when it last reported, and a lane that draws the delay against the time since the change.

| State | Symbol | Meaning |
| --- | --- | --- |
| `converged` | check | The replica has the change. |
| `propagating` | clock | Not there yet, within the time it is allowed. The lane runs on, striped. |
| `fault` | cross | Still different past the time it is allowed, or holding something else. |
| `unknown` | question mark | No current proof either way. |

`start` is when the change happened (the earliest first sighting by default) and `asOf` when the evidence is from (the latest
sighting or report by default). `state` overrides the worst replica's, `summary` the count sentence, `title` the replica column's
title. Replicas with a `group` show under its heading, counted with `groupCount` (`"[one]{count} server[other]{count} servers"`).
Narrow hosts (560 pixels and less) stack each replica's cells.

## Static output, print and email

Each script-free change list includes the version fields (size, full hash and time) and the item's facts in details beneath its
row, with the interactive labels and order. Propagation includes the state counts and each replica's state, first and last sightings,
delay and note. Static times use UTC. Set `IncludeChangeDiffs` to include diffs below their items. `MaxRows` limits the displayed
items and the number of printed lines per included diff. The diff uses line numbers, signs, marked words and counts of folded
unchanged regions.

Email and Office output use inline styles by default. For a web page, pass the same `CanopyStaticChangeStyleSheet` to all the
static change views. Write the stylesheet once after rendering them. Give `ToStyleElement` the page's style nonce, or serve its
`Css` through a stylesheet file allowed by the policy.

```csharp
var styles = new CanopyStaticChangeStyleSheet();
var print = new CanopyStaticHtmlOptions { ChangeStyleSheet = styles, IncludeChangeDiffs = true };
string content = CanopyStaticHtml.RenderChanges(list, print) + CanopyStaticHtml.RenderPropagation(propagation, print);
string head = styles.ToStyleElement(nonce);
```

Class-based tables and inline tables use the same colours and ask the browser to keep the tints in print. Interactive printing opens
the details of each item the filters keep (up to 2,000 by default) and names active filters. The browser draws up to 5,000 rows
per diff and 50,000 across each change list. Printed notes show where the limit leaves diff lines out.
The open-item state returns when printing ends. For a complete script-free copy in a hidden tab or drawer, render the static tables
in the printable area and choose a row limit that covers the report.

## Keyboard and screen readers

- The diff's lines are one tab stop (`role="table"` with `aria-rowcount` for every row): arrows, Page Up and Down, Home and End
  scroll; `n` and `p` (or Alt with Down and Up) move to the next and previous change, as the toolbar buttons do, and a live region
  says "Change 2 of 5". Each line starts with hidden text ("Removed line 12: "); the layout choice is a radio group.
- The change list's details buttons say which item they open and whether they are open; Up, Down, Home and End move between them.
  Each item's actions and the bar's tools are labelled groups; icon buttons carry their label as their name and tooltip. A reason
  field is labelled, described by its hint and marked invalid with an alert when it is empty; focus returns to the action after it.
- The propagation view is a table with row and group headers; the lanes are decorative and the delays are text.

## Labels, themes and right to left

The texts the views write are the `change…` labels, translated in the five label packs. The views follow the host's theme,
including dark (`data-cx-theme`), and use logical properties, so right-to-left pages mirror them.

## API

| View | Members |
| --- | --- |
| Diff | `getLayout()`, `setLayout("inline" \| "split")`, `next()`, `previous()`, `expandAll()`, `copy()`, `getHunks()`, `update(view)`, `destroy()`, `ready`. Events `canopyx:diffReady`, `canopyx:diffLayout`, `canopyx:diffCopy`; options `onReady`, `onLayout`, `onCopy`. |
| Change list | `getState()`, `setState({ kinds, flaggedOnly, open })`, `toggle(id, open?)`, `focusItem(id)`, `setActionState(action, item, state)`, `update(view)`, `destroy()`, `ready`. Events `canopyx:changesReady`, `canopyx:beforeChangeAction`, `canopyx:changeAction`, `canopyx:changeToggle`, `canopyx:changesState`, `canopyx:changeExport`; options `onReady`, `onAction`, `onToggle`, `onStateChange`, `onExport`, `state`. |
| Propagation | `update(view)`, `destroy()`, `ready`. Event `canopyx:propagationReady`. |

TypeScript: `DiffDocument`, `ChangeListDocument`, `PropagationDocument` and their options and APIs from `@evotecit/canopyx/grid`.

Invalid documents show an alert and raise `canopyx:error` with the validation error. If a supplied diff's hunks do not match its
file text, the alert explains the mismatch. An invalid `update(view)` removes the preceding view and its Copy/export actions,
then throws the validation error; it never leaves the preceding diff available as if it represented the rejected document.
Pass a valid document to `update(view)` to recover. An initial invalid document rejects `ready`.

## Packaging and size

The views ship as the lazy `changes` part (`canopyx-changes.js` and `.css`, about 28 KB gzip, guard 30 KiB), loaded by the grid
and reporting entry points when a change view mounts; those entry points carry only the three create functions. CanopyX.Html writes
a change view's page with the data-grid entry point and embeds the part in single-file pages.

## Limits

- A diff: 200,000 lines in its hunks, 20,000 characters a line, 2,000,000 characters a text; the browser compares texts of up to
  5,000 lines. Lines do not wrap on screen.
- A change list: 10,000 items, 8 actions and 8 bar actions, 16 values of its own, 16 flags, 32 facts and 16 values an item. All
  items render (in pages of `pageSize`).
- A propagation view: 2,000 replicas.
