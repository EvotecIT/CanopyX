using System.Net;
using System.Text.RegularExpressions;
using CanopyX.Html;
using CanopyX.Tests.Protocol;

namespace CanopyX.Tests.Html;

/// <summary>
/// The runtime mounts any element marked data-canopyx-host that carries the view document in a JSON configuration
/// script. Hosts such as the HtmlForgeX bridge depend on that fragment shape and on pages loading their assets.
/// </summary>
public sealed class HtmlWriterTests {
    [Theory]
    [InlineData(null)]
    [InlineData("records")]
    [InlineData("record\"<&")]
    public void HostId_AddressesTheFragmentAndPageAndEscapesAttributeText(string? hostId) {
        var tree = SampleDocuments.FullView();
        var grid = new CanopyDataGridView("records", "Records");
        grid.Columns.Add(new CanopyColumn("name", "Name"));
        var options = new CanopyHtmlOptions { HostId = hostId, AssetMode = CanopyAssetMode.External };
        foreach (var (id, fragment, page) in new[] {
            (tree.Id, tree.ToHtmlFragment(options), tree.ToHtml(options)),
            (grid.Id, grid.ToHtmlFragment(options), grid.ToHtml(options)) }) {
            var expected = " id=\"" + WebUtility.HtmlEncode(hostId ?? id) + "\"";
            Assert.Contains(expected, fragment);
            Assert.Contains(expected, page);
            Assert.Single(Regex.Matches(fragment, " id="));
        }
    }

    [Fact]
    public void Chrome_EmbeddedMarksTheFragmentHostAndStandaloneWritesNothing() {
        var view = SampleDocuments.FullView();

        Assert.StartsWith("<div class=\"cx-host\" data-canopyx-host id=\"" + view.Id + "\" data-cx-chrome=\"embedded\">", view.ToHtmlFragment(new CanopyHtmlOptions { Chrome = CanopyChrome.Embedded }));
        Assert.DoesNotContain("data-cx-chrome", view.ToHtmlFragment());
        // A page fills the window, so it keeps its own frame whatever the option says.
        Assert.DoesNotContain("data-cx-chrome", view.ToHtml(new CanopyHtmlOptions { AssetMode = CanopyAssetMode.External, Chrome = CanopyChrome.Embedded }));
        Assert.Throws<ArgumentOutOfRangeException>(() => new CanopyHtmlOptions { Chrome = (CanopyChrome)2 });
    }

    [Fact]
    public void ToHtmlFragment_CarriesTheViewDocumentWithoutAssets() {
        var view = SampleDocuments.FullView();

        var html = view.ToHtmlFragment(new CanopyHtmlOptions { Theme = ThemeMode.Dark, Height = "70vh" });

        Assert.StartsWith("<div class=\"cx-host\" data-canopyx-host data-cx-theme=\"dark\" id=\"" + view.Id + "\" data-cx-height=\"70vh\">", html);
        Assert.Equal(view.ToJson(), ConfigOf(html));
        // Without a nonce the height has no rule: the runtime applies it. The only style elements are the parts' own.
        Assert.DoesNotContain("--cx-height-rule", html);
        // FullView has deep links but no context actions, drag/drop or editable columns: the configuration and the scripts of
        // the overlays, tree view, tree tools, export, CSV export and links parts make seven script elements; overlays and tree tools
        // also carry a stylesheet each.
        Assert.Equal(new[] { "ui-overlays", "tree-view", "tree-tools", "export", "csv-export", "links" }, CanopyHtmlAssets.GetRequiredParts(view).Select(part => part.Name));
        Assert.Equal(7, Regex.Matches(html, "<script").Count);
        Assert.Equal(2, Regex.Matches(html, "<style").Count);
        Assert.EndsWith(CanopyHtmlAssets.GetPart("ui-overlays").Markup + CanopyHtmlAssets.GetPart("tree-view").Markup + CanopyHtmlAssets.TreeToolsMarkup + CanopyHtmlAssets.ExportMarkup + CanopyHtmlAssets.GetPart("csv-export").Markup + CanopyHtmlAssets.GetPart("links").Markup, html);
        Assert.DoesNotContain(CanopyHtmlAssets.TreeToolsMarkup, view.ToHtmlFragment(new CanopyHtmlOptions { AssetMode = CanopyAssetMode.External }));
    }

    [Fact]
    public void HiddenFilterIds_HideTheSwitchesOnThePage_WithoutChangingTheView() {
        var view = new CanopyTreeView("v", "Files");
        view.Columns.Add(new CanopyColumn("name", "Name"));
        view.Filters.Add(new CanopyFilter("week", "Changed this week", "changed-7d"));
        view.Filters.Add(new CanopyFilter("month", "Changed this month", "changed-30d"));
        var options = new CanopyHtmlOptions();
        options.HiddenFilterIds.Add("week");

        var fragment = System.Text.Json.Nodes.JsonNode.Parse(ConfigOf(view.ToHtmlFragment(options)))!["filters"]!.AsArray();
        var page = System.Text.Json.Nodes.JsonNode.Parse(ConfigOf(view.ToHtml(options)))!["filters"]!.AsArray();

        foreach (var filters in new[] { fragment, page }) {
            Assert.True(filters[0]!["hidden"]!.GetValue<bool>());
            Assert.Null(filters[1]!["hidden"]);
        }

        // The view itself is untouched, so another page can be written from it at the same time with its switches.
        Assert.False(view.Filters[0].Hidden);
        Assert.Null(System.Text.Json.Nodes.JsonNode.Parse(view.ToJson())!["filters"]![0]!["hidden"]);
        ProtocolSchema.AssertValid(view.ToJson(options.HiddenFilterIds), "view with a filter hidden by the page");
        options.HiddenFilterIds.Add("year");
        Assert.Contains("no filter 'year'", Assert.Throws<InvalidOperationException>(() => view.ToHtmlFragment(options)).Message);
        // A bundle fails before its data is written.
        var directory = Path.Combine(Path.GetTempPath(), "canopyx-hidden-" + Guid.NewGuid().ToString("N"));
        Assert.Throws<InvalidOperationException>(() => view.SaveBundle(directory, options));
        Assert.False(Directory.Exists(directory));
    }

    [Fact]
    public void ToHtmlFragment_WithoutAutoMount_IsMarkedForTheHostToMount() {
        var view = SampleDocuments.FullView();

        Assert.DoesNotContain("data-cx-mount", view.ToHtmlFragment());
        Assert.StartsWith("<div class=\"cx-host\" data-canopyx-host id=\"" + view.Id + "\" data-cx-mount=\"manual\">", view.ToHtmlFragment(new CanopyHtmlOptions { AutoMount = false }));
        Assert.Contains(" data-cx-mount=\"manual\"", view.ToHtml(new CanopyHtmlOptions { AutoMount = false, AssetMode = CanopyAssetMode.External }));
    }

    [Fact]
    public void ToHtml_InlineAssets_IsSelfContained() {
        var view = new CanopyTreeView("v", "Files & <folders>");
        view.Columns.Add(new CanopyColumn("name", "Name"));

        var html = view.ToHtml(new CanopyHtmlOptions { Language = "pl" });

        Assert.Contains("<html lang=\"pl\">", html);
        Assert.Contains("<title>Files &amp; &lt;folders&gt;</title>", html);
        Assert.Contains(CanopyHtmlAssets.Style, html);
        Assert.Contains(CanopyHtmlAssets.Script, html);
        Assert.Equal(view.ToJson(), ConfigOf(html));
        Assert.DoesNotMatch(@"\{\{(lang|colorScheme|title|head|body)\}\}", html);
    }

    [Fact]
    public void ToHtml_ExternalAssets_ReferencesTheAssetFiles() {
        var view = new CanopyTreeView("v", "Files");
        view.Columns.Add(new CanopyColumn("name", "Name"));

        var html = view.ToHtml(new CanopyHtmlOptions { AssetMode = CanopyAssetMode.External, AssetBaseUrl = "../shared" });

        Assert.Contains("<link rel=\"stylesheet\" href=\"../shared/" + CanopyHtmlAssets.HashedStyleFileName + "\">", html);
        Assert.Contains("<script src=\"../shared/" + CanopyHtmlAssets.HashedScriptFileName + "\" defer></script>", html);
        Assert.DoesNotContain(CanopyHtmlAssets.Script, html);
    }

    [Theory]
    [InlineData("600px;background:red")]
    [InlineData("1px\" onload=\"x")]
    public void ToHtmlFragment_HeightThatIsNotALength_Throws(string height) {
        var view = new CanopyTreeView("v", "Files");
        view.Columns.Add(new CanopyColumn("name", "Name"));

        Assert.Throws<ArgumentException>(() => view.ToHtmlFragment(new CanopyHtmlOptions { Height = height }));
    }

    private static string ConfigOf(string html) {
        var match = Regex.Match(html, "<script type=\"application/json\" class=\"cx-config\">(.*?)</script>", RegexOptions.Singleline);
        Assert.True(match.Success, "The fragment has no configuration script.");
        return match.Groups[1].Value;
    }
}
