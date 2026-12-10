using System.Globalization;
using Xunit;

namespace CanopyX.Data.Tests;

public sealed class GridReportFilterTests {
    private static readonly DateTimeOffset Reference = new(2026, 12, 10, 0, 0, 0, TimeSpan.FromHours(2));

    [Fact]
    public void TheReaderOwnsItsExplicitQueryReferenceTime() {
        var view = new CanopyDataGridView("items", "Items");
        view.Columns.Add(new CanopyColumn("name", "Name"));
        var schema = new CanopyDataSchema(view);
        var live = CanopyRequestParser.ParseQuery("{\"referenceTime\":\"2026-12-10T00:00:00+02:00\"}", schema);
        Assert.Equal(Reference, live.WithReferenceTime(Reference.ToUniversalTime()).ReferenceTime);
        Assert.Throws<ArgumentException>(() => live.WithReferenceTime(Reference.AddDays(1)));
        Assert.Equal(Reference, new CanopyDataRequest(schema).WithReferenceTime(Reference).ReferenceTime);
    }

    [Theory]
    [InlineData("name", "notIn", "[\"alpha\",\"BETA\"]", "3,4,5,6")]
    [InlineData("name", "notContains", "[\"ALPHA\"]", "2,4,5,6")]
    [InlineData("name", "endsWith", "[\"TA\"]", "2,3")]
    [InlineData("seen", "olderThan", "[1]", "1")]
    [InlineData("seen", "withinLast", "[1]", "2,3")]
    [InlineData("seen", "withinNext", "[1]", "3,4,5")]
    public async Task GridPredicatesMatchTheSameRecordsInBothProviders(string column, string op, string operands, string expected) {
        var view = new CanopyDataGridView("items", "Items") { Source = CanopyGridSource.HostedOffset(), ReferenceTime = Reference };
        view.Columns.Add(new CanopyColumn("name", "Name") { Filterable = true });
        view.Columns.Add(new CanopyColumn("seen", "Seen") { Kind = CanopyColumnKind.DateTime, Filterable = true });
        var map = new CanopyColumnMap<Item>(view).Key(row => row.Id).Column("name", row => row.Name).Column("seen", row => row.Seen);
        var rows = new[] {
            new Item(1, "ALPHA", Reference.AddDays(-1).AddMilliseconds(-1)),
            new Item(2, "Beta", Reference.AddDays(-1).ToOffset(TimeSpan.FromHours(-5))),
            new Item(3, "AlphaDelta", Reference.ToUniversalTime()),
            new Item(4, "Gamma", Reference.AddMilliseconds(1)),
            new Item(5, "", Reference.AddDays(1)),
            new Item(6, "Other", Reference.AddDays(1).AddMilliseconds(1)),
            new Item(7, null, null)
        };
        var memory = new CanopyInMemoryProvider<Item>(map.Schema, () => rows, row => row.Id.ToString(CultureInfo.InvariantCulture),
            new Dictionary<string, Func<Item, object?>> { ["name"] = row => row.Name, ["seen"] = row => row.Seen });
        var queryable = new CanopyQueryableProvider<Item>(rows.AsQueryable(), map);
        var request = CanopyRequestParser.ParseQuery(
            "{\"filters\":[{\"column\":\"" + column + "\",\"operator\":\"" + op + "\",\"values\":" + operands + "}]}", map.Schema);

        foreach (var provider in new ICanopyDataProvider[] { memory, queryable }) {
            var page = await provider.QueryAsync(request, default);
            Assert.Equal(expected.Split(','), page.Rows.Select(row => row.Id));
        }
    }

    private sealed class Item {
        public Item(int id, string? name, DateTimeOffset? seen) { Id = id; Name = name; Seen = seen; }
        public int Id { get; }
        public string? Name { get; }
        public DateTimeOffset? Seen { get; }
    }
}
