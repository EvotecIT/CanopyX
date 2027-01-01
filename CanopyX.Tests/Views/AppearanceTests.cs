using System;
using CanopyX.Html;
using CanopyX.Rendering;

namespace CanopyX.Tests.Views;

public sealed class AppearanceTests {
    [Fact]
    public void Fragment_CarriesOnlyTheStylesThatAreSet() {
        var view = Grid();
        Assert.DoesNotContain("data-cx-rows", view.ToHtmlFragment());

        var options = new CanopyHtmlOptions();
        options.Appearance.Toolbar = CanopyToolbarStyle.Plain;
        options.Appearance.Rows = CanopyRowStyle.Cards;
        options.Appearance.CurrentRow = CanopyCurrentRowStyle.Highlight;
        var html = view.ToHtmlFragment(options);

        Assert.Contains(" data-cx-toolbar=\"plain\" data-cx-rows=\"cards\" data-cx-current-row=\"highlight\"", html);
        Assert.DoesNotContain("data-cx-header", html);
        // A full page builds its fragment from a copy of the options.
        Assert.Contains(" data-cx-toolbar=\"plain\" data-cx-rows=\"cards\" data-cx-current-row=\"highlight\"", view.ToHtml(options));
        Assert.Throws<ArgumentOutOfRangeException>(() => options.Appearance.Header = (CanopyHeaderStyle)9);
    }

    [Fact]
    public void StaticGrid_DrawsTheHeaderAndRowStylesInline() {
        var view = Grid();
        var options = new CanopyStaticHtmlOptions();
        options.Appearance.Header = CanopyHeaderStyle.Solid;
        options.Appearance.Rows = CanopyRowStyle.Striped;
        var html = CanopyStaticHtml.RenderGrid(view, options: options);
        var body = html.Substring(html.IndexOf("<tbody", StringComparison.Ordinal));

        Assert.Contains("background:#16181c;color:#ffffff;", html.Substring(0, html.Length - body.Length));
        Assert.DoesNotContain("border-bottom", body);
        // The second of the three rows is tinted; the others keep the table's surface.
        Assert.Equal(2, body.Split(new[] { "<tr style=\"background:#f3f3f4;" }, StringSplitOptions.None).Length);
    }

    private static CanopyDataGridView Grid() {
        var view = new CanopyDataGridView("servers", "Servers");
        view.Columns.Add(new CanopyColumn("name", "Name"));
        foreach (var name in new[] { "one", "two", "three" }) view.Rows.Add(new CanopyGridRow(name) { Cells = { ["name"] = new CanopyCell(name) } });
        return view;
    }
}
