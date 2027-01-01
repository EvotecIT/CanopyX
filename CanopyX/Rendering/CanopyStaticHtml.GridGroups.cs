using System;
using System.Collections.Generic;
using System.Linq;

namespace CanopyX.Rendering;

public static partial class CanopyStaticHtml {
    /// <summary>
    /// The heading of each group's first row for a fixed grouping, or null when there is none or the supplied rows interleave
    /// groups: this renderer does not reorder records. Counts appear only when the rows are the complete result.
    /// </summary>
    private static IReadOnlyDictionary<CanopyGridRow, string>? GroupHeadings(CanopyDataGridView view, IList<CanopyGridRow> rows,
        int? matching, int offset, CanopyStaticHtmlOptions settings) {
        var grouping = view.Reporting?.Grouping;
        if (grouping == null || rows.Count == 0) return null;
        var column = view.GetColumn(grouping.Column);
        var firsts = new List<(CanopyGridRow Row, CanopyCell? Cell, int Count)>();
        var seen = new HashSet<(Type?, object?)>();
        (Type?, object?) last = default;
        foreach (var row in rows) {
            row.Cells.TryGetValue(column.Id, out var cell);
            var raw = CanopyGridValues.Normalize(cell?.Value);
            // Numbers group as the browser reads them, so 1 and 1.0 are one group whatever type the host used.
            if (raw is long or decimal) raw = Convert.ToDouble(raw, System.Globalization.CultureInfo.InvariantCulture);
            // Dates group by the millisecond, the precision the browser reads.
            if (raw is DateTime at) raw = at.Ticks / TimeSpan.TicksPerMillisecond;
            var key = (raw?.GetType(), raw);
            if (firsts.Count > 0 && key.Equals(last)) {
                var open = firsts[firsts.Count - 1];
                firsts[firsts.Count - 1] = (open.Row, open.Cell, open.Count + 1);
                continue;
            }
            if (!seen.Add(key)) return null;
            firsts.Add((row, cell, 1));
            last = key;
        }
        var whole = offset == 0 && matching == rows.Count;
        return firsts.ToDictionary(first => first.Row, first => {
            var value = CanopyGridValues.Normalize(first.Cell?.Value) == null ? view.Labels.GridGroupMissing
                : first.Cell!.DisplayText(column, view.Labels, view.NamedZone);
            if (!whole) return value;
            var count = first.Count.ToString(settings.Culture);
            return grouping.HeaderTemplate == null ? value + " (" + count + ")"
                : FillGroupTemplate(grouping.HeaderTemplate, column.Header, value, count);
        });
    }

    /// <summary>Fills a heading template in one pass, so a value that contains a token stays literal.</summary>
    private static string FillGroupTemplate(string template, string column, string value, string count) =>
        System.Text.RegularExpressions.Regex.Replace(template, @"\{(value|column|count)\}", match => match.Value switch {
            "{value}" => value, "{column}" => column, _ => count
        });
}
