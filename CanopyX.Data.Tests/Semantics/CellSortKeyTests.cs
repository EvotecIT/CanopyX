using System.Globalization;
using System.Text.Json;
using Xunit;

namespace CanopyX.Data.Tests;

/// <summary>A hosted grid over records in memory orders by a cell's sort key exactly as the browser orders an inline grid:
/// tests/fixtures/cell-sort-keys.json, which grid-sort-keys.spec.mjs runs too.</summary>
public sealed class CellSortKeyTests {
    private static readonly JsonElement[] Cases = JsonDocument.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", "cell-sort-keys.json"))).RootElement.EnumerateArray().ToArray();

    public static IEnumerable<object[]> Names() => Cases.Select(item => new object[] { item.GetProperty("name").GetString()! });

    [Theory, MemberData(nameof(Names))]
    public async Task Pages_FollowTheSharedOrder(string name) {
        var item = Cases.Single(candidate => candidate.GetProperty("name").GetString() == name);
        var column = new CanopyColumn("v", "Value") { Sortable = true, Kind = item.GetProperty("kind").GetString() == "number" ? CanopyColumnKind.Number : CanopyColumnKind.Text };
        if (item.TryGetProperty("valueOrder", out var order)) foreach (var value in order.EnumerateArray()) column.ValueOrder.Add(value.GetString()!);
        if (item.TryGetProperty("ordering", out _)) column.Ordering = new CanopyGridOrdering(CanopyGridTextOrder.Natural);
        var view = new CanopyDataGridView("keys", "Keys") { Source = CanopyGridSource.HostedOffset(), Reporting = new CanopyGridReporting() };
        view.Columns.Add(column);
        var schema = new CanopyDataSchema(view);
        var cells = item.GetProperty("cells").EnumerateArray().Select(pair => Cell(pair[0], Key(pair[1]))).ToArray();
        var provider = new CanopyInMemoryProvider<int>(schema, () => Enumerable.Range(0, cells.Length).Reverse(), id => id.ToString(CultureInfo.InvariantCulture),
            new Dictionary<string, Func<int, object?>> { ["v"] = id => cells[id] });
        foreach (var direction in new[] { "asc", "desc" }) {
            var expected = item.GetProperty(direction == "asc" ? "ascending" : "descending").EnumerateArray().Select(id => id.GetInt32().ToString(CultureInfo.InvariantCulture));
            var query = CanopyRequestParser.ParseQuery("{\"offset\":0,\"limit\":50,\"sort\":[{\"column\":\"v\",\"direction\":\"" + direction + "\"}]}", schema);
            Assert.Equal(expected, (await provider.QueryAsync(query, default)).Rows.Select(row => row.Id));
        }
    }

    [Fact]
    public async Task DeclaredGrouping_OrdersByValueSoGroupsStayWhole() {
        var view = new CanopyDataGridView("grouped", "Grouped") { Source = CanopyGridSource.HostedOffset(), Reporting = new CanopyGridReporting { Grouping = new CanopyGridGrouping("team") } };
        view.Columns.Add(new CanopyColumn("team", "Team") { Sortable = true });
        var schema = new CanopyDataSchema(view);
        var provider = new CanopyInMemoryProvider<int>(schema, () => new[] { 0, 1, 2, 3 }, id => id.ToString(CultureInfo.InvariantCulture),
            new Dictionary<string, Func<int, object?>> { ["team"] = id => new CanopyCell(id % 2 == 0 ? "North" : "South") { SortKey = 9 - id } });
        var query = CanopyRequestParser.ParseQuery("{\"offset\":0,\"limit\":50}", schema);
        Assert.Equal(new[] { "0", "2", "1", "3" }, (await provider.QueryAsync(query, default)).Rows.Select(row => row.Id));
    }

    [Fact]
    public async Task NumberInATextColumn_IsItsTextInFiltersAndValueLists() {
        var view = new CanopyDataGridView("codes", "Codes") { Source = CanopyGridSource.HostedOffset(), Reporting = new CanopyGridReporting { FacetColumns = { "code" } } };
        view.Columns.Add(new CanopyColumn("code", "Code") { Sortable = true, Filterable = true });
        var schema = new CanopyDataSchema(view);
        var provider = new CanopyInMemoryProvider<object>(schema, () => new object[] { 10, "10", 2.5, "x" }, value => value.GetType().Name + value,
            new Dictionary<string, Func<object, object?>> { ["code"] = value => value });
        var query = CanopyRequestParser.ParseQuery("{\"offset\":0,\"limit\":50,\"filters\":[{\"column\":\"code\",\"operator\":\"eq\",\"values\":[\"10\"]}]}", schema);
        var rows = (await provider.QueryAsync(query, default)).Rows;
        Assert.Equal(new[] { "Int3210", "String10" }, rows.Select(row => row.Id));
        Assert.All(rows, row => Assert.Equal("10", row.Cells["code"]!.Value));

        // A cell the host built keeps what it shows and sorts by, and the page can be written.
        provider = new CanopyInMemoryProvider<object>(schema, () => new object[] { 10L }, value => "cell",
            new Dictionary<string, Func<object, object?>> { ["code"] = value => new CanopyCell((long)value) { SortKey = 10, Text = "Ten", Secondary = "decimal" } });
        var page = await provider.QueryAsync(query, default);
        var cell = Assert.Single(page.Rows).Cells["code"]!;
        Assert.Equal(("10", 10L, "Ten", "decimal"), (cell.Value, Convert.ToInt64(cell.SortKey, CultureInfo.InvariantCulture), cell.Text, cell.Secondary));
        Assert.Contains("\"Ten\"", await new CanopyRemoteHandler(schema, provider).QueryAsync("{\"offset\":0,\"limit\":50}"));
    }

    private static CanopyCell Cell(JsonElement value, object? key) => value.ValueKind switch {
        JsonValueKind.Null => new CanopyCell { SortKey = key },
        JsonValueKind.Number when value.TryGetInt64(out var whole) => new CanopyCell(whole) { SortKey = key },
        JsonValueKind.Number => new CanopyCell(value.GetDouble()) { SortKey = key },
        _ => new CanopyCell(value.GetString()) { SortKey = key }
    };

    /// <summary>A date key reaches the browser as text, so the fixture's date texts are set as dates here.</summary>
    private static object? Key(JsonElement key) => key.ValueKind switch {
        JsonValueKind.Null => null,
        JsonValueKind.Number => key.TryGetInt64(out var whole) ? whole : key.GetDouble(),
        _ => DateTimeOffset.TryParseExact(key.GetString(), "yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var date) ? date : key.GetString()
    };
}
