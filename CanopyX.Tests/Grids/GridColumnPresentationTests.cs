using System.IO.Compression;
using System.Text;
using System.Text.Json;
using CanopyX.Html;
using CanopyX.Rendering;
using CanopyX.Tests.Protocol;

namespace CanopyX.Tests.Grids;

public sealed class GridColumnPresentationTests {
    private static CanopyDataGridView Hosts() {
        var view = new CanopyDataGridView("hosts", "Hosts");
        view.Columns.Add(new CanopyColumn("id", "Id") { Monospace = true });
        view.Columns.Add(new CanopyColumn("name", "Host") { RowHeader = true, LinkTemplate = "/hosts/{id}?site={site}", LinkNewWindow = true });
        view.Columns.Add(new CanopyColumn("site", "Site"));
        view.Columns.Add(new CanopyColumn("size", "Size") { Kind = CanopyColumnKind.Number, Format = CanopyGridNumberFormat.Bytes(binary: true) });
        view.Columns.Add(new CanopyColumn("uptime", "Uptime") { Kind = CanopyColumnKind.Number, Format = CanopyGridNumberFormat.Duration() });
        var row = new CanopyGridRow("a");
        row.Cells["id"] = "srv 01/a";
        row.Cells["name"] = "Server one";
        row.Cells["site"] = "Kraków";
        row.Cells["size"] = 1536L;
        row.Cells["uptime"] = 7500L;
        view.Rows.Add(row);
        var other = new CanopyGridRow("b");
        other.Cells["id"] = "srv-02";
        other.Cells["name"] = new CanopyCell("Server two") { Href = "https://example.com/two" };
        other.Cells["site"] = "Lab";
        view.Rows.Add(other);
        return view;
    }

    [Fact]
    public void ColumnPresentation_WritesAdditiveFieldsWithinTheSchema() {
        var view = Hosts();
        view.TimeZone = CanopyTimeZone.Named("Europe/Warsaw");
        var json = view.ToJson();
        ProtocolSchema.AssertValid(json, "monospace, link template, cell href, byte and duration formats and a named time zone");
        using var document = JsonDocument.Parse(json);
        var root = document.RootElement;
        Assert.Equal("Europe/Warsaw", root.GetProperty("timeZoneName").GetString());
        Assert.False(root.TryGetProperty("timeZone", out _));
        var columns = root.GetProperty("columns");
        Assert.True(columns[0].GetProperty("monospace").GetBoolean());
        Assert.Equal("/hosts/{id}?site={site}", columns[1].GetProperty("linkTemplate").GetString());
        Assert.True(columns[1].GetProperty("linkNewWindow").GetBoolean());
        var size = columns[3].GetProperty("format");
        Assert.Equal("bytes", size.GetProperty("style").GetString());
        Assert.Equal(1024, size.GetProperty("base").GetInt32());
        Assert.Equal("duration", columns[4].GetProperty("format").GetProperty("style").GetString());
        Assert.Equal("seconds", columns[4].GetProperty("format").GetProperty("unit").GetString());
        Assert.Equal("https://example.com/two", root.GetProperty("rows")[1].GetProperty("cells").GetProperty("name").GetProperty("href").GetString());
        // Plain columns write none of the new fields.
        Assert.False(columns[2].TryGetProperty("monospace", out _));
        Assert.False(columns[2].TryGetProperty("linkTemplate", out _));
    }

    [Fact]
    public void StaticRenderer_WritesRowHeadersMonospaceCellsLinksAndUnits() {
        var html = CanopyStaticHtml.RenderGrid(Hosts());
        Assert.Contains("<th scope=\"row\"", html);
        Assert.Equal(2, CountOf(html, "<th scope=\"row\""));
        Assert.Contains("font-family:ui-monospace,Consolas,monospace;", html);
        // Template values are encoded as URI components; the cell's own address takes precedence over the template.
        Assert.Contains("<a href=\"/hosts/srv%2001%2Fa?site=Krak%C3%B3w\" target=\"_blank\" rel=\"noopener noreferrer\"", html);
        Assert.Contains("<a href=\"https://example.com/two\" target=\"_blank\"", html);
        Assert.Contains("1.5 KB", html);
        Assert.Contains("2 h 05 m", html);
    }

    [Fact]
    public void Links_RejectOtherSchemesAndYieldToPresentersAndMarkup() {
        Assert.Throws<ArgumentException>(() => new CanopyCell("x") { Href = "javascript:alert(1)" });
        Assert.Throws<ArgumentException>(() => new CanopyCell("x") { Href = "data:text/html,x" });
        Assert.Throws<ArgumentException>(() => new CanopyCell("x") { Href = "//evil.example" });
        Assert.Throws<ArgumentException>(() => new CanopyCell("x") { Href = "/a b" });
        Assert.Throws<ArgumentException>(() => new CanopyCell("x") { Href = "/a\u00a0b" });
        Assert.Throws<ArgumentException>(() => new CanopyColumn("a", "A") { LinkTemplate = "javascript:{a}" });
        Assert.Throws<ArgumentException>(() => new CanopyColumn("a", "A") { LinkTemplate = "/a/{}" });
        Assert.Throws<ArgumentException>(() => new CanopyColumn("a", "A") { LinkTemplate = "/a/{b" });
        foreach (var safe in new[] { "#top", "/relative/path", "https://example.com", "HTTP://example.com", "page?x=1" }) Assert.Equal(safe, new CanopyCell("x") { Href = safe }.Href);
        var view = new CanopyDataGridView("links", "Links");
        view.Columns.Add(new CanopyColumn("a", "A") { LinkTemplate = "/a/{missing}" });
        Assert.Throws<InvalidOperationException>(() => view.Validate());

        var grid = new CanopyDataGridView("order", "Order");
        grid.Columns.Add(new CanopyColumn("site", "Site") { Presenter = CanopyGridPresenter.Link("url") });
        grid.Columns.Add(new CanopyColumn("url", "Address") { Hidden = true });
        grid.Columns.Add(new CanopyColumn("note", "Note") { LinkTemplate = "/notes/{site}" });
        var row = new CanopyGridRow("r");
        row.Cells["site"] = new CanopyCell("Site") { Href = "/ignored" };
        row.Cells["url"] = "https://presenter.example/";
        row.Cells["note"] = CanopyCell.FromHtml("<b>Rich</b>");
        grid.Rows.Add(row);
        var html = CanopyStaticHtml.RenderGrid(grid);
        Assert.Contains("href=\"https://presenter.example/\"", html);
        Assert.DoesNotContain("/ignored", html);
        Assert.DoesNotContain("/notes/", html);
    }

    [Theory]
    [InlineData("/a\0b")]
    [InlineData("https://example.com/a\nb")]
    public void Schema_RejectsControlsInCellAddresses(string href) {
        var json = ProtocolSchema.Mutate(Hosts().ToJson(), root => root["rows"]![1]!["cells"]!["name"]!["href"] = href);
        Assert.False(ProtocolSchema.Evaluate(json).IsValid);
    }

    [Fact]
    public void StaticRenderer_UsesWireNumbersAndKeepsUnencodableLinkValuesPlain() {
        var view = new CanopyDataGridView("links", "Links");
        view.Columns.Add(new CanopyColumn("name", "Name") { LinkTemplate = "/items/{id}/{section}" });
        view.Columns.Add(new CanopyColumn("id", "Id") { Kind = CanopyColumnKind.Number, Hidden = true });
        view.Columns.Add(new CanopyColumn("section", "Section") { Hidden = true });
        view.Rows.Add(new CanopyGridRow("number") { Cells = { ["name"] = "—", ["id"] = 1.2300m, ["section"] = "one" } });
        view.Rows.Add(new CanopyGridRow("bad") { Cells = { ["name"] = "Still visible", ["id"] = 1L, ["section"] = "\ud800" } });
        var html = CanopyStaticHtml.RenderGrid(view);
        Assert.Contains("href=\"/items/1.23/one\"", html);
        Assert.Contains("Still visible", html);
        Assert.Equal(1, CountOf(html, "href=\"/items/"));
    }

    [Fact]
    public void StaticRenderer_LinksWrappedTextAndRelativeTimes() {
        var view = new CanopyDataGridView("notes", "Notes");
        view.Columns.Add(new CanopyColumn("id", "Id") { Hidden = true });
        view.Columns.Add(new CanopyColumn("note", "Note") { Wrap = true, LinkTemplate = "/notes/{id}" });
        view.Columns.Add(new CanopyColumn("summary", "Summary") { Wrap = true, MaxLines = 3 });
        view.Columns.Add(new CanopyColumn("seen", "Seen") { Kind = CanopyColumnKind.DateTime, Presenter = CanopyGridPresenter.RelativeTime(), LinkTemplate = "/seen/{id}" });
        view.Columns.Add(new CanopyColumn("last", "Last") { Kind = CanopyColumnKind.DateTime, Presenter = CanopyGridPresenter.RelativeTime() });
        view.Columns.Add(new CanopyColumn("state", "State") { Presenter = CanopyGridPresenter.State(), LinkTemplate = "/state/{id}" });
        var seen = new DateTimeOffset(2026, 11, 11, 12, 0, 0, TimeSpan.Zero);
        view.Rows.Add(new CanopyGridRow("a") { Cells = {
            ["id"] = "n1", ["note"] = "A long note", ["summary"] = new CanopyCell("Summary") { Href = "https://example.com/summary" },
            ["seen"] = seen, ["last"] = new CanopyCell(seen) { Href = "#run" }, ["state"] = "Active" } });
        var html = CanopyStaticHtml.RenderGrid(view);
        Assert.Contains("href=\"/notes/n1\"", html);
        Assert.Contains("href=\"https://example.com/summary\"", html);
        Assert.Contains("href=\"/seen/n1\"", html);
        Assert.Contains("href=\"#run\"", html);
        // Other presenters keep their own drawing.
        Assert.DoesNotContain("/state/", html);
    }

    [Fact]
    public void NumberAndDateColumns_LinkWithFormattedTextAndRawValues() {
        var view = new CanopyDataGridView("disks", "Disks");
        view.Columns.Add(new CanopyColumn("used", "Used") { Kind = CanopyColumnKind.Number, Format = CanopyGridNumberFormat.Bytes(binary: true), Presenter = CanopyGridPresenter.Link("report") });
        view.Columns.Add(new CanopyColumn("report", "Report") { Hidden = true });
        view.Columns.Add(new CanopyColumn("checked", "Checked") { Kind = CanopyColumnKind.DateTime, LinkTemplate = "/checks/{report}" });
        view.Columns.Add(new CanopyColumn("free", "Free") { Kind = CanopyColumnKind.Number });
        var row = new CanopyGridRow("c");
        row.Cells["used"] = 2048L;
        row.Cells["report"] = "https://reports.example/c";
        row.Cells["checked"] = new DateTime(2026, 3, 1, 8, 0, 0, DateTimeKind.Utc);
        row.Cells["free"] = new CanopyCell(5L) { Href = "#free" };
        view.Rows.Add(row);
        ProtocolSchema.AssertValid(view.ToJson(), "links on number and date columns");
        var html = CanopyStaticHtml.RenderGrid(view);
        Assert.Contains("<a href=\"https://reports.example/c\"", html);
        Assert.Contains(">2.0 KB</a>", html);
        Assert.Contains("<a href=\"/checks/https%3A%2F%2Freports.example%2Fc\"", html);
        Assert.Contains(">2026-03-01 08:00 UTC</a>", html);
        Assert.Contains("<a href=\"#free\"", html);
        using var document = JsonDocument.Parse(view.ToJson());
        Assert.Equal(2048, document.RootElement.GetProperty("rows")[0].GetProperty("cells").GetProperty("used").GetInt64());
        var bare = new CanopyDataGridView("bare", "Bare");
        bare.Columns.Add(new CanopyColumn("n", "N") { Kind = CanopyColumnKind.Number, Presenter = CanopyGridPresenter.Link() });
        Assert.Throws<InvalidOperationException>(() => bare.Validate());
    }

    [Theory]
    [InlineData(0, true, "0 B")]
    [InlineData(1023, true, "1,023 B")]
    [InlineData(1024, true, "1.0 KB")]
    [InlineData(1500, false, "1.5 KB")]
    [InlineData(1048575, true, "1.0 MB")]
    [InlineData(5368709120, true, "5.0 GB")]
    [InlineData(-2048, true, "-2.0 KB")]
    [InlineData(3e15, false, "3,000.0 TB")]
    public void Bytes_StepByTheChosenBaseUpToTerabytes(double value, bool binary, string expected) {
        Assert.Equal(expected, CanopyGridNumberFormat.Bytes(binary).Format(value));
    }

    [Theory]
    [InlineData(0, "0 s")]
    [InlineData(45, "45 s")]
    [InlineData(247, "4 m 07 s")]
    [InlineData(7500, "2 h 05 m")]
    [InlineData(273600, "3 d 4 h")]
    [InlineData(-59.99, "-59.9 s")]
    [InlineData(1.56, "1.5 s")]
    [InlineData(0.0276, "27 ms")]
    [InlineData(0.00084, "0.8 ms")]
    [InlineData(-0.0004, "-0.4 ms")]
    [InlineData(1.99999999999, "1.9 s")]
    [InlineData(0.9999999999999, "999 ms")]
    [InlineData(0.9999999999999999, "999 ms")]
    [InlineData(59.99999999999999, "59.9 s")]
    [InlineData(0.0003, "0.3 ms")]
    public void Durations_ShowTheirTwoLargestUnits(double seconds, string expected) {
        Assert.Equal(expected, CanopyGridNumberFormat.Duration().Format(seconds));
        Assert.Equal(expected, CanopyGridNumberFormat.Duration(CanopyDurationUnit.Milliseconds).Format(seconds * 1000));
    }

    [Fact]
    public void Durations_HugeSecondCount_StaysDaysAndHours() {
        string text = CanopyGridNumberFormat.Duration().Format(1e306);
        Assert.EndsWith(" h", text);
        Assert.DoesNotContain("NaN", text);
        Assert.DoesNotContain("∞", text);
    }

    [Fact]
    public void UnitFormats_TranslateThroughLabelPacksAndKeepRawValues() {
        var view = Hosts();
        view.Labels = CanopyLabels.French();
        var html = CanopyStaticHtml.RenderGrid(view);
        Assert.Contains("1.5 Ko", html);
        Assert.Contains("2 h 05 min", html);
        using var document = JsonDocument.Parse(view.ToJson());
        Assert.Equal(1536, document.RootElement.GetProperty("rows")[0].GetProperty("cells").GetProperty("size").GetInt64());
        Assert.Equal("{value} Ko", document.RootElement.GetProperty("labels").GetProperty("gridSizeKilobytes").GetString());
        Assert.Throws<ArgumentOutOfRangeException>(() => CanopyGridNumberFormat.Bytes(true, 4));
        Assert.Equal(CanopyGridNumberStyle.Number, CanopyGridNumberFormat.Fixed(2).Style);
    }

    [Fact]
    public void NamedTimeZone_RejectsInvalidZonesAndRendersStaticDatesInTheZone() {
        var view = new CanopyDataGridView("events", "Events");
        Assert.Throws<ArgumentException>(() => CanopyTimeZone.Named("Not a zone"));
        Assert.Throws<ArgumentException>(() => CanopyTimeZone.Named("local"));
        Assert.Throws<ArgumentException>(() => CanopyTimeZone.Named("Mars/Olympus_Mons"));
        view.TimeZone = CanopyTimeZone.Named("Europe/Warsaw");
        view.Columns.Add(new CanopyColumn("at", "At") { Kind = CanopyColumnKind.DateTime });
        var winter = new CanopyGridRow("w"); winter.Cells["at"] = new DateTime(2026, 1, 15, 12, 0, 0, DateTimeKind.Utc); view.Rows.Add(winter);
        var summer = new CanopyGridRow("s"); summer.Cells["at"] = new DateTime(2026, 7, 15, 12, 30, 0, DateTimeKind.Utc); view.Rows.Add(summer);
        var html = CanopyStaticHtml.RenderGrid(view);
        Assert.Contains("2026-01-15 13:00 UTC+1", html);
        Assert.Contains("2026-07-15 14:30 UTC+2", html);
        view.Rows.Add(new CanopyGridRow("latest") { Cells = { ["at"] = DateTime.MaxValue } });
        view.TimeZone = CanopyTimeZone.Named("Asia/Tokyo");
        Assert.Contains("9999-12-31 23:59 UTC", CanopyStaticHtml.RenderGrid(view));
        view.TimeZone = CanopyTimeZone.Utc;
        Assert.Contains("2026-01-15 12:00 UTC", CanopyStaticHtml.RenderGrid(view));
        using var document = JsonDocument.Parse(view.ToJson());
        Assert.False(document.RootElement.TryGetProperty("timeZoneName", out _));
    }

    [Fact]
    public void CellFormatsPart_IsBoundedOutsideTheEntryPointsAndCarriedByGridsThatUseIt() {
        var part = CanopyHtmlAssets.GetPart("cell-formats");
        Assert.Contains("function cellBytes", CanopyX.Tests.Html.ReadableAssets.Part(part.Name));
        foreach (var runtime in new[] { CanopyRuntime.DataGrid, CanopyRuntime.ReportingGrid })
            Assert.DoesNotContain("function cellBytes", CanopyX.Tests.Html.ReadableAssets.Script(runtime));
        Assert.True(Gzip(part.Script) <= 3072, "The cell formats part is " + Gzip(part.Script) + " bytes gzip; the guard is 3 KiB.");
        Assert.Contains(part, CanopyHtmlAssets.GetRequiredParts(Hosts()));
        var plain = new CanopyDataGridView("plain", "Plain") { Columns = { new CanopyColumn("a", "A") { Monospace = true, RowHeader = true } } };
        plain.Rows.Add(new CanopyGridRow("r") { Cells = { ["a"] = "x" } });
        Assert.DoesNotContain(part, CanopyHtmlAssets.GetRequiredParts(plain));
        var zoned = new CanopyDataGridView("zoned", "Zoned") { TimeZone = CanopyTimeZone.Named("America/New_York"), Columns = { new CanopyColumn("a", "A") } };
        Assert.Contains(part, CanopyHtmlAssets.GetRequiredParts(zoned));
        var utc = new CanopyDataGridView("utc", "UTC") { Columns = { new CanopyColumn("at", "At") { Kind = CanopyColumnKind.DateTime } } };
        Assert.Contains("<script data-canopyx-part=\"cell-formats\"", utc.ToHtml());
    }

    [Fact]
    public void CellLinks_CarryTheCellFormatsPartForRowsAddedAfterMountAndStayOffTheWire() {
        var part = CanopyHtmlAssets.GetPart("cell-formats");
        var declared = new CanopyDataGridView("late", "Late") { Columns = { new CanopyColumn("name", "Name") { CellLinks = true } } };
        Assert.Empty(declared.Rows);
        Assert.Contains(part, CanopyHtmlAssets.GetRequiredParts(declared));
        Assert.Contains("<script data-canopyx-part=\"cell-formats\"", declared.ToHtml(new CanopyHtmlOptions { AutoMount = false }));
        using var document = JsonDocument.Parse(declared.ToJson());
        Assert.DoesNotContain("cellLinks", document.RootElement.GetProperty("columns")[0].GetRawText());
        var undeclared = new CanopyDataGridView("late", "Late") { Columns = { new CanopyColumn("name", "Name") } };
        Assert.DoesNotContain(part, CanopyHtmlAssets.GetRequiredParts(undeclared));
        Assert.DoesNotContain("data-canopyx-part=\"cell-formats\"", undeclared.ToHtml(new CanopyHtmlOptions { AutoMount = false }));
    }

    [Fact]
    public void FooterUnitFormats_IncludeTheFormatterAndUseTheViewLabels() {
        var view = new CanopyDataGridView("totals", "Totals") { Labels = CanopyLabels.French() };
        view.Columns.Add(new CanopyColumn("bytes", "Bytes") { Kind = CanopyColumnKind.Number });
        var footer = new CanopyGridFooter("total", "Total");
        footer.Aggregates.Add(new CanopyGridAggregate("sum", "bytes", CanopyGridAggregateOperation.Sum, "Sum", CanopyGridNumberFormat.Bytes(true)));
        view.Footers.Add(footer);
        view.Rows.Add(new CanopyGridRow("file") { Cells = { ["bytes"] = 1536L } });
        Assert.Contains(CanopyHtmlAssets.GetPart("cell-formats"), CanopyHtmlAssets.GetRequiredParts(view));
        ProtocolSchema.AssertValid(view.ToJson(), "a footer with its own byte format");
        Assert.Contains("1.5 Ko", CanopyStaticHtml.RenderGrid(view));
    }

    [Fact]
    public void CellToJson_EqualsWhatTheGridWriterEmitsForTheCell() {
        var related = new CanopyRecordList();
        related.Columns.Add(new CanopyColumn("disk", "Disk"));
        related.Columns.Add(new CanopyColumn("free", "Free") { Kind = CanopyColumnKind.Number });
        related.Rows.Add(new CanopyGridRow("c") { Cells = { ["disk"] = "C:", ["free"] = 12 } });
        related.Total = 3;
        var cells = new Dictionary<string, CanopyCell> {
            ["plain"] = "<text> & more",
            ["number"] = 42L,
            ["empty"] = new CanopyCell(),
            ["rich"] = new CanopyCell("Host") { Href = "/hosts/a", Title = "Open", Tone = Tone.Warning, Badges = { new CanopyBadge("new") } },
            ["records"] = CanopyCell.Collection(related),
            ["list"] = CanopyCell.List("a", "b")
        };
        var view = new CanopyDataGridView("cells", "Cells");
        foreach (var id in cells.Keys) view.Columns.Add(new CanopyColumn(id, id) { Kind = id == "number" ? CanopyColumnKind.Number : CanopyColumnKind.Text });
        var row = new CanopyGridRow("r");
        foreach (var pair in cells) row.Cells[pair.Key] = pair.Value;
        view.Rows.Add(row);
        using var document = JsonDocument.Parse(view.ToJson());
        var written = document.RootElement.GetProperty("rows")[0].GetProperty("cells");
        foreach (var pair in cells) Assert.Equal(written.GetProperty(pair.Key).GetRawText(), pair.Value.ToJson());
        Assert.Equal(written.GetProperty("records").GetProperty("records").GetRawText(), related.ToJson());
        Assert.Equal("42", new CanopyCell(42L).ToJson());
    }

    private static int CountOf(string text, string value) {
        var count = 0;
        for (var at = text.IndexOf(value, StringComparison.Ordinal); at >= 0; at = text.IndexOf(value, at + value.Length, StringComparison.Ordinal)) count++;
        return count;
    }

    private static long Gzip(string value) {
        using var output = new MemoryStream();
        using (var gzip = new GZipStream(output, CompressionLevel.SmallestSize, true)) gzip.Write(Encoding.UTF8.GetBytes(value));
        return output.Length;
    }
}
