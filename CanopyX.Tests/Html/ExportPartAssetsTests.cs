using System.IO.Compression;
using System.Text;
using CanopyX.Html;

namespace CanopyX.Tests.Html;

public sealed class ExportPartAssetsTests {
    [Fact]
    public void ExportPart_IsVersionedInlineSafeAndBounded() {
        Assert.Equal(new[] { "ui-overlays" }, CanopyHtmlAssets.GetPart("export").Requires);
        Assert.Matches("^[a-f0-9]{16}$", CanopyHtmlAssets.ExportVersion);
        Assert.Contains(CanopyHtmlAssets.ExportVersion, CanopyHtmlAssets.GetScript(CanopyRuntime.DataGrid));
        Assert.Contains(CanopyHtmlAssets.HashedExportScriptFileName, CanopyHtmlAssets.GetScript(CanopyRuntime.ReportingGrid));
        Assert.DoesNotContain("</script", CanopyHtmlAssets.ExportScript, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain('\r', CanopyHtmlAssets.ExportScript);
        // Bounded complete print snapshots add about 1.7 KiB gzip; document engines remain a separate opt-in part.
        // The report header, subtotals and vertical format list remain in this optional part.
        // The lazy print renderer includes title/status/field/footer card composition and A4 pagination styles.
        // Moving semantic row presentation out of the reporting entry brings this part to 10,837 bytes gzip.
        // Restoring a print stylesheet while its imports are pending brings the lazy part to 11,266 bytes gzip.
        // The Markdown table writer (toMarkdown) brings it to 11,468 bytes gzip.
        // All-rows and selected-row captures validate their scoped result count while paging.
        // Paper that follows a right-to-left grid brings it to about 11,790 bytes gzip.
        // The secondary text of state and enum cells in exports brings it to 11,813 bytes gzip.
        const int budget = 11_840;
        var size = Gzip(CanopyHtmlAssets.ExportScript);
        Assert.True(size <= budget, "The export part is " + size + " bytes gzip; the budget is " + budget + " bytes.");
        var view = new CanopyDataGridView("grid", "Grid"); view.Columns.Add(new CanopyColumn("name", "Name"));
        var fragment = view.ToHtmlFragment();
        Assert.Contains("<script data-canopyx-part=\"export\" data-cx-version=\"" + CanopyHtmlAssets.ExportVersion + "\">", fragment);
    }

    [Fact]
    public void ExportPart_CarriesEveryExportSourcePart() {
        var root = RepositoryPaths.Root;
        var parts = PartManifestFile.Scripts("export");
        Assert.NotEmpty(parts);
        foreach (var path in parts) {
            var part = Path.GetFileName(path);
            Assert.True(File.Exists(path), "Missing export part " + part);
            var signature = File.ReadAllLines(path).Select(line => line.Trim()).First(line => line.StartsWith("Object.assign(", StringComparison.Ordinal) || line.StartsWith("function ", StringComparison.Ordinal) || line.StartsWith("DataGrid.prototype.", StringComparison.Ordinal) || line.StartsWith("EXPORT_IMPL.", StringComparison.Ordinal));
            Assert.Contains(signature.Replace(" ", string.Empty), ReadableAssets.Part("export").Replace(" ", string.Empty));
            Assert.DoesNotContain(signature.Replace(" ", string.Empty), ReadableAssets.Script(CanopyRuntime.DataGrid).Replace(" ", string.Empty));
        }
        // Tree captures ship in the tree tools part and their writers in the export part, which trees load on first use.
        Assert.Contains("treeRows", CanopyHtmlAssets.TreeToolsScript);
        Assert.Contains("treeRows", CanopyHtmlAssets.ExportScript);
        // The tree tools load it through the runtime, whose part manifest names its file.
        Assert.Contains(CanopyHtmlAssets.HashedExportScriptFileName, CanopyHtmlAssets.GetScript(CanopyRuntime.TreeGrid));
        Assert.DoesNotContain("function saveExport", CanopyHtmlAssets.TreeToolsScript);
        foreach (var runtime in new[] { CanopyRuntime.TreeGrid, CanopyRuntime.InteractiveTreeGrid, CanopyRuntime.DataGrid })
            Assert.DoesNotContain("treeRows", ReadableAssets.Script(runtime));
    }

    [Theory]
    [InlineData(CanopyAssetNaming.Plain)]
    [InlineData(CanopyAssetNaming.ContentHash)]
    public void AssetWriters_WriteTheExportPartBesideEveryRuntime(CanopyAssetNaming naming) {
        var directory = Path.Combine(Path.GetTempPath(), "canopyx-export-part-" + Guid.NewGuid().ToString("N"));
        try {
            var files = CanopyHtmlAssets.WriteTo(directory, naming, CanopyRuntime.ReportingGrid);
            Assert.Equal(2, files.Count);
            var name = naming == CanopyAssetNaming.Plain ? CanopyHtmlAssets.ExportScriptFileName : CanopyHtmlAssets.HashedExportScriptFileName;
            Assert.Equal(CanopyHtmlAssets.ExportScript, File.ReadAllText(Path.Combine(directory, name)));
            var tree = Path.Combine(directory, "tree");
            CanopyHtmlAssets.WriteTo(tree, naming, CanopyRuntime.InteractiveTreeGrid);
            Assert.Equal(CanopyHtmlAssets.ExportScript, File.ReadAllText(Path.Combine(tree, name)));
        } finally { Directory.Delete(directory, true); }
    }

    private static long Gzip(string value) {
        using var output = new MemoryStream(); using (var gzip = new GZipStream(output, CompressionLevel.SmallestSize, true)) { var bytes = Encoding.UTF8.GetBytes(value); gzip.Write(bytes, 0, bytes.Length); }
        return output.Length;
    }
}
