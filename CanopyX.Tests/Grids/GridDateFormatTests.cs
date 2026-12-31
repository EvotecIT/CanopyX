using CanopyX.Data;
using CanopyX.Html;
using CanopyX.Rendering;
using CanopyX.Tests.Protocol;
using System.Text.Json;

namespace CanopyX.Tests.Grids;

public sealed class GridDateFormatTests {
    private static CanopyDataGridView View(CanopyDateFormat format, CanopyColumnKind kind = CanopyColumnKind.DateTime) {
        var view = new CanopyDataGridView("orders", "Orders");
        view.Columns.Add(new CanopyColumn("name", "Name"));
        view.Columns.Add(new CanopyColumn("due", "Due") { Kind = kind, DateFormat = format });
        var row = new CanopyGridRow("a");
        row.Cells["name"] = "First";
        row.Cells["due"] = new DateTime(2026, 3, 20, 23, 30, 0, DateTimeKind.Utc);
        view.Rows.Add(row);
        return view;
    }

    [Theory]
    [InlineData(CanopyDateFormat.DateTime, null, "2026-03-20 23:30 UTC")]
    [InlineData(CanopyDateFormat.Date, "date", "2026-03-20")]
    [InlineData(CanopyDateFormat.ReaderDate, "readerDate", "2026-03-20")]
    [InlineData(CanopyDateFormat.ReaderDateTime, "readerDateTime", "2026-03-20 23:30 UTC")]
    public void DateFormats_AreWrittenAndShapeTheStaticText(CanopyDateFormat format, string? wire, string shown) {
        var view = View(format);
        var json = view.ToJson();
        ProtocolSchema.AssertValid(json, "date format " + format);
        var column = JsonDocument.Parse(json).RootElement.GetProperty("columns")[1];
        Assert.Equal(wire, column.TryGetProperty("format", out var written) ? written.GetString() : null);
        Assert.Contains(">" + shown + "<", CanopyStaticHtml.RenderGrid(view));
    }

    [Fact]
    public void ADay_StaysTheSameDayInANamedTimeZone() {
        var view = View(CanopyDateFormat.Date);
        view.TimeZone = CanopyTimeZone.Named("Asia/Tokyo");
        Assert.Contains(">2026-03-20<", CanopyStaticHtml.RenderGrid(view));
    }

    [Fact]
    public void ABoardAndAComparison_KeepTheDateFormat() {
        var view = View(CanopyDateFormat.Date);
        view.Board = new CanopyBoard("name");
        Assert.Contains(">2026-03-20<", view.ToBoardStaticHtml());
        var compared = CanopyDatasetComparer.Compare(view.Rows, view.Rows).ToView("compared", "Compared", view.Columns);
        Assert.Equal(CanopyDateFormat.Date, compared.Columns.Single(column => column.Id == "due").DateFormat);
    }

    [Fact]
    public async Task AHostedExport_WritesADayWithoutATime() {
        var view = View(CanopyDateFormat.Date);
        var schema = new CanopyDataSchema(view);
        var values = view.Columns.ToDictionary(column => column.Id, column => new Func<CanopyGridRow, object?>(row => row.Cells[column.Id]?.Value));
        var handler = new CanopyRemoteHandler(schema, new CanopyInMemoryProvider<CanopyGridRow>(schema, () => view.Rows, row => row.Id, values, () => "r1"));
        var query = new CanopyGridQuery(view.Id) { Revision = "r1" }.ToJson(view);
        var job = await handler.PrepareExportAsync("{\"scope\":\"all\",\"revision\":\"r1\",\"query\":" + query + "}", "csv");
        using var output = new MemoryStream();
        await job.WriteAsync(output);
        var text = System.Text.Encoding.UTF8.GetString(output.ToArray());
        Assert.Contains("2026-03-20", text);
        Assert.DoesNotContain("23:30", text);
    }

    [Fact]
    public void Truncation_IsWrittenForTheMiddleAndCopiedWithTheColumn() {
        var view = View(CanopyDateFormat.DateTime);
        Assert.DoesNotContain("truncate", view.ToJson());
        view.Columns[0].Truncation = CanopyTruncation.Middle;
        ProtocolSchema.AssertValid(view.ToJson(), "middle truncation");
        Assert.Contains("\"truncate\":\"middle\"", view.ToJson());
        var compared = CanopyDatasetComparer.Compare(view.Rows, view.Rows).ToView("compared", "Compared", view.Columns);
        Assert.Equal(CanopyTruncation.Middle, compared.Columns.Single(column => column.Id == "name").Truncation);
    }

    [Fact]
    public void DateFormats_NeedADateColumn() =>
        Assert.Throws<InvalidOperationException>(() => View(CanopyDateFormat.Date, CanopyColumnKind.Text).ToJson());
}
