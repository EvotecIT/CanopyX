# Command palette

A command palette is a search field in a bar that opens a dialog listing the pages and items the host registers. The reader
types, moves through the results with the arrow keys and opens one with Enter or a click. Ctrl+K, or ⌘K on a Mac, opens it
from anywhere on the page; the field shows that shortcut, except on touch screens, which have no keyboard to press it with.
A report uses it to jump to a page, a test or a control by name or id. The palette ships in the
lazy `ui-palette` part, which needs `ui-overlays`.

## Write a palette from .NET

```csharp
using CanopyX.Html.Ui;

var palette = new CanopyCommandPalette("find", "Search the report", new CanopyCommandPaletteOptions {
    Placeholder = "Search tests, controls, pages",
    Shortcut = true,   // Ctrl+K / ⌘K opens it; only the first palette on a page takes the shortcut
    Limit = 50         // the most results listed for a query, 1 to 500
});
palette.Items.Add(new CanopyCommandItem("overview", "Overview") { Target = "#overview", Group = "Pages" });
palette.Items.Add(new CanopyCommandItem("mt-1001", "Phishing-resistant MFA is enforced") {
    Target = "#record=tests:MT.1001",
    Group = "Tests",
    Detail = "MT.1001",
    Keywords = { "mfa", "conditional access" },
    Badge = "Failed",
    BadgeTone = Tone.Danger
});
string fragment = palette.ToHtmlFragment();
```

The fragment holds the trigger button, the closed dialog and the items as an inert JSON block, so it works in a single
offline file and under a strict content security policy. All text is encoded. Item ids are unique within the palette.

Before the reader types, the palette takes the first `Limit` items and displays them by group. Groups appear in the
order of their first item, and items keep their original order within each group.

## How it searches

Every word of the query has to start a word of the item, ignoring case and accents, the way tree search matches. Items whose
label matches rank above those that match only by detail, group or keywords. Among label matches, a label equal to the query
comes first, then one that starts with it. Results stay together under their group, in the order the group's best result
reached.

## Keeping the host's order

A host that searches its own data as the reader types has already ranked what it sends, so it marks those items with
`order` (`Order` on `CanopyCommandItem`):

| Value | Where a query lists the item |
| --- | --- |
| `ranked` (`CanopyCommandOrder.Ranked`) | The default. The palette ranks it against the query as above. |
| `supplied` (`CanopyCommandOrder.Supplied`) | After the ranked items, in the order the items were supplied. |
| `last` (`CanopyCommandOrder.Last`) | Last in its group, even when its label is the best match, and its group moves to the end. The limit never drops it. |

The item still has to match the query, so a host that matched on its own side adds the query to the item's `keywords`.
Grouping still applies: a group appears where its first result is listed, except that a group holding a `last` item
moves to the end. One `last` item, ungrouped or in a group of its own, is therefore always the final row. When several
groups hold `last` items, those groups go to the end in the order of their `last` items, each ending with its own. This
applies before the reader types too.

```javascript
const palette = CanopyX.palette(document.getElementById('find'));
const answer = await search(query);   // already ranked by the host
palette.setItems(pages.concat(answer.items.map(item => ({ ...item, keywords: [query], order: 'supplied' })),
  [{ id: 'all', label: 'All results for ' + query, group: 'Search', keywords: [query], order: 'last' }]));
```

## Opening an item

Choosing an item closes the palette and then fires the cancelable `cx-palette:select` event with `detail.id` and `detail.item`.
When the host doesn't cancel it, the palette opens the item's `Target` like a link would: a fragment, a relative path, or an
address with the page's own or a web protocol. Other addresses, such as `javascript:`, are never followed. A host that routes
inside the page cancels the event and opens the item itself:

```javascript
document.addEventListener('cx-palette:select', event => {
  event.preventDefault();
  router.open(event.detail.item.target);
});
```

## Configure it in JavaScript

`CanopyX.palette(root, options)` returns a controller:

| Member | What it does |
| --- | --- |
| `open(query?)` | Opens the dialog, optionally with a query typed in. |
| `close()` | Closes the dialog. |
| `setItems(items)` | Replaces the items, for example after a page loads more records. |
| `getState()` | Returns `{ open, query, results }`, where `results` holds the listed item ids. |
| `focus()` | Moves focus to the trigger. |

Options mirror the builder: `items`, `limit`, `shortcut` and `labels`. Each item takes `id`, `label`, `target`, `group`,
`detail`, `keywords`, `badge`, `tone` and `order`. The `paletteNoMatches` and `paletteResults` labels
name the empty result and the count read to screen readers. Pass options when mounting a palette manually. For a palette
mounted automatically from markup, call `CanopyX.palette(root)` to get its controller and use `setItems` to replace the items.

## Accessibility

The trigger is a button with `aria-haspopup="dialog"`. The first active palette with shortcuts enabled advertises its
shortcut with `aria-keyshortcuts`. The dialog is modal and returns focus to the trigger when it closes. The field is a combobox that points at the active option with `aria-activedescendant`; groups are
labelled by their headings, and a live status reads the number of results.
