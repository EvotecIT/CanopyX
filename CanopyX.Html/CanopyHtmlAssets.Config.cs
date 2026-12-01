namespace CanopyX.Html;

public static partial class CanopyHtmlAssets {
    /// <summary>
    /// Standalone JavaScript that defines <c>readConfig(script)</c> in its enclosing scope. A host can read packed
    /// configuration before any CanopyX runtime is loaded, including in browsers without stream decompression.
    /// </summary>
    public static string ConfigurationReader => CanopyHtmlResources.Read("configuration-reader.js");

    /// <summary>Writes an inert packed configuration element, or null if its JSON is too small, too large or packs bigger.</summary>
    /// <param name="json">The complete JSON to pack. The element contains only base64 and numeric metadata.</param>
    public static string? PackConfiguration(string json) =>
        CanopyHtmlWriter.CompressConfigScript(json ?? throw new System.ArgumentNullException(nameof(json)));
}
