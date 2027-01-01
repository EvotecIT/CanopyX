using System.Text;
using System.Text.RegularExpressions;
using CanopyX.Html;

namespace CanopyX.Tests.Html;

/// <summary>
/// The runtime ships as embedded native assets. The assembled script must match its source parts, fit the size
/// budget in docs/architecture.md, and be safe to inline into a page.
/// </summary>
public sealed class RuntimeAssetTests {
    [Theory]
    [InlineData(CanopyRuntime.TreeGrid)]
    [InlineData(CanopyRuntime.InteractiveTreeGrid)]
    [InlineData(CanopyRuntime.DataGrid)]
    [InlineData(CanopyRuntime.ReportingGrid)]
    [InlineData(CanopyRuntime.Flow)]
    [InlineData(CanopyRuntime.Ui)]
    public void Script_MatchesItsSourceParts(CanopyRuntime runtime) {
        var script = CanopyHtmlAssets.GetScript(runtime);
        Assert.True(EntryScriptFiles(runtime).Length >= 3, "The runtime should be split into source parts.");
        // The UI entry point has no search, so it carries no folding table.
        if (runtime != CanopyRuntime.Ui) {
            var tableSource = File.ReadAllText(Path.Combine(RepositoryPaths.Root, "CanopyX", "Search", "CanopySearchFoldingTable.cs"));
            var start = tableSource.IndexOf("internal const string LowercasePairs =", StringComparison.Ordinal);
            Assert.True(start >= 0, "The canonical search folding table is missing.");
            var end = tableSource.IndexOf(';', start);
            Assert.True(end > start, "The canonical search folding table is incomplete.");
            var pieces = Regex.Matches(tableSource.Substring(start, end - start), "\"([A-Za-z0-9+/=]+)\"");
            var encoded = string.Concat(pieces.Cast<Match>().Select(match => match.Groups[1].Value));
            Assert.NotEmpty(encoded);
            Assert.Equal(Convert.FromBase64String(encoded), ExpandFoldingTable(ShippedFoldingTable(script)));
        }
        // Build/Sync-Assets.ps1 minifies the assembled script last (Build/minify.mjs) and records the hashes of its input and of
        // the file it wrote in Build/minified.json; both must match, so the shipped script comes from these sources.
        using var minified = System.Text.Json.JsonDocument.Parse(File.ReadAllText(Path.Combine(RepositoryPaths.Root, "Build", "minified.json")));
        var record = minified.RootElement.GetProperty("CanopyX.Html/Assets/" + CanopyHtmlAssets.GetScriptFileName(CanopyAssetNaming.Plain, runtime));
        Assert.True(record.GetProperty("input").GetString() == AssetHash(ReadableAssets.Script(runtime)), "Runtime script is out of date. Run Build/Sync-Assets.ps1.");
        Assert.True(record.GetProperty("output").GetString() == AssetHash(Normalize(script)), "Runtime script differs from its minified build. Run Build/Sync-Assets.ps1.");
    }

    /// <summary>The content hash Build/Sync-Assets.ps1 records (Get-AssetHash): SHA-256 of the UTF-8 text, 16 hex digits.</summary>
    private static string AssetHash(string content) {
        using var sha = System.Security.Cryptography.SHA256.Create();
        return Convert.ToHexString(sha.ComputeHash(Encoding.UTF8.GetBytes(content))).ToLowerInvariant().Substring(0, 16);
    }

    /// <summary>The compact folding table in a shipped (minified) script, found by its alphabet and length rather than its name.</summary>
    internal static string ShippedFoldingTable(string script) {
        var actual = Regex.Match(script, "=\"([0-9a-z.,-]{200,})\"");
        Assert.True(actual.Success, "The browser folding table is missing.");
        return actual.Groups[1].Value;
    }

    [Theory]
    [InlineData(CanopyRuntime.TreeGrid)]
    [InlineData(CanopyRuntime.InteractiveTreeGrid)]
    [InlineData(CanopyRuntime.DataGrid)]
    [InlineData(CanopyRuntime.ReportingGrid)]
    [InlineData(CanopyRuntime.Flow)]
    [InlineData(CanopyRuntime.Ui)]
    public void Style_MatchesItsSource(CanopyRuntime runtime) {
        // Every entry point starts from component geometry (base.css); the flow entry point adds only its host rules, which the
        // grid entry points carry too so they can host a flow.
        var grid = runtime == CanopyRuntime.DataGrid || runtime == CanopyRuntime.ReportingGrid;
        // The shared controls (buttons, fields, chips, badges) follow the geometry in every entry point.
        // The UI entry point has base.css alone: every component brings its own styles in its part.
        var names = new List<string> { "canopyx.source/base.css" };
        if (runtime != CanopyRuntime.Ui) names.AddRange(new[] { "canopyx.source/controls.css", "canopyx.source/corners.css" });
        if (runtime != CanopyRuntime.Flow && runtime != CanopyRuntime.Ui) names.AddRange(new[] { "canopyx.source/appearance.css", "canopyx.source/canopyx.css" });
        if (runtime != CanopyRuntime.TreeGrid && runtime != CanopyRuntime.Flow && runtime != CanopyRuntime.Ui) names.Add("canopyx.interactive.source/canopyx.css");
        if (grid) names.AddRange(new[] { "canopyx.grid.source/chrome.css", "canopyx.grid.source/canopyx.css" });
        if (runtime == CanopyRuntime.ReportingGrid) names.Add("canopyx.reporting.source/canopyx.css");
        if (grid || runtime == CanopyRuntime.Flow) names.Add("canopyx.flow-entry.source/flow-host.css");
        var source = string.Join("\n", names.Select(name => Normalize(File.ReadAllText(Path.Combine(RepositoryPaths.Root, "CanopyX.Html", "Assets", name.Replace('/', Path.DirectorySeparatorChar)))).TrimEnd('\n')));
        Assert.Equal(CompressStyleSpacing(SharedTokenAssets.Expand(WithoutCommentLines(source + "\n"))), Normalize(CanopyHtmlAssets.GetStyle(runtime)));
    }
    [Fact]
    public void FilterEditorStyle_MatchesItsSource() {
        // The editor's own rules, the Columns menu and record drawer styles it shares with the tree tools part, then the overlay base.
        var source = string.Join("\n", new[] { "canopyx.css", "columns.css", "drawer.css", "overlay.css" }.Select(name =>
            Normalize(File.ReadAllText(Path.Combine(RepositoryPaths.Root, "CanopyX.Html", "Assets", "canopyx.filter-editor.source", name))).TrimEnd('\n')));
        Assert.Equal(CompressStyleSpacing(SharedTokenAssets.Expand(WithoutCommentLines(Normalize(source).TrimEnd('\n') + "\n"))), Normalize(CanopyHtmlAssets.FilterEditorStyle));
    }

    [Fact]
    public void Assets_StayWithinTheCompressedBudget() {
        // These budgets measure the gzipped script and style. The shared-token fallbacks have a separate allowance.
        // Measured 56,388 component bytes with 60 bytes of headroom. Sharing the page state with a larger entry point that
        // takes the page over (docs/architecture.md#upgrading-the-entry-point) added 128 bytes to the guard. Mounting visible
        // fragments near the visible area of scroll containers added 1,536 more.
        // Loading the default PDF fonts adds 46 bytes, for 57,921 with 63 bytes of headroom.
        // Page PDF font settings and shared face lookup bring the measured size to 58,160 bytes.
        // Synchronous config decoding brings the measured size to 58,743 bytes.
        // First-print outlines and tree initialization error reporting bring the measured size to 58,884 bytes.
        // Compact grids share column sizing and density code with the tree entry point, adding about 15 gzip bytes.
        // The shared loader and synchronous first-print outline add code, and syntax minification reduces the entry.
        // Showing a value that column fitting cut short in full on hover brings the measure to 59,528 bytes. Compact node data
        // adds the node data part's manifest entry (its version and content-hashed file name, about 60 bytes), the wait for it
        // before the first rows, counting filter switches again once node data is read, leaving a host source's view unread
        // and waiting for node data before a search, for 59,851 bytes.
        // Rejecting ignored options on a mounted palette brings the measure to 60,003 bytes.
        // Linked grid predicates add negative matching and relative dates. The component measures 60,156 gzip bytes.
        // The shared scope labels bring the component to 60,198 gzip bytes.
        // The part loader searches the document once per part per task (shared by every entry point).
        // Views built while the page prints, which read its printing state, bring the component to 60,354 gzip bytes.
        // The hook that lets the cell formats part write a date column's format brings the component to 60,442 gzip bytes.
        // Views shown together that are built one per task, and long values that wrap after a separator, bring it to 60,814 bytes.
        // Reading the pages of a search hit's path at once from a remote source, and reloading rows whose revision is gone, bring it to 61,190 bytes.
        // A column tooltip that joins a cell's automatic one adds about 170 bytes.
        // The names of the details pane part and its two methods bring it to 61,518 bytes.
        // Starting thousands of closed drawers without a page-wide search for each brings it to 61,704 bytes.
        // The appearance styles and the class that marks zebra rows bring it to 62,626 bytes.
        // Parts that follow the appearance (corner radii, attributes passed to panels and overlays) bring it to 62,696 bytes.
        // Checking that a typed number keeps its digits, and its message, bring it to 62,984 bytes.
        // Accent fills in forced colours and Safari's select boxes bring it to 63,261 bytes.
        SharedTokenAssets.AssertRuntimeBudget(CanopyRuntime.TreeGrid, 63_300);
    }

    [Fact]
    public void InteractiveAssets_StayWithinTheirCompressedBudget() {
        // Measured 63,213 component bytes with 147 bytes of headroom, after 384 bytes for sharing the page state with a larger
        // entry point that takes the page over. Mounting visible fragments near the visible area of scroll containers added
        // 1,472 more.
        // Loading the default PDF fonts adds 41 bytes, for 64,755 with 77 bytes of headroom.
        // Page PDF font settings and shared face lookup bring the measured size to 64,999 bytes.
        // Synchronous config decoding brings the measured size to 65,644 bytes.
        // Host delivery retains a fragment registration after a rejected loader. Drop proposals also check that inline
        // reloads did not change a captured path during eligibility. The resulting component assets measure 66,275 bytes.
        // Toolbar panels that open in place before the next frame bring them to 66,415 bytes.
        // The node data part's manifest entry and the wait for compact node data bring them to 66,562 bytes, and counting
        // filter switches again once node data is read and waiting for it before a search to 66,723.
        // Rejecting ignored options on a mounted palette brings the measure to 66,867 bytes.
        // Linked grid predicates bring the component to 67,013 gzip bytes.
        // The part loader searches the document once per part per task (shared by every entry point).
        // A deferred flat grid that draws its print copy instead of mounting brings it to 67,246 bytes.
        // The date format hook brings it to 67,293 bytes.
        // Views built one per task and long values that wrap after a separator bring it to 67,688 bytes.
        // Reading the pages of a search hit's path at once from a remote source, and reloading rows whose revision is gone, bring it to 68,136 bytes.
        // A column tooltip that joins a cell's automatic one adds about 170 bytes.
        // The names of the details pane part and its two methods bring it to 68,403 bytes.
        // Starting thousands of closed drawers without a page-wide search for each brings it to 68,564 bytes.
        // The appearance styles and the class that marks zebra rows bring it to 69,489 bytes.
        // Parts that follow the appearance (corner radii, attributes passed to panels and overlays) bring it to 69,566 bytes.
        // Checking that a typed number keeps its digits, and its message, bring it to 69,860 bytes.
        // Accent fills in forced colours and Safari's select boxes bring it to 70,124 bytes.
        SharedTokenAssets.AssertRuntimeBudget(CanopyRuntime.InteractiveTreeGrid, 70_170);
    }

    [Fact]
    public void GridAssets_StayWithinTheirCompressedBudget() {
        // The tree moved to the tree view part, which a page of flat grids never loads: the raw script went from 441,447 to
        // 351,456 bytes. Keep code that a plain grid does not run in parts, so the first load stays this small. Columns that
        // choose their place on a phone card, reasons under chips and a phone card that fills the row bring it to 352,138 bytes.
        // Measuring a chip's reason and placing card columns when the reader hid the identity bring it to 352,341 bytes, and
        // measuring that reason for the row mode of the current width to 352,445.
        // One theme observer and one stylesheet search for many components, and column widths that count badges, bring it to 353,727.
        // Marking alternate rows whether or not zebra is on brings it to 353,741.
        // Passing the appearance attributes to panels and overlays brings it to 353,965.
        // Refusing typed numbers that lose digits and printing group headings bring it to 355,330.
        Assert.InRange(Encoding.UTF8.GetByteCount(CanopyHtmlAssets.GetScript(CanopyRuntime.DataGrid)), 1, 355_400);
        // The script and stylesheet together measure 126,335 bytes, with the outline that prints a tree still waiting for its part.
        // Moving columns placed on the phone card off the row and keeping the identity's maximum outside fit bring it to 126,561 bytes,
        // and measuring a chip's reason and placing card columns without the identity to 126,689, and measuring it for the row
        // mode of the current width to 126,720.
        // The shared theme observer and stylesheet search, and column widths that count badges, bring it to 127,062.
        // Long phone card values on two lines and a record title from a named column bring it to 127,081, measured with fixed content hashes.
        // The appearance styles bring it to 128,182.
        // Parts that follow the appearance (corner radii, attributes passed to panels and overlays) bring it to 128,268 bytes.
        // Refusing typed numbers that lose digits and printing group headings bring it to 128,994 bytes.
        // Accent fills in forced colours and Safari's select boxes bring it to 129,267 bytes.
        SharedTokenAssets.AssertRuntimeBudget(CanopyRuntime.DataGrid, 129_310);
    }

    [Fact]
    public void ReportingAssets_StayWithinTheirSeparateCompressedBudget() {
        // Without the tree, which the tree view part holds, the measure is 149,689 bytes.
        // Reasons under chips and a phone card that fills the row bring the reporting grid to 149,901 bytes gzip, and measuring
        // those reasons, placing card columns without the identity and sizing card fields for reasons to 150,083, and measuring
        // them for the row mode of the current width to 150,111.
        // Starting many components with one stylesheet search, and column widths that count badges, bring it to 150,413,
        // and long phone card values on two lines and a record title from a named column to 150,437.
        // The appearance styles bring it to 151,544.
        // Parts that follow the appearance (corner radii, attributes passed to panels and overlays) bring it to 151,635 bytes.
        // Refusing typed numbers that lose digits and printing group headings bring it to 152,367 bytes.
        // Accent fills in forced colours and Safari's select boxes bring it to 152,635 bytes.
        SharedTokenAssets.AssertRuntimeBudget(CanopyRuntime.ReportingGrid, 152_680);
    }

    [Fact]
    public void SharedTokenPayload_StaysWithinItsSeparateAllowance() {
        var theme = File.ReadAllText(Path.Combine(RepositoryPaths.Root, "CanopyX.Html", "Assets", "canopyx.source", "02-design-tokens.js"));
        // Bound the full generated dictionary plus the expanded theme source independently of the component budgets.
        var density = File.ReadAllText(Path.Combine(RepositoryPaths.Root, "CanopyX.Html", "Assets", "canopyx.source", "86-shared-density.js"));
        var compressed = SharedTokenAssets.Gzip(SharedTokenAssets.FallbackJson) + SharedTokenAssets.Gzip(SharedTokenAssets.Expand(theme)) + SharedTokenAssets.Gzip(density);
        Assert.True(compressed <= SharedTokenAssets.Allowance,
            "Shared-token defaults and theme source are " + compressed + " bytes gzip; their separate allowance is 6 KiB.");
    }

    [Theory]
    [InlineData(CanopyRuntime.TreeGrid)]
    [InlineData(CanopyRuntime.InteractiveTreeGrid)]
    [InlineData(CanopyRuntime.DataGrid)]
    [InlineData(CanopyRuntime.ReportingGrid)]
    [InlineData(CanopyRuntime.Flow)]
    public void SharedTokenFallbacks_AddedCompressedOverheadStaysWithinItsSeparateAllowance(CanopyRuntime runtime) {
        var script = CanopyHtmlAssets.GetScript(runtime);
        var style = CanopyHtmlAssets.GetStyle(runtime);
        var overhead = SharedTokenAssets.Gzip(script) + SharedTokenAssets.Gzip(style)
            - SharedTokenAssets.ComponentScriptGzip(runtime)
            - SharedTokenAssets.Gzip(SharedTokenAssets.WithoutFallbackPayload(style));
        Assert.True(overhead <= SharedTokenAssets.Allowance,
            runtime + " use-site defaults add " + overhead + " bytes gzip; the separate shared-token allowance is 6 KiB.");
    }

    [Fact]
    public void LazySharedTokenFallbacks_StayWithinTheSeparateAllowance() {
        foreach (var part in CanopyHtmlAssets.Parts) {
            var actual = SharedTokenAssets.Gzip(part.Script) + (part.Style == null ? 0 : SharedTokenAssets.Gzip(part.Style));
            var component = SharedTokenAssets.Gzip(SharedTokenAssets.WithoutFallbackPayload(part.Script))
                + (part.Style == null ? 0 : SharedTokenAssets.Gzip(SharedTokenAssets.WithoutFallbackPayload(part.Style)));
            Assert.True(actual - component <= SharedTokenAssets.Allowance, part.Name + " shared fallback overhead exceeds 6 KiB.");
        }
    }

    [Fact]
    public void AssembledStyles_UseHostTokensWithoutDeclaringAPalette() {
        var files = Directory.GetFiles(Path.Combine(RepositoryPaths.Root, "CanopyX.Html", "Assets"), "*.css");
        Assert.NotEmpty(files);
        foreach (var file in files) {
            var style = File.ReadAllText(file);
            // Shared declarations would mask an inherited host theme, even if their values matched the standalone defaults.
            Assert.False(Regex.IsMatch(style, @"(?<![\w-])--hfx-[a-z0-9-]+\s*:"),
                Path.GetFileName(file) + " declares a shared host token; use a var() fallback instead.");
            Assert.False(Regex.IsMatch(style, @"var\(--hfx-[a-z0-9-]+\)"),
                Path.GetFileName(file) + " has a shared token without a standalone fallback.");
        }
    }

    [Fact]
    public void Assets_CanBeInlinedIntoAPage() {
        Assert.DoesNotContain("</script", CanopyHtmlAssets.Script, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("</style", CanopyHtmlAssets.Style, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void WriteTo_WritesScriptAndStyle() {
        var directory = Path.Combine(Path.GetTempPath(), "canopyx-assets-" + Guid.NewGuid().ToString("N"));
        try {
            var files = CanopyHtmlAssets.WriteTo(directory);

            Assert.Equal(new[] { CanopyHtmlAssets.HashedScriptFileName, CanopyHtmlAssets.HashedStyleFileName }, files.Select(Path.GetFileName));
            Assert.Equal(CanopyHtmlAssets.Script, File.ReadAllText(files[0]));
            Assert.Equal(CanopyHtmlAssets.Style, File.ReadAllText(files[1]));
        } finally {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public void HashedNames_CarryTheHashOfTheBytesWritten() {
        var directory = Path.Combine(Path.GetTempPath(), "canopyx-assets-" + Guid.NewGuid().ToString("N"));
        try {
            // A file an older build left behind: pages written by that build still reference it.
            Directory.CreateDirectory(directory);
            var older = Path.Combine(directory, "canopyx.0123456789abcdef.js");
            File.WriteAllText(older, "older runtime");

            var files = CanopyHtmlAssets.WriteTo(directory);

            Assert.Matches("^[0-9a-f]{16}$", CanopyHtmlAssets.ScriptHash);
            Assert.Equal("canopyx." + CanopyHtmlAssets.ScriptHash + ".js", Path.GetFileName(files[0]));
            Assert.Equal("canopyx." + CanopyHtmlAssets.StyleHash + ".css", Path.GetFileName(files[1]));
            // A host that names or caches by the hash can check it against the file it serves.
            Assert.Equal(CanopyHtmlAssets.ScriptHash, Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(File.ReadAllBytes(files[0]))).ToLowerInvariant().Substring(0, 16));
            Assert.Equal(CanopyHtmlAssets.StyleHash, Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(File.ReadAllBytes(files[1]))).ToLowerInvariant().Substring(0, 16));
            Assert.Equal("older runtime", File.ReadAllText(older));
            // The hash belongs to the source, not to the line endings of the checkout the package was built from.
            Assert.DoesNotContain('\r', CanopyHtmlAssets.Script + CanopyHtmlAssets.Style);
        } finally {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public void HashedFiles_AreNotRewrittenButADamagedOneIsReplaced() {
        var directory = Path.Combine(Path.GetTempPath(), "canopyx-assets-" + Guid.NewGuid().ToString("N"));
        try {
            var files = CanopyHtmlAssets.WriteTo(directory);
            var written = new DateTime(2020, 1, 1, 0, 0, 0, DateTimeKind.Utc);
            File.SetLastWriteTimeUtc(files[0], written);
            File.WriteAllText(files[1], "truncated");

            // A server may be reading the file: the same content under the same name is left as it is.
            CanopyHtmlAssets.WriteTo(directory);

            Assert.Equal(written, File.GetLastWriteTimeUtc(files[0]));
            Assert.Equal(CanopyHtmlAssets.Style, File.ReadAllText(files[1]));
            // The runtime and its stylesheet, the tree tools part every tree loads beside them, the export, CSV export, links and search parts,
            // the link, highlight, layout mode and record panel parts, each with its stylesheet, plus the lazy UI parts
            // (one script and one stylesheet each).
            // Standalone font CSS, the two qualified faces and their two OFL notices travel with external pages.
            // The default PDF fonts are a separate script.
            Assert.Equal(56, Directory.GetFiles(directory).Length);
        } finally {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public void PlainNaming_WritesAndReferencesTheFixedNames() {
        var directory = Path.Combine(Path.GetTempPath(), "canopyx-assets-" + Guid.NewGuid().ToString("N"));
        try {
            var view = new CanopyTreeView("v", "Files");
            view.Columns.Add(new CanopyColumn("name", "Name"));
            var options = new CanopyHtmlOptions { AssetMode = CanopyAssetMode.External, AssetNaming = CanopyAssetNaming.Plain };

            var files = CanopyHtmlAssets.WriteTo(directory, options.AssetNaming);
            var page = view.ToHtml(options);

            Assert.Equal(new[] { "canopyx.js", "canopyx.css" }, files.Select(Path.GetFileName));
            Assert.Contains("<link rel=\"stylesheet\" href=\"assets/canopyx.css\">", page);
            Assert.Contains("<script src=\"assets/canopyx.js\" defer></script>", page);
        } finally {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public void Script_ShipsWithoutTheCommentsOfItsSourceParts() {
        var script = Normalize(CanopyHtmlAssets.Script);
        var lines = script.Split('\n');

        // The header that says what the file is stays; the documentation of the parts does not ship.
        Assert.DoesNotContain(lines, line => line.TrimStart().StartsWith("//", StringComparison.Ordinal));
        Assert.Single(lines, line => line.TrimStart().StartsWith("/*", StringComparison.Ordinal));
    }

    /// <summary>The source scripts an entry point carries, in assembly order (Build/Sync-Assets.ps1).</summary>
    internal static string[] EntryScriptFiles(CanopyRuntime runtime) {
        var root = RepositoryPaths.Root;
        var files = Directory.EnumerateFiles(Path.Combine(root, "CanopyX.Html", "Assets", "canopyx.source"), "*.js")
            .OrderBy(Path.GetFileName, StringComparer.Ordinal).ToArray();
        // The grid entry points carry the flow shell (createFlow loads the flow parts); the flow entry point takes the core's small
        // shared parts by name, the grid's pure helpers, the part loader and the same shell, without any grid or tree code.
        var flowShell = Path.Combine(root, "CanopyX.Html", "Assets", "canopyx.flow-entry.source", "50-flow-shell.js");
        var grid = runtime == CanopyRuntime.DataGrid || runtime == CanopyRuntime.ReportingGrid;
        if (runtime == CanopyRuntime.Flow) {
            files = new[] { "canopyx.flow-entry.source/00-flow-entry.js", "canopyx.source/01-fill.js", "canopyx.source/01-number-format.js", "canopyx.source/01-trust.js", "canopyx.source/01-typed-number.js", "canopyx.source/02-design-tokens.js", "canopyx.source/03-page-pdf-fonts.js",
                "canopyx.source/05-patterns.js", "canopyx.source/05-search-folding.js", "canopyx.grid.source/00-grid-pure.js", "canopyx.source/82-parts.js", "canopyx.source/85-ui.js",
                "canopyx.flow-entry.source/50-flow-shell.js", "canopyx.source/88-read-config.js", "canopyx.source/89-visible-mount.js", "canopyx.flow-entry.source/90-flow-boot.js" }
                .Select(name => Path.Combine(root, "CanopyX.Html", "Assets", name.Replace('/', Path.DirectorySeparatorChar))).ToArray();
        } else if (runtime == CanopyRuntime.Ui) {
            files = new[] { "canopyx.ui-entry.source/00-ui-entry.js", "canopyx.source/01-fill.js", "canopyx.source/01-trust.js", "canopyx.source/01-typed-number.js", "canopyx.source/02-design-tokens.js", "canopyx.source/03-page-pdf-fonts.js",
                "canopyx.source/82-parts.js", "canopyx.source/85-ui.js", "canopyx.ui-entry.source/90-ui-boot.js" }
                .Select(name => Path.Combine(root, "CanopyX.Html", "Assets", name.Replace('/', Path.DirectorySeparatorChar))).ToArray();
        } else if (runtime != CanopyRuntime.TreeGrid) {
            var extensions = runtime == CanopyRuntime.DataGrid || runtime == CanopyRuntime.ReportingGrid
                ? Directory.EnumerateFiles(Path.Combine(root, "CanopyX.Html", "Assets", "canopyx.grid.source"), "*.js").OrderBy(Path.GetFileName, StringComparer.Ordinal)
                : Enumerable.Empty<string>();
            files = files.Where(file => string.CompareOrdinal(Path.GetFileName(file), "90-") < 0)
                .Concat(extensions)
                .Concat(Directory.EnumerateFiles(Path.Combine(root, "CanopyX.Html", "Assets", "canopyx.interactive.source"), "*.js").OrderBy(Path.GetFileName, StringComparer.Ordinal))
                .Concat(runtime == CanopyRuntime.ReportingGrid
                    ? Directory.EnumerateFiles(Path.Combine(root, "CanopyX.Html", "Assets", "canopyx.reporting.source"), "*.js").OrderBy(Path.GetFileName, StringComparer.Ordinal)
                    : Enumerable.Empty<string>())
                .Concat(grid ? new[] { flowShell } : Enumerable.Empty<string>())
                .Concat(files.Where(file => string.CompareOrdinal(Path.GetFileName(file), "90-") >= 0)).ToArray();
        }
        // Entry points leave out every script one of their lazy parts owns (Build/parts.json lists it and not as shared).
        var owned = PartManifestFile.OwnedScripts(runtime switch {
            CanopyRuntime.DataGrid or CanopyRuntime.ReportingGrid => "grid",
            CanopyRuntime.Flow => "flow",
            CanopyRuntime.Ui => "ui",
            _ => "tree"
        });
        files = files.Where(file => !owned.Contains(Path.GetFullPath(file))).ToArray();
        // Tree-only core parts (the tree menus' labels) are defined again by the grid parts, so grid runtimes leave them out.
        var treeOnlyParts = System.Text.Json.JsonSerializer.Deserialize<string[]>(File.ReadAllText(Path.Combine(root, "Build", "tree-only-parts.json")))!;
        var treeOnlyPaths = treeOnlyParts.Select(part => Path.GetFullPath(Path.Combine(root, part))).ToHashSet(StringComparer.OrdinalIgnoreCase);
        if (grid) files = files.Where(file => !treeOnlyPaths.Contains(Path.GetFullPath(file))).ToArray();
        return files;
    }

    /// <summary>The asset assembly removes empty and comment lines, preserving the opening header.</summary>
    internal static string WithoutCommentLines(string content) {
        var kept = new List<string>();
        var inBlock = false;
        var header = content.StartsWith("/*", StringComparison.Ordinal);
        foreach (var line in content.Split('\n')) {
            var text = line.Trim();
            if (inBlock || text.StartsWith("/*", StringComparison.Ordinal)) {
                var end = text.IndexOf("*/", inBlock ? 0 : 2, StringComparison.Ordinal);
                Assert.True(end < 0 || end + 2 == text.Length, "Code shares a line with a comment: " + text);
                inBlock = end < 0;
                if (header) {
                    kept.Add(line);
                    header = inBlock;
                }

                continue;
            }

            if (text.Length == 0 || text.StartsWith("//", StringComparison.Ordinal)) {
                continue;
            }

            var opens = text.IndexOf("/*", StringComparison.Ordinal);
            Assert.False(text.Contains('`') || text.EndsWith('\\') || (opens > 0 && text.IndexOf("*/", opens, StringComparison.Ordinal) < 0),
                "A line the comment rule could misread: " + text);
            kept.Add(text);
        }

        return string.Join("\n", kept) + "\n";
    }

    private static string Normalize(string value) => value.Replace("\r\n", "\n").Replace("\r", "\n");

    private static string CompressStyleSpacing(string value) => string.Join("\n", value.Split('\n').Select(line => {
        var parts = Regex.Split(line, "(\"(?:\\\\.|[^\"\\\\])*\"|'(?:\\\\.|[^'\\\\])*')");
        for (var i = 0; i < parts.Length; i += 2) {
            var part = Regex.Replace(parts[i], @"\s*([{}])\s*", "$1");
            part = Regex.Replace(part, @"([;,])\s+", "$1");
            parts[i] = Regex.Replace(part, @"((?:^|[{;])-*[A-Za-z][\w-]*):\s+", "$1:");
        }
        return string.Concat(parts);
    }));

    internal static string CompressScriptSpacing(string value) {
        var output = new StringBuilder();
        var previous = "";
        var slash = false;
        foreach (var line in value.Split('\n')) {
            var parts = Regex.Split(line, "(\"(?:\\\\.|[^\"\\\\])*\"|'(?:\\\\.|[^'\\\\])*'|/.*)");
            for (var i = 0; i < parts.Length; i += 2) {
                parts[i] = Regex.Replace(parts[i], @"\s*([=(){},;\[\]<>!&|?:%*^])\s*", "$1");
                parts[i] = Regex.Replace(parts[i], @"(?<![+\-\s])\s+([+\-])\s+(?![+\-\s])", "$1");
                parts[i] = parts[i].Replace(";}", "}");
            }
            var compact = string.Concat(parts);
            if (output.Length > 0 && (slash || (!Regex.IsMatch(previous, @"[;,{(\[]$") && !Regex.IsMatch(compact, @"^[)}\]]")))) output.Append('\n');
            else if (output.Length > 0 && compact.StartsWith('}') && previous.EndsWith(';')) output.Length--;
            output.Append(compact);
            previous = compact;
            slash = parts.Any(part => part.StartsWith("/", StringComparison.Ordinal));
        }
        return output.ToString();
    }

    /// <summary>Decodes the browser representation independently and compares every pair to the canonical table.</summary>
    private static byte[] ExpandFoldingTable(string encoded) {
        using var expanded = new MemoryStream();
        using var writer = new BinaryWriter(expanded);
        var unit = 0;
        foreach (var record in encoded.Split(',')) {
            var fields = record.Split('.').Select(ParseBase36).ToArray();
            Assert.True(fields.Length is 2 or 4, "Invalid browser folding record.");
            var count = fields.Length == 4 ? fields[2] : 1;
            var step = fields.Length == 4 ? fields[3] : 0;
            Assert.True(fields[0] > 0 && (fields.Length == 2 || count >= 3 && step > 0), "Invalid browser folding record.");
            unit += fields[0];
            Assert.True(unit + (count - 1) * step <= ushort.MaxValue && unit + fields[1] >= 0 && unit + (count - 1) * step + fields[1] <= ushort.MaxValue);
            for (var index = 0; index < count; index++) {
                writer.Write((ushort)(unit + index * step)); writer.Write((ushort)(unit + index * step + fields[1]));
            }
            unit += (count - 1) * step;
        }
        return expanded.ToArray();
    }

    private static int ParseBase36(string text) {
        Assert.Matches("^-?[0-9a-z]+$", text);
        var value = 0;
        foreach (var digit in text.TrimStart('-')) value = checked(value * 36 + (digit <= '9' ? digit - '0' : digit - 'a' + 10));
        return text[0] == '-' ? -value : value;
    }
}
