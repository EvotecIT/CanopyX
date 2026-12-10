using System.Text.Json;
using CanopyX.Rendering;
using CanopyX.Tests.Protocol;

namespace CanopyX.Tests.Grids;

public sealed class GridHighlightTests {
    [Fact]
    public void RowDefaultsAndOrderedTypedRulesRoundTripAndRenderWithoutScripts() {
        var view = new CanopyDataGridView("highlights", "Highlighted records");
        view.Columns.Add(new CanopyColumn("status", "Status") { Wrap = true });
        view.Columns.Add(new CanopyColumn("score", "Score") { Kind = CanopyColumnKind.Number });
        var row = new CanopyGridRow("one") { Tone = Tone.Info };
        row.Cells["status"] = new CanopyCell("FaIlEd") { Text = "Passed display text" }; row.Cells["score"] = 5;
        view.Rows.Add(row);
        view.HighlightRules.Add(new CanopyGridHighlightRule(new CanopyGridFilter("status", CanopyGridFilterOperator.Equal, "failed"), Tone.Danger));
        view.HighlightRules.Add(new CanopyGridHighlightRule(new CanopyGridFilter("status", CanopyGridFilterOperator.Contains, "fail"), Tone.Success));
        view.HighlightRules.Add(new CanopyGridHighlightRule(new CanopyGridFilter("score", CanopyGridFilterOperator.GreaterThanOrEqual, 5),
            Tone.Warning, CanopyGridHighlightTarget.Cell));
        var json = view.ToJson(); ProtocolSchema.AssertValid(json, "grid highlight rules");
        using var document = JsonDocument.Parse(json);
        Assert.Equal("info", document.RootElement.GetProperty("rows")[0].GetProperty("tone").GetString());
        Assert.Equal("ge", document.RootElement.GetProperty("highlightRules")[2].GetProperty("operator").GetString());
        Assert.Equal("cell", document.RootElement.GetProperty("highlightRules")[2].GetProperty("target").GetString());
        var html = CanopyStaticHtml.RenderGrid(view);
        var theme = CanopyStaticTheme.Light();
        Assert.Contains("color:" + theme.Danger, html); Assert.DoesNotContain("color:" + theme.Success, html);
        Assert.Contains("color:" + theme.Warning, html); Assert.Contains("Passed display text", html);
        Assert.Contains("white-space:pre-wrap", html); Assert.DoesNotContain("<script", html);
    }

    [Fact]
    public void StaticRelativeHighlightsUseTheSuppliedPageReferenceTime() {
        var clock = new DateTimeOffset(2026, 12, 10, 0, 0, 0, TimeSpan.Zero);
        var view = new CanopyDataGridView("reports", "Reports") { ReferenceTime = clock, Source = CanopyGridSource.HostedOffset() };
        view.Columns.Add(new CanopyColumn("seen", "Seen") { Kind = CanopyColumnKind.DateTime });
        view.HighlightRules.Add(new CanopyGridHighlightRule(new CanopyGridFilter("seen", CanopyGridFilterOperator.WithinLast, 1), Tone.Danger));
        var row = new CanopyGridRow("one");
        row.Cells["seen"] = new CanopyCell(clock.AddHours(12));
        var page = new CanopyGridPage(view.Id, "snapshot", 0, 1, 1);
        page.Rows.Add(row);

        string highlight = "color:" + CanopyStaticTheme.Light().Danger;
        Assert.DoesNotContain(highlight, CanopyStaticHtml.RenderGrid(view, page));
        Assert.Contains(highlight, CanopyStaticHtml.RenderGrid(view, page, new CanopyStaticHtmlOptions { ReferenceTime = clock.AddDays(1) }));
    }

    [Theory]
    [InlineData(true, CanopyGridFilterOperator.Contains, "ru", true)]
    [InlineData(false, CanopyGridFilterOperator.Contains, "ru", false)]
    [InlineData(false, CanopyGridFilterOperator.StartsWith, "fa", true)]
    [InlineData(true, CanopyGridFilterOperator.StartsWith, "fa", false)]
    public void StaticTextRulesOnBooleanCellsMatchBrowserRawText(bool value, CanopyGridFilterOperator op, string operand, bool match) {
        var view = new CanopyDataGridView("boolean", "Boolean record"); view.Columns.Add(new CanopyColumn("flag", "Flag"));
        var row = new CanopyGridRow("one"); row.Cells["flag"] = new CanopyCell(value) { Text = "Unrelated display" }; view.Rows.Add(row);
        view.HighlightRules.Add(new CanopyGridHighlightRule(new CanopyGridFilter("flag", op, operand), Tone.Danger));
        var html = CanopyStaticHtml.RenderGrid(view);
        Assert.Equal(match, html.Contains("color:" + CanopyStaticTheme.Light().Danger, StringComparison.Ordinal));
    }

    [Fact]
    public void RuleValidationUsesTheFilterContractAndRejectsUndeclaredOrUndecoratedRules() {
        var filter = new CanopyGridFilter("name", CanopyGridFilterOperator.Equal, "A");
        Assert.Throws<ArgumentException>(() => new CanopyGridHighlightRule(filter, Tone.None));
        var view = new CanopyDataGridView("rules", "Rules"); view.Columns.Add(new CanopyColumn("name", "Name"));
        view.HighlightRules.Add(new CanopyGridHighlightRule(new CanopyGridFilter("missing", CanopyGridFilterOperator.IsNull), Tone.Warning));
        Assert.Throws<InvalidOperationException>(() => view.ToJson());
        view.HighlightRules.Clear();
        view.HighlightRules.Add(new CanopyGridHighlightRule(new CanopyGridFilter("name", CanopyGridFilterOperator.GreaterThan, "B"), Tone.Warning));
        Assert.Throws<InvalidOperationException>(() => view.ToJson());
    }
}
