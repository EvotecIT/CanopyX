using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

namespace CanopyX.Rendering;

public static partial class CanopyStaticHtml {
    /// <summary>Prints supplied records and their details in document order, sharing one remaining data-row budget.
    /// The return value counts records of this grid only; wrappers and records of nested views do not alter its total.</summary>
    private static int AppendGridRecords(StringBuilder html, CanopyDataGridView view, IList<CanopyGridRow> rows,
        CanopyColumn[] columns, CanopyStaticHtmlOptions settings, CanopyStaticStyles styles, ref int remaining,
        List<IReadOnlyList<string>>? captured, StringBuilder? detailText, out bool complete, IEnumerable<CanopyGridRow>? statsRows = null,
        IReadOnlyDictionary<CanopyGridRow, string>? headings = null) {
        var formats = view.FormatRules.Count > 0 ? new CanopyFormatEvaluator(view, statsRows ?? rows) : null;
        var reference = (settings.ReferenceTime ?? view.ReferenceTime ?? DateTimeOffset.UtcNow).UtcDateTime;
        var shown = 0;
        complete = true;
        foreach (var row in rows) {
            if (remaining == 0) break;
            if (headings != null && headings.TryGetValue(row, out var heading)) {
                // A row group per heading, so scope="rowgroup" covers that group's records only.
                if (shown > 0) html.Append("</tbody><tbody>");
                html.Append("<tr><th scope=\"rowgroup\" colspan=\"").Append(columns.Length).Append("\" style=\"").Append(styles.Section)
                    .Append("white-space:normal;\">").Append(Encode(heading)).Append("</th></tr>");
            }
            remaining--; shown++;
            CaptureRow(AppendGridRow(html, view, row, columns, styles, formats?.Evaluate(row), detailText != null, reference), captured, detailText);
            if (view.Reporting?.Detail is { Print: true } definition) {
                var detail = AppendGridDetail(html, definition, row.Detail, columns.Length, settings, styles, view.Labels,
                    ref remaining, out var detailComplete);
                if (detail != null) CaptureRow(detail, captured, detailText);
                complete &= detailComplete;
            }
        }
        complete &= shown == rows.Count;
        return shown;
    }

    /// <summary>The shared cell presentation owner for outer and nested grids: presenters, formatting, highlights,
    /// metadata and captured text all follow the same path.</summary>
    private static IReadOnlyList<string> AppendGridRow(StringBuilder html, CanopyDataGridView view, CanopyGridRow row,
        CanopyColumn[] columns, CanopyStaticStyles styles, CanopyFormatOutcome? outcome, bool inner, DateTime reference) {
        var printedCells = new List<string>(columns.Length);
        var rowRule = CanopyGridHighlights.Find(view, row, null, reference);
        var rowTone = rowRule != null && rowRule.Tone != Tone.None ? rowRule.Tone : row.Tone;
        html.Append("<tr");
        var rowFormat = (inner ? string.Empty : styles.NextRow()) + FormatRowStyle(outcome, styles);
        if (rowTone != Tone.None || rowFormat.Length != 0) html.Append(" style=\"").Append(styles.ToneColor(rowTone)).Append(Encode(rowFormat)).Append('"');
        html.Append('>');
        var first = true;
        foreach (var column in columns) {
            var paint = outcome?.Cell(column.Id);
            row.Cells.TryGetValue(column.Id, out var cell);
            var rule = CanopyGridHighlights.Find(view, row, column.Id, reference);
            var tone = rule != null && rule.Tone != Tone.None ? rule.Tone : column.ValueTone(cell);
            // The row header column's cells are row headers, as the browser grid marks them (role rowheader).
            var cellTag = column.RowHeader ? "th" : "td";
            html.Append('<').Append(cellTag).Append(column.RowHeader ? " scope=\"row\"" : string.Empty).Append(" style=\"")
                .Append((inner ? styles.InnerCell : styles.Cell)).Append(column.RowHeader ? "font-weight:inherit;text-align:inherit;" : string.Empty)
                .Append(Align(column)).Append(styles.ToneColor(tone)).Append(Encode(FormatCellStyle(paint, outcome?.Row, first, styles)));
            // A static table can't scroll. A long code breaks, and wrapped text keeps a width it can be read at.
            if (column.Wrap) html.Append("white-space:pre-wrap;overflow-wrap:anywhere;min-width:14em;");
            else if (column.Monospace) html.Append("overflow-wrap:anywhere;min-width:8em;");
            if (column.Monospace) html.Append(styles.MonoCell);
            html.Append('"');
            var title = FormatTitle(column.NumericTone(cell)?.Label ?? cell?.Title, paint, outcome?.Row, first);
            if (title != null) html.Append(" title=\"").Append(Encode(title)).Append('"');
            var text = new StringBuilder();
            html.Append('>');
            AppendFormatBefore(html, paint, outcome?.Row, first, styles, text);
            if (paint?.BarValue == false) html.Append("<span style=\"position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;\">");
            var template = view.Layout?.Mode == CanopyLayoutMode.Cards && view.CardTemplate != null && view.CardTemplate.Slots.TryGetValue(column.Id, out var slotTemplate) ? slotTemplate : null;
            var displayed = template == null ? GridPresenterText(view, row, column, cell) : CanopyCardTemplate.Format(template, id => {
                row.Cells.TryGetValue(id, out var value);
                return value?.DisplayText(view.GetColumn(id), view.Labels) ?? string.Empty;
            });
            var presenter = column.Presenter;
            row.Cells.TryGetValue(presenter?.HrefColumn ?? column.Id, out var linkCell);
            var url = linkCell?.Value as string;
            var link = template == null && presenter?.Kind == CanopyGridPresenterKind.Link && IsSafeReportUrl(url);
            var newWindow = link && presenter!.NewWindow;
            // Without a link presenter or host renderer, the cell's own address, then the column's template, link the text,
            // as they do for wrapped text and relative times.
            if (!link && template == null && (presenter == null || presenter.Kind == CanopyGridPresenterKind.LongText ||
                presenter.Kind == CanopyGridPresenterKind.RelativeTime) && displayed.Length != 0 &&
                (displayed != "\u2014" || cell?.DisplayText(column, view.Labels, view.NamedZone).Length > 0) &&
                column.LinkAddress(cell, id => row.Cells.TryGetValue(id, out var other) ? other : null) is string address) {
                url = address; link = true; newWindow = column.LinkNewWindow;
            }
            if (link) {
                html.Append("<a href=\"").Append(Encode(url!)).Append('"');
                if (newWindow) html.Append(" target=\"_blank\" rel=\"noopener noreferrer\"");
                var inheritsColor = styles.ToneColor(tone).Length != 0 || styles.ToneColor(rowTone).Length != 0
                    || paint?.Tone.WireName() != null;
                html.Append(" style=\"").Append(inheritsColor ? "color:inherit;" : styles.Link).Append("\">");
            }
            if (template != null || !AppendComparisonCell(html, text, view, row, column, cell) && !AppendPresenterBlock(html, column, cell, displayed, text))
                AppendVisibleText(html, displayed, text);
            if (link) html.Append("</a>");
            if (template == null && cell != null && cell.HasBadges) AppendBadges(html, cell.Badges, styles, text);
            if (paint?.BarValue == false) html.Append("</span>");
            AppendFormatAfter(html, paint, outcome?.Row, first, styles, text);
            html.Append("</").Append(cellTag).Append('>');
            first = false;
            printedCells.Add(text.ToString());
        }
        html.Append("</tr>");
        return printedCells.AsReadOnly();
    }

    private static void CaptureRow(IReadOnlyList<string> row, List<IReadOnlyList<string>>? captured, StringBuilder? detailText) {
        captured?.Add(row);
        if (detailText == null) return;
        foreach (var cell in row) {
            if (cell.Length == 0) continue;
            if (detailText.Length > 0) detailText.Append(' ');
            detailText.Append(cell);
        }
    }
}
