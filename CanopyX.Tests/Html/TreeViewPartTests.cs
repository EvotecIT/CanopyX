using System.IO.Compression;
using System.Text;
using CanopyX.Html;

namespace CanopyX.Tests.Html;

/// <summary>The grid entry points load the tree itself as a part: flat grids go without it, and offline pages that can show a tree carry it.</summary>
public sealed class TreeViewPartTests {
    private const string Marker = "<script data-canopyx-part=\"tree-view\"";

    [Fact]
    public void TreeCode_LeavesTheGridEntryPointsAndStaysInTheTreeEntryPoints() {
        var part = CanopyHtmlAssets.GetPart("tree-view");
        Assert.Equal(new[] { CanopyRuntime.DataGrid, CanopyRuntime.ReportingGrid }, part.Runtimes);
        Assert.Null(part.Style);
        foreach (var runtime in new[] { CanopyRuntime.DataGrid, CanopyRuntime.ReportingGrid }) {
            Assert.DoesNotContain("class extends TreeGrid", ReadableAssets.Script(runtime));
        }
        foreach (var runtime in new[] { CanopyRuntime.TreeGrid, CanopyRuntime.InteractiveTreeGrid }) {
            Assert.Contains("class extends TreeGrid", ReadableAssets.Script(runtime));
        }
        using var output = new MemoryStream();
        using (var gzip = new GZipStream(output, CompressionLevel.SmallestSize, true)) gzip.Write(Encoding.UTF8.GetBytes(part.Script));
        Assert.True(output.Length <= 31 * 1024, "The tree view part is " + output.Length + " bytes gzip; its guard is 31 KiB.");
    }

    [Fact]
    public void Grids_CarryThePartOnlyWhenTheyCanShowATree() {
        var grid = Grid();
        Assert.DoesNotContain(Marker, grid.ToHtml());
        grid.Reporting = new CanopyGridReporting { Detail = new CanopyGridDetail { TreeView = Tree() } };
        Assert.Contains(Marker, grid.ToHtml());

        var hosted = Grid();
        hosted.Source = CanopyGridSource.HostedOffset();
        Assert.Contains(Marker, hosted.ToHtml());
    }

    [Fact]
    public void Trees_CarryThePartUnlessTheirPageUsesATreeEntryPoint() {
        var tree = Tree();
        // A page names its entry point; a fragment may join a grid page unless its options ask for a tree entry point.
        Assert.DoesNotContain(Marker, tree.ToHtml());
        Assert.Contains(Marker, tree.ToHtml(new CanopyHtmlOptions { Runtime = CanopyRuntime.DataGrid }));
        Assert.Contains(Marker, tree.ToHtmlFragment());
        Assert.DoesNotContain(Marker, tree.ToHtmlFragment(new CanopyHtmlOptions { Runtime = CanopyRuntime.InteractiveTreeGrid }));
        Assert.DoesNotContain(Marker, tree.ToHtml(new CanopyHtmlOptions { AssetMode = CanopyAssetMode.External, Runtime = CanopyRuntime.DataGrid }));
    }

    private static CanopyDataGridView Grid() {
        var grid = new CanopyDataGridView("files", "Files");
        grid.Columns.Add(new CanopyColumn("name", "Name"));
        return grid;
    }

    private static CanopyTreeView Tree() {
        var tree = new CanopyTreeView("folders", "Folders");
        tree.Columns.Add(new CanopyColumn("name", "Name"));
        return tree;
    }
}
