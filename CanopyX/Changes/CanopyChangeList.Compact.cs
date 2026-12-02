using System.Text;
using CanopyX.Json;

namespace CanopyX;

public sealed partial class CanopyChangeList {
    /// <summary>
    /// Writes a change list for the browser's HTML mounter. It uses a compressed transport when smaller,
    /// or ordinary JSON when compression would be larger or the UTF-8 document exceeds 256 MiB.
    /// Use <see cref="ToJson"/> for interchange and <see cref="FromJson"/> to read the ordinary document.
    /// </summary>
    /// <returns>A JSON value safe to embed in the fragment's <c>script.cx-config</c> element.</returns>
    /// <exception cref="System.InvalidOperationException">The list is invalid.</exception>
    public string ToEmbeddedJson() {
        var json = ToJson();
        if (json.Length > CanopyLz4Block.MaxDecodedBytes) return json;
        var length = Encoding.UTF8.GetByteCount(json);
        if (length > CanopyLz4Block.MaxDecodedBytes) return json;
        var data = CanopyLz4Block.Encode(Encoding.UTF8.GetBytes(json));
        if (data.Length >= length) return json;
        var compact = new CanopyJsonWriter(data.Length + 128).BeginObject().Envelope("changes")
            .Property("id", Id).Property("encoding", "lz4-base64").Property("bytes", length).Property("data", data).EndObject().ToString();
        return Encoding.UTF8.GetByteCount(compact) < length ? compact : json;
    }
}
