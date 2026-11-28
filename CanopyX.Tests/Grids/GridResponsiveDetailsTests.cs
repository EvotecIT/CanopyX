using CanopyX.Html;
using CanopyX.Tests.Protocol;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace CanopyX.Tests.Grids;

public sealed class GridResponsiveDetailsTests {
    private static CanopyDataGridView View(CanopyGridReporting reporting) {
        var view = new CanopyDataGridView("servers", "Servers") { Reporting = reporting };
        view.Columns.Add(new CanopyColumn("name", "Name") { AlwaysVisible = true });
        view.Columns.Add(new CanopyColumn("owner", "Owner") { ResponsivePriority = 10 });
        return view;
    }

    [Fact]
    public void InlineResponsiveDetails_WriteTheWireFieldAndLoadTheDetailRowsPart() {
        var view = View(new CanopyGridReporting { Responsive = true, ResponsiveDetails = CanopyResponsiveDetails.Inline });
        var json = view.ToJson();
        ProtocolSchema.AssertValid(json, "inline responsive details");
        using var document = JsonDocument.Parse(json);
        Assert.Equal("inline", document.RootElement.GetProperty("reporting").GetProperty("responsiveDetails").GetString());
        Assert.Equal(CanopyRuntime.ReportingGrid, CanopyHtmlAssets.GetRuntime(view));
        Assert.Contains(CanopyHtmlAssets.GetRequiredParts(view), part => part.Name == "detail-rows");
        Assert.Equal("Hidden columns of {record}", view.Labels.GridHiddenFieldsOf);
    }

    [Fact]
    public void DrawerResponsiveDetails_AreTheDefaultAndLeaveTheOutputUnchanged() {
        var reporting = new CanopyGridReporting { Responsive = true };
        Assert.Equal(CanopyResponsiveDetails.Drawer, reporting.ResponsiveDetails);
        var view = View(reporting);
        var json = view.ToJson();
        reporting.ResponsiveDetails = CanopyResponsiveDetails.Drawer;
        Assert.Equal(json, view.ToJson());
        Assert.DoesNotContain("responsiveDetails", json, StringComparison.Ordinal);
        Assert.DoesNotContain(CanopyHtmlAssets.GetRequiredParts(view), part => part.Name == "detail-rows");
    }

    [Fact]
    public void InlineResponsiveDetails_RejectDetailRowsAndUnknownValues() {
        var nested = new CanopyDataGridView("lines", "Lines");
        nested.Columns.Add(new CanopyColumn("item", "Item"));
        var combined = View(new CanopyGridReporting { ResponsiveDetails = CanopyResponsiveDetails.Inline, Detail = new CanopyGridDetail { View = nested } });
        Assert.Throws<InvalidOperationException>(() => combined.Validate());
        var unknown = View(new CanopyGridReporting { ResponsiveDetails = (CanopyResponsiveDetails)7 });
        Assert.Throws<ArgumentOutOfRangeException>(() => unknown.Validate());
    }

    [Fact]
    public void Schema_AcceptsDrawerAndInlineAndRejectsInlineWithDetailOrOtherValues() {
        var json = View(new CanopyGridReporting { Responsive = true }).ToJson();
        string With(Action<JsonObject> change) => ProtocolSchema.Mutate(json, root => change(root["reporting"]!.AsObject()));
        Assert.True(ProtocolSchema.Evaluate(With(reporting => reporting["responsiveDetails"] = "drawer")).IsValid);
        Assert.True(ProtocolSchema.Evaluate(With(reporting => reporting["responsiveDetails"] = "inline")).IsValid);
        Assert.False(ProtocolSchema.Evaluate(With(reporting => reporting["responsiveDetails"] = "cards")).IsValid);
        Assert.False(ProtocolSchema.Evaluate(With(reporting => reporting["responsiveDetails"] = true)).IsValid);
        Assert.False(ProtocolSchema.Evaluate(With(reporting => {
            reporting["responsiveDetails"] = "inline"; reporting["detail"] = new JsonObject { ["template"] = "lines" };
        })).IsValid);
        Assert.True(ProtocolSchema.Evaluate(With(reporting => {
            reporting["responsiveDetails"] = "drawer"; reporting["detail"] = new JsonObject { ["template"] = "lines" };
        })).IsValid);
    }
}
