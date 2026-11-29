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

    private void WriteExportSettingsJson(CanopyJsonWriter writer) {
        writer.OptionalProperty("exportFileName", ExportFileName);
        if (PdfFonts != null) { writer.Name("pdfFonts"); PdfFonts.WriteJson(writer); }
        if (ExportHiddenColumns == CanopyExportHiddenColumns.Declared) writer.Property("exportHidden", "declared");
        else if (ExportHiddenColumns == CanopyExportHiddenColumns.Ask) writer.Property("exportHidden", "ask");
        else if (ExportHiddenColumns == CanopyExportHiddenColumns.Always) writer.Property("exportHidden", "always");
    }
}
