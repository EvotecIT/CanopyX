using System;
using CanopyX.Json;

namespace CanopyX;

/// <summary>A static TrueType font face the browser PDF export embeds, read from an address or carried inline in the view document.</summary>
/// <remarks>The PDF export embeds Archivo Regular and Bold by default, which cover Latin scripts such as Polish, Czech or
/// Hungarian. Greek, Cyrillic and other scripts need a TrueType font that covers them. An inline face works in a single-file page offline
/// and under a strict content security policy; an address face needs the page's <c>connect-src</c> to allow the address.</remarks>
public sealed class CanopyPdfFont {
    /// <summary>The maximum size in bytes of the distinct TrueType faces in a PDF export, 16 MiB.</summary>
    public const int MaximumBytes = 16 * 1024 * 1024;

    private readonly string? _url;
    private readonly string? _data;

    private CanopyPdfFont(string? url, string? data) {
        _url = url;
        _data = data;
    }

    /// <summary>Declares a face the browser fetches, with same-origin credentials, the first time a PDF export needs it.</summary>
    /// <param name="url">An http(s) or relative address of the static TrueType file, 1 to 2,048 characters without control characters.</param>
    /// <returns>A face that writes <c>{ "url": … }</c>.</returns>
    /// <exception cref="ArgumentException">The address is empty, too long, has control characters or another scheme.</exception>
    public static CanopyPdfFont FromUrl(string url) {
        if (!CanopyGridSource.IsSafeUrl(url)) throw new ArgumentException("A PDF font address must be an http(s) or relative address of 1 to 2,048 characters without control characters.", nameof(url));
        return new CanopyPdfFont(url, null);
    }

    /// <summary>Declares a face carried in the view document as base64, so the export needs no network request.</summary>
    /// <param name="ttf">The bytes of a static TrueType font (<c>.ttf</c>), at most <see cref="MaximumBytes"/>. The bytes are copied when this method runs.</param>
    /// <returns>A face that writes <c>{ "data": … }</c>.</returns>
    /// <exception cref="ArgumentNullException"><paramref name="ttf"/> is null.</exception>
    /// <exception cref="ArgumentException">The bytes are empty, larger than <see cref="MaximumBytes"/>, or do not have a static TrueType table directory with <c>glyf</c> outlines.</exception>
    public static CanopyPdfFont FromBytes(byte[] ttf) {
        if (ttf == null) throw new ArgumentNullException(nameof(ttf));
        if (ttf.Length == 0 || ttf.Length > MaximumBytes) throw new ArgumentException("A PDF font holds 1 byte to 16 MiB.", nameof(ttf));
        if (!HasStaticTrueTypeOutlines(ttf)) throw new ArgumentException("A PDF font must be a static TrueType font (.ttf) with glyf outlines. Instantiate variable fonts before exporting.", nameof(ttf));
        return new CanopyPdfFont(null, Convert.ToBase64String(ttf));
    }

    // Check the table directory only. The PDF writer owns full parsing and embedding permission validation.
    private static bool HasStaticTrueTypeOutlines(byte[] bytes) {
        if (bytes.Length < 12 || bytes[0] != 0 || bytes[1] != 1 || bytes[2] != 0 || bytes[3] != 0) return false;
        var count = (bytes[4] << 8) | bytes[5];
        if (count == 0 || count > 256 || bytes.Length < 12 + count * 16) return false;
        var hasOutlines = false;
        for (var offset = 12; offset < 12 + count * 16; offset += 16) {
            if (bytes[offset] == 'f' && bytes[offset + 1] == 'v' && bytes[offset + 2] == 'a' && bytes[offset + 3] == 'r') return false;
            if (bytes[offset] == 'g' && bytes[offset + 1] == 'l' && bytes[offset + 2] == 'y' && bytes[offset + 3] == 'f') hasOutlines = true;
        }
        return hasOutlines;
    }

    internal void WriteJson(CanopyJsonWriter writer) {
        writer.BeginObject().OptionalProperty("url", _url).OptionalProperty("data", _data).EndObject();
    }
}
