using System;
using CanopyX.Json;

namespace CanopyX;

public sealed partial class CanopyColumn {
    /// <summary>Gets or sets what this flat-grid column writes into CSV, copy, XLSX and PDF exports. Default follows the export.</summary>
    /// <remarks>With <see cref="CanopyColumnExport.Text"/> a cell such as 99.5 formatted as "99.5 %" sorts and filters as the
    /// number and exports "99.5 %" as text, while the other columns keep exporting raw values.</remarks>
    public CanopyColumnExport ExportAs { get; set; }

    private void WriteExportJson(CanopyJsonWriter writer, bool grid) {
        if (ExportAs == CanopyColumnExport.Default) return;
        if (ExportAs != CanopyColumnExport.Text) throw new ArgumentOutOfRangeException(nameof(ExportAs));
        if (!grid) throw new InvalidOperationException("Column export choices apply to flat grids only.");
        if (!Exportable) throw new InvalidOperationException("A column that is not exportable has no export choice.");
        writer.Property("export", "text");
    }
}
