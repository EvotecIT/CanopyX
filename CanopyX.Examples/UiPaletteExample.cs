using System.Linq;
using System.Text;
using CanopyX.Html;
using CanopyX.Html.Ui;

namespace CanopyX.Examples;

/// <summary>A report page with a command palette in its bar, an expandable finding drawer and a grid copied as Markdown.</summary>
/// <remarks>The page uses the grid entry point and inline parts, so it works offline as one file.</remarks>
internal static class UiPaletteExample {
    private static readonly (string Id, string Title, string Status, Tone Tone)[] Findings = {
        ("MT.1001", "Phishing-resistant MFA is enforced for admins", "Failed", Tone.Danger),
        ("MT.1002", "Guest access is restricted", "Passed", Tone.Success),
        ("MT.1003", "Legacy authentication is blocked", "Failed", Tone.Danger),
        ("MT.1004", "Self-service password reset needs two methods", "Skipped", Tone.Warning)
    };

    internal static void Write(string output) {
        var palette = new CanopyCommandPalette("find", "Search the report", new CanopyCommandPaletteOptions { Placeholder = "Search tests and pages" });
        palette.Items.Add(new CanopyCommandItem("overview", "Overview") { Target = "#overview", Group = "Pages" });
        palette.Items.Add(new CanopyCommandItem("findings", "Findings") { Target = "#findings", Group = "Pages" });
        foreach (var (id, title, status, tone) in Findings)
            palette.Items.Add(new CanopyCommandItem(id, title) { Group = "Tests", Detail = id, Badge = status, BadgeTone = tone, Keywords = { "entra" } });

        var drawer = new CanopyDrawer("finding", "Finding", new CanopyDrawerOptions { Expandable = true, Size = CanopyOverlaySize.Large }) {
            HeaderHtml = "<p class=\"chips\" id=\"finding-chips\"></p>",
            ContentHtml = "<p id=\"finding-text\">Choose a test in the search or the grid.</p>"
        };

        var grid = new CanopyDataGridView("tests", "Tests");
        grid.Columns.Add(new CanopyColumn("id", "Id"));
        grid.Columns.Add(new CanopyColumn("title", "Test"));
        grid.Columns.Add(new CanopyColumn("status", "Status"));
        foreach (var (id, title, status, _) in Findings) {
            var row = new CanopyGridRow(id);
            row.Cells["id"] = id; row.Cells["title"] = title; row.Cells["status"] = status;
            grid.Rows.Add(row);
        }

        var body = new StringBuilder("<header class=\"bar\"><strong>Tenant report</strong>").Append(palette.ToHtmlFragment()).Append("</header><main class=\"page\">");
        body.Append("<section class=\"card\" id=\"overview\"><h1>Command palette and expandable drawer</h1>");
        body.Append("<p>Press Ctrl+K, or ⌘K on a Mac, to search pages and tests. A test opens in a drawer that widens to the window with Expand and keeps its chips pinned under the title.</p></section>");
        body.Append("<section class=\"card\" id=\"findings\"><h2>Findings</h2><p><button type=\"button\" id=\"copy-markdown\">Copy as Markdown</button> <output id=\"markdown-log\" role=\"status\"></output></p>");
        body.Append("<div class=\"grid-host\">").Append(grid.ToHtmlFragment()).Append("</div><pre id=\"markdown\" hidden></pre></section></main>").Append(drawer.ToHtmlFragment());

        var parts = string.Concat(new[] { "ui-overlays", "ui-palette" }.Select(name => CanopyHtmlAssets.GetPart(name).Markup));
        var page = "<!doctype html><html lang=\"en\" data-theme=\"light\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">" +
            "<title>Command palette · CanopyX</title>" + CanopyHtmlAssets.FontHead() + "<style>" + CanopyHtmlAssets.GetStyle(CanopyRuntime.DataGrid) + "</style><style>" +
            UiPrimitivesExample.ApplyTokenFallbacks(PageStyle) + "</style></head><body>" + body + parts + "<script>" + CanopyHtmlAssets.GetScript(CanopyRuntime.DataGrid) +
            "</script><script>" + PageScript + "</script></body></html>";
        Directory.CreateDirectory(output);
        File.WriteAllText(Path.Combine(output, "ui-palette.html"), page);
    }

    private const string PageStyle = """
        body { margin:0;background:var(--hfx-color-surface-page);color:var(--hfx-color-text);font-family:var(--hfx-font-sans,system-ui,sans-serif); }
        .bar { display:flex;align-items:center;gap:var(--hfx-space-4);padding:var(--hfx-space-2) var(--hfx-space-4);border-block-end:var(--hfx-border-width) solid var(--hfx-color-border);background:var(--hfx-color-surface); }
        .bar .cx-palette { inline-size:min(28rem,60vw); }
        .page { max-inline-size:72rem;margin-inline:auto;padding:var(--hfx-space-6) var(--hfx-space-4); }
        .card { margin-block:var(--hfx-space-5);padding:var(--hfx-card-padding-y) var(--hfx-card-padding-x);border:var(--hfx-border-width) solid var(--hfx-color-border);border-radius:var(--hfx-radius-container);background:var(--hfx-color-surface); }
        .card h1, .card h2 { margin-block-start:0; }
        .grid-host { block-size:14rem; }
        .chips { display:flex;gap:var(--hfx-space-2);margin:0; }
        .chips span { padding:0 var(--hfx-space-2);border:var(--hfx-border-width) solid var(--hfx-color-border);border-radius:var(--hfx-radius-badge); }
        """;

    private const string PageScript = """
        const findings = Object.fromEntries([...document.querySelectorAll('[data-cx-palette] script[data-cx-part="items"]')]
          .flatMap(block => JSON.parse(block.textContent)).filter(item => item.group === 'Tests').map(item => [item.id, item]));
        const drawer = CanopyX.drawer('#finding');
        function show(id) {
          const item = findings[id];
          if (!item) return;
          const chips = document.getElementById('finding-chips');
          chips.replaceChildren(...[item.detail, item.badge].map(text => Object.assign(document.createElement('span'), { textContent: text })));
          drawer.open({ content: Object.assign(document.createElement('p'), { textContent: item.label }) });
        }
        document.addEventListener('cx-palette:select', event => {
          if (findings[event.detail.id]) { event.preventDefault(); show(event.detail.id); }
        });
        document.getElementById('copy-markdown').addEventListener('click', async () => {
          const grid = document.querySelector('[data-canopyx-host]').canopyx;
          const text = await grid.toMarkdown({ scope: 'filtered' });
          const pre = document.getElementById('markdown');
          pre.textContent = text; pre.hidden = false;
          try { await navigator.clipboard.writeText(text); document.getElementById('markdown-log').textContent = 'Copied.'; }
          catch { document.getElementById('markdown-log').textContent = 'Shown below; the browser did not allow the clipboard.'; }
        });
        """;
}
