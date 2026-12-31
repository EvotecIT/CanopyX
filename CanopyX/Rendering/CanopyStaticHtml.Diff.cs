using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace CanopyX.Rendering;

public static partial class CanopyStaticHtml {
    /// <summary>
    /// Renders a text diff for email, print and Office as a script-free table. Each line has up to two line numbers and a change
    /// sign. Changed words use <c>del</c> and <c>ins</c>, and folded unchanged regions show their line count.
    /// </summary>
    /// <param name="diff">The diff.</param>
    /// <param name="options">Caption, row limit, theme, culture, stylesheet and link to the full report.</param>
    /// <returns>The fallback table.</returns>
    /// <exception cref="ArgumentNullException"><paramref name="diff"/> is null.</exception>
    /// <exception cref="InvalidOperationException">The diff is not valid.</exception>
    public static string RenderDiff(CanopyTextDiff diff, CanopyStaticHtmlOptions? options = null) {
        if (diff == null) throw new ArgumentNullException(nameof(diff));
        diff.Validate();
        var settings = options ?? new CanopyStaticHtmlOptions();
        var html = new StringBuilder(1024);
        AppendDiff(html, diff, new CanopyStaticStyles(settings), diff.Labels ?? new CanopyLabels(), settings, settings.Caption ?? diff.Label);
        return html.ToString();
    }

    private static string ChangeStyle(CanopyStaticHtmlOptions settings, string css) =>
        settings.ChangeStyleSheet?.Attribute(css) ?? (" style=\"" + css + "\"");

    private static void AppendDiff(StringBuilder html, CanopyTextDiff diff, CanopyStaticStyles styles, CanopyLabels labels, CanopyStaticHtmlOptions settings, string caption) {
        html.Append("<table cellpadding=\"0\" cellspacing=\"0\" border=\"0\"")
            .Append(ChangeStyle(settings, styles.Table + CanopyStaticStyles.PrintColors + "min-width:320px;")).Append('>');
        if (caption.Length != 0) html.Append("<caption").Append(ChangeStyle(settings, styles.Caption)).Append('>').Append(Encode(caption)).Append("</caption>");
        var rows = diff.Content == CanopyDiffContent.Text ? CanopyDiffRows.Build(diff) : null;
        var path = diff.Path == null ? null : diff.PreviousPath != null && diff.PreviousPath != diff.Path ? diff.PreviousPath + " → " + diff.Path : diff.Path;
        html.Append("<thead><tr><th colspan=\"4\" scope=\"col\"").Append(ChangeStyle(settings, styles.Section + "white-space:normal;")).Append('>');
        if (path != null) html.Append("<span").Append(ChangeStyle(settings, CanopyStaticStyles.Mono + "font-weight:600;")).Append('>').Append(Encode(path)).Append("</span> ");
        if (rows != null) {
            int added = 0, removed = 0;
            foreach (var row in rows) {
                if (row.Gap != 0) continue;
                if (row.Kind == CanopyDiffLineKind.Added) added++;
                if (row.Kind == CanopyDiffLineKind.Removed) removed++;
            }
            html.Append("<span").Append(ChangeStyle(settings, styles.ToneText(Tone.Success))).Append(">+").Append(added.ToString("N0", settings.Culture))
                .Append("</span> <span").Append(ChangeStyle(settings, styles.ToneText(Tone.Danger))).Append(">−").Append(removed.ToString("N0", settings.Culture)).Append("</span>");
        }

        html.Append("</th></tr></thead><tbody>");
        AppendDiffNotes(html, diff, rows?.Count ?? 0, styles, labels, settings);
        var lines = rows == null || rows.Count == 0 ? 0 : AppendDiffLines(html, rows, styles, labels, settings);
        html.Append("</tbody>");
        if (lines > settings.MaxRows) {
            html.Append("<tbody>");
            AppendChangeOverflow(html, settings.MaxRows, lines, 4, settings, styles, labels);
            html.Append("</tbody>");
        }
        html.Append("</table>");
    }

    private static void AppendDiffNotes(StringBuilder html, CanopyTextDiff diff, int rowCount, CanopyStaticStyles styles, CanopyLabels labels, CanopyStaticHtmlOptions settings) {
        var note = diff.Content switch {
            CanopyDiffContent.Binary => diff.Message ?? labels.ChangeBinary,
            CanopyDiffContent.Unavailable => diff.Message ?? labels.ChangeUnavailable,
            CanopyDiffContent.Identical => diff.Message ?? labels.ChangeIdentical,
            _ => rowCount == 0 ? labels.ChangeIdentical : diff.Message
        };
        void WriteNote(string text, string css) => html.Append("<tr><td colspan=\"4\"").Append(ChangeStyle(settings, css)).Append('>').Append(Encode(text)).Append("</td></tr>");
        if (note != null) WriteNote(note, styles.Note);
        foreach (var item in diff.Notes) WriteNote(item.Text, styles.Note + styles.ToneText(item.Tone.WireName() == null ? Tone.Info : item.Tone));
        if (diff.Truncated) WriteNote(labels.ChangeTruncated, styles.Note + styles.ToneText(Tone.Warning));
    }

    private static int AppendDiffLines(StringBuilder html, List<CanopyDiffRows.Row> rows, CanopyStaticStyles styles, CanopyLabels labels, CanopyStaticHtmlOptions settings) {
        const string number = "padding:1px 6px;text-align:right;vertical-align:top;white-space:nowrap;font-size:11px;" + CanopyStaticStyles.Mono;
        const string code = "padding:1px 8px;white-space:pre-wrap;word-break:break-all;font-size:12px;" + CanopyStaticStyles.Mono;
        var gap = ChangeStyle(settings, "padding:2px 8px;font-size:12px;" + styles.DiffGap);
        (string Number, string Sign, string Code, string Mark, string Symbol) For(CanopyDiffLineKind kind, string symbol) {
            var gutter = number + styles.DiffGutter(kind);
            return (ChangeStyle(settings, gutter), ChangeStyle(settings, gutter + "text-align:center;font-weight:700;"),
                ChangeStyle(settings, code + styles.DiffLine(kind)),
                kind == CanopyDiffLineKind.Context ? string.Empty : ChangeStyle(settings, styles.DiffMark(kind)), symbol);
        }
        var lineStyles = new[] { For(CanopyDiffLineKind.Context, " "), For(CanopyDiffLineKind.Removed, "−"), For(CanopyDiffLineKind.Added, "+") };
        var lines = 0;
        foreach (var row in rows) {
            if (row.Gap > 0) {
                // With the lines beyond the limit, omit their folded regions too.
                if (lines >= settings.MaxRows) continue;
                var text = CanopyPlural.Pick(labels.ChangeHiddenLines, row.Gap, settings.Culture).Replace("{count}", row.Gap.ToString("N0", settings.Culture));
                html.Append("<tr><td colspan=\"4\"").Append(gap).Append(">⋯ ").Append(Encode(text)).Append("</td></tr>");
                continue;
            }

            if (++lines > settings.MaxRows) continue;
            var style = lineStyles[(int)row.Kind];
            html.Append("<tr><td").Append(style.Number).Append('>').Append(row.Before?.ToString(CultureInfo.InvariantCulture))
                .Append("</td><td").Append(style.Number).Append('>').Append(row.After?.ToString(CultureInfo.InvariantCulture))
                .Append("</td><td").Append(style.Sign).Append('>').Append(style.Symbol).Append("</td><td").Append(style.Code).Append('>');
            AppendMarked(html, row, style.Mark);
            html.Append("</td></tr>");
        }
        return lines;
    }

    private static void AppendMarked(StringBuilder html, CanopyDiffRows.Row row, string mark) {
        if (row.Marks == null || row.Marks.Count == 0) { html.Append(Encode(row.Text)); return; }
        var tag = row.Kind == CanopyDiffLineKind.Removed ? "del" : "ins";
        var at = 0;
        foreach (var (start, end) in row.Marks) {
            html.Append(Encode(row.Text.Substring(at, start - at))).Append('<').Append(tag).Append(mark).Append('>')
                .Append(Encode(row.Text.Substring(start, end - start))).Append("</").Append(tag).Append('>');
            at = end;
        }
        html.Append(Encode(row.Text.Substring(at)));
    }

    private static void AppendChangeOverflow(StringBuilder html, int shown, long total, int columns,
        CanopyStaticHtmlOptions settings, CanopyStaticStyles styles, CanopyLabels labels) {
        html.Append("<tr><td colspan=\"").Append(columns).Append('"').Append(ChangeStyle(settings, styles.Note)).Append('>');
        AppendOverflowContent(html, shown, total, settings, styles, labels, settings.ChangeStyleSheet);
        html.Append("</td></tr>");
    }
}
