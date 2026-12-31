# Appearance

Colours, fonts, spacing and density come from the host's `--hfx-*` roles ([theming](architecture.md#theming)). Appearance is the
other half: the structure of a view. Two products with the same accent can still have a toolbar that stands on the page or one
that shares the table's frame, rows separated by lines or drawn as cards, a filled header or a single rule.

There are three ways to choose it, and they share one mechanism:

- **In .NET**, per page or fragment: `CanopyHtmlOptions.Appearance`.
- **In markup**, on the view's host or any element around it: the `data-cx-*` attributes below. A host theme sets them once on
  the page.
- **In CSS**, for a value the named styles don't have: the custom properties the attributes stand for.

```csharp
var options = new CanopyHtmlOptions();
options.Appearance.Toolbar = CanopyToolbarStyle.Plain;
options.Appearance.Header = CanopyHeaderStyle.Rule;
options.Appearance.Rows = CanopyRowStyle.Open;
options.Appearance.Corners = CanopyCornerStyle.Square;
grid.Save("servers.html", options);
```

```html
<body data-cx-header="quiet" data-cx-rows="cards" data-cx-selection="outline">
```

A property that is null writes nothing, and a view without any of these has the standard look. The nearest attribute wins, and it
starts from the standard look again, so a view with `data-cx-rows="grid"` inside a page of cards has no trace of the cards. Set
the standard value (`lines`, `band`, `bar`, `marker`, `ring`) to keep one view standard in such a page.

## Styles

| Attribute | .NET | Values |
| --- | --- | --- |
| `data-cx-toolbar` | `Toolbar` | `bar` (standard): inside the frame, above a line. `band`: the same with a tinted background, a little darker than the table in light themes and lighter in dark ones. `plain`: the controls stand on the page and only the table is framed. `stacked`: the search takes its own line. |
| `data-cx-header` | `Header` | `band` (standard): a sunken band with dividers. `rule`: strong text over a thick rule. `quiet`: muted, regular-weight text over a thin line. `solid`: a band in the text colour. |
| `data-cx-rows` | `Rows` | `lines` (standard). `open`: no lines. `grid`: lines between rows and columns. `striped`: no lines, every second row tinted. `cards`: framed rows with a gap. |
| `data-cx-selection` | `Selection` | `marker` (standard): a tint and a bar at the row's start. `tint`: the tint alone. `outline`: a frame around the row. |
| `data-cx-current-row` | `CurrentRow` | `ring` (standard): the focus ring. `highlight`: the ring and a tint across the row that holds the focus. |
| `data-cx-corners` | `Corners` | `square`, or `round`: large corners and pill-shaped toolbar controls. Without it, the theme's radii apply. |

`zebra` (`CanopyDataGridView.Zebra`) adds alternate backgrounds to the row style in use; `striped` and `cards` replace them.
A `plain` toolbar has no background of its own, so the page around it must use the same light or dark theme as the view. Set
`--cx-frame-background` when it does not.

Density is separate: a view's `Density`, or `data-hfx-density` around it, sets the row height, and no style changes it.

The parts around and over a grid belong to it. The facet panel has the grid's frame and corners, its heading looks like the toolbar
(on a `plain` toolbar it stands on the page and the list has the table's frame), and its section headings take the header's
background, colour and weight. Menus, panels, dialogs, drawers, notices, editors and the pager follow the corners. Parts smaller than a
control never get rounder than the theme draws them, and status pills in cells keep their shape.

Grids and trees use all of them. A matrix and a pivot take the header style, and row lines where the style removes them; a matrix
also takes the corners. Calendars, timelines, flows, boards and change views keep their own structure, but the controls in their
bars (buttons, date pickers, view switches and search) follow the corners. A column's formatting, tones, frozen
columns, keyboard model, ARIA roles and print output are the same in every style. With forced colours, selection and headers use
the system colours. The attributes need no `style` attribute, so they work under a strict Content Security Policy.

## Custom properties

Set these on the view's host or any ancestor. An attribute on the same element or closer to the view resets its own group, so
put a property on the element that carries the attribute, or below it.

| Group | Property | Standard value |
| --- | --- | --- |
| Toolbar | `--cx-toolbar-background` | transparent |
| | `--cx-toolbar-line` | `--hfx-border-width`: the line under the toolbar |
| | `--cx-toolbar-inset` | `--hfx-space-3`: the padding at both ends |
| | `--cx-search-basis`, `--cx-search-max` | 160px, 360px: the search box's preferred and largest width |
| | `--cx-frame`, `--cx-frame-background` | `--hfx-border-width`, the surface: the frame around toolbar, table and footer |
| | `--cx-table-frame`, `--cx-table-corner` | 0: a frame and corners for the table alone |
| Header | `--cx-header-background`, `--cx-header-color` | the sunken surface, the header text role |
| | `--cx-header-mark` | the accent: sort arrows, filter icons and focus rings in the header |
| | `--cx-header-line`, `--cx-header-line-color` | `--hfx-border-width`, the strong border |
| | `--cx-header-divider` | `--hfx-border-width`: the line between header cells |
| | `--cx-header-weight` | `--hfx-table-header-weight` |
| Rows | `--cx-row-line`, `--cx-row-line-color` | `--hfx-border-width`, the border |
| | `--cx-cell-line` | 0: the line between columns |
| | `--cx-row-stripe` | the zebra tint, or none: the layer over every second row |
| | `--cx-row-gap`, `--cx-row-corner`, `--cx-row-edge` | 0: the space above a card, its corner, and the corner of the row box around it |
| | `--cx-row-overlay`, `--cx-row-frame` | none, 0: `""` draws the card frame, and its width |
| | `--cx-grid-inset` | 0: the space beside the cards |
| Selection | `--cx-selected-background` | `--hfx-color-accent-subtle` |
| | `--cx-selected-marker` | twice `--hfx-border-width`: the bar at the row's start |
| | `--cx-selected-frame` | the card frame's width, or 0 |
| Current row | `--cx-current-background` | transparent; use a translucent colour, because it covers the cells |
| Corners | `--cx-corner` | the theme's container, overlay and control radii: every frame, menu, panel and field |
| | `--cx-control-corner` | `--hfx-radius-control`: toolbar buttons and the search box; the status radius for filter chips |

A line, gap, frame or corner needs a unit (`0px`, not `0`), because the stylesheet calculates with it. The borders and the gap
are part of a row's fixed height, so any value keeps scrolling exact.

`api/canopyx-appearance.txt` lists the attributes, their values and the properties. It is part of the checked API
([versioning](versioning.md#the-public-api-is-checked)).

## Static output

`CanopyStaticHtmlOptions.Appearance` applies the header and row styles to the script-free tables with inline styles, for email and
Office. The other styles have nothing to change there. Cards are separate bands without side borders, because a table row can't
carry a frame in email clients.
