using System.IO.Compression;
using System.Text;
using System.Text.Json.Nodes;
using CanopyX.Html;
using CanopyX.Tests.Protocol;

using CanopyX.Tests.Html;

namespace CanopyX.Tests.Grids;

/// <summary>The facet panel: its view settings, their checks, and the facets part.</summary>
public sealed class GridFacetPanelTests {
    [Fact]
    public void FacetPanel_WritesColumnsAsIdsOrObjectsAndOnlyChangedSettings() {
        var view = Grid();
        Assert.Null(JsonNode.Parse(view.ToJson())!["facets"]);
        view.FacetPanel = new CanopyFacetPanel().Facet("site").Facet("load");
        Assert.Equal("{\"columns\":[\"site\",\"load\"]}", JsonNode.Parse(view.ToJson())!["facets"]!.ToJsonString());
        view.FacetPanel = new CanopyFacetPanel { Position = CanopyFacetPosition.Top, Open = false, Collapsible = false, Width = 300, Label = "Refine" };
        view.FacetPanel.Facets.Add(new CanopyFacet("site") { Kind = CanopyFacetKind.List, Label = "Where", Limit = 5, Sort = CanopyFacetSort.Value, Collapsed = true });
        view.FacetPanel.Facets.Add(new CanopyFacet("load") { Bins = 10 });
        Assert.Equal("{\"columns\":[{\"column\":\"site\",\"kind\":\"list\",\"label\":\"Where\",\"limit\":5,\"sort\":\"value\",\"collapsed\":true},{\"column\":\"load\",\"bins\":10}]," +
            "\"position\":\"top\",\"open\":false,\"collapsible\":false,\"width\":300,\"label\":\"Refine\"}", JsonNode.Parse(view.ToJson())!["facets"]!.ToJsonString());
        ProtocolSchema.AssertValid(view.ToJson(), "a grid with a facet panel");
        view.FacetPanel.Position = CanopyFacetPosition.Toolbar;
        Assert.Equal("toolbar", JsonNode.Parse(view.ToJson())!["facets"]!["position"]!.GetValue<string>());
        ProtocolSchema.AssertValid(view.ToJson(), "a grid with toolbar facets");
    }

    [Fact]
    public void FacetPanel_RefusesUnknownRepeatedAndUnfitColumns() {
        var view = Grid();
        view.FacetPanel = new CanopyFacetPanel();
        Assert.Throws<InvalidOperationException>(() => view.ToJson());
        view.FacetPanel = new CanopyFacetPanel().Facet("missing");
        Assert.Throws<InvalidOperationException>(() => view.ToJson());
        view.FacetPanel = new CanopyFacetPanel().Facet("site").Facet("site");
        Assert.Throws<InvalidOperationException>(() => view.ToJson());
        view.FacetPanel = new CanopyFacetPanel().Facet("site", CanopyFacetKind.Range);
        Assert.Throws<InvalidOperationException>(() => view.ToJson());
        Assert.Throws<ArgumentOutOfRangeException>(() => new CanopyFacetPanel { Width = 100 });
        Assert.Throws<ArgumentOutOfRangeException>(() => new CanopyFacet("load") { Bins = 1 });
        Assert.Throws<ArgumentOutOfRangeException>(() => new CanopyFacet("load") { Limit = 0 });
        Assert.Throws<ArgumentException>(() => new CanopyFacet("load") { Label = " " });
        // A hosted grid's facets must be declared facet columns, which its source answers.
        var hosted = new CanopyDataGridView("hosted", "Hosted") { Source = CanopyGridSource.HostedOffset() };
        hosted.Columns.Add(new CanopyColumn("site", "Site"));
        hosted.FacetPanel = new CanopyFacetPanel().Facet("site");
        Assert.Throws<InvalidOperationException>(() => hosted.ToJson());
        hosted.Reporting = new CanopyGridReporting();
        hosted.Reporting.FacetColumns.Add("site");
        Assert.Contains("\"facets\":{\"columns\":[\"site\"]}", hosted.ToJson());
    }

    [Theory]
    [InlineData(null, false)]
    [InlineData(null, true)]
    [InlineData(CanopyFacetSort.Count, false)]
    [InlineData(CanopyFacetSort.Count, true)]
    [InlineData(CanopyFacetSort.Value, false)]
    [InlineData(CanopyFacetSort.Value, true)]
    public void FacetPanel_PreservesExplicitOrderingWhileUnsetKeepsColumnDefaults(CanopyFacetSort? sort, bool labelled) {
        var view = Grid();
        view.Reporting = new CanopyGridReporting();
        view.GetColumn("site").Sortable = true;
        view.GetColumn("site").Ordering = new CanopyGridOrdering(CanopyGridTextOrder.Natural, new[] { "Rare", "Common" });
        var facet = new CanopyFacet("site");
        if (sort.HasValue) facet.Sort = sort.Value;
        if (labelled) facet.Label = "Location";
        view.FacetPanel = new CanopyFacetPanel();
        view.FacetPanel.Facets.Add(facet);

        var wire = JsonNode.Parse(view.ToJson())!["facets"]!["columns"]![0]!;
        if (!sort.HasValue && !labelled) Assert.Equal("site", wire.GetValue<string>());
        else {
            Assert.Equal("site", wire["column"]!.GetValue<string>());
            Assert.Equal(labelled ? "Location" : null, wire["label"]?.GetValue<string>());
            Assert.Equal(sort.HasValue ? sort == CanopyFacetSort.Count ? "count" : "value" : null, wire["sort"]?.GetValue<string>());
        }
        ProtocolSchema.AssertValid(view.ToJson(), "a facet preserving its explicit ordering");
    }

    [Fact]
    public void FacetsPart_IsVersionedBoundedOutsideTheEntryPointsAndCarriedByFacetViewsOnly() {
        var part = CanopyHtmlAssets.GetPart("facets");
        Assert.Matches("^[a-f0-9]{16}$", part.Version);
        Assert.Equal("facet panel", part.Label);
        Assert.False(part.IsShippedWith(CanopyRuntime.TreeGrid));
        foreach (var runtime in new[] { CanopyRuntime.DataGrid, CanopyRuntime.ReportingGrid }) {
            Assert.True(part.IsShippedWith(runtime));
            Assert.Contains("setFacetPanelOpen", ReadableAssets.Script(runtime));
            Assert.DoesNotContain("function facetOptions(", ReadableAssets.Script(runtime));
            Assert.DoesNotContain("cx-facet-frame", CanopyHtmlAssets.GetStyle(runtime));
        }
        Assert.Contains("function facetOptions(", ReadableAssets.Part(part.Name));
        Assert.DoesNotContain("</script", part.Script, StringComparison.OrdinalIgnoreCase);
        // The new part's size plus about 15%.
        Assert.True(ComponentGzip(part.Script) <= 11264, "The facets part is " + ComponentGzip(part.Script) + " bytes gzip; the guard is 11 KiB (about 9.2 KiB plus headroom).");
        // Following the toolbar, header and corner styles of the grid brings the stylesheet to 2,552 bytes, and staying off paper at the side to 2,578.
        Assert.True(ComponentGzip(part.Style!) <= 2600, "The facets stylesheet is " + ComponentGzip(part.Style!) + " bytes gzip; the guard is 2,600.");
        var plain = Grid();
        Assert.DoesNotContain(CanopyHtmlAssets.GetRequiredParts(plain), item => item.Name == "facets");
        var faceted = Grid();
        faceted.FacetPanel = new CanopyFacetPanel().Facet("site");
        Assert.Contains(CanopyHtmlAssets.GetRequiredParts(faceted), item => item.Name == "facets");
        Assert.Contains("<script data-canopyx-part=\"facets\" data-cx-version=\"" + part.Version + "\">", faceted.ToHtmlFragment());
    }

    [Fact]
    public void LabelPacks_TranslateTheFacetPanelTexts() {
        foreach (var labels in new[] { CanopyLabels.Polish(), CanopyLabels.German(), CanopyLabels.Spanish(), CanopyLabels.French(), CanopyLabels.Italian() }) {
            Assert.NotEqual(new CanopyLabels().GridFacetPanel, labels.GridFacetPanel);
            Assert.Contains("{column}", labels.GridFacetHistogram);
            foreach (var placeholder in new[] { "{from}", "{to}", "{count}" }) Assert.Contains(placeholder, labels.GridFacetBin);
        }
    }

    private static CanopyDataGridView Grid() {
        var grid = new CanopyDataGridView("services", "Services");
        grid.Columns.Add(new CanopyColumn("name", "Name"));
        grid.Columns.Add(new CanopyColumn("site", "Site"));
        grid.Columns.Add(new CanopyColumn("load", "Load") { Kind = CanopyColumnKind.Number });
        return grid;
    }

    // Token fallback bytes have their own shared allowance; keep this component ceiling unchanged.
    private static long ComponentGzip(string value) {
        using var output = new MemoryStream();
        using (var gzip = new GZipStream(output, CompressionLevel.SmallestSize, true)) { var bytes = Encoding.UTF8.GetBytes(CanopyX.Tests.Html.SharedTokenAssets.WithoutFallbackPayload(value)); gzip.Write(bytes, 0, bytes.Length); }
        return output.Length;
    }
}
