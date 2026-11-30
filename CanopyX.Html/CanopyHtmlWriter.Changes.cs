using System;
using System.Collections.Generic;
using System.Net;

namespace CanopyX.Html;

internal static partial class CanopyHtmlWriter {
    /// <summary>
    /// A change view's fragment (a diff, a change list or a propagation view): its document in a host of natural height (a height in
    /// the options bounds it instead), and with inline assets the changes part.
    /// </summary>
    internal static string ChangeFragment(string json, string viewId, CanopyHtmlOptions options, IReadOnlyList<CanopyHtmlPart>? requiredParts = null, bool useConfigCompression = true) {
        if (options.HiddenFilterIds.Count != 0) throw new InvalidOperationException("Change views have no tree filter IDs.");
        var html = FragmentDocument(json, viewId, options, null, "cx-host cx-change-host", useConfigCompression);
        var parts = WithRequested(requiredParts ?? CanopyHtmlAssets.GetChangeViewParts(), options, CanopyRuntime.DataGrid);
        return WithFragmentAssets(html, options, parts);
    }

    /// <summary>A change view's page, with the data-grid entry point.</summary>
    internal static string ChangePage(string json, string viewId, string label, CanopyHtmlOptions options, IReadOnlyList<CanopyHtmlPart>? requiredParts = null, bool useConfigCompression = true) {
        if (options.HiddenFilterIds.Count != 0) throw new InvalidOperationException("Change views have no tree filter IDs.");
        var fragmentOptions = PageFragmentOptions(options);
        fragmentOptions.Height = options.Height;
        var values = new Dictionary<string, string>(StringComparer.Ordinal) {
            ["lang"] = WebUtility.HtmlEncode(options.Language),
            ["dir"] = DirectionAttribute(options.Direction),
            ["colorScheme"] = options.Theme == ThemeMode.Light ? "light" : options.Theme == ThemeMode.Dark ? "dark" : "light dark",
            ["title"] = WebUtility.HtmlEncode(string.IsNullOrEmpty(options.Title) ? label : options.Title),
            ["head"] = Head(CanopyRuntime.DataGrid, options, fragmentOptions),
            ["body"] = ChangeFragment(json, viewId, fragmentOptions, requiredParts, useConfigCompression)
        };
        return Token.Replace(PageTemplate.Value, match => values.TryGetValue(match.Groups[1].Value, out var value) ? value : match.Value);
    }
}
