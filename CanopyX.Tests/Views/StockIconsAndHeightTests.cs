using System.Text.Json.Nodes;
using CanopyX.Html;

namespace CanopyX.Tests.Views;

/// <summary>
/// The stock directory icons are valid outline icons a view can declare without displacing the host's own, and a tree's
/// fixed height sizes its fragment unless the fragment sets one.
/// </summary>
public sealed class StockIconsAndHeightTests {
    private static CanopyTreeView View(string? height = null) {
        var view = new CanopyTreeView("directory", "Directory") { Height = height };
        view.Columns.Add(new CanopyColumn("name", "Name"));
        view.Roots.Add(new CanopyNode("contoso", "contoso.com") { Icon = CanopyStockIcons.DomainKey });
        return view;
    }

    [Fact]
    public void StockIcons_AreDeclaredUnderTheirKeys_InTheRuntimeOutlineStyle_AndKeepTheHostsOwn() {
        var view = View();
        view.Icons[CanopyStockIcons.SiteKey] = "<svg viewBox=\"0 0 16 16\"><circle cx=\"8\" cy=\"8\" r=\"4\"/></svg>";
        CanopyStockIcons.AddTo(view.Icons);

        Assert.Equal(new[] { "domain", "link", "organizational-unit", "policy", "site" }, view.Icons.Keys.Select(key => key.Key).OrderBy(key => key, StringComparer.Ordinal));
        Assert.Equal("<svg viewBox=\"0 0 16 16\"><circle cx=\"8\" cy=\"8\" r=\"4\"/></svg>", view.Icons[CanopyStockIcons.SiteKey]);
        foreach (var markup in new[] { CanopyStockIcons.Domain, CanopyStockIcons.OrganizationalUnit, CanopyStockIcons.Site, CanopyStockIcons.Policy, CanopyStockIcons.Link }) {
            Assert.StartsWith("<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"", markup);
        }

        // The view validates: every node's icon is declared and every icon is SVG.
        var json = JsonNode.Parse(view.ToJson())!;
        Assert.Equal(CanopyStockIcons.Domain, (string?)json["icons"]!["domain"]);
    }

    [Theory]
    [InlineData("400px", null, false, "400px", true)]
    [InlineData(" 50VH ", null, false, "50VH", true)]
    [InlineData("400px", "70vh", false, "70vh", true)]
    [InlineData("400px", "auto", false, "auto", false)]
    [InlineData("400px", null, true, null, false)]
    [InlineData(null, "70vh", false, "70vh", false)]
    public void FixedHeight_DisablesRowFittingOnlyInAFixedHeightFragment(string? viewHeight, string? fragmentHeight, bool page, string? written, bool fixedHeight) {
        var view = View(viewHeight);
        CanopyStockIcons.AddTo(view.Icons);
        var options = new CanopyHtmlOptions { Height = fragmentHeight };
        var html = page ? view.ToHtml(options) : view.ToHtmlFragment(options);

        if (written == null) Assert.DoesNotContain("data-canopyx-host id=\"directory\" data-cx-height", html);
        else Assert.Contains("data-canopyx-host id=\"directory\" data-cx-height=\"" + written + "\"", html);
        if (fixedHeight) Assert.Contains(" data-cx-fixed-height>", html);
        else Assert.DoesNotContain(" data-cx-fixed-height>", html);
    }

    [Fact]
    public void FixedHeight_LeavesNestedDetailSizingToTheDetailHost() {
        var tree = View("400px");
        tree.Roots.Clear();
        var grid = new CanopyDataGridView("parent", "Parent") {
            Reporting = new CanopyGridReporting { Detail = new CanopyGridDetail { TreeView = tree } }
        };
        grid.Columns.Add(new CanopyColumn("name", "Name"));

        var detail = JsonNode.Parse(grid.ToJson())!["reporting"]!["detail"]!["view"]!;
        Assert.Null(detail["autoHeight"]);
    }

    [Theory]
    [InlineData("400px", false, "400px")]
    [InlineData(null, false, null)]
    [InlineData("400px", true, null)]
    public void ContentHeight_WithRowFittingDisabled_KeepsTheFixedOrDefaultHostHeight(string? viewHeight, bool page, string? height) {
        var view = View(viewHeight);
        view.AutoHeight = false;
        CanopyStockIcons.AddTo(view.Icons);
        var options = new CanopyHtmlOptions { Height = "auto", AssetMode = CanopyAssetMode.External };
        var html = page ? view.ToHtml(options) : view.ToHtmlFragment(options);

        if (height == null) Assert.DoesNotContain(" data-cx-height=", html);
        else Assert.Contains(" data-cx-height=\"" + height + "\"", html);
        Assert.Contains("\"autoHeight\":false", html);
    }

    [Theory]
    [InlineData("")]
    [InlineData("auto")]
    [InlineData(" AUTO ")]
    [InlineData("400p")]
    [InlineData("400px;color:red")]
    [InlineData("400px}")]
    public void FixedHeight_IsASingleCssLength(string height) {
        Assert.Throws<ArgumentException>(() => new CanopyTreeView("directory", "Directory") { Height = height });
    }
}
