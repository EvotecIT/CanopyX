using Xunit;

namespace CanopyX.Data.Tests;

/// <summary>Mapped expressions over records in memory: a missing reference on the way to a member is a missing value, and
/// everything else in the expression keeps its C# meaning.</summary>
public sealed class QueryableMappingTests {
    private static readonly DateTime Epoch = new DateTime(2026, 5, 1, 0, 0, 0, DateTimeKind.Utc);
    private static readonly Item[] Items = {
        new Item { Id = 1, Value = 7, Part = new Part { Size = 3, Made = Epoch, Name = "bolt" } },
        new Item { Id = 2 }
    };

    [Fact]
    public async Task NullableMembers_AndCapturedValues_KeepTheirMeaning() {
        var date = Epoch;
        Assert.Equal(new object?[] { 7L, 0L }, await Values(CanopyColumnKind.Number, map => map.Column("v", x => x.Value.HasValue ? x.Value.Value : 0)));
        Assert.Equal(new object?[] { true, false }, await Values(CanopyColumnKind.Text, map => map.Column("v", x => x.Value.HasValue)));
        Assert.Equal(new object?[] { 7L, null }, await Values(CanopyColumnKind.Number, map => map.Column("v", x => x.Value!.Value)));
        Assert.Equal(new object?[] { Epoch.AddDays(1), Epoch.AddDays(2) }, await Values(CanopyColumnKind.DateTime, map => map.Column("v", x => date.AddDays(x.Id))));
        Assert.Equal(new object?[] { (long)Epoch.Year, (long)Epoch.Year }, await Values(CanopyColumnKind.Number, map => map.Column("v", x => date.Year)));
    }

    [Fact]
    public async Task MissingReferences_AreMissingValuesThroughTheWholeExpression() {
        Assert.Equal(new object?[] { 3L, null }, await Values(CanopyColumnKind.Number, map => map.Column("v", x => x.Part!.Size)));
        Assert.Equal(new object?[] { 4L, null }, await Values(CanopyColumnKind.Number, map => map.Column("v", x => x.Part!.Size + 1)));
        Assert.Equal(new object?[] { 2026L, null }, await Values(CanopyColumnKind.Number, map => map.Column("v", x => x.Part!.Made!.Value.Year)));
        Assert.Equal(new object?[] { Epoch.AddDays(3), null }, await Values(CanopyColumnKind.DateTime, map => map.Column("v", x => x.Part!.Made!.Value.AddDays(x.Part.Size))));
        Assert.Equal(new object?[] { 3L, null }, await Values(CanopyColumnKind.Number, map => map.Column("v", x => x.Id > 0 ? x.Part!.Size : 0)));
        Assert.Equal(new object?[] { true, false }, await Values(CanopyColumnKind.Text, map => map.Column("v", x => x.Part!.Size > 2 && x.Id > 0)));
        Assert.Equal(new object?[] { "bolt", "none" }, await Values(CanopyColumnKind.Text, map => map.Column("v", x => x.Part!.Name ?? "none")));
    }

    private static async Task<object?[]> Values(CanopyColumnKind kind, Func<CanopyColumnMap<Item>, CanopyColumnMap<Item>> column) {
        var view = new CanopyDataGridView("items", "Items") { Source = CanopyGridSource.HostedOffset() };
        view.Columns.Add(new CanopyColumn("v", "Value") { Kind = kind, Sortable = true });
        var map = column(new CanopyColumnMap<Item>(view).Key(x => x.Id));
        var provider = new CanopyQueryableProvider<Item>(Items.AsQueryable(), map);
        var page = await provider.QueryAsync(CanopyRequestParser.ParseQuery("{\"offset\":0,\"limit\":10}", map.Schema), default);
        return page.Rows.OrderBy(row => row.Id, StringComparer.Ordinal).Select(row => CanopyDataValues.Normalize(row.Cells["v"]?.Value)).ToArray();
    }

    private sealed class Item {
        public int Id { get; set; }
        public int? Value { get; set; }
        public Part? Part { get; set; }
    }

    private sealed class Part {
        public int Size { get; set; }
        public DateTime? Made { get; set; }
        public string? Name { get; set; }
    }
}
