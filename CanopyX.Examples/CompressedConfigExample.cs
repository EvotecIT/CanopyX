using CanopyX.Html;

namespace CanopyX.Examples;

/// <summary>Offline view configurations for the browser lifecycle checks.</summary>
internal static class CompressedConfigExample {
    internal static void Write(string output) {
        const string nonce = "compactConfig";
        const string policy = """
            <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-compactConfig'; style-src 'nonce-compactConfig'; style-src-attr 'none'; font-src data:; require-trusted-types-for 'script'">
            """;
        var document = new CanopyHtmlDocument();
        CanopyHtmlOptions Options(ThemeMode theme = ThemeMode.Light, bool visible = false, bool automatic = true) =>
            new() { Nonce = nonce, Document = document, CompressConfig = true, Theme = theme, MountWhenVisible = visible, AutoMount = automatic };

        var grid = new CanopyDataGridView("config-grid", "File inventory");
        grid.Columns.Add(new CanopyColumn("name", "File name"));
        for (var index = 0; index < 160; index++) {
            grid.Rows.Add(new CanopyGridRow(index) { Cells = { ["name"] = "Raport łódzki & <verify> — 🔍 " + index } });
        }

        var tree = new CanopyTreeView("config-tree", "Folders");
        tree.Columns.Add(new CanopyColumn("name", "Folder"));
        for (var index = 0; index < 160; index++) {
            tree.Roots.Add(new CanopyNode("folder-" + index, "Shared folder " + index));
        }

        var matrix = MatrixExamples.Bench(18);
        foreach (var cell in matrix.Cells) cell.Title = "Delivery status recorded at the last inventory scan.";
        var propagation = ChangeViewsExample.Propagation();
        for (var index = 0; index < 60; index++) {
            propagation.Witness("site-" + index, "Site " + index, CanopyPropagationState.Unknown).Note = "No observation has arrived.";
        }

        var html = "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>Compressed configurations</title>" +
            policy + "<style nonce=\"" + nonce + "\">" + CanopyHtmlAssets.GetStyle(CanopyRuntime.DataGrid) + "</style>" +
            "<script nonce=\"" + nonce + "\">" + CanopyHtmlAssets.GetScript(CanopyRuntime.DataGrid) + "</script></head><body>" +
            grid.ToHtmlFragment(Options(ThemeMode.Dark)) +
            "<details id=\"config-folders\"><summary>Folders</summary>" + tree.ToHtmlFragment(Options(visible: true)) + "</details>" +
            "<div hidden>" + matrix.ToHtmlFragment(Options(visible: true)) + "</div>" +
            propagation.ToHtmlFragment(Options(automatic: false)) + "</body></html>";
        File.WriteAllText(Path.Combine(output, "compressed-config.html"), html);

        var flow = new CanopyFlow("config-flow", "Mail settings");
        flow.Step("server", "Mail server", step => step.Text("name", "Server name"));
        flow.Step("advanced", "Advanced", step => {
            for (var index = 0; index < 75; index++) step.Text("setting-" + index, "Optional mail delivery setting " + index);
        });
        var page = flow.ToHtml(Options(visible: true))
            .Replace("<meta charset=\"utf-8\">", "<meta charset=\"utf-8\">" + policy)
            .Replace("<main class=\"cx-main\">", "<main class=\"cx-main\" hidden>");
        File.WriteAllText(Path.Combine(output, "compressed-config-flow.html"), page);
    }
}
