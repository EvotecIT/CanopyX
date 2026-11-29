using System;
using CanopyX.Json;

namespace CanopyX;

/// <summary>The static TrueType faces the browser PDF export embeds instead of its default Archivo Regular and Bold.</summary>
/// <remarks>Without fonts, a PDF export that meets such text stops and points the reader to the Excel workbook. A bold face
/// is optional; without one the writer emboldens the regular face. The distinct faces together can hold up to 16 MiB. A browser host's <c>pdfFonts</c> option takes precedence.</remarks>
public sealed class CanopyPdfFonts {
    /// <summary>Gets or sets the regular face. Required.</summary>
    public CanopyPdfFont? Regular { get; set; }

    /// <summary>Gets or sets the bold face for headings, totals and bold cells. Optional.</summary>
    public CanopyPdfFont? Bold { get; set; }

    /// <summary>Writes the faces as HTML-safe JSON, in the same shape as a view's <c>pdfFonts</c> field.</summary>
    /// <returns>The font face declarations.</returns>
    /// <exception cref="InvalidOperationException">There is no regular face.</exception>
    public string ToJson() {
        var writer = new CanopyJsonWriter();
        WriteJson(writer);
        return writer.ToString();
    }

    internal void WriteJson(CanopyJsonWriter writer) {
        if (Regular == null) throw new InvalidOperationException("PDF fonts need a regular face.");
        writer.BeginObject().Name("regular");
        Regular.WriteJson(writer);
        if (Bold != null) {
            writer.Name("bold");
            Bold.WriteJson(writer);
        }
        writer.EndObject();
    }
}
