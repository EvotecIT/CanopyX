# Details beside a tree

Select an item in a tree and read its settings, attributes or related records beside it. A tree with `Details` shows the
selected node in a pane at the end of the view, with a divider the reader can move. The pane is the
[record panel](record-panel.md) docked beside the tree, so its fields, sections, tabs, links and actions work there as
they do in the drawer.

## Declare it

```csharp
var view = new CanopyTreeView("servers", "Servers") {
    Selection = CanopySelectionMode.Single,
    Details = new CanopyTreeDetails { Label = "Settings", Size = 50 },
    Record = new CanopyRecordPanel {
        HeaderStatus = "health",
        Fields = { new CanopyColumn("settings", "Settings in use") }
    }
};
view.Columns.Add(new CanopyColumn("name", "Name"));
view.Columns.Add(new CanopyColumn("health", "Health"));

var node = new CanopyNode("relay-01", "RELAY-01");
node.Cells["health"] = "Healthy";
node.Fields["settings"] = CanopyCell.Sheet(sheet);   // a CanopyPropertySheet
view.Roots.Add(node);
```

| `CanopyTreeDetails` | Meaning |
| --- | --- |
| `Label` | The pane's name for screen readers. "Details" when absent. |
| `Size` | The pane's share of the width in percent, 20 to 80. Default 45. |
| `Open` | Whether the pane starts open. Default true. |

`Record` is optional: without it the pane shows the node's columns. `CanopyCell.Sheet` puts a
[property sheet](property-sheet.md) in a record field, where it reads as a list of settings under their section headings
with the default, source and further facts below each value.

## Load details on selection

Details that travel with the nodes need nothing more and work in a single offline file. To load them when a node is
selected, set `Source = CanopyRecordSource.Host()` on the record panel and pass `loadRecord`:

```js
const tree = CanopyX.createTreeGrid(element, {
  view,
  loadRecord: async (request, { signal }) => {
    const response = await fetch("/servers/" + encodeURIComponent(request.id), { signal });
    if (!response.ok) throw new Error("The settings could not be read.");
    return response.json();   // a gridRecord document
  }
});
```

The pane shows that it is loading, and a failed request leaves a message with a Retry button. Selecting another node
cancels the request that is still running through its `signal`. Record packs work the same way: set
`CanopyRecordSource.Sidecar` and write them with `CanopyRecordSidecar.Write`, beside the tree's own bundle. See
[record details](data-protocol.md#record-details) for the documents.

## Reading and moving

- A click selects a row and shows it. Arrow keys, Home, End and type-ahead move through the tree; the row the reader stops
  on is selected and shown, and the focus stays on it. In a tree with several selected rows the pane shows the focused one,
  selected or not, and leaves the selection alone.
- Tab leaves the tree for the divider and then the pane. Escape in the pane returns to the row.
- Record details, `openDetails(id)`, `openRecord(id)` and links between records open in the pane and move the focus to its
  title. A link leaves a trail with a way back.
- The divider moves with the arrow keys (Shift for larger steps), Home and End, and a double-click returns to the declared
  size. Each side keeps at least 280 pixels.
- The button in the toolbar hides and shows the pane.
- Without a selection the pane asks for one. A node with no details says so.

## Phones

In a host up to 640 pixels wide the tree takes the whole width. Tapping a row, or Enter on a row without children, opens
its details as a full-screen sheet. Back, the close button and Escape return to the row. The expander still only opens and
closes the branch.

## State and address

`getState()`, saved views and `StateKey` carry the pane's size and whether it is open, together with the selected node.
With `DeepLink = true` the selected node is in the address, so a link opens the tree with that node's details beside it.
`resetView()` returns to the declared size and open state. A host reads and changes both itself:

```js
tree.getDetails();                       // { open: true, size: 50 }
tree.setDetails({ open: false });
tree.setDetails({ size: 35 });
```

`getDetails()` returns null for a tree without a details pane, and `setDetails()` throws for one.

## Print and email

Print writes the outline followed by the details of the selected node. The browser does not wait before it prints, so a
`recordSections` renderer that loads something first can still be empty on paper; the Print action of the pane waits for it. `CanopyStaticHtml.Render(view)` has no selection,
so it writes the details of every row it shows, one table after another, without scripts. `MaxRows` is one limit
for the outline and the details together, and `RenderWithResult` reports the details in `Rows` and `IsComplete`.
A collection inside another value is written on one line, with the number of rows left out.

The part is `tree-details` (`canopyx-tree-details.js` and `.css`), and a tree without `Details` does not load it. If it cannot
load, the tree works without the pane and raises `canopyx:error`. The
examples are `tree-details.html`, `tree-details-dark.html` and `tree-details-static.html`.
