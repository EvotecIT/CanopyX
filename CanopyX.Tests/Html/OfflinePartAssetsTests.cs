using System.Security.Cryptography;
using System.Text;
using CanopyX.Html;

namespace CanopyX.Tests.Html;

public sealed class OfflinePartAssetsTests {
    [Fact]
    public void PageRequiresALoaderPromiseBeforeOmittingNamedPartsAndKeepsOtherDependencies() {
        var view = new CanopyDataGridView("assets", "Assets") {
            Columns = { new CanopyColumn("name", "Name") },
            ExportFormats = { "xlsx" }
        };
        var options = new CanopyHtmlOptions { HostLoadedParts = { "officeimo", "office-export", "ui-picker" }, UiComponents = { "tabs" } };

        Assert.Contains("data-canopyx-part=\"officeimo\"", view.ToHtml());
        Assert.Contains("require a part loader", Assert.Throws<InvalidOperationException>(() => view.ToHtml(options)).Message);

        options.HasPartLoader = true;
        var page = view.ToHtml(options);
        foreach (var name in new[] { "officeimo", "office-export", "ui-picker", "ui-signature" })
            Assert.DoesNotContain("data-canopyx-part=\"" + name + "\"", page);
        foreach (var name in new[] { "export", "filter-editor", "ui-tabs", "ui-navigation", "ui-menu", "ui-overlays" })
            Assert.Contains("data-canopyx-part=\"" + name + "\"", page);
        options.HostLoadedParts.Add("misspelled");
        Assert.Throws<ArgumentException>(() => view.ToHtml(options));
    }

    [Fact]
    public void AddressDatasetFragmentRequiresALoaderPromiseBeforeOmittingItsReader() {
        var dataset = CanopyDataset.FromUrl("orders", "data/orders.json");
        dataset.Columns.Add(new CanopyColumn("name", "Name"));
        var options = new CanopyHtmlOptions { HostLoadedParts = { "url-rows" } };

        Assert.Contains("data-canopyx-part=\"url-rows\"", dataset.ToHtmlFragment());
        Assert.Contains("require a part loader", Assert.Throws<InvalidOperationException>(() => dataset.ToHtmlFragment(options)).Message);
        options.HasPartLoader = true;
        Assert.DoesNotContain("data-canopyx-part=\"url-rows\"", dataset.ToHtmlFragment(options));
    }

    [Fact]
    public void UiKindsSelectTheirPartsAndTransitiveRequirementsOnce() {
        var parts = CanopyHtmlAssets.GetRequiredUiParts(new[] { "tabs", "drawer", "tooltip", "menu", "tabs" });
        Assert.Equal(new[] { "ui-overlays", "ui-menu", "ui-picker", "ui-navigation", "ui-tabs" }, parts.Select(part => part.Name));
        Assert.Throws<ArgumentException>(() => CanopyHtmlAssets.GetRequiredUiParts(new[] { "unknown" }));
    }

    [Theory]
    [InlineData("record-panel")]
    [InlineData("officeimo")]
    [InlineData("office-export")]
    public void CspSourcesHashTheExactPartText(string name) {
        var part = CanopyHtmlAssets.GetPart(name);
        Assert.Equal(HashSource(part.Script), part.ScriptSha256);
        Assert.Equal(part.Style == null ? null : HashSource(part.Style), part.StyleSha256);
    }

    private static string HashSource(string asset) =>
        "sha256-" + Convert.ToBase64String(SHA256.HashData(Encoding.UTF8.GetBytes(asset)));
}
