using System.Text.RegularExpressions;
using CanopyX.Html;

namespace CanopyX.Tests.Html;

/// <summary>Every entry point names its build and the entry points it takes over on a page (docs/architecture.md#upgrading-the-entry-point).</summary>
public sealed class EntryUpgradeAssetsTests {
    private static readonly Regex Entry = new("build:\"(?<build>[0-9a-f]{16})\",kind:\"(?<kind>[a-z]+)\",covers:\\[(?<covers>[^\\]]*)\\]", RegexOptions.CultureInvariant);

    [Theory]
    [InlineData(CanopyRuntime.Ui, "ui", "")]
    [InlineData(CanopyRuntime.Flow, "flow", "ui")]
    [InlineData(CanopyRuntime.TreeGrid, "tree", "ui")]
    [InlineData(CanopyRuntime.InteractiveTreeGrid, "interactive", "ui tree")]
    [InlineData(CanopyRuntime.DataGrid, "grid", "ui tree interactive")]
    [InlineData(CanopyRuntime.ReportingGrid, "reporting", "ui tree interactive grid")]
    public void EntryPoints_NameOneBuildAndTheEntryPointsTheyContain(CanopyRuntime runtime, string kind, string covers) {
        var expected = Read(CanopyHtmlAssets.GetScript(CanopyRuntime.Ui)).Build;
        var entry = Read(CanopyHtmlAssets.GetScript(runtime));
        Assert.Equal(expected, entry.Build);
        Assert.Equal(kind, entry.Kind);
        Assert.Equal(covers, entry.Covers);
    }

    [Fact]
    public void Modules_NameTheBuildOfTheirClassicScripts() {
        var assets = Path.Combine(RepositoryPaths.Root, "CanopyX.Html", "Assets");
        var build = Read(CanopyHtmlAssets.GetScript(CanopyRuntime.Ui)).Build;
        foreach (var (file, kind) in new[] { ("canopyx-ui-module.mjs", "ui"), ("canopyx-flow-module.mjs", "flow"), ("canopyx-module.mjs", "interactive"),
                     ("canopyx-grid-module.mjs", "grid"), ("canopyx-reporting-module.mjs", "reporting") }) {
            var entry = Read(File.ReadAllText(Path.Combine(assets, file)));
            Assert.Equal((build, kind), (entry.Build, entry.Kind));
        }
    }

    private static (string Build, string Kind, string Covers) Read(string script) {
        var matches = Entry.Matches(script);
        Assert.Single(matches);
        var match = matches[0];
        return (match.Groups["build"].Value, match.Groups["kind"].Value, match.Groups["covers"].Value.Replace("\"", "").Replace(',', ' '));
    }
}
