using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;

namespace CanopyX.Data;

/// <summary>
/// The server's checks of a file field's answer, as the browser's flow-file part makes them: required, the count, then each
/// file's size and type. The answer is canonical (<c>CanopyFlowFileValues.Canonical</c>), so its shape is already checked.
/// </summary>
internal static class CanopyFlowFileRules {
    private static readonly (string Unit, long Size)[] Units = { ("Terabytes", 1L << 40), ("Gigabytes", 1L << 30), ("Megabytes", 1L << 20), ("Kilobytes", 1L << 10) };

    /// <summary>The first problem of a file field's answer, or null.</summary>
    internal static string? Problem(CanopyFlowField field, IList? files, CanopyLabels labels) {
        var title = field.Label;
        var message = field.Validation.Message;
        if (files == null || files.Count == 0) return field.IsRequired ? message ?? CanopyFlowFieldRules.Fill(labels.GridEditRequired, ("column", title)) : null;
        if (field.MinItems.HasValue && files.Count < field.MinItems.Value) return message ?? CanopyFlowFieldRules.Fill(labels.FlowItemsMin, ("field", title), ("min", Whole(field.MinItems.Value)));
        var most = CanopyFlowFileValues.MostFiles(field);
        if (files.Count > most) return message ?? CanopyFlowFieldRules.Fill(labels.FlowItemsMax, ("field", title), ("max", Whole(most)));
        var limit = CanopyFlowFileValues.Limit(field);
        foreach (var entry in files) {
            var file = (IDictionary<string, object?>)entry!;
            var name = (string)file["name"]!;
            if ((double)file["size"]! > limit) return CanopyFlowFieldRules.Fill(labels.FlowFileTooLarge, ("file", name), ("max", Bytes(limit, labels)));
            if (!CanopyFlowFileValues.Accepts(field, name, (string)file["type"]!)) return CanopyFlowFieldRules.Fill(labels.FlowFileNotAccepted, ("file", name));
        }

        return null;
    }

    /// <summary>A byte size in its largest binary unit with up to two decimals ("4 MB"), as the browser's flowBytesText writes it in English.</summary>
    internal static string Bytes(long bytes, CanopyLabels labels) {
        foreach (var (unit, size) in Units) {
            if (bytes >= size) return (bytes / (double)size).ToString("0.##", CultureInfo.InvariantCulture) + " " + Label(unit, labels);
        }

        return bytes.ToString(CultureInfo.InvariantCulture) + " " + labels.FlowUnitBytes;
    }

    private static string Label(string unit, CanopyLabels labels) => unit switch {
        "Terabytes" => labels.FlowUnitTerabytes,
        "Gigabytes" => labels.FlowUnitGigabytes,
        "Megabytes" => labels.FlowUnitMegabytes,
        _ => labels.FlowUnitKilobytes
    };

    private static string Whole(int value) => value.ToString(CultureInfo.InvariantCulture);
}
