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
        var options = new CanopyHtmlOptions { HostLoadedParts = { "officeimo", "office-export", "ui-picker" }, UiComponents = { CanopyUiKind.Tabs } };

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
        var parts = CanopyHtmlAssets.GetRequiredUiParts(new[] { CanopyUiKind.Tabs, CanopyUiKind.Drawer, CanopyUiKind.Tooltip, CanopyUiKind.Menu, CanopyUiKind.Tabs });
        Assert.Equal(new[] { "ui-overlays", "ui-menu", "ui-picker", "ui-navigation", "ui-tabs" }, parts.Select(part => part.Name));
        Assert.Throws<ArgumentException>(() => CanopyHtmlAssets.GetRequiredUiParts(new[] { (CanopyUiKind)int.MaxValue }));
    }

    [Theory]
    [InlineData(CanopyUiKind.Tabs, "ui-tabs")]
    [InlineData(CanopyUiKind.Accordion, "ui-accordion")]
    [InlineData(CanopyUiKind.Stepper, "ui-stepper")]
    [InlineData(CanopyUiKind.Menu, "ui-menu")]
    [InlineData(CanopyUiKind.Dialog, "ui-overlays")]
    [InlineData(CanopyUiKind.Drawer, "ui-overlays")]
    [InlineData(CanopyUiKind.Popover, "ui-overlays")]
    [InlineData(CanopyUiKind.Tooltip, "ui-overlays")]
    [InlineData(CanopyUiKind.Toasts, "ui-toasts")]
    [InlineData(CanopyUiKind.Select, "ui-select")]
    [InlineData(CanopyUiKind.Carousel, "ui-carousel")]
    [InlineData(CanopyUiKind.Gallery, "ui-lightbox")]
    [InlineData(CanopyUiKind.MaskedInput, "ui-mask")]
    [InlineData(CanopyUiKind.Rating, "ui-rating")]
    [InlineData(CanopyUiKind.Signature, "ui-signature")]
    [InlineData(CanopyUiKind.Palette, "ui-palette")]
    public void UiKindSelectsItsOwningPartAndOnlyItsDependencies(CanopyUiKind kind, string name) {
        var parts = CanopyHtmlAssets.GetRequiredUiParts(new[] { kind });
        var owner = CanopyHtmlAssets.GetPart(name);
        Assert.Contains(owner, parts);
        foreach (var part in parts) {
            Assert.All(part.Requires, required => Assert.Contains(CanopyHtmlAssets.GetPart(required), parts));
            if (part != owner) Assert.Contains(parts, dependent => dependent.Requires.Contains(part.Name));
        }
    }

    [Fact]
    public void PageCarriesUiDeclaredForHostScriptsAndDeferredFragments() {
        var grid = new CanopyDataGridView("inventory", "Inventory") {
            Columns = { new CanopyColumn("name", "Name") },
            ExportFormats = { "xlsx", "pdf" }
        };
        const string hostScript = "<script>CanopyX.contextMenu('#target', [{ id: 'copy', label: 'Copy' }]);</script>";
        var page = grid.ToHtml(new CanopyHtmlOptions {
            HeadHtml = hostScript,
            UiComponents = { CanopyUiKind.Menu, CanopyUiKind.Toasts, CanopyUiKind.Dialog, CanopyUiKind.Drawer, CanopyUiKind.Gallery }
        });
        var menuScript = "<script data-canopyx-part=\"ui-menu\"";
        var menuIndex = page.IndexOf(menuScript, StringComparison.Ordinal);
        Assert.InRange(menuIndex, 0, page.IndexOf(hostScript, StringComparison.Ordinal) - 1);
        Assert.Equal(menuIndex, page.LastIndexOf(menuScript, StringComparison.Ordinal));

        Assert.Equal(CanopyRuntime.DataGrid, CanopyHtmlAssets.GetRuntime(grid));
        Assert.Contains("data-canopyx-part=\"office-export\"", page);
        Assert.DoesNotContain("data-canopyx-part=\"live\"", page);
        var expected = CanopyHtmlAssets.GetRequiredParts(grid)
            .Concat(CanopyHtmlAssets.GetRequiredUiParts(new[] { CanopyUiKind.Toasts, CanopyUiKind.Dialog, CanopyUiKind.Gallery }))
            .ToHashSet();
        foreach (var part in CanopyHtmlAssets.Parts.Where(part => part.Name.StartsWith("ui-", StringComparison.Ordinal))) {
            var marker = "data-canopyx-part=\"" + part.Name + "\"";
            if (expected.Contains(part)) Assert.Contains(marker, page);
            else Assert.DoesNotContain(marker, page);
        }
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
