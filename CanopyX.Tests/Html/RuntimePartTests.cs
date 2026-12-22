using System.IO.Compression;
using System.Text;
using System.Text.RegularExpressions;
using CanopyX.Html;

namespace CanopyX.Tests.Html;

/// <summary>
/// The lazy parts of the runtime are listed once, in Build/parts.json: the assembly, the entry points' manifests and the
/// C# writers handle them alike, so a new part needs no host code.
/// </summary>
public sealed class RuntimePartTests {
    private static readonly CanopyRuntime[] AllRuntimes = { CanopyRuntime.TreeGrid, CanopyRuntime.InteractiveTreeGrid, CanopyRuntime.DataGrid, CanopyRuntime.ReportingGrid, CanopyRuntime.Flow, CanopyRuntime.Ui };

    [Fact]
    public void Parts_FollowTheBuildListInOrder() {
        Assert.Equal(PartManifestFile.Read().Select(part => part.Name), CanopyHtmlAssets.Parts.Select(part => part.Name));
        Assert.Equal(new[] { "ui-overlays", "ui-menu", "ui-picker", "ui-navigation", "ui-tabs", "ui-stepper", "ui-accordion", "ui-toasts", "ui-lightbox", "ui-mask", "ui-signature", "ui-carousel", "ui-rating", "ui-select", "ui-palette", "tree-view", "tree-tools", "presenters", "filter-editor", "export", "officeimo", "office-export", "pdf-fonts", "csv-export", "history", "activity", "pager", "presets", "enhance", "data", "node-data", "rich-cells", "cell-formats", "large-rows", "url-rows", "datasets", "forms", "flow", "flow-host", "flow-checks", "flow-options", "flow-pick", "flow-records", "flow-signature", "flow-file", "flow-drafts", "flow-preview", "flow-command", "flow-tasks", "flow-dialog", "flow-links", "flow-endpoint", "flow-facts", "flow-consent", "matrix", "matrix-table", "changes", "editing", "column-groups", "cell-range", "links", "search", "formatting", "format-editor", "link", "detail-rows", "calculations", "chart-renderer", "chart-cells", "charts", "pivot", "values", "buckets", "grouping", "highlight", "layouts", "facet-response", "facets", "live", "record-panel", "tree-details", "calendar", "calendar-recurrence", "calendar-edit", "calendar-ics", "calendar-screen", "timeline", "grid-options", "board", "plan", "path", "stack", "time-slider", "view-intents", "compare", "row-actions" }, CanopyHtmlAssets.Parts.Select(part => part.Name));
        Assert.Same(CanopyHtmlAssets.GetPart("export"), CanopyHtmlAssets.Parts[19]);
        Assert.Throws<ArgumentException>(() => CanopyHtmlAssets.GetPart("missing"));
    }

    [Fact]
    public void EveryPart_IsVersionedRegisteredInlineSafeAndNamedInTheEntryPointsThatShipIt() {
        foreach (var part in CanopyHtmlAssets.Parts) {
            Assert.Matches("^[a-f0-9]{16}$", part.Version);
            Assert.Equal("canopyx-" + part.Name + ".js", part.ScriptFileName);
            Assert.Matches("^canopyx-" + part.Name + "\\.[a-f0-9]{16}\\.js$", part.HashedScriptFileName);
            Assert.Equal(part.Style == null, part.StyleFileName == null);
            // The script registers its code under its name with its version, before or after the runtime runs, with the script
            // element it ran from, which tells the runtime where the code came from.
            Assert.Matches(@"=\s*\{version:""" + part.Version + @"""", part.Script);
            Assert.Matches(@"\.CanopyXParts\s*\|\|=\s*\[\]\)\.push\(\[""" + Regex.Escape(part.Name) +
                @""",\s*[\w$]+,\s*typeof document\s*!==\s*""undefined""\s*\?\s*document\.currentScript\s*:\s*null\]\);?\s*\}\)\(typeof window\s*!==\s*""undefined""\s*\?\s*window\s*:\s*globalThis\);\n?$", part.Script);
            Assert.DoesNotContain("</script", part.Script, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain('\r', part.Script);
            foreach (var runtime in AllRuntimes) {
                var script = CanopyHtmlAssets.GetScript(runtime);
                var files = ":[\"" + part.Version + "\",\"" + part.HashedScriptFileName + "\"" + (part.Style == null ? "" : ",\"" + part.HashedStyleFileName + "\"") + "]";
                var name = Regex.Escape(part.Name);
                Assert.Equal(part.IsShippedWith(runtime), Regex.IsMatch(script, "(?:[{,])(?:\"" + name + "\"|" + name + ")" + Regex.Escape(files)));
            }
        }
        foreach (var runtime in new[] { CanopyRuntime.TreeGrid, CanopyRuntime.InteractiveTreeGrid }) {
            Assert.Equal(new[] { "ui-overlays", "ui-menu", "ui-picker", "ui-navigation", "ui-tabs", "ui-stepper", "ui-accordion", "ui-toasts", "ui-lightbox", "ui-mask", "ui-signature", "ui-carousel", "ui-rating", "ui-select", "ui-palette", "tree-tools", "export", "officeimo", "office-export", "pdf-fonts", "csv-export", "node-data", "links", "search", "link", "highlight", "layouts", "record-panel", "tree-details" }, CanopyHtmlAssets.GetParts(runtime).Select(part => part.Name));
        }
        // The flow entry point knows the UI parts, the forms and flow parts and the flow's feature parts; the grid entry points
        // know them too, so a grid page can host a flow.
        Assert.Equal(new[] { "ui-overlays", "ui-menu", "ui-picker", "ui-navigation", "ui-tabs", "ui-stepper", "ui-accordion", "ui-toasts", "ui-lightbox", "ui-mask", "ui-signature", "ui-carousel", "ui-rating", "ui-select", "ui-palette", "forms", "flow", "flow-host", "flow-checks", "flow-options", "flow-pick", "flow-records", "flow-signature", "flow-file", "flow-drafts", "flow-preview", "flow-command", "flow-tasks", "flow-dialog", "flow-links", "flow-endpoint", "flow-facts", "flow-consent" },
            CanopyHtmlAssets.GetParts(CanopyRuntime.Flow).Select(part => part.Name));
        foreach (var runtime in new[] { CanopyRuntime.DataGrid, CanopyRuntime.ReportingGrid }) {
            Assert.Equal(new[] { "ui-overlays", "ui-menu", "ui-picker", "ui-navigation", "ui-tabs", "ui-stepper", "ui-accordion", "ui-toasts", "ui-lightbox", "ui-mask", "ui-signature", "ui-carousel", "ui-rating", "ui-select", "ui-palette", "tree-view", "tree-tools", "presenters", "filter-editor", "export", "officeimo", "office-export", "pdf-fonts", "csv-export", "history", "activity", "pager", "presets", "enhance", "data", "node-data", "rich-cells", "cell-formats", "large-rows", "url-rows", "datasets", "forms", "flow", "flow-host", "flow-checks", "flow-options", "flow-pick", "flow-records", "flow-signature", "flow-file", "flow-drafts", "flow-preview", "flow-command", "flow-tasks", "flow-dialog", "flow-links", "flow-endpoint", "flow-facts", "flow-consent", "matrix", "matrix-table", "changes", "editing", "column-groups", "cell-range", "links", "search", "formatting", "format-editor", "link", "detail-rows", "calculations", "chart-renderer", "chart-cells", "charts", "pivot", "values", "buckets", "grouping", "highlight", "layouts", "facet-response", "facets", "live", "record-panel", "tree-details", "calendar", "calendar-recurrence", "calendar-edit", "calendar-ics", "calendar-screen", "timeline", "grid-options", "board", "plan", "path", "stack", "time-slider", "view-intents", "compare", "row-actions" }, CanopyHtmlAssets.GetParts(runtime).Select(part => part.Name));
        }
    }

    [Fact]
    public void MovedCode_LeavesTheEntryPointsForItsParts() {
        // The sidecar index search and the deep links load when a view needs them; the entry points keep their loaders.
        foreach (var runtime in AllRuntimes) {
            var script = ReadableAssets.Script(runtime);
            Assert.DoesNotContain("function entryFile(", script);
            Assert.DoesNotContain("writeDeepLink(w,revision=this.selectionRevision)", script);
            Assert.Contains("function registerPart(", script);
            // The flow and UI entry points have no trees, so they have no sidecar search to check.
            Assert.Equal(runtime != CanopyRuntime.Flow && runtime != CanopyRuntime.Ui, script.Contains("function checkSearchIndex(", StringComparison.Ordinal));
        }
        Assert.Contains("function entryFile(", ReadableAssets.Part("search"));
        Assert.Contains("writeDeepLink(w,revision=this.selectionRevision)", ReadableAssets.Part("links"));
        // Combined roadmap integration: its size plus about 15%.
        Assert.True(Gzip(CanopyHtmlAssets.GetPart("search").Script) <= 3584, "The search part exceeds its 3.5 KiB guard.");
        Assert.True(Gzip(CanopyHtmlAssets.GetPart("links").Script) <= 1536, "The links part exceeds its 1.5 KiB guard.");
    }

    [Fact]
    public void RequiredParts_FollowTheView() {
        var tree = new CanopyTreeView("tree", "Tree");
        tree.Columns.Add(new CanopyColumn("name", "Name"));
        Assert.Equal(new[] { "ui-overlays", "tree-view", "tree-tools", "export", "csv-export" }, Names(CanopyHtmlAssets.GetRequiredParts(tree)));
        tree.DeepLink = true;
        Assert.Equal(new[] { "ui-overlays", "tree-view", "tree-tools", "export", "csv-export", "links" }, Names(CanopyHtmlAssets.GetRequiredParts(tree)));
        tree.Source = CanopySource.Sidecar("data/tree/");
        Assert.Equal(new[] { "ui-overlays", "ui-menu", "tree-view", "tree-tools", "export", "csv-export", "links", "search", "record-panel" }, Names(CanopyHtmlAssets.GetRequiredParts(tree)));

        var grid = new CanopyDataGridView("grid", "Grid");
        grid.Columns.Add(new CanopyColumn("name", "Name"));
        Assert.Equal(new[] { "ui-overlays", "ui-menu", "presenters", "filter-editor", "export", "csv-export" }, Names(CanopyHtmlAssets.GetRequiredParts(grid)));
        grid.Columns.Add(new CanopyColumn("trend", "Trend") { Presenter = CanopyGridPresenter.StatusStrip() });
        Assert.Equal(new[] { "ui-overlays", "ui-menu", "presenters", "filter-editor", "export", "csv-export", "history" }, Names(CanopyHtmlAssets.GetRequiredParts(grid)));
        // An editable column brings the editing part; a tree's editable column keeps the tree's own proposals.
        grid.Columns[0].Editable = true;
        Assert.Equal(new[] { "ui-overlays", "ui-menu", "presenters", "filter-editor", "export", "csv-export", "history", "forms", "editing", "facet-response" }, Names(CanopyHtmlAssets.GetRequiredParts(grid)));
        tree.Columns[0].Editable = true;
        Assert.DoesNotContain("editing", Names(CanopyHtmlAssets.GetRequiredParts(tree)));
        Assert.DoesNotContain("forms", Names(CanopyHtmlAssets.GetRequiredParts(tree)));

        // A flow loads the flow part and the forms part it requires, and nothing of the grids or trees.
        var flow = new CanopyFlow("flow", "Flow").Step("step", "Step", step => step.Text("name", "Name"));
        Assert.Equal(new[] { "forms", "flow" }, Names(CanopyHtmlAssets.GetRequiredParts(flow)));
    }

    [Fact]
    public void InlineFragments_CarryTheirViewsParts_OncePerDocument() {
        var tree = new CanopyTreeView("linked", "Linked") { DeepLink = true };
        tree.Columns.Add(new CanopyColumn("name", "Name"));
        var single = tree.ToHtmlFragment();
        foreach (var part in CanopyHtmlAssets.GetRequiredParts(tree)) Assert.Contains(part.Markup, single);
        Assert.DoesNotContain("data-canopyx-part=\"search\"", single);

        var document = new CanopyHtmlDocument();
        var first = tree.ToHtmlFragment(new CanopyHtmlOptions { Document = document });
        var second = tree.ToHtmlFragment(new CanopyHtmlOptions { Document = document });
        Assert.Contains("<script data-canopyx-part=\"links\"", first);
        Assert.DoesNotContain("data-canopyx-part=", second);
        Assert.Equal(new[] { "ui-overlays", "tree-view", "tree-tools", "export", "csv-export", "links" }, document.EmbeddedParts.Select(marker => marker.Substring(0, marker.IndexOf('@'))));
        Assert.Equal(string.Empty, document.EmbedOnce(CanopyHtmlAssets.GetPart("links")));
        Assert.Equal(CanopyHtmlAssets.GetPart("search").Markup, document.EmbedOnce(CanopyHtmlAssets.GetPart("search")));
        Assert.Throws<ArgumentNullException>(() => document.EmbedOnce(null!));
    }

    [Fact]
    public void Markup_WritesThePartAsStyleAndScriptElementsMarkedWithItsNameAndVersion() {
        var part = CanopyHtmlAssets.GetPart("tree-tools");
        Assert.Equal("<style data-canopyx-part=\"tree-tools\" data-cx-version=\"" + part.Version + "\" media=\"not all\" data-canopyx-template>" + part.Style + "</style>"
            + "<script data-canopyx-part=\"tree-tools\" data-cx-version=\"" + part.Version + "\">" + part.Script + "</script>", part.Markup);
        var links = CanopyHtmlAssets.GetPart("links");
        Assert.Equal("<script data-canopyx-part=\"links\" data-cx-version=\"" + links.Version + "\">" + links.Script + "</script>", links.Markup);
    }

    public static TheoryData<string> PartNames() {
        var names = new TheoryData<string>();
        foreach (var part in CanopyHtmlAssets.Parts) names.Add(part.Name);
        return names;
    }

    [Theory]
    [MemberData(nameof(PartNames))]
    public void Markup_KeepsEveryPartInsideItsOwnElements(string name) {
        // A single file writes the text raw, so nothing in it may end its element early or change how a script is parsed.
        var part = CanopyHtmlAssets.GetPart(name);
        var markup = part.GetMarkup("abc123");
        // Inside a script only "</script" and "<!--" matter; inside a stylesheet only "</style".
        Assert.Single(Regex.Matches(markup, "</script", RegexOptions.IgnoreCase));
        Assert.DoesNotContain("<!--", part.Script, StringComparison.Ordinal);
        Assert.Equal(part.Style != null, markup.StartsWith("<style ", StringComparison.Ordinal));
        if (part.Style != null) Assert.DoesNotContain("</style", part.Style, StringComparison.OrdinalIgnoreCase);
        Assert.EndsWith("<script data-canopyx-part=\"" + name + "\" data-cx-version=\"" + part.Version + "\" nonce=\"abc123\">" + part.Script + "</script>", markup);
    }

    [Theory]
    [InlineData(CanopyAssetNaming.Plain)]
    [InlineData(CanopyAssetNaming.ContentHash)]
    public void WriteTo_WritesEveryPartTheEntryPointKnows(CanopyAssetNaming naming) {
        foreach (var runtime in AllRuntimes) {
            var directory = Path.Combine(Path.GetTempPath(), "canopyx-parts-" + Guid.NewGuid().ToString("N"));
            try {
                var main = CanopyHtmlAssets.WriteTo(directory, naming, runtime);
                var expected = CanopyHtmlAssets.GetParts(runtime).SelectMany(part => new[] { part.GetScriptFileName(naming), part.GetStyleFileName(naming) })
                    .Where(name => name != null).Concat(main.Select(Path.GetFileName)).OrderBy(name => name, StringComparer.Ordinal);
                var actual = Directory.GetFiles(directory).Select(Path.GetFileName).ToArray();
                var fonts = actual.Where(name => Regex.IsMatch(name!, @"^(?:(?:Archivo|JetBrainsMono)(?:\.[a-f0-9]{16})?\.woff2|OFL-(?:Archivo|JetBrainsMono)\.txt|canopyx-fonts(?:\.[a-f0-9]{16})?\.css)$")).ToArray();
                Assert.Equal(5, fonts.Length);
                Assert.Equal(expected, actual.Except(fonts).OrderBy(name => name, StringComparer.Ordinal));
                foreach (var part in CanopyHtmlAssets.GetParts(runtime)) Assert.Equal(part.Script, File.ReadAllText(Path.Combine(directory, part.GetScriptFileName(naming))));
            } finally {
                Directory.Delete(directory, true);
            }
        }
    }

    [Fact]
    public void ManifestWriter_ListsEveryRuntimePartWithTheVersionItsScriptCarries() {
        var manifest = File.ReadAllText(Path.Combine(RepositoryPaths.Root, "CanopyX.Html", "Assets", "canopyx-parts.json"));
        foreach (var part in CanopyHtmlAssets.Parts) {
            Assert.Contains("\"name\": \"" + part.Name + "\"", manifest);
            Assert.Single(Regex.Matches(part.Script, "version:\"" + part.Version + "\""));
        }
    }

    [Fact]
    public void EmbeddedAssets_AreTheEntryPointsPartsManifestConfigReaderAndStandaloneFonts() {
        var expected = new HashSet<string>(StringComparer.Ordinal) { "page.html", "canopyx-parts.json", "configuration-reader.js",
            "Fonts.Archivo.woff2", "Fonts.Archivo-Regular.ttf", "Fonts.Archivo-Bold.ttf", "Fonts.JetBrainsMono.woff2", "Fonts.OFL-Archivo.txt", "Fonts.OFL-JetBrainsMono.txt", "Fonts.canopyx-fonts.css" };
        foreach (var runtime in AllRuntimes) { expected.Add(CanopyHtmlAssets.GetScriptFileName(CanopyAssetNaming.Plain, runtime)); expected.Add(CanopyHtmlAssets.GetStyleFileName(CanopyAssetNaming.Plain, runtime)); }
        foreach (var part in CanopyHtmlAssets.Parts) { expected.Add(part.ScriptFileName); if (part.StyleFileName != null) expected.Add(part.StyleFileName); }
        var embedded = typeof(CanopyHtmlAssets).Assembly.GetManifestResourceNames().Where(name => name.StartsWith("CanopyX.Html.Assets.", StringComparison.Ordinal))
            .Select(name => name.Substring("CanopyX.Html.Assets.".Length));
        Assert.Equal(expected.OrderBy(name => name, StringComparer.Ordinal), embedded.OrderBy(name => name, StringComparer.Ordinal));
    }

    private static string[] Names(IEnumerable<CanopyHtmlPart> parts) => parts.Select(part => part.Name).ToArray();

    private static long Gzip(string value) {
        using var output = new MemoryStream();
        using (var gzip = new GZipStream(output, CompressionLevel.SmallestSize, true)) { var bytes = Encoding.UTF8.GetBytes(value); gzip.Write(bytes, 0, bytes.Length); }
        return output.Length;
    }
}
