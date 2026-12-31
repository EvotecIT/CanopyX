using CanopyX.Html;

namespace CanopyX.Tests.Html;

/// <summary>Optional UI parts stay lazy, with component budgets separate from shared-token fallback transport.</summary>
public sealed class UiPartAssetsTests {
    [Theory]
    // The overlays include address history, record controls and focus history for stacked native dialogs.
    // Anchoring the compact grid menu adds 33 gzipped script bytes. The drawer's expand button and pinned header add about
    // 330 more. The measured component total is 11,741 bytes. A pinned header that keeps a long command inside the drawer
    // brings it to 11,782 bytes. Reader-resizable side drawers (handle, pointer and keyboard resizing, the remembered width,
    // authored sizes kept and restored) add 1,052 bytes, for 12,834. One resize observer and frame shared by every tab strip,
    // stepper, carousel, drawer and menu that watches its width, which skips hidden pages, adds 189, for 13,023.
    // Placing an overlay for its full size while it still fades brings it to 13,130 bytes.
    // Holding a drawer still while a press lands on it as it slides in brings it to 13,238 bytes.
    // Measuring closed drawers together in the next frame, and close buttons of one size on phones, bring it to 13,322 bytes.
    // Following the corners of the view and restoring its appearance attributes bring it to 13,374 bytes.
    [InlineData("ui-overlays", 12 * 1024 + 1090)]
    [InlineData("ui-menu", 12 * 1024)]
    [InlineData("ui-picker", 3 * 1024)]
    [InlineData("ui-navigation", 6 * 1024)]
    [InlineData("ui-tabs", 9 * 1024)]
    [InlineData("ui-stepper", 7 * 1024)]
    [InlineData("ui-accordion", 6 * 1024)]
    [InlineData("ui-toasts", 6 * 1024)]
    [InlineData("ui-lightbox", 6 * 1024)]
    [InlineData("ui-signature", 5 * 1024)]
    [InlineData("ui-carousel", 5 * 1024)]
    [InlineData("ui-rating", 3 * 1024)]
    [InlineData("ui-select", 7 * 1024)]
    // Leaving the shortcut hint out on touch screens brings the palette to 4,116 bytes.
    [InlineData("ui-palette", 4 * 1024 + 64)]
    public void UiPart_ComponentAssetsStayWithinTheirOwnGzipCap(string name, int componentBudget) {
        var part = CanopyHtmlAssets.GetPart(name);
        Assert.NotNull(part.Style);
        // These features load on demand; their own caps do not increase any ordinary tree, grid or Flow limit.
        var size = SharedTokenAssets.Gzip(SharedTokenAssets.WithoutFallbackPayload(part.Script))
            + SharedTokenAssets.Gzip(SharedTokenAssets.WithoutFallbackPayload(part.Style!));
        Assert.True(size <= componentBudget,
            "The " + name + " component assets are " + size + " bytes gzip; their limit is " + componentBudget + ".");
    }

    [Fact]
    public void OrdinaryTreeAndGridFragments_KeepOptionalUiPayloadsLazy() {
        var tree = new CanopyTreeView("tree", "Tree");
        tree.Columns.Add(new CanopyColumn("name", "Name"));
        var grid = new CanopyDataGridView("grid", "Grid");
        grid.Columns.Add(new CanopyColumn("name", "Name"));
        var treeFragment = tree.ToHtmlFragment();
        var gridFragment = grid.ToHtmlFragment();
        Assert.True(grid.Toolbar.ColumnMenus);
        Assert.DoesNotContain("data-canopyx-part=\"ui-menu\"", treeFragment);
        Assert.Contains(CanopyHtmlAssets.GetPart("ui-menu").Markup, gridFragment);
        Assert.Contains("<script data-canopyx-part=\"ui-menu\"", gridFragment);
        foreach (var fragment in new[] { treeFragment, gridFragment }) {
            Assert.Contains(CanopyHtmlAssets.GetPart("ui-overlays").Markup, fragment);
            foreach (var name in new[] { "ui-picker", "ui-navigation", "ui-tabs", "ui-stepper" }) {
                // Payload markers cover both script and stylesheet; ordinary views must not embed optional components.
                Assert.DoesNotContain("data-canopyx-part=\"" + name + "\"", fragment);
            }
        }
    }

    [Fact]
    public void GridWithoutColumnMenus_DoesNotRequireOrEmbedMenu() {
        var grid = new CanopyDataGridView("grid", "Grid");
        grid.Columns.Add(new CanopyColumn("name", "Name"));
        grid.Toolbar.ColumnMenus = false;

        // A plain grid has no range or calendar feature that would independently require the menu.
        Assert.Equal(new[] { "ui-overlays", "presenters", "filter-editor", "export", "csv-export" },
            CanopyHtmlAssets.GetRequiredParts(grid).Select(part => part.Name));
        var fragment = grid.ToHtmlFragment();
        Assert.Contains(CanopyHtmlAssets.GetPart("ui-overlays").Markup, fragment);
        Assert.DoesNotContain("data-canopyx-part=\"ui-menu\"", fragment);
    }

    [Theory]
    [InlineData("contextActions")]
    [InlineData("dragDrop")]
    [InlineData("editable")]
    public void TreeActionFeatures_EmbedMenuAndItsOverlayDependency(string feature) {
        var tree = new CanopyTreeView("tree", "Tree");
        tree.Columns.Add(new CanopyColumn("name", "Name"));
        switch (feature) {
            case "contextActions": tree.ContextActions.Add(new CanopyContextAction("inspect", "Inspect")); break;
            case "dragDrop": tree.DragDrop = true; break;
            case "editable": tree.Columns[0].Editable = true; break;
            default: throw new ArgumentException("Unknown tree action feature.", nameof(feature));
        }

        Assert.Equal(new[] { "ui-overlays" }, CanopyHtmlAssets.GetPart("ui-menu").Requires);
        Assert.Equal(new[] { "ui-overlays", "ui-menu", "tree-view", "tree-tools", "export", "csv-export" },
            CanopyHtmlAssets.GetRequiredParts(tree).Select(part => part.Name));
        var fragment = tree.ToHtmlFragment();
        var overlays = CanopyHtmlAssets.GetPart("ui-overlays").Markup;
        var menu = CanopyHtmlAssets.GetPart("ui-menu").Markup;
        Assert.Contains(overlays, fragment);
        Assert.Contains(menu, fragment);
        Assert.True(fragment.IndexOf(overlays, StringComparison.Ordinal) < fragment.IndexOf(menu, StringComparison.Ordinal),
            "The menu's overlay dependency must be embedded first.");
        foreach (var name in new[] { "ui-picker", "ui-navigation", "ui-tabs", "ui-stepper" }) {
            Assert.DoesNotContain("data-canopyx-part=\"" + name + "\"", fragment);
        }
        Assert.DoesNotContain("data-canopyx-part=\"ui-", tree.ToHtmlFragment(new CanopyHtmlOptions { AssetMode = CanopyAssetMode.External }));
    }

    [Fact]
    public void InteractiveTreeWithoutActionFeatures_DoesNotEmbedMenu() {
        var tree = new CanopyTreeView("tree", "Tree") { Checkboxes = CanopyCheckboxMode.Independent };
        tree.Columns.Add(new CanopyColumn("name", "Name"));
        Assert.Equal(CanopyRuntime.InteractiveTreeGrid, CanopyHtmlAssets.GetRuntime(tree));
        Assert.Equal(new[] { "ui-overlays", "tree-view", "tree-tools", "export", "csv-export" },
            CanopyHtmlAssets.GetRequiredParts(tree).Select(part => part.Name));
        Assert.DoesNotContain("data-canopyx-part=\"ui-menu\"", tree.ToHtmlFragment());
    }

    [Fact]
    public void UiEntryPoint_IsSlimAndKnowsOnlyTheUiParts() {
        // #127: a content page must not pay for the 57 KB tree runtime to reach a 20 KB overlay part.
        // Each lazy UI part adds its version and hashed file names to the entry's part list, about 35 bytes gzip. The part
        // stylesheet lifecycle (one stylesheet per part across templates, other builds, linked files and recovery,
        // docs/plugins.md#part-stylesheets), shared by every entry point, takes the entry to about 5,630 bytes. Keeping its page
        // state where a larger entry point can take it over (docs/architecture.md#upgrading-the-entry-point) adds about 250:
        // measured 5,879 bytes with 137 bytes of headroom.
        // The page PDF font setter brings the measured size to 6,103 bytes so hosts can set it from this entry point.
        // Page-level host delivery and the generated component mapping measure 6,609 bytes.
        // Keeping a matching module registration for a host retry brings the measure to 6,785 bytes, and the overlay part's
        // new hashed file names to 6,915 bytes.
        // The part loader searches the document once per part per task (shared by every entry point).
        // Starting thousands of closed drawers without a page-wide search for each brings it to 7,209 bytes.
        // Parts that follow the appearance (corner radii, attributes passed to panels and overlays) bring it to 7,264 bytes.
        // The check of typed numbers, which the tree editors in the menu part use, brings it to 7,507 bytes.
        SharedTokenAssets.AssertRuntimeBudget(CanopyRuntime.Ui, 7_520);
        var script = ReadableAssets.Script(CanopyRuntime.Ui);
        foreach (var marker in new[] { "createTreeGrid", "createDataGrid", "createFlow", "class TreeGrid", "class DataGrid" }) Assert.DoesNotContain(marker, script);
        Assert.Equal(new[] { "ui-overlays", "ui-menu", "ui-picker", "ui-navigation", "ui-tabs", "ui-stepper", "ui-accordion", "ui-toasts", "ui-lightbox", "ui-mask", "ui-signature", "ui-carousel", "ui-rating", "ui-select", "ui-palette" },
            CanopyHtmlAssets.GetParts(CanopyRuntime.Ui).Select(part => part.Name));
    }

    [Fact]
    public void ToastsLightboxCarouselAndRating_NeedOnlyTheOverlays() {
        Assert.Equal(new[] { "ui-overlays" }, CanopyHtmlAssets.GetPart("ui-toasts").Requires);
        Assert.Equal(new[] { "ui-overlays" }, CanopyHtmlAssets.GetPart("ui-lightbox").Requires);
        Assert.Equal(new[] { "ui-overlays" }, CanopyHtmlAssets.GetPart("ui-carousel").Requires);
        Assert.Equal(new[] { "ui-overlays" }, CanopyHtmlAssets.GetPart("ui-rating").Requires);
    }

    [Fact]
    public void Accordion_LoadsWithoutTheTabPicker() {
        Assert.Equal(new[] { "ui-navigation" }, CanopyHtmlAssets.GetPart("ui-accordion").Requires);
        Assert.Equal(new[] { "ui-overlays" }, CanopyHtmlAssets.GetPart("ui-navigation").Requires);
    }

    [Fact]
    public void Flow_RequiresAndEmbedsOnlyItsFormsAndFlowParts() {
        var flow = new CanopyFlow("flow", "Flow").Step("step", "Step", step => step.Text("name", "Name"));
        Assert.Equal(new[] { "forms", "flow" }, CanopyHtmlAssets.GetRequiredParts(flow).Select(part => part.Name));
        var fragment = flow.ToHtmlFragment();
        Assert.Contains(CanopyHtmlAssets.GetPart("forms").Markup, fragment);
        Assert.Contains(CanopyHtmlAssets.GetPart("flow").Markup, fragment);
        Assert.DoesNotContain("data-canopyx-part=\"ui-", fragment);
        // The slim flow entry point carries the UI factories and knows the UI parts, so a page with menus, selects or toasts
        // beside its flow needs no data view entry point; a flow that uses none of them embeds none.
        Assert.Contains(CanopyHtmlAssets.GetParts(CanopyRuntime.Flow), part => part.Name == "ui-select");
        Assert.Contains("mountUi", ReadableAssets.Script(CanopyRuntime.Flow));
    }
}
