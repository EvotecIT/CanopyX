using System;
using System.Collections.Generic;
using System.Text;

namespace CanopyX.Rendering;

public static partial class CanopyStaticHtml {
    /// <summary>
    /// Renders a script-free change list with item paths, versions, facts and flags with their reasons. Grouped lists keep
    /// their folder headings. Set <see cref="CanopyStaticHtmlOptions.IncludeChangeDiffs"/> to include the items' diffs.
    /// </summary>
    /// <param name="list">The list.</param>
    /// <param name="options">Caption, row limit, theme, culture, stylesheet and link to the full report.</param>
    /// <returns>The fallback table.</returns>
    /// <exception cref="ArgumentNullException"><paramref name="list"/> is null.</exception>
    /// <exception cref="InvalidOperationException">The list is not valid.</exception>
    public static string RenderChanges(CanopyChangeList list, CanopyStaticHtmlOptions? options = null) {
        if (list == null) throw new ArgumentNullException(nameof(list));
        list.Validate();
        var settings = options ?? new CanopyStaticHtmlOptions();
        var styles = new CanopyStaticStyles(settings);
        var labels = list.Labels ?? new CanopyLabels();
        var html = new StringBuilder(512 + list.Items.Count * 400);
        html.Append("<table cellpadding=\"0\" cellspacing=\"0\" border=\"0\"")
            .Append(ChangeStyle(settings, styles.Table + CanopyStaticStyles.PrintColors)).Append('>');
        var caption = settings.Caption ?? list.Label;
        if (caption.Length != 0) html.Append("<caption").Append(ChangeStyle(settings, styles.Caption)).Append('>').Append(Encode(caption)).Append("</caption>");
        html.Append("<thead><tr>");
        foreach (var title in new[] { string.Empty, list.Label, labels.ChangeSize, labels.ChangeHash, labels.ChangeFlags })
            html.Append("<th scope=\"col\"").Append(ChangeStyle(settings, styles.Header)).Append('>').Append(Encode(title)).Append("</th>");
        html.Append("</tr></thead>");

        var shown = 0;
        foreach (var (folder, items) in CanopyChangeFormat.Folders(list)) {
            if (shown >= settings.MaxRows) break;
            html.Append("<tbody>");
            if (list.GroupByFolder) {
                var count = CanopyPlural.Pick(labels.ChangeFileCount, items.Count, settings.Culture).Replace("{count}", items.Count.ToString("N0", settings.Culture));
                html.Append("<tr><th scope=\"rowgroup\" colspan=\"5\"").Append(ChangeStyle(settings, styles.GroupHeading + CanopyStaticStyles.Mono)).Append('>')
                    .Append(Encode(folder.Length == 0 ? labels.ChangeRoot : folder)).Append(" <span")
                    .Append(ChangeStyle(settings, styles.MutedText + "font-family:inherit;")).Append(">· ").Append(Encode(count)).Append("</span></th></tr>");
            }

            foreach (var item in items) {
                if (shown >= settings.MaxRows) break;
                shown++;
                AppendChangeRow(html, item, list, styles, labels, settings);
                AppendChangeDetails(html, item, list.GroupByFolder, styles, labels, settings);
            }

            html.Append("</tbody>");
        }

        if (shown < list.Items.Count) {
            html.Append("<tbody>");
            AppendChangeOverflow(html, shown, list.Items.Count, 5, settings, styles, labels);
            html.Append("</tbody>");
        }
        return html.Append("</table>").ToString();
    }

    private static void AppendChangeRow(StringBuilder html, CanopyChangeItem item, CanopyChangeList list, CanopyStaticStyles styles, CanopyLabels labels, CanopyStaticHtmlOptions settings) {
        var cell = styles.Cell;
        html.Append("<tr><td").Append(ChangeStyle(settings, cell + "white-space:nowrap;")).Append("><span")
            .Append(ChangeStyle(settings, styles.Badge(CanopyChangeFormat.ToneOf(item.Kind)) + "margin-left:0;")).Append('>')
            .Append(Encode(CanopyChangeFormat.Kind(item, labels))).Append("</span></td>");
        var (_, name) = CanopyChangeFormat.Split(item.Path);
        html.Append("<th scope=\"row\"").Append(ChangeStyle(settings, cell + "text-align:left;font-weight:600;" + CanopyStaticStyles.Mono)).Append('>')
            .Append(Encode(list.GroupByFolder ? name : item.Path));
        if (item.PreviousPath != null) html.Append("<br><span").Append(ChangeStyle(settings, styles.MutedText)).Append('>')
            .Append(Encode(labels.ChangeFrom.Replace("{path}", item.PreviousPath))).Append("</span>");
        if (item.Secondary != null) html.Append("<br><span").Append(ChangeStyle(settings, styles.MutedText + "font-family:inherit;")).Append('>')
            .Append(Encode(item.Secondary)).Append("</span>");
        html.Append("</th><td").Append(ChangeStyle(settings, cell + "white-space:nowrap;text-align:right;")).Append('>')
            .Append(Encode(Pair(ChangeSize(item.Before, settings), ChangeSize(item.After, settings))));
        html.Append("</td><td").Append(ChangeStyle(settings, cell + "white-space:nowrap;" + CanopyStaticStyles.Mono)).Append('>')
            .Append(Encode(Pair(item.Before?.Hash is string h ? CanopyChangeFormat.Short(h, list.HashLength) : null, item.After?.Hash is string k ? CanopyChangeFormat.Short(k, list.HashLength) : null)))
            .Append("</td><td").Append(ChangeStyle(settings, cell)).Append('>');
        var first = true;
        foreach (var flag in item.Flags) {
            if (!first) html.Append("<br>");
            first = false;
            html.Append("<span").Append(ChangeStyle(settings, styles.Badge(flag.Tone.WireName() == null ? Tone.Warning : flag.Tone) + "margin-left:0;font-weight:600;"))
                .Append(">⚑ ").Append(Encode(flag.Label)).Append("</span> ").Append(Encode(flag.Reason));
        }
        html.Append("</td></tr>");
    }

    private static void AppendChangeDetails(StringBuilder html, CanopyChangeItem item, bool groupByFolder, CanopyStaticStyles styles, CanopyLabels labels, CanopyStaticHtmlOptions settings) {
        var rows = new List<(string Label, string? Before, string? After, string? Note, Tone Tone, bool Mono)>();
        if (item.Before?.Size != null || item.After?.Size != null) rows.Add((labels.ChangeSize, ChangeSize(item.Before, settings), ChangeSize(item.After, settings), null, default, false));
        if (!string.IsNullOrEmpty(item.Before?.Hash) || !string.IsNullOrEmpty(item.After?.Hash))
            rows.Add((labels.ChangeHash, item.Before?.Hash, item.After?.Hash, null, default, true));
        if (item.Before?.Time != null || item.After?.Time != null)
            rows.Add((labels.ChangeTime, ChangeTime(item.Before, labels), ChangeTime(item.After, labels), null, default, false));
        foreach (var fact in item.Facts) rows.Add((fact.Label, fact.Before, fact.After, fact.Note, fact.Tone, false));
        var diff = settings.IncludeChangeDiffs ? item.Diff : null;
        if (rows.Count == 0 && diff == null) return;

        html.Append("<tr><td colspan=\"5\"").Append(ChangeStyle(settings, styles.Detail)).Append('>');
        if (rows.Count != 0) {
            var name = groupByFolder ? CanopyChangeFormat.Split(item.Path).Name : item.Path;
            var before = item.Kind != CanopyChangeKind.Added || rows.Exists(row => row.Before != null);
            var after = item.Kind != CanopyChangeKind.Removed || rows.Exists(row => row.After != null);
            html.Append("<table aria-label=\"").Append(Encode(labels.ChangeDetails.Replace("{name}", name))).Append('"')
                .Append(ChangeStyle(settings, styles.InnerTable)).Append("><thead><tr><th scope=\"col\"")
                .Append(ChangeStyle(settings, styles.InnerHeader)).Append("></th>");
            var header = ChangeStyle(settings, styles.InnerHeader);
            if (before) html.Append("<th scope=\"col\"").Append(header).Append('>').Append(Encode(labels.ChangeBefore)).Append("</th>");
            if (after) html.Append("<th scope=\"col\"").Append(header).Append('>').Append(Encode(labels.ChangeAfter)).Append("</th>");
            html.Append("</tr></thead><tbody>");
            foreach (var row in rows) {
                html.Append("<tr><th scope=\"row\"").Append(ChangeStyle(settings, styles.PropertyName)).Append('>').Append(Encode(row.Label)).Append("</th>");
                if (before) AppendChangeValue(html, row.Before, after ? null : row.Note, after ? default : row.Tone, row.Mono, styles, settings);
                if (after) AppendChangeValue(html, row.After, row.Note, row.Tone, row.Mono, styles, settings);
                html.Append("</tr>");
            }

            html.Append("</tbody></table>");
        }
        if (diff != null) AppendDiff(html, diff, styles, diff.Labels ?? labels, settings, diff.Label);
        html.Append("</td></tr>");
    }

    private static void AppendChangeValue(StringBuilder html, string? value, string? note, Tone tone, bool mono, CanopyStaticStyles styles, CanopyStaticHtmlOptions settings) {
        var css = styles.InnerCell;
        if (mono && value != null) css += CanopyStaticStyles.Mono + "overflow-wrap:anywhere;";
        if (tone.WireName() != null) css += styles.ToneColor(tone);
        html.Append("<td").Append(ChangeStyle(settings, css)).Append('>').Append(Encode(value ?? "—"));
        if (note != null) html.Append("<div").Append(ChangeStyle(settings, styles.MutedText)).Append('>').Append(Encode(note)).Append("</div>");
        html.Append("</td>");
    }

    private static string? ChangeSize(CanopyChangeVersion? version, CanopyStaticHtmlOptions settings) =>
        version?.Size is long size ? CanopyChangeFormat.Size(size, settings.Culture) : null;

    private static string? ChangeTime(CanopyChangeVersion? version, CanopyLabels labels) =>
        version?.Time is DateTimeOffset time ? CanopyChangeFormat.Time(time, labels) : null;

    /// <summary>A value before and after: "a → b", or the one that exists.</summary>
    private static string Pair(string? left, string? right) => left == null ? right ?? string.Empty : right == null || left == right ? left : left + " → " + right;
}
