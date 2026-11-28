using CanopyX.Json;

namespace CanopyX;

public sealed partial class CanopyCell {
    /// <summary>
    /// Writes this cell as the <c>canopyx/2</c> wire JSON a grid or tree writes for it: a bare value (<c>"text"</c>,
    /// <c>42</c>, <c>null</c>) when the cell has only a value, otherwise the cell object with its text, tooltip, tone, badges,
    /// link, markup and structured value (items, fields, records, events or changes). A host that streams rows itself can write
    /// each cell this way instead of building a grid around it.
    /// </summary>
    /// <returns>The cell's JSON, escaped so it can sit inside an HTML <c>script</c> element.</returns>
    /// <exception cref="System.InvalidOperationException">The cell breaks a protocol bound, such as a number outside the safe range or an invalid record collection.</exception>
    public string ToJson() {
        var writer = new CanopyJsonWriter(64);
        WriteJson(writer);
        return writer.ToString();
    }
}
