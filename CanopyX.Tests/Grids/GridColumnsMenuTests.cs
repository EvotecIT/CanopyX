using CanopyX.Tests.Protocol;
using System.Text.Json.Nodes;

namespace CanopyX.Tests.Grids;

/// <summary>The wire contract of <see cref="CanopyColumn.ShowInColumnsMenu"/> on flat grids and trees.</summary>
public sealed class GridColumnsMenuTests {
    [Fact]
    public void ColumnsMenuExclusion_IsWrittenOnlyWhenFalse_AndMatchesTheSchema() {
        var view = new CanopyDataGridView("hosts", "Hosts");
        view.Columns.Add(new CanopyColumn("name", "Host") { LinkTemplate = "/hosts/{slug}" });
        view.Columns.Add(new CanopyColumn("slug", "Slug") { Hidden = true, ShowInColumnsMenu = false, AlwaysVisible = true });
        view.Columns.Add(new CanopyColumn("site", "Site"));

        var json = view.ToJson();
        ProtocolSchema.AssertValid(json, "a grid with a column left out of the Columns menu");
        var columns = JsonNode.Parse(json)!["columns"]!.AsArray();
        Assert.False(columns[1]!["columnsMenu"]!.GetValue<bool>());
        Assert.True(columns[1]!["hidden"]!.GetValue<bool>());
        Assert.Null(columns[0]!["columnsMenu"]);
        Assert.Null(columns[2]!["columnsMenu"]);

        var invalid = ProtocolSchema.Mutate(json, document => document["columns"]![1]!["columnsMenu"] = "no");
        Assert.False(ProtocolSchema.Evaluate(invalid).IsValid);
    }

    [Fact]
    public void TreeColumnsMenuExclusion_IsWrittenOnlyWhenFalse_AndMatchesTheSchema() {
        var view = new CanopyTreeView("org", "Organisation");
        view.Columns.Add(new CanopyColumn("name", "Name"));
        view.Columns.Add(new CanopyColumn("key", "Key") { Hidden = true, ShowInColumnsMenu = false });
        view.Columns.Add(new CanopyColumn("title", "Title"));
        view.Roots.Add(new CanopyNode("ceo", "Chief"));

        var json = view.ToJson();
        ProtocolSchema.AssertValid(json, "a tree with a column left out of the Columns menu");
        var columns = JsonNode.Parse(json)!["columns"]!.AsArray();
        Assert.False(columns[1]!["columnsMenu"]!.GetValue<bool>());
        Assert.Null(columns[2]!["columnsMenu"]);
    }
}
