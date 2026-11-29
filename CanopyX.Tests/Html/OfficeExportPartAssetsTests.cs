using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using CanopyX.Html;

namespace CanopyX.Tests.Html;

/// <summary>Offline document writers remain optional, inert payloads outside every entry point.</summary>
public sealed class OfficeExportPartAssetsTests {
    [Fact]
    public void OfficeWriters_AreSeparateInlineSafeAndKeepTheirLicense() {
        var core = CanopyHtmlAssets.GetPart("officeimo");
        var part = CanopyHtmlAssets.GetPart("office-export");
        Assert.Matches("^[a-f0-9]{16}$", part.Version);
        Assert.Contains("OfficeIMO.exportCanopy", part.Script);
        // The core is a part of its own, which the writers require; the CanopyX adapter takes its modules from it.
        Assert.Equal(new[] { "officeimo" }, part.Requires);
        Assert.Contains("@evotecit/officeimo/modules", core.Script);
        Assert.DoesNotContain("exportCanopy", core.Script);
        foreach (var script in new[] { core.Script, part.Script }) {
            Assert.Contains("Permission is hereby granted, free of charge", script);
            Assert.DoesNotContain("</script", script, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain('\r', script);
        }
        Assert.True(Gzip(core.Script) <= 108 * 1024, "The OfficeIMO core part is " + Gzip(core.Script) + " bytes gzip; the budget is 108 KiB.");
        Assert.True(Gzip(part.Script) <= 24 * 1024, "The Office writers part is " + Gzip(part.Script) + " bytes gzip; the budget is 24 KiB.");
        foreach (var runtime in new[] { CanopyRuntime.TreeGrid, CanopyRuntime.InteractiveTreeGrid, CanopyRuntime.DataGrid, CanopyRuntime.ReportingGrid }) {
            Assert.DoesNotContain("OfficeIMO.exportCanopy", ReadableAssets.Script(runtime));
            Assert.Contains(part.HashedScriptFileName, CanopyHtmlAssets.GetScript(runtime));
            Assert.Contains(core.HashedScriptFileName, CanopyHtmlAssets.GetScript(runtime));
        }
    }

    [Fact]
    public void OfficeCore_NamesTheUnmodifiedLibraryAndTheWritersCheckThePageForIt() {
        var core = CanopyHtmlAssets.GetPart("officeimo");
        var source = File.ReadAllBytes(Path.Combine(RepositoryPaths.Root, "ThirdParty", "OfficeIMO", "officeimo.min.js"));
        Assert.Equal(Convert.ToHexString(SHA256.HashData(source)).ToLowerInvariant(), core.LibrarySha256);
        Assert.Contains(Encoding.UTF8.GetString(source), core.Script);
        Assert.All(CanopyHtmlAssets.Parts.Where(part => part.Name != "officeimo"), part => Assert.Null(part.LibrarySha256));
        // The writers skip the core part when the page's OfficeIMO module cache holds every core module the adapter takes.
        var adapter = File.ReadAllText(Path.Combine(RepositoryPaths.Root, "ThirdParty", "OfficeIMO", "officeimo-canopyx-adapter.min.js"));
        var own = Regex.Matches(adapter, @"\.get\(""(?<key>[a-f0-9]{64})""\)\?\?").Select(match => match.Groups["key"].Value).ToHashSet();
        var taken = Regex.Matches(adapter, @"""(?<key>[a-f0-9]{64})""").Select(match => match.Groups["key"].Value).Where(key => !own.Contains(key)).Distinct().ToList();
        Assert.NotEmpty(taken);
        var script = CanopyHtmlAssets.GetPart("office-export").Script;
        var present = script.Substring(script.IndexOf("present:{\"officeimo\"", StringComparison.Ordinal));
        present = present.Substring(0, present.IndexOf('}') + 1);
        Assert.All(taken, key => Assert.Contains(key, present));
        Assert.All(own, key => Assert.DoesNotContain(key, present));
    }

    [Fact]
    public void Documents_LeaveOutALibraryThePageProvides() {
        var core = CanopyHtmlAssets.GetPart("officeimo");
        var document = new CanopyHtmlDocument();
        Assert.True(document.ProvideLibrary(core));
        var grid = new CanopyDataGridView("costs", "Costs") { ExportFormats = CanopyExportFormats.Office() };
        grid.Columns.Add(new CanopyColumn("name", "Resource"));
        var fragment = grid.ToHtmlFragment(new CanopyHtmlOptions { Document = document });
        Assert.Contains("<script data-canopyx-part=\"office-export\"", fragment);
        Assert.DoesNotContain("data-canopyx-part=\"officeimo\"", fragment);
        Assert.DoesNotContain("officeimo@" + core.Version, document.EmbeddedParts);
        Assert.False(document.ProvideLibrary(core));

        // Each standalone page has its own embedded writers and can load the host's core in its head.
        const string script = "<script src=\"officeimo.min.js\"></script>";
        var options = new CanopyHtmlOptions { Document = document, HeadHtml = script };
        var tree = new CanopyTreeView("outline", "Outline") { ExportFormats = CanopyExportFormats.Office() };
        tree.Columns.Add(new CanopyColumn("name", "Resource"));
        foreach (var page in new[] { grid.ToHtml(options), tree.ToHtml(options) }) {
            Assert.Contains(script, page);
            Assert.Contains("<script data-canopyx-part=\"office-export\"", page);
            Assert.DoesNotContain("data-canopyx-part=\"officeimo\"", page);
        }
        // A document that already carries the part keeps serving the page with it.
        var embedded = new CanopyHtmlDocument();
        Assert.Contains("<script data-canopyx-part=\"officeimo\"", grid.ToHtmlFragment(new CanopyHtmlOptions { Document = embedded }));
        Assert.False(embedded.ProvideLibrary(core));
        Assert.Throws<ArgumentException>(() => document.ProvideLibrary(CanopyHtmlAssets.GetPart("office-export")));
        Assert.Throws<ArgumentNullException>(() => document.ProvideLibrary(null!));
    }

    [Fact]
    public void CsvWriter_IsASeparateSmallPartBesideEveryRuntime() {
        var part = CanopyHtmlAssets.GetPart("csv-export");
        Assert.Contains("OfficeIMO.csv.writeCsv", part.Script);
        Assert.Contains("Permission is hereby granted, free of charge", part.Script);
        Assert.DoesNotContain("</script", part.Script, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("exportCanopy", part.Script);
        Assert.True(Gzip(part.Script) <= 13 * 1024, "The CSV writer part is " + Gzip(part.Script) + " bytes gzip; the budget is 13 KiB.");
        foreach (var runtime in new[] { CanopyRuntime.TreeGrid, CanopyRuntime.InteractiveTreeGrid, CanopyRuntime.DataGrid, CanopyRuntime.ReportingGrid }) {
            Assert.DoesNotContain("OfficeIMO.csv", ReadableAssets.Script(runtime));
            Assert.Contains(part.HashedScriptFileName, CanopyHtmlAssets.GetScript(runtime));
        }
    }

    [Fact]
    public void VendoredBundles_MatchTheirRecordedHashes() {
        var folder = Path.Combine(RepositoryPaths.Root, "ThirdParty", "OfficeIMO");
        var recorded = Regex.Matches(File.ReadAllText(Path.Combine(folder, "README.md")), @"^\| `(?<file>[^`]+\.js)` \| `(?<hash>[a-f0-9]{64})` \|\r?$", RegexOptions.Multiline)
            .ToDictionary(match => match.Groups["file"].Value, match => match.Groups["hash"].Value);
        Assert.Equal(Directory.GetFiles(folder, "*.js").Select(Path.GetFileName).OrderBy(name => name, StringComparer.Ordinal), recorded.Keys.OrderBy(name => name, StringComparer.Ordinal));
        foreach (var (file, hash) in recorded) {
            using var stream = File.OpenRead(Path.Combine(folder, file));
            Assert.True(hash == Convert.ToHexString(SHA256.HashData(stream)).ToLowerInvariant(), file + " differs from the bundle recorded in ThirdParty/OfficeIMO/README.md.");
        }
    }

    [Fact]
    public void SingleFilePages_CarryOfficePayloadOnlyAfterOptIn() {
        var grid = new CanopyDataGridView("costs", "Costs"); grid.Columns.Add(new CanopyColumn("name", "Resource"));
        Assert.DoesNotContain("data-canopyx-part=\"office-export\"", grid.ToHtmlFragment());
        grid.ExportFormats = CanopyExportFormats.Office();
        Assert.Contains("<script data-canopyx-part=\"office-export\"", grid.ToHtmlFragment());
        Assert.Contains("<script data-canopyx-part=\"officeimo\"", grid.ToHtmlFragment());
        Assert.DoesNotContain("data-canopyx-part=\"office-export\"", grid.ToHtmlFragment(new CanopyHtmlOptions { AssetMode = CanopyAssetMode.External }));
        var tree = new CanopyTreeView("outline", "Outline"); tree.Columns.Add(new CanopyColumn("name", "Resource"));
        Assert.DoesNotContain("data-canopyx-part=\"office-export\"", tree.ToHtmlFragment());
        tree.ExportFormats = CanopyExportFormats.Office();
        Assert.Contains("<script data-canopyx-part=\"office-export\"", tree.ToHtmlFragment());
    }

    private static long Gzip(string script) {
        using var output = new MemoryStream();
        using (var gzip = new GZipStream(output, CompressionLevel.SmallestSize, true)) {
            var bytes = Encoding.UTF8.GetBytes(script); gzip.Write(bytes, 0, bytes.Length);
        }
        return output.Length;
    }
}
