using System;
using CanopyX.Json;

namespace CanopyX;

/// <summary>A TrueType font face the browser PDF export embeds, read from an address or carried inline in the view document.</summary>
/// <remarks>The PDF writer draws WinAnsi text with its standard font. Text outside WinAnsi, such as Polish, Czech or
/// Hungarian letters, needs an embedded TrueType font that covers it. An inline face works in a single-file page offline
/// and under a strict content security policy; an address face needs the page's <c>connect-src</c> to allow the address.</remarks>
public sealed class CanopyPdfFont {
    /// <summary>The largest TrueType font the PDF export prepares, 16 MiB.</summary>
    public const int MaximumBytes = 16 * 1024 * 1024;

    private readonly string? _url;
    private readonly string? _data;

    private CanopyPdfFont(string? url, string? data) {
        _url = url;
        _data = data;
    }

    /// <summary>Declares a face the browser fetches, with same-origin credentials, the first time a PDF export needs it.</summary>
    /// <param name="url">An http(s) or relative address of the TrueType file, 1 to 2,048 characters without control characters.</param>
    /// <returns>A face that writes <c>{ "url": … }</c>.</returns>
    /// <exception cref="ArgumentException">The address is empty, too long, has control characters or another scheme.</exception>
    public static CanopyPdfFont FromUrl(string url) {
        if (!CanopyGridSource.IsSafeUrl(url)) throw new ArgumentException("A PDF font address must be an http(s) or relative address of 1 to 2,048 characters without control characters.", nameof(url));
        return new CanopyPdfFont(url, null);
    }

    /// <summary>Declares a face carried in the view document as base64, so the export needs no network request.</summary>
    /// <param name="ttf">The bytes of a TrueType font (<c>.ttf</c>), at most <see cref="MaximumBytes"/>. The bytes are copied when this method runs.</param>
    /// <returns>A face that writes <c>{ "data": … }</c>.</returns>
    /// <exception cref="ArgumentNullException"><paramref name="ttf"/> is null.</exception>
    /// <exception cref="ArgumentException">The bytes are empty, larger than <see cref="MaximumBytes"/>, or not a TrueType font: CFF OpenType (<c>OTTO</c>), WOFF, WOFF2 and font collections are refused.</exception>
    public static CanopyPdfFont FromBytes(byte[] ttf) {
        if (ttf == null) throw new ArgumentNullException(nameof(ttf));
        if (ttf.Length == 0 || ttf.Length > MaximumBytes) throw new ArgumentException("A PDF font holds 1 byte to 16 MiB.", nameof(ttf));
        if (!IsTrueType(ttf)) throw new ArgumentException("A PDF font must be a TrueType font (.ttf); CFF OpenType, WOFF, WOFF2 and font collections are not supported.", nameof(ttf));
        return new CanopyPdfFont(null, Convert.ToBase64String(ttf));
    }

    // TrueType outlines start with version 1.0 (00 01 00 00) or Apple's "true" tag.
    private static bool IsTrueType(byte[] bytes) => bytes.Length >= 4 &&
        (bytes[0] == 0 && bytes[1] == 1 && bytes[2] == 0 && bytes[3] == 0 || bytes[0] == 't' && bytes[1] == 'r' && bytes[2] == 'u' && bytes[3] == 'e');

    internal void WriteJson(CanopyJsonWriter writer) {
        writer.BeginObject().OptionalProperty("url", _url).OptionalProperty("data", _data).EndObject();
    }
}
