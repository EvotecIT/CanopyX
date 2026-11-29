using System;
using System.Collections.Generic;

namespace CanopyX.Html;

/// <summary>
/// One HTML document that several CanopyX fragments are written into. Fragments written with inline assets and the same
/// <see cref="CanopyHtmlOptions.Document"/> embed each part once: every part of <see cref="CanopyHtmlAssets.Parts"/> a view needs
/// (the tree tools, export, filter editor, history, links and search parts) travels with the first fragment that needs it, and
/// the later fragments leave it out.
/// </summary>
/// <remarks>
/// <para>
/// A part's script registers the part for the whole document when it runs, so the views of a page share one copy. Use one
/// instance per output document, and only for markup that reaches that document: a fragment written and then discarded may
/// hold the only copy. The fragment that carries a part must be in the page, and its script run, before a view that needs
/// the part mounts; a host that inserts fragments later (tabs, templates) inserts the first one first, or gives each such
/// fragment its own document. A part's script runs only where the browser runs scripts: markup parsed with the page or
/// inserted through <c>Range.createContextualFragment</c>, but not markup set through <c>innerHTML</c>, after which the runtime
/// looks for the part files instead. A part's stylesheet is an inert template; the runtime applies one copy of it in the
/// document's head, so removing the fragment that carried it keeps the rules for the other views. Without a document, every inline fragment carries its own parts and stands alone; on a page of such fragments the
/// first copy of a part registers, and the runtime removes the stylesheets of the others.
/// </para>
/// <para>
/// A host that assembles a page itself calls <see cref="EmbedOnce(CanopyHtmlPart, string)"/> for the parts of
/// <see cref="CanopyHtmlAssets.GetRequiredParts(CanopyTreeView)"/>; parts are handled alike, so a new part needs no host code.
/// </para>
/// <para>
/// The instance is not thread-safe; write the fragments of one document from one thread.
/// </para>
/// </remarks>
public sealed class CanopyHtmlDocument {
    private readonly HashSet<string> _parts = new HashSet<string>(StringComparer.Ordinal);
    private readonly List<string> _order = new List<string>();
    private readonly HashSet<string> _providedLibraries = new HashSet<string>(StringComparer.Ordinal);

    private bool _embeddedPdfFonts;

    /// <summary>Creates a document that uses the default PDF fonts.</summary>
    public CanopyHtmlDocument() {
    }

    /// <summary>Creates a document that supplies shared TrueType faces for PDF exports.</summary>
    /// <param name="pdfFonts">The page's faces, or null to use the default Archivo faces.</param>
    public CanopyHtmlDocument(CanopyPdfFonts? pdfFonts) => PdfFonts = pdfFonts;

    /// <summary>
    /// Gets the TrueType faces for PDF exports by grids and trees on the page, including nested views and other
    /// fragments. A view's own fonts take precedence. Null leaves the default Archivo fonts available.
    /// </summary>
    public CanopyPdfFonts? PdfFonts { get; }

    /// <summary>Gets the markers of the parts already embedded in this document, in embedding order, as <c>name@version</c> (for example <c>tree-tools@0123456789abcdef</c>).</summary>
    public IReadOnlyCollection<string> EmbeddedParts => new List<string>(_order).AsReadOnly();

    /// <summary>Returns a part's markup the first time the document asks for it, and an empty string afterwards.</summary>
    /// <param name="part">The part, from <see cref="CanopyHtmlAssets.Parts"/>.</param>
    /// <returns><see cref="CanopyHtmlPart.Markup"/>, or an empty string when the document already carries the part.</returns>
    /// <exception cref="ArgumentNullException"><paramref name="part"/> is null.</exception>
    public string EmbedOnce(CanopyHtmlPart part) => EmbedOnce(part, null);

    /// <summary>Returns a part's markup, marked with a Content Security Policy nonce, the first time the document asks for it, and an empty string afterwards.</summary>
    /// <param name="part">The part, from <see cref="CanopyHtmlAssets.Parts"/>.</param>
    /// <param name="nonce">The response's nonce, or null for none (see <see cref="CanopyHtmlPart.GetMarkup"/>).</param>
    /// <returns><see cref="CanopyHtmlPart.GetMarkup"/>, or an empty string when the part is already embedded or supplied by the page.</returns>
    /// <exception cref="ArgumentNullException"><paramref name="part"/> is null.</exception>
    /// <exception cref="ArgumentException"><paramref name="nonce"/> is not a valid nonce.</exception>
    public string EmbedOnce(CanopyHtmlPart part, string? nonce) {
        if (part == null) throw new ArgumentNullException(nameof(part));
        // An invalid nonce throws before the part counts as embedded.
        CanopyContentSecurity.Attribute(nonce);
        return Claim(part.Name, part.Version) ? part.GetMarkup(nonce) : string.Empty;
    }

    /// <summary>
    /// Records that the page loads, itself, the unmodified library a part carries (<see cref="CanopyHtmlPart.LibrarySha256"/>),
    /// so CanopyX leaves the part out. Call it before writing the page or its fragments. A page that shows an
    /// Office-export grid beside another engine's OfficeIMO exports, for example, loads one <c>officeimo.min.js</c> with that
    /// hash for both. The runtime uses a library already on the page when it holds every module the part's users need, and
    /// otherwise loads the part file beside the runtime, so the page must run the script before the first export.
    /// </summary>
    /// <param name="part">A part with a library, for example <c>CanopyHtmlAssets.GetPart("officeimo")</c>.</param>
    /// <returns>False when the part is already embedded or the page already supplies it.</returns>
    /// <exception cref="ArgumentNullException"><paramref name="part"/> is null.</exception>
    /// <exception cref="ArgumentException"><paramref name="part"/> carries no library.</exception>
    public bool ProvideLibrary(CanopyHtmlPart part) {
        if (part == null) throw new ArgumentNullException(nameof(part));
        if (part.LibrarySha256 == null) throw new ArgumentException("The CanopyX part '" + part.Name + "' carries no library.", nameof(part));
        var marker = part.Name + "@" + part.Version;
        return !_parts.Contains(marker) && _providedLibraries.Add(marker);
    }

    /// <summary>Writes the page's font declaration once as inert JSON.</summary>
    internal string EmbedPdfFonts() {
        if (PdfFonts == null || _embeddedPdfFonts) return string.Empty;
        var markup = "<script type=\"application/json\" data-cx-pdf-fonts>" + PdfFonts.ToJson() + "</script>";
        _embeddedPdfFonts = true;
        return markup;
    }

    /// <summary>Starts a standalone page with the document's settings and a fresh set of embedded parts.</summary>
    internal CanopyHtmlDocument? ForPage() {
        if (_providedLibraries.Count == 0 && PdfFonts == null) return null;
        var page = new CanopyHtmlDocument(PdfFonts);
        page._providedLibraries.UnionWith(_providedLibraries);
        return page;
    }

    /// <summary>Returns true when the part is not yet in the document, and records it as embedded.</summary>
    internal bool Claim(string name, string version) {
        var marker = name + "@" + version;
        if (_providedLibraries.Contains(marker) || !_parts.Add(marker)) return false;
        _order.Add(marker);
        return true;
    }
}