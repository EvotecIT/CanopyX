using CanopyX.Json;

namespace CanopyX;

public sealed partial class CanopyDataGridView {
    private string? _exportFileName;

    /// <summary>Gets or sets the suggested file name of this grid's exports, without an extension. Null keeps the name the runtime derives from the grid identity.</summary>
    /// <remarks>Each format adds its own extension, so <c>accounts</c> downloads as <c>accounts.csv</c> or <c>accounts.xlsx</c>.
    /// An active declared view's <see cref="CanopyGridViewPreset.ExportFileName"/> takes precedence, and a browser call's
    /// <c>fileName</c> option on the reporting runtime takes precedence over both. Hosted exports receive the name in their request.
    /// A name is 1 to 100 characters without path separators, control or bidirectional formatting characters, surrounding
    /// spaces, a leading or trailing dot or a reserved Windows device name.</remarks>
    /// <exception cref="System.ArgumentException">The name is not a safe basename.</exception>
    public string? ExportFileName {
        get => _exportFileName;
        set => _exportFileName = CanopyExportFileName.Check(value, nameof(value));
    }

    /// <summary>Gets or sets whether exports include the columns a reader hid. Defaults to <see cref="CanopyExportHiddenColumns.Never"/>.</summary>
    /// <remarks>Applies to CSV, copy, format writers, print and hosted exports that take their columns from the grid. A browser
    /// call with an explicit <c>columns</c> list still exports exactly those columns.</remarks>
    public CanopyExportHiddenColumns ExportHiddenColumns { get; set; }

    /// <summary>Gets or sets the TrueType fonts the PDF export embeds instead of the default Archivo Regular and Bold, for example for Greek or Cyrillic text. Null (the default) embeds the Archivo faces, which cover Latin scripts such as "Łódź" or "Plzeň".</summary>
    /// <remarks>Writes <c>pdfFonts</c>. A browser host's <c>pdfFonts</c> option takes precedence.</remarks>
    public CanopyPdfFonts? PdfFonts { get; set; }

    private int? _printRows;

    /// <summary>Gets or sets how many rows the grid puts on paper when the page is printed with the browser's own Print, from 1 to 10,000. Null prints up to 500.</summary>
    /// <remarks>Writes <c>printRows</c>. The browser prints a plain table of the visible columns in place of the grid, with the
    /// rows of its current result, and a note with the total when there are more. The grid's Print action is a separate,
    /// complete export.</remarks>
    /// <exception cref="System.ArgumentOutOfRangeException">The value is outside 1 to 10,000.</exception>
    public int? PrintRows {
        get => _printRows;
        set {
            if (value < 1 || value > 10000) throw new System.ArgumentOutOfRangeException(nameof(value), value, "Print rows must be between 1 and 10,000.");
            _printRows = value;
        }
    }

    private void WriteExportSettingsJson(CanopyJsonWriter writer) {
        writer.OptionalProperty("exportFileName", ExportFileName);
        if (PrintRows.HasValue) writer.Property("printRows", PrintRows.Value);
        if (PdfFonts != null) { writer.Name("pdfFonts"); PdfFonts.WriteJson(writer); }
        if (ExportHiddenColumns == CanopyExportHiddenColumns.Declared) writer.Property("exportHidden", "declared");
        else if (ExportHiddenColumns == CanopyExportHiddenColumns.Ask) writer.Property("exportHidden", "ask");
        else if (ExportHiddenColumns == CanopyExportHiddenColumns.Always) writer.Property("exportHidden", "always");
    }
}
