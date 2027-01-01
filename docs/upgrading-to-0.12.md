# Upgrading from 0.11 to 0.12

0.12 finishes the typed API and separates a view's structure from its colours. The changes are renames the compiler finds; there
is no compatibility layer. The `canopyx/2` wire format and saved states do not change, and the browser API has no breaking change.

| 0.11 | 0.12 |
| --- | --- |
| `CanopyColumn.Title`, `CanopyColumnGroup.Title`, `CanopyFlowRecordColumn.Title`, `CanopyDataColumn.Title`, `[CanopyColumn(Title = …)]` | `Header`; the constructors' and typed `Column`, `Field`, `StatusStrip` and `Sparkline` parameters are named `header` too |
| `CanopyDatasetComparison.ToView(…, statusTitle: …)` | `statusHeader:` |
| `CanopyDataGridView<T>.Column(…)`, `Field`, `StatusStrip`, `Sparkline` returned the `CanopyColumn` | They return the grid, so calls chain. Set the column in the `configure` callback. |
| `CanopyDataGridView<T>.AddRows(records)` | `Rows(records)` |
| `CanopyDataGridView<T>.Row(record)` | `ToRow(record)` |
| `CanopyDataGridView.TimeZoneName = "Europe/Warsaw"` | `TimeZone = CanopyTimeZone.Named("Europe/Warsaw")` |
| `CanopyCalendar.TimeZone`, `CanopyICalendarResult.TimeZone` (`string?`) | `CanopyTimeZone?` |
| `CanopyBucket.Calendar(kind, "Europe/Warsaw")`, `CanopyBucket.TimeZone`, `BucketTimeZone("Europe/Warsaw", …)` | `CanopyTimeZone` in place of the string |
| `CanopyTimeZone` enum | A struct with `Utc`, `Local`, `Named(name)` and `Parse(text)`; compare with `CanopyTimeZone.Utc` and `CanopyTimeZone.Local` instead of a `switch` |
| `grid.TimeZoneName("Europe/Warsaw")` (fluent) | `grid.TimeZone(CanopyTimeZone.Named("Europe/Warsaw"))` |
| `CanopyBucket.Calendar(kind, TimeZoneInfo, "Europe/Warsaw")` | `CanopyBucket.Calendar(kind, TimeZoneInfo, CanopyTimeZone.Named("Europe/Warsaw"))` |
| `CanopyFlowActionTone`, `CanopyFlow.LaunchTone`, `CanopyFlowSubmit.Tone` | `CanopyFlowEmphasis`, `LaunchEmphasis`, `Emphasis` |

```csharp
// 0.11
var grid = new CanopyDataGridView<Server>("servers", "Servers", x => x.HostName);
grid.Column(x => x.HostName, "Server").RowHeader = true;
grid.View.TimeZoneName = "Europe/Warsaw";
grid.AddRows(servers).Save("servers.html");

// 0.12
Canopy.DataGrid<Server>("servers", "Servers", x => x.HostName)
    .Column(x => x.HostName, "Server", column => column.RowHeader = true)
    .View(view => view.TimeZone = CanopyTimeZone.Named("Europe/Warsaw"))
    .Rows(servers)
    .Save("servers.html");
```

Behaviour that changes with the types:

- A named zone is checked when it is created. .NET 10 refuses a name the system does not know; the .NET Framework and
  .NET Standard builds check its form.
- Trees, flows, change lists and propagation views refuse a named zone when it is set, because their dates show in UTC or the
  reader's own time. A calendar bucket refuses `Local`, because the server counts it.
- `CanopyTimeZone.Name` is `utc` and `local` in lower case, and `CanopyBucket.TimeZone` is `CanopyTimeZone.Utc` where it was the
  text `"UTC"`. Code that compares names with `"Local"` or `"UTC"` compiles and never matches: compare the values,
  `zone == CanopyTimeZone.Local`. `CanopyTimeZone.Parse` reads names you have stored, in any case.
- `BucketTimeZone(CanopyTimeZone.Utc, …)` throws, because a UTC bucket never uses a mapping. Remove the call.
- PowerShell converts text to a zone: `$grid.TimeZone = 'Europe/Warsaw'`.

Looks that change:

- Without a host theme, the accent is blue in place of teal and lines are slightly lighter. Set `--hfx-color-accent` to keep teal.
- The facet panel follows the grid's toolbar, header and corner styles, and menus, dialogs, drawers and the pager its corners.
- With forced colours, a selected row uses the system's highlight colours also in its frozen cells.

Behaviour that changes in a view:

- An editor refuses a number with more digits than the browser keeps exactly, where it was rounded before. Use a text column or
  field for longer numbers ([numbers](editing.md#numbers)).
- Print writes the groups of a grouped grid with their totals. Remove a workaround that added them.
- A calendar, timeline or board whose new period, time zone or query fails to load is empty. Before, it kept the old events.
- A matrix filter value `""` is an empty text and `null` is a missing value. A saved filter on `""` no longer finds items without
  the attribute.
- Cells copied from a grid paste into a grid as the values they held. Text from elsewhere is read as the page language writes
  it. A host that passes raw range text to `pasteCells` adds `{ values: "raw" }`.
- A pasted amount with a separator outside its digits, such as `Rs. 500`, is refused, and spaces group digits only by three.
- A value between two steps is refused however large the `Minimum` is.
- `CanopyStaticHtml.RenderMatrix` orders groups of numbers and dates by value and keeps an empty text apart from a missing value.
  A board lane of empty text is named "—" in place of "Unassigned".

Behaviour that changes on a server:

- `MapCanopyRemote`, `MapCanopyTree` and `MapCanopyFlow` throw at startup when they need authorization and the application has no
  authorization services. Call `AddAuthorization`, or set `AllowAnonymous` for a trial.
- `CanopyQueryableProvider` over records in memory adds as the browser does, so a sum can differ from 0.11 in its last digits, and
  instants less than a millisecond apart are one group and one distinct value.
- A mapped expression over records in memory gives a missing value where a framework method refuses a null it reached through a
  missing reference. A method of your own still receives the null.
- A cancelled read of records in memory always ends in `OperationCanceledException`. Catch it where 0.11 returned an empty result.
- Repeating events around clock changes in Auckland, the Chatham Islands and Antarctica can move by an hour, to the right time.

Behaviour that changes for data providers:

- A calendar range includes a series whose `seriesEnd` equals `from`, because its last occurrence can be a marker. A range
  provider or SQL filter of your own should test `seriesEnd >= from` in place of `>`.
- `CanopyInMemoryProvider` calls the value accessors only for the fields a request needs, some of them after it has enumerated
  the records. Return a separate object for each record, and keep them readable until the request ends.
- `CanopyInMemoryProvider` sorts by the `SortKey` of a `CanopyCell` that an accessor returns. Remove a key that was not meant to
  order the hosted grid. A declared value order, a text ordering policy and the declared grouping column still sort by value.
- `CanopyInMemoryProvider` treats a number or a date in a text column as its text, so 10 sorts before 9. Give the column the number
  kind, a natural text order or sort keys to order such values by size.
- `CanopyRecurrence` compares exceptions with occurrences at whole milliseconds and cuts finer fractions off.

In the runtime stylesheet, grids mark every second row with `cx-alt` whether or not `zebra` is on. Test the row's background, not
the class.
