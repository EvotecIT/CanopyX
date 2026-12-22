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
        if (runtime != CanopyRuntime.Ui) names.Add("canopyx.source/controls.css");
        if (runtime != CanopyRuntime.Flow && runtime != CanopyRuntime.Ui) names.Add("canopyx.source/canopyx.css");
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
        SharedTokenAssets.AssertRuntimeBudget(CanopyRuntime.TreeGrid, 61_470);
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
        SharedTokenAssets.AssertRuntimeBudget(CanopyRuntime.InteractiveTreeGrid, 68_370);
    }

    [Fact]
    public void GridAssets_StayWithinTheirCompressedBudget() {
        // Drawer copy and facet response validation are lazy. Those moves and entry-point minification reduce the raw script.
        // Frozen initial rows and host retries that preserve matching code bring it to 410,171 bytes raw and
        // the gzip component measure to 139,290 bytes.
        // Synchronous shared dataset handles and reader registration bring the measured component size to 139,419 gzip
        // bytes. Transactions and removal still load through the lazy datasets part. Toolbar panels that open in place before
        // the next frame bring it to 139,499 bytes. Fitting that cuts text, wraps long text and hides normal columns before
        // scrolling, and short lists shown whole, bring it to 139,877 bytes, and the raw script to 412,073 bytes. The tree
        // runtime's node data part, the wait for it, counting filter switches again once node data is read and waiting for it
        // before a search bring it to 140,325 bytes and the raw script to 413,513 bytes. Markdown export and the command
        // palette's label names bring it to 140,420 bytes.
        // The record drawer's resize option brings it to 140,483 bytes.
        // Host selection actions, which resolve the selected rows and never run once cancelled, bring it to 141,200 bytes
        // and the raw script to 416,009 bytes. Estimating unmeasured auto-height rows from the measured ones brings it to
        // 141,289 bytes and the raw script to 416,360 bytes; dropping that estimate on new widths or results and keeping the
        // anchor inside a row that measures shorter brings it to 141,313 bytes and the raw script to 416,448 bytes. The
        // flow-file part's entry brings it to 141,405 bytes and the raw script to 416,651 bytes.
        // Scoped views keep their popover and count logic in the presets part. The grid retains the query and state hooks.
        // The calculation startup and scoped selection hooks bring the raw script to 420,553 bytes.
        // Supplied row order and phone records without empty context fields bring the raw script to 420,968 bytes
        // and the gzip component measure to 142,744 bytes.
        // Fitting the loading and empty states before they paint brings the raw script to 421,466 bytes and the measure to 142,918 bytes.
        // Views built while the page prints, which read its printing state, bring the raw script to 421,987 bytes.
        // The print copy flat grids draw for the browser's own Print brings the raw script to 427,200 bytes.
        // Failure states that name a missed deadline, data changed under a page or an unreachable source, with a reload of the
        // current data, bring the raw script to 429,084 bytes.
        // Edge fades on grids that scroll sideways without a pinned column bring the raw script to 429,361 bytes.
        // Keeping Reload after changed data through later failures, also for cursor grids, brings it to 429,691 bytes.
        // Edge fades by inline side, so a right-to-left grid fades the side with more columns, bring it to 429,801 bytes.
        // A sorted header's name and its fixed-sort note in the grid's language bring it to 429,933 bytes.
        // Date column formats and the height of up to 50 rows for a host with height: auto bring it to 431,105 bytes.
        // A first printout that keeps a grid whose cell formats have not arrived, and the page-wide printing state, bring it to 431,322 bytes.
        // A print copy that keeps the cap and rows its host asked for brings it to 431,455 bytes.
        // Text cut in the middle brings it to about 431,800 bytes; the measuring loads with the cell formats part.
        // Fixed-width columns that grow to fit their header bring it to 431,864 bytes.
        // Views built one per task, long values that wrap after a separator and empty results that keep the columns bring it to 433,081 bytes.
        // Reading and inflating row data at once for the print copy, before the browser prints, brings it to 436,831 bytes.
        // Printed group headings, value labels in the filter line and headers that follow the page bring it to 438,783 bytes.
        // Reloading a result that shrank and right-to-left column groups, ranges and grouping bring it to 439,635 bytes.
        // The rules of compact row data, which moved here from the data part so the print copy checks rows the same way, and dropping a refused copy add about 1,820 bytes.
        // Reading the pages of a search hit's path at once from a remote source, and reloading rows whose revision is gone, bring it to about 442,500 bytes.
        // Joined tooltips, monospace pills and the noun in the pager's range add about 400 characters.
        Assert.InRange(Encoding.UTF8.GetByteCount(CanopyHtmlAssets.GetScript(CanopyRuntime.DataGrid)), 1, 443_150);
        // The part loader searches the document once per part per task (shared by every entry point).
        // The print copy, its stylesheet and its entry point bring the measure to 145,262 bytes.
        // Failure states that name their cause bring it to 145,972 bytes.
        // Edge fades on grids that scroll sideways without a pinned column bring it to 146,166 bytes.
        // Keeping Reload after changed data through later failures and an opaque edge-fade mask bring it to 146,303 bytes.
        // Edge fades by inline side for right-to-left grids bring it to 146,354 bytes.
        // Sort directions and the fixed-sort note in the grid's language bring it to 146,389 bytes.
        // Date column formats and the height of up to 50 rows for a host with height: auto add about 300 bytes.
        // A print copy that keeps the cap and rows its host asked for brings it to 146,860 bytes.
        // The styles and the hooks of text cut in the middle bring it to about 147,203 bytes.
        // Views built one per task, wrapping long values, phone targets and focus rings drawn inside clipped boxes bring it to 147,781 bytes.
        // Reading and inflating row data at once for the print copy adds about 1,800 bytes.
        // Printed group headings, value labels in the filter line and headers that follow the page bring it to 150,427 bytes.
        // Reloading a result that shrank and right-to-left column groups, ranges and grouping bring it to 150,721 bytes.
        // Checking a document before its print copy is drawn, with the rules of compact row data from the data part, adds about 620 bytes.
        // Values that keep their order on right-to-left pages, also in print, and alignment in headers and on phones bring it to about 151,660 bytes.
        // Reading the pages of a search hit's path at once from a remote source, and reloading rows whose revision is gone, add about 350 bytes.
        // Joined tooltips, monospace pills, striped pinned cells and the noun in the pager's range add about 250 bytes.
        SharedTokenAssets.AssertRuntimeBudget(CanopyRuntime.DataGrid, 152_380);
    }

    [Fact]
    public void ReportingAssets_StayWithinTheirSeparateCompressedBudget() {
        // The export part now formats semantic records for the grid and reporting entries. Toolbar panels that open in place
        // before the next frame bring the measure to 162,598 bytes. The grid's fitting order (cut text, wrapped text, hidden
        // normal columns, short lists shown whole) brings it to 163,018 bytes. The tree runtime's node data part, counting
        // filter switches again once node data is read and a search that waits for node data bring it to 163,410 bytes.
        // Markdown export and the command palette's label names bring it to 163,522 bytes. Host selection actions bring it
        // to 164,350 bytes. Estimating unmeasured auto-height rows from the measured ones brings it to 164,439 bytes, and
        // keeping that estimate right across new widths, results and empty grids to 164,481 bytes. The flow-file part's
        // entry brings it to 164,543 bytes.
        // Relative date and negative predicates, including the accepted query clock, bring the component to 165,186 gzip bytes.
        // Applying scopes to facets, saved selections and the accepted query lifecycle brings the component to 165,896 bytes.
        // Supplied row order, which grouping follows too, brings it to 166,019 bytes.
        // Fitting the loading and empty states before they paint brings it to 166,204 bytes.
        // The part loader searches the document once per part per task (shared by every entry point).
        // Views built while the page prints, which read its printing state, bring it to 166,429 bytes.
        // The print copy flat grids draw for the browser's own Print brings it to 168,475 bytes.
        // Failure states that name their cause bring it to 169,179 bytes.
        // Edge fades on grids that scroll sideways without a pinned column bring it to 169,394 bytes.
        // Keeping Reload after changed data through later failures and an opaque edge-fade mask bring it to 169,538 bytes.
        // Edge fades by inline side for right-to-left grids bring it to 169,589 bytes.
        // Sort directions and the fixed-sort note in the grid's language bring it to 169,631 bytes.
        // Date column formats and the height of up to 50 rows for a host with height: auto bring it to 169,983 bytes.
        // A print copy that keeps the cap and rows its host asked for brings it to 170,101 bytes.
        // The styles and the hooks of text cut in the middle bring it to 170,423 bytes.
        // Views built one per task, wrapping long values, phone targets and focus rings drawn inside clipped boxes bring it to 170,960 bytes.
        // Reading and inflating row data at once for the print copy brings it to 172,759 bytes.
        // Printed group headings, value labels in the filter line and headers that follow the page bring it to 173,635 bytes.
        // Reloading a result that shrank and right-to-left column groups, ranges and grouping bring it to 173,943 bytes.
        // Checking a document before its print copy is drawn, with the rules of compact row data from the data part, adds about 620 bytes.
        // Values that keep their order on right-to-left pages, also in print and in summaries, bring it to about 174,850 bytes.
        // Reading the pages of a search hit's path at once from a remote source, and reloading rows whose revision is gone, add about 400 bytes.
        // Joined tooltips, monospace pills, striped pinned cells and the noun in the pager's range add about 250 bytes.
        SharedTokenAssets.AssertRuntimeBudget(CanopyRuntime.ReportingGrid, 175_740);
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
            Assert.Equal(54, Directory.GetFiles(directory).Length);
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
            files = new[] { "canopyx.flow-entry.source/00-flow-entry.js", "canopyx.source/01-fill.js", "canopyx.source/01-number-format.js", "canopyx.source/01-trust.js", "canopyx.source/02-design-tokens.js", "canopyx.source/03-page-pdf-fonts.js",
                "canopyx.source/05-patterns.js", "canopyx.source/05-search-folding.js", "canopyx.grid.source/00-grid-pure.js", "canopyx.source/82-parts.js", "canopyx.source/85-ui.js",
                "canopyx.flow-entry.source/50-flow-shell.js", "canopyx.source/88-read-config.js", "canopyx.source/89-visible-mount.js", "canopyx.flow-entry.source/90-flow-boot.js" }
                .Select(name => Path.Combine(root, "CanopyX.Html", "Assets", name.Replace('/', Path.DirectorySeparatorChar))).ToArray();
        } else if (runtime == CanopyRuntime.Ui) {
            files = new[] { "canopyx.ui-entry.source/00-ui-entry.js", "canopyx.source/01-fill.js", "canopyx.source/01-trust.js", "canopyx.source/02-design-tokens.js", "canopyx.source/03-page-pdf-fonts.js",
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
        // Entry points leave out every script a lazy part owns (Build/parts.json lists it and not as shared).
        var owned = PartManifestFile.OwnedScripts();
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
