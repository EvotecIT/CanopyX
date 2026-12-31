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
| `CanopyTimeZone` enum | A struct with `Utc`, `Local`, `Named(name)` and `Parse(text)`; `switch` on `Name` instead of the enum values |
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
- PowerShell converts text to a zone: `$grid.TimeZone = 'Europe/Warsaw'`.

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
