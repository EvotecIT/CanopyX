using System.Text.Json;
using CanopyX.Html;
using CanopyX.Tests.Protocol;

namespace CanopyX.Tests.Grids;

public sealed class CompactReportGridTests {
    private static CanopyDataGridView View() {
        var view = new CanopyDataGridView("inventory", "Inventory") { Reporting = new CanopyGridReporting { Responsive = true } };
        view.Columns.Add(new CanopyColumn("name", "Name"));
        return view;
    }

    [Theory]
    [InlineData(CanopyGridToolbarMode.Compact, "compact")]
    [InlineData(CanopyGridToolbarMode.Auto, "auto")]
    public void CompactOptions_RoundTripThroughTheGridWireContract(CanopyGridToolbarMode toolbarMode, string wireMode) {
        var view = View();
        Assert.Equal(CanopyGridToolbarMode.Full, view.ToolbarMode);
        Assert.Equal(CanopyResponsiveDisclosure.Line, view.Reporting!.ResponsiveDisclosure);
        var standard = view.ToJson();
        Assert.DoesNotContain("\"toolbarMode\"", standard);
        Assert.DoesNotContain("\"responsiveDisclosure\"", standard);

        view.ToolbarMode = toolbarMode;
        view.Reporting.ResponsiveDisclosure = CanopyResponsiveDisclosure.Compact;
        view.Reporting.ResponsiveDetails = CanopyResponsiveDetails.Inline;
        view.Toolbar.More = false;
        view.Labels.GridTools = "Inventory tools";
        var json = view.ToJson();
        ProtocolSchema.AssertValid(json, "compact report grid");
        using var document = JsonDocument.Parse(json);
        var grid = document.RootElement;
        Assert.Equal(wireMode, grid.GetProperty("toolbarMode").GetString());
        Assert.False(grid.GetProperty("toolbar").GetProperty("more").GetBoolean());
        Assert.Equal("compact", grid.GetProperty("reporting").GetProperty("responsiveDisclosure").GetString());
        Assert.Equal("inline", grid.GetProperty("reporting").GetProperty("responsiveDetails").GetString());
        Assert.Equal("Inventory tools", grid.GetProperty("labels").GetProperty("gridTools").GetString());
        Assert.Contains(CanopyHtmlAssets.GetRequiredParts(view), part => part.Name == "detail-rows");
    }

    [Fact]
    public void CompactOptions_ValidateAtTheModelAndSchemaBoundaries() {
        var view = View();
        var json = view.ToJson();
        Assert.True(ProtocolSchema.Evaluate(ProtocolSchema.Mutate(json, root => {
            root["toolbarMode"] = "full";
            root["reporting"]!["responsiveDisclosure"] = "line";
        })).IsValid);
        Assert.False(ProtocolSchema.Evaluate(ProtocolSchema.Mutate(json, root => root["toolbarMode"] = true)).IsValid);
        Assert.False(ProtocolSchema.Evaluate(ProtocolSchema.Mutate(json, root => root["reporting"]!["responsiveDisclosure"] = "inline")).IsValid);
        view.ToolbarMode = (CanopyGridToolbarMode)99;
        Assert.Equal("ToolbarMode", Assert.Throws<ArgumentOutOfRangeException>(() => view.Validate()).ParamName);
        view.ToolbarMode = CanopyGridToolbarMode.Full;
        view.Reporting!.ResponsiveDisclosure = (CanopyResponsiveDisclosure)99;
        Assert.Equal("ResponsiveDisclosure", Assert.Throws<ArgumentOutOfRangeException>(() => view.Validate()).ParamName);
    }
}
