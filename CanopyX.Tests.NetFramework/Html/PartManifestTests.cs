using CanopyX.Html;
using Xunit;

namespace CanopyX.Tests.NetFramework.Html;

/// <summary>The part manifest is read by the package's own reader, which must work on .NET Framework too.</summary>
public sealed class PartManifestTests {
    [Fact]
    public void Parts_AreReadFromTheEmbeddedManifestOnNetFramework() {
        var names = CanopyHtmlAssets.Parts.Select(part => part.Name).ToArray();
        Assert.Equal(new[] { "ui-overlays", "ui-menu", "ui-picker", "ui-navigation", "ui-tabs", "ui-stepper", "ui-accordion", "ui-toasts", "ui-lightbox", "ui-mask", "ui-signature", "ui-carousel", "ui-rating", "ui-select", "ui-palette", "tree-view", "tree-tools", "presenters", "filter-editor", "export", "officeimo", "office-export", "pdf-fonts", "csv-export", "history", "activity", "pager", "presets", "enhance", "data", "node-data", "rich-cells", "cell-formats", "large-rows", "url-rows", "datasets", "forms", "flow", "flow-host", "flow-checks", "flow-options", "flow-pick", "flow-records", "flow-signature", "flow-file", "flow-drafts", "flow-preview", "flow-command", "flow-tasks", "flow-dialog", "flow-links", "flow-endpoint", "flow-facts", "flow-consent", "matrix", "matrix-table", "changes", "editing", "column-groups", "cell-range", "links", "search", "formatting", "format-editor", "link", "detail-rows", "calculations", "chart-renderer", "chart-cells", "charts", "pivot", "values", "buckets", "grouping", "highlight", "layouts", "facet-response", "facets", "live", "record-panel", "tree-details", "calendar", "calendar-recurrence", "calendar-edit", "calendar-ics", "calendar-screen", "timeline", "grid-options", "board", "plan", "path", "stack", "time-slider", "view-intents", "compare", "row-actions" }, names);
        foreach (var part in CanopyHtmlAssets.Parts) {
            Assert.Matches("^[a-f0-9]{16}$", part.Version);
            Assert.Contains("version:\"" + part.Version + "\"", part.Script);
        }
        Assert.Equal(new[] { CanopyRuntime.DataGrid, CanopyRuntime.ReportingGrid }, CanopyHtmlAssets.GetPart("history").Runtimes);
        var tree = new CanopyTreeView("tree", "Tree") { DeepLink = true };
        tree.Columns.Add(new CanopyColumn("name", "Name"));
        Assert.Equal(new[] { "ui-overlays", "tree-view", "tree-tools", "export", "csv-export", "links" }, CanopyHtmlAssets.GetRequiredParts(tree).Select(part => part.Name).ToArray());
        Assert.Equal(new[] { CanopyRuntime.DataGrid, CanopyRuntime.ReportingGrid, CanopyRuntime.Flow }, CanopyHtmlAssets.GetPart("flow").Runtimes);
    }

    [Fact]
    public void Flows_RoundTripTheirDocumentOnNetFramework() {
        // The writer formats numbers with "G17" on .NET Framework; the reader and the canonical values must still round-trip.
        var flow = new CanopyFlow("schedule", "Schedule a report");
        flow.Step("when", "When does it run?", step => step
            .Number("ratio", "Ratio", f => f.Default(0.1).Range(0.05, 2.5).Step(0.05))
            .DateTime("until", "Until", f => f.Default(new DateTimeOffset(2027, 6, 30, 12, 0, 0, TimeSpan.FromHours(2))))
            .Duration("window", "Window", f => f.Default(TimeSpan.FromMinutes(90)))
            .Text("name", "Name", f => f.When(CanopyFlowCondition.GreaterThan("ratio", 0.5))));
        var json = flow.ToContract();
        Assert.Equal(json, CanopyFlow.FromContract(json).ToContract());
        Assert.Contains("\"default\":\"2027-06-30T10:00:00Z\"", json);
        Assert.Contains("\"default\":\"PT1H30M\"", json);
        var visible = flow.VisibleValues(new Dictionary<string, object?> { ["ratio"] = 0.75, ["name"] = "Weekly" });
        Assert.Equal(new[] { "ratio", "name" }, visible.Keys.ToArray());
    }
}
