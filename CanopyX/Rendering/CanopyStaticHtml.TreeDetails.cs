using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;

namespace CanopyX.Rendering;

public static partial class CanopyStaticHtml {
    /// <summary>What the details of one tree share while they are written: the rows left of MaxRows, and the visible text.</summary>
    private sealed class TreeDetailState {
        internal TreeDetailState(CanopyLabels labels, CanopyStaticStyles styles, int remaining) {
            Labels = labels;
            Styles = styles;
            Remaining = remaining;
        }

        internal CanopyLabels Labels { get; }
        internal CanopyStaticStyles Styles { get; }
        internal StringBuilder Text { get; } = new StringBuilder();
        internal int Remaining { get; set; }
        internal bool Complete { get; set; } = true;
    }

    /// <summary>
    /// The details of a tree with a details pane, after its outline: one table for each shown node that carries more than its row does,
    /// with the hidden columns and the record fields. They share MaxRows with the outline, and a note says when some were left out.
    /// </summary>
    /// <returns>Whether every value was written in full.</returns>
    private static bool AppendTreeDetails(StringBuilder html, CanopyTreeView view, List<(CanopyNode Node, int Level)> rows, List<IReadOnlyList<string>> printedRows,
        CanopyStaticHtmlOptions options, CanopyStaticStyles styles) {
        var fields = view.Columns.Where((column, index) => index > 0 && column.Hidden && column.ShowInDrawer).Concat(view.Record?.Fields ?? Enumerable.Empty<CanopyColumn>()).ToList();
        if (fields.Count == 0) return true;
        var state = new TreeDetailState(view.Labels, styles, options.MaxRows - rows.Count);
        int shown = 0;
        long total = 0;
        foreach (var (node, _) in rows) {
            if (node.Detail != null) continue;
            var values = new List<(CanopyColumn Field, CanopyCell Cell)>();
            foreach (var field in fields) {
                CanopyCell? cell = null;
                if (node.HasFields) node.Fields.TryGetValue(field.Id, out cell);
                if (cell == null && node.HasCells) node.Cells.TryGetValue(field.Id, out cell);
                if (cell != null && !IsBlankDetail(cell, field, state)) values.Add((field, cell));
            }
            if (values.Count == 0) continue;
            // A collection without rows of its own is one line, which counts what it leaves out itself.
            total += values.Sum(item => item.Cell.Records == null || item.Cell.Records.Rows.Count == 0 ? 1L : Math.Max(item.Cell.Records.Rows.Count, item.Cell.Records.Total ?? 0));
            if (state.Remaining <= 0) continue;
            state.Text.Clear();
            html.Append("<table cellpadding=\"0\" cellspacing=\"0\" border=\"0\" style=\"").Append(styles.Table).Append("margin-top:16px;\"><caption style=\"").Append(styles.Caption).Append("\">");
            AppendVisibleText(html, node.Label, state.Text, true);
            html.Append("</caption><tbody>");
            foreach (var (field, cell) in values) {
                if (state.Remaining <= 0) break;
                if (cell.Records == null || cell.Records.Rows.Count == 0) {
                    // The nodes of a tree collection count, not the line that holds them.
                    if (cell.Records == null) state.Remaining--;
                    shown++;
                    html.Append("<tr><th scope=\"row\" style=\"").Append(styles.Cell).Append("text-align:left;font-weight:400;\">");
                    AppendVisibleText(html, field.Header, state.Text, true);
                    html.Append("</th>");
                    AppendDetailValue(html, cell, field, state, styles.Cell);
                    html.Append("</tr>");
                    continue;
                }
                html.Append("<tr><td colspan=\"2\" style=\"").Append(styles.Detail).Append("\">");
                shown += AppendRecordList(html, field.Header, cell.Records, state);
                html.Append("</td></tr>");
            }
            html.Append("</tbody></table>");
            printedRows.Add(Array.AsReadOnly(new[] { state.Text.ToString() }));
        }
        if (total <= shown) return state.Complete;
        html.Append("<table cellpadding=\"0\" cellspacing=\"0\" border=\"0\" style=\"").Append(styles.Table).Append("\"><tbody>");
        AppendOverflow(html, shown, total, 1, options, styles, view.Labels);
        html.Append("</tbody></table>");
        return false;
    }

    /// <summary>A collection as a nested table; a sheet gets a heading before each section and the description under each setting.</summary>
    /// <returns>The number of rows written.</returns>
    private static int AppendRecordList(StringBuilder html, string title, CanopyRecordList list, TreeDetailState state) {
        var styles = state.Styles;
        var sheet = list.Display == CanopyRecordListDisplay.Sheet;
        var section = sheet ? list.Columns.FirstOrDefault(column => column.Id == CanopyPropertySheet.SectionColumn) : null;
        var notes = list.Columns.Where(column => sheet && (column.Id == CanopyPropertySheet.DescriptionColumn || column.Id == CanopyPropertySheet.DetailsColumn)).ToList();
        var columns = list.Columns.Where(column => !column.Hidden && column != section && !notes.Contains(column)).ToList();
        if (state.Text.Length > 0) state.Text.Append(' ');
        BeginDetailTable(html, title, styles, state.Text);
        html.Append("<thead><tr>");
        foreach (var column in columns) {
            html.Append("<th scope=\"col\" style=\"").Append(styles.InnerHeader).Append(Align(column)).Append("\">");
            AppendVisibleText(html, column.Header, state.Text, true);
            html.Append("</th>");
        }
        html.Append("</tr></thead><tbody>");
        var shown = 0;
        object? group = null;
        foreach (var row in list.Rows) {
            if (state.Remaining <= 0) break;
            state.Remaining--;
            shown++;
            // Two sections may share a label, so the section's own value tells them apart.
            if (section != null && row.Cells.TryGetValue(section.Id, out var heading) && heading.DisplayText(section, state.Labels) is { Length: > 0 } name && !Equals(heading.Value, group)) {
                group = heading.Value;
                html.Append("<tr><th scope=\"colgroup\" colspan=\"").Append(columns.Count).Append("\" style=\"").Append(styles.InnerHeader).Append("padding-top:8px;\">");
                AppendVisibleText(html, name, state.Text, true);
                html.Append("</th></tr>");
            }
            html.Append("<tr>");
            foreach (var column in columns) {
                row.Cells.TryGetValue(column.Id, out var cell);
                AppendDetailValue(html, cell, column, state, styles.InnerCell, column == columns[0] ? Notes(row, notes, state) : null);
            }
            html.Append("</tr>");
        }
        html.Append("</tbody></table>");
        return shown;
    }

    private static IEnumerable<string> Notes(CanopyGridRow row, IEnumerable<CanopyColumn> columns, TreeDetailState state) {
        foreach (var column in columns)
            if (row.Cells.TryGetValue(column.Id, out var cell) && !IsBlankDetail(cell, column, state)) yield return DetailText(cell, column, state);
    }

    private static void AppendDetailValue(StringBuilder html, CanopyCell? cell, CanopyColumn column, TreeDetailState state, string style, IEnumerable<string>? notes = null) {
        var styles = state.Styles;
        var tone = styles.ToneColor(column.ValueTone(cell));
        html.Append("<td style=\"").Append(style).Append(Align(column)).Append(tone).Append("\">");
        if (cell != null) {
            var link = CanopyLinkAddress.IsSafe(cell.Href) ? cell.Href : null;
            if (link != null) html.Append("<a href=\"").Append(Encode(link)).Append("\" style=\"").Append(tone.Length != 0 ? "color:inherit;" : styles.Link).Append("\">");
            AppendVisibleText(html, DetailText(cell, column, state), state.Text, true);
            if (link != null) html.Append("</a>");
            if (cell.HasBadges) AppendBadges(html, cell.Badges, styles, state.Text);
        }
        foreach (var note in notes ?? Enumerable.Empty<string>()) {
            html.Append("<br><span style=\"").Append(styles.Hidden).Append("\">");
            AppendVisibleText(html, note, state.Text, true);
            html.Append("</span>");
        }
        html.Append("</td>");
    }

    /// <summary>Whether a value has nothing to show. A collection whose rows are not loaded has: their number. Looking does not use up rows.</summary>
    private static bool IsBlankDetail(CanopyCell cell, CanopyColumn column, TreeDetailState state) {
        if (cell.HasBadges) return false;
        if (cell.Records != null) return cell.Records.Rows.Count + cell.Records.Roots.Count == 0 && !(cell.Records.Total > 0);
        return DetailText(cell, column, new TreeDetailState(state.Labels, state.Styles, 1)).Length == 0;
    }

    /// <summary>A value on one line, as the record panel copies it: structured values are flattened.</summary>
    private static string DetailText(CanopyCell? cell, CanopyColumn column, TreeDetailState state) {
        if (cell == null) return string.Empty;
        if (!cell.IsStructured) return cell.DisplayText(column, state.Labels);
        if (cell.Items.Count > 0) return string.Join(", ", cell.Items.Select(item => DetailText(item, column, state)));
        if (cell.Fields.Count > 0) return string.Join("; ", cell.Fields.Select(field => field.Name + ": " + DetailText(field.Value, Scalar(field.Kind), state)));
        if (cell.Changes.Count > 0) return string.Join("; ", cell.Changes.Select(change => change.Name + ": " + DetailText(change.Before, Scalar(change.Kind), state) + " → " + DetailText(change.After, Scalar(change.Kind), state)));
        if (cell.Events.Count > 0) return string.Join("; ", cell.Events.Select(item => string.Join(" · ", new[] {
            item.Time is DateTime time ? new CanopyCell(time).DisplayText(CanopyColumnKind.DateTime, state.Labels) : null, item.Kind, item.Actor, item.Summary
        }.Where(part => !string.IsNullOrEmpty(part)))));
        if (cell.Records != null) return RecordsText(cell.Records, state);
        return cell.DisplayText(column, state.Labels);
    }

    /// <summary>A collection inside another value: each row's shown columns, and the number of rows left out.</summary>
    private static string RecordsText(CanopyRecordList list, TreeDetailState state) {
        var columns = list.Columns.Where(column => !column.Hidden).ToList();
        var lines = new List<string>();
        void Add(IDictionary<string, CanopyCell> cells, string? label) {
            state.Remaining--;
            lines.Add(string.Join(" · ", columns.Select((column, index) => index == 0 && label != null ? label :
                cells.TryGetValue(column.Id, out var cell) ? NestedText(cell, column, state) : string.Empty).Where(text => text.Length > 0)));
        }
        long total = 0;
        foreach (var row in list.Rows) {
            total++;
            if (state.Remaining > 0) Add(row.Cells, null);
        }
        // A tree in reading order: each node's label takes the first column.
        var pending = new Stack<CanopyNode>(list.Roots.Reverse());
        while (pending.Count > 0) {
            var node = pending.Pop();
            total++;
            if (state.Remaining > 0) Add(node.Cells, node.Label);
            if (node.HasInlineChildren) foreach (var child in node.Children.Reverse()) pending.Push(child);
        }
        var left = Math.Max(total, list.Total ?? 0) - lines.Count;
        if (left > 0) {
            state.Complete = false;
            lines.Add(state.Labels.RecordMore.Replace("{count}", left.ToString(CultureInfo.InvariantCulture)));
        }
        return string.Join("; ", lines.Where(line => line.Length > 0));
    }

    private static string NestedText(CanopyCell cell, CanopyColumn column, TreeDetailState state) {
        var text = DetailText(cell, column, state);
        return text.Length > 0 || !cell.HasBadges ? text : string.Join(", ", cell.Badges.Select(badge => badge.Text));
    }

    private static CanopyColumn Scalar(CanopyColumnKind kind) => new CanopyColumn("value", "Value") { Kind = kind };
}
