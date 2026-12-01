using System.Globalization;
using System.Text;
using CanopyX.Json;

namespace CanopyX.Html;

internal static partial class CanopyHtmlWriter {
    private const int MinCompressedConfigBytes = 4 * 1024;
    private const string JsonConfigStart = "<script type=\"application/json\" class=\"cx-config\">";
    private const string Lz4ConfigStart = "<script type=\"application/octet-stream\" class=\"cx-config\" data-cx-encoding=\"lz4-base64\" data-cx-bytes=\"";

    internal static string? CompressConfigScript(string json) {
        if (json.Length > CanopyLz4Block.MaxDecodedBytes) return null;
        var length = Encoding.UTF8.GetByteCount(json);
        if (length < MinCompressedConfigBytes || length > CanopyLz4Block.MaxDecodedBytes) return null;

        var bytes = Encoding.UTF8.GetBytes(json);
        var data = CanopyLz4Block.Encode(bytes);
        var prefix = Lz4ConfigStart + length.ToString(CultureInfo.InvariantCulture) + "\" data-cx-checksum=\"";
        // Count the complete script, including the eight checksum digits and closing quote and bracket.
        return data.Length + prefix.Length + 10 < length + JsonConfigStart.Length
            ? prefix + ConfigChecksum(bytes).ToString("x8", CultureInfo.InvariantCulture) + "\">" + data + "</script>"
            : null;
    }

    // FNV-1a detects damaged payloads that still decompress to valid JSON.
    private static uint ConfigChecksum(byte[] bytes) {
        var hash = 2166136261u;
        foreach (var value in bytes) hash = unchecked((hash ^ value) * 16777619u);
        return hash;
    }
}
