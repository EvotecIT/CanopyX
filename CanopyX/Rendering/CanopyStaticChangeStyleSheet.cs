using System.Collections.Generic;
using System.Globalization;
using System.Net;
using System.Text;

namespace CanopyX.Rendering;

/// <summary>
/// Collects the CSS for script-free change lists, diffs and propagation tables. Use one instance per HTML document
/// and write its stylesheet after rendering the tables. Renderers sharing the instance reuse the same classes.
/// Write the tables of a document from one thread.
/// </summary>
public sealed class CanopyStaticChangeStyleSheet {
    private readonly Dictionary<string, string> _attributes = new Dictionary<string, string>();
    private readonly StringBuilder _css = new StringBuilder();

    /// <summary>Gets the CSS collected so far, for a style element or a stylesheet file.</summary>
    public string Css => _css.ToString();

    /// <summary>Writes the collected CSS in a style element.</summary>
    /// <param name="nonce">The page's Content Security Policy nonce, when required.</param>
    /// <returns>The style element, or an empty string when no rules were collected.</returns>
    public string ToStyleElement(string? nonce = null) => _css.Length == 0 ? string.Empty :
        "<style" + (nonce == null ? string.Empty : " nonce=\"" + WebUtility.HtmlEncode(nonce) + "\"") + ">" + Css + "</style>";

    internal string Attribute(string declarations) {
        if (_attributes.TryGetValue(declarations, out var attribute)) return attribute;
        var name = "cx-sc" + _attributes.Count.ToString(CultureInfo.InvariantCulture);
        _css.Append('.').Append(name).Append('{').Append(declarations).Append('}').Append('\n');
        attribute = " class=\"" + name + "\"";
        _attributes.Add(declarations, attribute);
        return attribute;
    }
}
