using System;

namespace CanopyX.Html;

public static partial class CanopyHtmlAssets {
    /// <summary>
    /// Returns Archivo Regular and Bold as PDF fonts written into the view document, so PDF exports keep Central and Eastern
    /// European text such as "Łódź", "Plzeň" or "Győr" offline and under a strict Content Security Policy.
    /// </summary>
    /// <remarks>
    /// The faces are static TrueType subsets of the Archivo the runtime already uses for its interface: Latin, Latin-1
    /// Supplement, Latin Extended-A, B and Additional, general punctuation, currency and letterlike symbols. Each adds about
    /// 92 KB of base64 to the view document. PDF exports already embed these faces by default through the <c>pdf-fonts</c> part;
    /// assign them, for example <c>view.PdfFonts = CanopyHtmlAssets.ArchivoPdfFonts();</c>, to carry them in the view document
    /// itself. Greek, Cyrillic and other scripts need a host font.
    /// The files and their SIL Open Font License are also in the npm package as <c>@evotecit/canopyx/fonts/Archivo-Regular.ttf</c>
    /// and <c>Archivo-Bold.ttf</c>, byte for byte the same as the ones ChartForgeX ships, so a page can serve one copy.
    /// </remarks>
    /// <returns>A new <see cref="CanopyPdfFonts"/> with both faces.</returns>
    public static CanopyPdfFonts ArchivoPdfFonts() => new CanopyPdfFonts {
        Regular = CanopyPdfFont.FromBytes(GetArchivoPdfFont(bold: false)),
        Bold = CanopyPdfFont.FromBytes(GetArchivoPdfFont(bold: true))
    };

    /// <summary>Gets the SIL Open Font License notice of the Archivo fonts, for hosts that ship the PDF font files or the default PDF fonts part.</summary>
    /// <remarks>The same text as <c>OFL-Archivo.txt</c> in the package's <c>licenses/fonts</c> folder; the <c>pdf-fonts</c> part carries it too.</remarks>
    public static string ArchivoPdfFontLicense => CanopyHtmlResources.Read("Fonts.OFL-Archivo.txt");

    /// <summary>Returns the TrueType bytes of the Archivo PDF font subset, for hosts that serve the file themselves.</summary>
    /// <param name="bold">True for Archivo Bold, false for Archivo Regular.</param>
    /// <returns>A copy of the font file.</returns>
    /// <remarks>Serve it with <see cref="CanopyPdfFont.FromUrl(string)"/>; the page's <c>connect-src</c> must allow the address.
    /// <see cref="ArchivoPdfFonts"/> describes the subset.</remarks>
    public static byte[] GetArchivoPdfFont(bool bold = false) => CanopyHtmlResources.ReadBytes("Fonts.Archivo-" + (bold ? "Bold" : "Regular") + ".ttf");
}
