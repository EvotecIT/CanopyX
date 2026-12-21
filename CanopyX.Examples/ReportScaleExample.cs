using System.Globalization;
using System.Net;
using System.Text;
using CanopyX.Html;

namespace CanopyX.Examples;

/// <summary>
/// Report-shaped scale fixtures (docs/large-data.md, "Report budgets"): a findings grid of 15 columns with dates,
/// states, a trend column, long paths, identifiers and long text, whose rows open a record panel, and a report page with
/// 40 of those grids, most of them in tabs and drawers that are closed when the page loads. The data is synthetic.
/// </summary>
internal static class ReportScaleExample {
    private static readonly string[] Words = { "alpha", "bravo", "cedar", "delta", "ember", "fjord", "garnet", "harbor", "indigo", "juniper", "kestrel", "lumen",
        "meadow", "nectar", "onyx", "prairie", "quartz", "raven", "summit", "tundra", "umber", "violet", "willow", "xenon", "yarrow", "zephyr" };
    private static readonly string[] States = { "Passed", "Warning", "Failed", "Skipped" };
    private static readonly string[] Areas = { "Identity", "Network", "Storage", "Certificates", "Backup", "Patching", "Monitoring", "Access" };

    /// <summary>The grids of the tabbed report, and how many of them each of its tabs holds; the rest sit in closed drawers.</summary>
    internal const int ReportGrids = 40;
    private static readonly int[] Tabs = { 2, 6, 6, 6, 6, 6 };

    internal static void Write(string folder, IEnumerable<int> tiers) {
        Directory.CreateDirectory(folder);
        foreach (var rows in tiers)
            Findings("findings", "Findings", rows, 41).Save(Path.Combine(folder, "findings-" + rows.ToString(CultureInfo.InvariantCulture) + ".html"),
                new CanopyHtmlOptions { Title = "Findings, " + rows.ToString("N0", CultureInfo.InvariantCulture) + " rows", Height = "640px" });
        WriteReport(Path.Combine(folder, "findings-report.html"));
    }

    /// <summary>A findings grid: 15 columns, and a record panel over the same values.</summary>
    internal static CanopyDataGridView Findings(string id, string label, int rows, uint seed) {
        var view = new CanopyDataGridView(id, label) {
            PageSize = 200, Selection = CanopySelectionMode.Multiple, Search = true, Noun = "findings", StatusBar = true, RowAction = CanopyGridRowAction.Details,
            Reporting = new CanopyGridReporting { Groupable = true, Responsive = true, HeaderFilters = true }
        };
        void Column(string column, string title, CanopyColumnKind kind = CanopyColumnKind.Text, CanopyGridPresenter? presenter = null) =>
            view.Columns.Add(new CanopyColumn(column, title) { Kind = kind, Sortable = true, Presenter = presenter });
        view.Columns.Add(new CanopyColumn("name", "Check") { Sortable = true, RowHeader = true });
        Column("state", "State", presenter: CanopyGridPresenter.State());
        Column("area", "Area");
        Column("host", "Host");
        Column("found", "Found", CanopyColumnKind.DateTime);
        Column("changed", "Last changed", CanopyColumnKind.DateTime);
        Column("due", "Due", CanopyColumnKind.DateTime);
        Column("score", "Score", CanopyColumnKind.Number);
        Column("count", "Occurrences", CanopyColumnKind.Number);
        view.Columns.Add(new CanopyColumn("trend", "Trend, 12 weeks") { Presenter = CanopyGridPresenter.SparklineLine(markLast: true) });
        Column("path", "Path");
        Column("dn", "Distinguished name");
        Column("correlation", "Correlation ID");
        Column("owner", "Owner");
        Column("detail", "What was found");
        var record = view.Record = new CanopyRecordPanel { HeaderStatus = "state" };
        record.HeaderFacts.Add("area"); record.HeaderFacts.Add("due");
        var finding = new CanopyRecordSection("finding", "Finding");
        foreach (var field in new[] { "detail", "host", "path", "dn", "correlation" }) finding.Fields.Add(field);
        var history = new CanopyRecordSection("history", "History");
        foreach (var field in new[] { "found", "changed", "score", "count", "trend", "owner" }) history.Fields.Add(field);
        record.Sections.Add(finding); record.Sections.Add(history);

        var state = seed;
        double Next() { state = unchecked(state * 1664525u + 1013904223u); return state / 4294967296.0; }
        int Pick(int count) => (int)(Next() * count);
        string Word() => Words[Pick(Words.Length)];
        DateTimeOffset Date(int year) => new(year, 1 + Pick(12), 1 + Pick(28), Pick(24), Pick(60), 0, TimeSpan.Zero);
        for (var i = 0; i < rows; i++) {
            var number = i.ToString("D6", CultureInfo.InvariantCulture);
            var area = Areas[Pick(Areas.Length)];
            var host = "srv-" + Pick(4000).ToString("D4", CultureInfo.InvariantCulture) + ".ad.example.test";
            var row = new CanopyGridRow("f" + number);
            row.Cells["name"] = area + " check " + number;
            var roll = Next();
            row.Cells["state"] = States[roll < 0.7 ? 0 : roll < 0.85 ? 1 : roll < 0.95 ? 2 : 3];
            row.Cells["area"] = area;
            row.Cells["host"] = host;
            row.Cells["found"] = Date(2025);
            row.Cells["changed"] = Date(2026);
            if (Next() > 0.5) row.Cells["due"] = Date(2027);
            row.Cells["score"] = Math.Round(Next() * 100, 1);
            row.Cells["count"] = Pick(5000);
            var trend = new CanopyCell("Occurrences by week");
            for (var week = 1; week <= 12; week++) trend.Series.Add(new CanopyCellPeriod("Week " + week.ToString(CultureInfo.InvariantCulture), Pick(100)));
            row.Cells["trend"] = trend;
            row.Cells["path"] = @"\\" + host + @"\" + Word() + "$\\" + Word() + "\\" + Word() + "\\" + Word() + "-" + number + "\\settings.config";
            row.Cells["dn"] = "CN=" + Word() + "-" + number + ",OU=" + area + ",OU=Servers,OU=" + Word() + ",DC=ad,DC=example,DC=test";
            row.Cells["correlation"] = string.Format(CultureInfo.InvariantCulture, "{0:x8}-{1:x4}-4{2:x3}-a{3:x3}-{4:x12}", state, Pick(65536), Pick(4096), Pick(4096), (long)(Next() * 281474976710655));
            row.Cells["owner"] = "Team " + Word();
            var text = new StringBuilder("The " + Word() + " setting differs from the baseline");
            for (var words = 6 + Pick(20); words > 0; words--) text.Append(' ').Append(Word());
            row.Cells["detail"] = text.Append('.').ToString();
            view.Rows.Add(row);
        }

        return view;
    }

    /// <summary>
    /// The report: two grids in the open tab, 30 in five closed tabs and eight in closed drawers. Every fragment mounts when
    /// it comes into view.
    /// </summary>
    private static void WriteReport(string path) {
        var document = new CanopyHtmlDocument();
        var html = new StringBuilder("<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Report with 40 grids</title>\n");
        html.Append(CanopyHtmlAssets.FontHead()).Append("<style>\n").Append(CanopyHtmlAssets.GetStyle(CanopyRuntime.ReportingGrid))
            .Append("</style>\n<style>.report-bar{display:flex;flex-wrap:wrap;gap:4px;margin:12px 0}.report-bar button{font:inherit;padding:6px 12px}main.cx-main{padding:16px 24px}.report-drawer{width:min(960px,90vw);height:90vh}</style>\n<script>\n")
            .Append(CanopyHtmlAssets.GetScript(CanopyRuntime.ReportingGrid)).Append("</script>\n</head>\n<body class=\"cx-page\">\n<main class=\"cx-main\">\n<h1>Findings report</h1>\n<div class=\"report-bar\" role=\"tablist\" aria-label=\"Report areas\">");
        for (var tab = 0; tab < Tabs.Length; tab++)
            html.Append(CultureInfo.InvariantCulture, $"<button type=\"button\" role=\"tab\" id=\"tab-{tab}\" aria-controls=\"panel-{tab}\" aria-selected=\"{(tab == 0 ? "true" : "false")}\">Area {tab + 1}</button>");
        html.Append("</div>\n<div class=\"report-bar\">");
        var drawers = ReportGrids - Tabs.Sum();
        for (var drawer = 0; drawer < drawers; drawer++)
            html.Append(CultureInfo.InvariantCulture, $"<button type=\"button\" data-drawer=\"drawer-{drawer}\">Details {drawer + 1}</button>");
        html.Append("</div>\n");
        var grid = 0;
        string Fragment() {
            var index = grid++;
            var rows = 250 * (1 + index % 8);
            var view = Findings("area-" + index.ToString(CultureInfo.InvariantCulture), "Findings " + (index + 1).ToString(CultureInfo.InvariantCulture), rows, 500u + (uint)index);
            return "<h2>" + WebUtility.HtmlEncode(view.Label) + "</h2>\n" + view.ToHtmlFragment(new CanopyHtmlOptions { Height = "420px", MountWhenVisible = true, Document = document }) + "\n";
        }

        for (var tab = 0; tab < Tabs.Length; tab++) {
            html.Append(CultureInfo.InvariantCulture, $"<section role=\"tabpanel\" id=\"panel-{tab}\" aria-labelledby=\"tab-{tab}\"{(tab == 0 ? "" : " hidden")}>\n");
            for (var i = 0; i < Tabs[tab]; i++) html.Append(Fragment());
            html.Append("</section>\n");
        }

        for (var drawer = 0; drawer < drawers; drawer++)
            html.Append(CultureInfo.InvariantCulture, $"<dialog class=\"report-drawer\" id=\"drawer-{drawer}\" aria-label=\"Details {drawer + 1}\">\n").Append(Fragment()).Append("</dialog>\n");
        html.Append("<script>\ndocument.addEventListener('click', event => {\n  const tab = event.target.closest('[role=tab]'), drawer = event.target.closest('[data-drawer]');\n")
            .Append("  if (tab?.parentElement.classList.contains('report-bar')) for (const other of tab.parentElement.children) {\n    other.setAttribute('aria-selected', String(other === tab));\n    document.getElementById(other.getAttribute('aria-controls')).hidden = other !== tab;\n  }\n")
            .Append("  if (drawer) document.getElementById(drawer.dataset.drawer).showModal();\n});\n</script>\n</main>\n</body>\n</html>\n");
        File.WriteAllText(path, html.ToString(), new UTF8Encoding(false));
    }
}
