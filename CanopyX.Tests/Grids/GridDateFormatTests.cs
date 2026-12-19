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
        view.TimeZoneName = "Asia/Tokyo";
        Assert.Contains(">2026-03-20<", CanopyStaticHtml.RenderGrid(view));
    }

    [Fact]
    public void DateFormats_NeedADateColumn() =>
        Assert.Throws<InvalidOperationException>(() => View(CanopyDateFormat.Date, CanopyColumnKind.Text).ToJson());
}
