# CanopyX.Data

Server-side execution of the CanopyX remote grid protocol. A hosted CanopyX data grid sends typed queries for pages,
value lists, summaries and exports, and commits edited rows; this package validates them against a column allow-list
and safety limits, runs them against your data and writes the documents the browser runtime accepts.

![A hosted CanopyX data grid: grouped devices with filters, totals and export, answered by the server](https://raw.githubusercontent.com/EvotecIT/CanopyX/main/docs/images/views/inventory-light.png)

```csharp
var map = new CanopyColumnMap<Host>(view)
    .Key(x => x.Id)
    .Column("name", x => x.Name)
    .Column("owner", x => x.Owner.Name)
    .Column("lastSeen", x => x.LastSeen);

var handler = new CanopyRemoteHandler(map.Schema, new CanopyQueryableProvider<Host>(() => db.Hosts, map));
string page = await handler.QueryAsync(requestBody, cancellationToken);
```

- `CanopyQueryableProvider<T>` translates requests to `IQueryable<T>` (EF Core, LINQ to objects, any LINQ provider),
  including grouping with up to four levels, nested summaries and distinct counts.
- `ICanopyDataProvider` lets raw SQL back ends implement the same endpoint; `CanopyInMemoryProvider<T>` is the reference implementation.
- `ICanopyDataWriter` saves commits; `CanopyQueryableWriter<T>` writes editable columns through the column map to a store
  you adapt (`ICanopyWriteStore<T>`, a few lines for EF Core), with server-side validation and conflict detection.
- `CanopyRecordMap<T>` serves the record panel's details on demand (fields, paged collections, timelines, changes and
  links) by key through the grid's own query; `ICanopyRecordProvider` lets other back ends answer `gridRecordQuery` too.
- `CanopyRemoteLimits` bounds page size, export rows, filter depth and terms, membership size, value lists, commit batches,
  record answers and request size.
- `CanopyTreeHandler` answers children pages, search and counts of hosted trees over an `ICanopyTreeProvider` you write, with
  continuations, limits and stale-revision checks ([Hosted trees](https://github.com/EvotecIT/CanopyX/blob/main/docs/remote-dotnet.md#hosted-trees)).
- `CanopyCsvExportFormat` streams CSV; register further `ICanopyExportFormat` writers for other formats.

`CanopyX.AspNetCore` maps the handler to minimal-API endpoints. The guide [Server-side data for .NET](https://github.com/EvotecIT/CanopyX/blob/main/docs/remote-dotnet.md) walks through a complete setup, and the [live demos](https://canopyx.dev/views/inventory/) show what readers get.
