using System.Text.Json;
using Xunit;

namespace CanopyX.Data.Tests;

/// <summary>LINQ to objects aggregates and groups exactly as the in-memory reference and the browser do: sums keep the small
/// operands large ones would swallow, and dates below a millisecond apart are one value.</summary>
public sealed class InProcessPrecisionTests {
    private static readonly DateTime Epoch = new DateTime(2026, 5, 1, 0, 0, 0, DateTimeKind.Utc);

    // Each operand sits in its own group (n) or shares one with the next (pair), so totals also have to combine groups exactly.
    private static readonly Reading[] Readings = {
        new Reading { Id = 1, Amount = 1e15, Pair = "a", At = Epoch, Offset = new DateTimeOffset(Epoch) },
        new Reading { Id = 2, Amount = 0.01, Pair = "a", At = Epoch.AddTicks(1), Offset = new DateTimeOffset(Epoch.AddTicks(1)) },
        new Reading { Id = 3, Amount = -1e15, Pair = "b", At = Epoch.AddTicks(2), Offset = new DateTimeOffset(Epoch.AddTicks(2)).ToOffset(TimeSpan.FromHours(2)) }
    };

    public static TheoryData<bool> Providers => new TheoryData<bool> { false, true };

    [Theory, MemberData(nameof(Providers))]
    public async Task SumsAndAverages_KeepSmallOperandsInTotalsAndAcrossGroups(bool linq) {
        var (provider, schema) = Provider(linq);
        foreach (var grouping in new[] { "", ",\"groupBy\":[{\"column\":\"pair\",\"direction\":\"asc\"}]", ",\"groupBy\":[{\"column\":\"id\",\"direction\":\"asc\"}]" }) {
            var summary = await provider.SummarizeAsync(CanopyRequestParser.ParseSummary("{\"revision\":\"r1\"" + grouping + "}", schema), default);
            Assert.Equal(0.01, summary.Aggregates["sum"]);
            Assert.Equal(0.01 / 3, summary.Aggregates["average"]);
        }
    }

    [Theory, MemberData(nameof(Providers))]
    public async Task PivotTotals_KeepSmallOperandsAcrossCells(bool linq) {
        var (provider, schema) = Provider(linq);
        var definition = new CanopyGridPivot();
        definition.Rows.Add(new CanopyGridGroupLevel("pair"));
        definition.Values.Add("sum");
        definition.Values.Add("average");
        var pivot = await ((ICanopyPivotProvider)provider).PivotAsync(new CanopyPivotRequest(CanopyRequestParser.ParseQuery("{}", schema), definition), default);
        var total = pivot.Cells.Single(cell => cell.Row == "r" && cell.Column == "c");
        Assert.Equal(0.01, total.Aggregates["sum"]);
        Assert.Equal(0.01 / 3, total.Aggregates["average"]);
    }

    [Theory, MemberData(nameof(Providers))]
    public async Task DatesBelowAMillisecondApart_AreOneDistinctValueAndOneGroup(bool linq) {
        var (provider, schema) = Provider(linq);
        foreach (var column in new[] { "at", "offset" }) {
            var summary = await provider.SummarizeAsync(CanopyRequestParser.ParseSummary("{\"revision\":\"r1\",\"groupBy\":[{\"column\":\"" + column + "\",\"direction\":\"asc\"}]}", schema), default);
            Assert.Equal(1, summary.Aggregates["times"]);
            Assert.Equal(1, summary.Aggregates["offsets"]);
            Assert.Equal(3, Assert.Single(summary.Groups).Count);
            // A grouped page reads its groups back by their key.
            var page = await new CanopyRemoteHandler(schema, provider).QueryAsync("{\"offset\":0,\"limit\":10,\"groupBy\":[{\"column\":\"" + column + "\",\"direction\":\"asc\"}]}");
            using var document = JsonDocument.Parse(page);
            Assert.Equal(new[] { "1", "2", "3" }, document.RootElement.GetProperty("items").EnumerateArray().Select(item => item.GetProperty("id").GetString()));
        }
    }

    private static (ICanopyDataProvider Provider, CanopyDataSchema Schema) Provider(bool linq) {
        var view = new CanopyDataGridView("readings", "Readings") { Source = CanopyGridSource.HostedOffset() };
        view.Columns.Add(new CanopyColumn("id", "Id") { Kind = CanopyColumnKind.Number, Sortable = true });
        view.Columns.Add(new CanopyColumn("amount", "Amount") { Kind = CanopyColumnKind.Number, Sortable = true });
        view.Columns.Add(new CanopyColumn("pair", "Pair") { Sortable = true });
        view.Columns.Add(new CanopyColumn("at", "At") { Kind = CanopyColumnKind.DateTime, Sortable = true });
        view.Columns.Add(new CanopyColumn("offset", "Offset") { Kind = CanopyColumnKind.DateTime, Sortable = true });
        view.Reporting = new CanopyGridReporting { Groupable = true, Pivotable = true };
        view.Reporting.Aggregates.Add(new CanopyGridAggregate("sum", "amount", CanopyGridAggregateOperation.Sum, "Sum"));
        view.Reporting.Aggregates.Add(new CanopyGridAggregate("average", "amount", CanopyGridAggregateOperation.Average, "Average"));
        view.Reporting.Aggregates.Add(new CanopyGridAggregate("times", "at", CanopyGridAggregateOperation.DistinctCount, "Times"));
        view.Reporting.Aggregates.Add(new CanopyGridAggregate("offsets", "offset", CanopyGridAggregateOperation.DistinctCount, "Offsets"));
        var map = new CanopyColumnMap<Reading>(view).Key(x => x.Id).Column("id", x => x.Id).Column("amount", x => x.Amount)
            .Column("pair", x => x.Pair).Column("at", x => x.At).Column("offset", x => x.Offset);
        if (linq) return (new CanopyQueryableProvider<Reading>(Readings.AsQueryable(), map, new CanopyQueryOptions { Revision = _ => new ValueTask<string>("r1") }), map.Schema);
        return (new CanopyInMemoryProvider<Reading>(map.Schema, () => Readings, x => x.Id.ToString(System.Globalization.CultureInfo.InvariantCulture), new Dictionary<string, Func<Reading, object?>> {
            ["id"] = x => x.Id, ["amount"] = x => x.Amount, ["pair"] = x => x.Pair, ["at"] = x => x.At, ["offset"] = x => x.Offset
        }, () => "r1"), map.Schema);
    }

    private sealed class Reading {
        public int Id { get; set; }
        public double Amount { get; set; }
        public string Pair { get; set; } = string.Empty;
        public DateTime At { get; set; }
        public DateTimeOffset Offset { get; set; }
    }
}
