using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;

namespace CanopyX.Rendering;

public static partial class CanopyStaticHtml {
    /// <summary>
    /// The details of a tree with a details pane, after its outline: one table for each shown node that carries more than its row does,
    /// with the hidden columns and the record fields. At most MaxRows lines are written in all, and a note says when some were left out.
    /// </summary>
    private static void AppendTreeDetails(StringBuilder html, CanopyTreeView view, List<(CanopyNode Node, int Level)> rows,
        CanopyStaticHtmlOptions options, CanopyStaticStyles styles) {
        var fields = view.Columns.Where((column, index) => index > 0 && column.Hidden && column.ShowInDrawer).Concat(view.Record?.Fields ?? Enumerable.Empty<CanopyColumn>()).ToList();
        if (fields.Count == 0) return;
        int shown = 0;
        long total = 0;
        foreach (var (node, _) in rows) {
            if (node.Detail != null) continue;
            var values = new List<(CanopyColumn Field, CanopyCell Cell)>();
            foreach (var field in fields) {
                CanopyCell? cell = null;
                if (node.HasFields) node.Fields.TryGetValue(field.Id, out cell);
                if (cell == null && node.HasCells) node.Cells.TryGetValue(field.Id, out cell);
                if (cell != null && !IsBlankDetail(cell, field, view.Labels, options.MaxRows)) values.Add((field, cell));
            }
            if (values.Count == 0) continue;
            total += values.Sum(item => Math.Max(1, item.Cell.Records == null ? 1 : item.Cell.Records.Total ?? item.Cell.Records.Rows.Count));
            if (shown >= options.MaxRows) continue;
            html.Append("<table cellpadding=\"0\" cellspacing=\"0\" border=\"0\" style=\"").Append(styles.Table).Append("margin-top:16px;\"><caption style=\"")
                .Append(styles.Caption).Append("\">").Append(Encode(node.Label)).Append("</caption><tbody>");
            foreach (var (field, cell) in values) {
                if (shown >= options.MaxRows) break;
                if (cell.Records == null || cell.Records.Rows.Count == 0) {
                    html.Append("<tr><th scope=\"row\" style=\"").Append(styles.Cell).Append("text-align:left;font-weight:400;\">").Append(Encode(field.Title)).Append("</th>");
                    AppendDetailValue(html, cell, field, styles, view.Labels, options.MaxRows, styles.Cell);
                    html.Append("</tr>");
                    shown++;
                    continue;
                }
                html.Append("<tr><td colspan=\"2\" style=\"").Append(styles.Detail).Append("\">");
                AppendRecordList(html, field.Title, cell.Records, options, styles, view.Labels, ref shown);
                html.Append("</td></tr>");
            }
            html.Append("</tbody></table>");
        }
        if (total <= shown) return;
        html.Append("<table cellpadding=\"0\" cellspacing=\"0\" border=\"0\" style=\"").Append(styles.Table).Append("\"><tbody>");
        AppendOverflow(html, shown, total, 1, options, styles, view.Labels);
        html.Append("</tbody></table>");
    }

    /// <summary>A collection as a nested table; a sheet gets a heading before each section and the description under each setting.</summary>
    private static void AppendRecordList(StringBuilder html, string title, CanopyRecordList list, CanopyStaticHtmlOptions options,
        CanopyStaticStyles styles, CanopyLabels labels, ref int shown) {
        var sheet = list.Display == CanopyRecordListDisplay.Sheet;
        var section = sheet ? list.Columns.FirstOrDefault(column => column.Id == CanopyPropertySheet.SectionColumn) : null;
        var notes = list.Columns.Where(column => sheet && (column.Id == CanopyPropertySheet.DescriptionColumn || column.Id == CanopyPropertySheet.DetailsColumn)).ToList();
        var columns = list.Columns.Where(column => !column.Hidden && column != section && !notes.Contains(column)).ToList();
        BeginDetailTable(html, title, styles, new StringBuilder());
        html.Append("<thead><tr>");
        foreach (var column in columns) html.Append("<th scope=\"col\" style=\"").Append(styles.InnerHeader).Append(Align(column)).Append("\">").Append(Encode(column.Title)).Append("</th>");
        html.Append("</tr></thead><tbody>");
        string? group = null;
        foreach (var row in list.Rows) {
            if (shown >= options.MaxRows) break;
            shown++;
            if (section != null && row.Cells.TryGetValue(section.Id, out var heading) && heading.DisplayText(section, labels) is string name && name != group) {
                group = name;
                html.Append("<tr><th scope=\"colgroup\" colspan=\"").Append(columns.Count).Append("\" style=\"").Append(styles.InnerHeader).Append("padding-top:8px;\">").Append(Encode(name)).Append("</th></tr>");
            }
            html.Append("<tr>");
            foreach (var column in columns) {
                row.Cells.TryGetValue(column.Id, out var cell);
                AppendDetailValue(html, cell, column, styles, labels, options.MaxRows, styles.InnerCell, column == columns[0] ? Notes(row, notes, labels, options.MaxRows) : null);
            }
            html.Append("</tr>");
        }
        html.Append("</tbody></table>");
    }

    private static IEnumerable<string> Notes(CanopyGridRow row, IEnumerable<CanopyColumn> columns, CanopyLabels labels, int max) {
        foreach (var column in columns)
            if (row.Cells.TryGetValue(column.Id, out var cell) && !IsBlankDetail(cell, column, labels, max)) yield return DetailText(cell, column, labels, max);
    }

    private static void AppendDetailValue(StringBuilder html, CanopyCell? cell, CanopyColumn column, CanopyStaticStyles styles, CanopyLabels labels, int max, string style, IEnumerable<string>? notes = null) {
        var tone = styles.ToneColor(column.ValueTone(cell));
        html.Append("<td style=\"").Append(style).Append(Align(column)).Append(tone).Append("\">");
        if (cell != null) {
            var link = CanopyLinkAddress.IsSafe(cell.Href) ? cell.Href : null;
            if (link != null) html.Append("<a href=\"").Append(Encode(link)).Append("\" style=\"").Append(tone.Length != 0 ? "color:inherit;" : styles.Link).Append("\">");
            html.Append(Encode(DetailText(cell, column, labels, max)));
            if (link != null) html.Append("</a>");
            if (cell.HasBadges) AppendBadges(html, cell.Badges, styles);
        }
        foreach (var note in notes ?? Enumerable.Empty<string>()) html.Append("<br><span style=\"").Append(styles.Hidden).Append("\">").Append(Encode(note)).Append("</span>");
        html.Append("</td>");
    }

    private static bool IsBlankDetail(CanopyCell cell, CanopyColumn column, CanopyLabels labels, int max) =>
        !cell.HasBadges && (cell.Records != null ? cell.Records.Rows.Count + cell.Records.Roots.Count == 0 : DetailText(cell, column, labels, max).Length == 0);

    /// <summary>A value on one line, as the record panel copies it: structured values are flattened, a collection to at most max rows.</summary>
    private static string DetailText(CanopyCell? cell, CanopyColumn column, CanopyLabels labels, int max) {
        if (cell == null) return string.Empty;
        if (!cell.IsStructured) return cell.DisplayText(column, labels);
        if (cell.Items.Count > 0) return string.Join(", ", cell.Items.Select(item => DetailText(item, column, labels, max)));
        if (cell.Fields.Count > 0) return string.Join("; ", cell.Fields.Select(field => field.Name + ": " + DetailText(field.Value, Scalar(field.Kind), labels, max)));
        if (cell.Changes.Count > 0) return string.Join("; ", cell.Changes.Select(change => change.Name + ": " + DetailText(change.Before, Scalar(change.Kind), labels, max) + " → " + DetailText(change.After, Scalar(change.Kind), labels, max)));
        if (cell.Events.Count > 0) return string.Join("; ", cell.Events.Select(item => string.Join(" · ", new[] {
            item.Time is DateTime time ? new CanopyCell(time).DisplayText(CanopyColumnKind.DateTime, labels) : null, item.Kind, item.Actor, item.Summary
        }.Where(part => !string.IsNullOrEmpty(part)))));
        if (cell.Records != null) return RecordsText(cell.Records, labels, max);
        return cell.DisplayText(column, labels);
    }

    /// <summary>A collection inside another value: each row's shown columns, and the number of rows left out.</summary>
    private static string RecordsText(CanopyRecordList list, CanopyLabels labels, int max) {
        var columns = list.Columns.Where(column => !column.Hidden).ToList();
        string Row(IDictionary<string, CanopyCell> cells, string? label) => string.Join(" · ", columns
            .Select((column, index) => index == 0 && label != null ? label : cells.TryGetValue(column.Id, out var cell) ? NestedText(cell, column, labels, max) : string.Empty)
            .Where(text => text.Length > 0));
        var lines = new List<string>();
        long total = list.Rows.Count;
        foreach (var row in list.Rows.Take(max)) lines.Add(Row(row.Cells, null));
        if (list.Roots.Count > 0) {
            // A tree in reading order: each node's label takes the first column.
            var pending = new Stack<CanopyNode>(list.Roots.Reverse());
            for (total = 0; pending.Count > 0; total++) {
                var node = pending.Pop();
                if (total < max) lines.Add(Row(node.Cells, node.Label));
                if (node.HasInlineChildren) foreach (var child in node.Children.Reverse()) pending.Push(child);
            }
        } else {
            total = Math.Max(total, list.Total ?? 0);
        }
        var left = total - lines.Count;
        if (left > 0) lines.Add(labels.RecordMore.Replace("{count}", left.ToString(CultureInfo.InvariantCulture)));
        return string.Join("; ", lines.Where(line => line.Length > 0));
    }

    private static string NestedText(CanopyCell cell, CanopyColumn column, CanopyLabels labels, int max) {
        var text = DetailText(cell, column, labels, max);
        return text.Length > 0 || !cell.HasBadges ? text : string.Join(", ", cell.Badges.Select(badge => badge.Text));
    }

    private static CanopyColumn Scalar(CanopyColumnKind kind) => new CanopyColumn("value", "Value") { Kind = kind };
}
